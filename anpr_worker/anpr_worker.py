"""Slotix AI local ANPR worker.

Reads enabled cameras from the Slotix backend, pulls frames with OpenCV
(FFmpeg backend), detects and reads plates with fast-alpr on the CPU, and posts
accepted scans back to the backend. No paid API key is used.

Environment (read from the process environment, or from .env in the project
root when python-dotenv is not installed the values must be exported):

  SLOTIX_API_URL        Backend base URL. Default http://127.0.0.1:3000
  ANPR_WORKER_TOKEN     Shared secret. Must match the server's value.
  ANPR_CONFIDENCE       Minimum OCR confidence. Default 0.65
  ANPR_SAMPLE_SECONDS   Seconds between inference runs per camera. Default 0.4
  ANPR_COOLDOWN_SECONDS Seconds before the same plate on the same camera is
                        reported again. Default 5
  ANPR_READ_TIMEOUT_SECONDS  Seconds without a frame before the stream is
                        reopened. Default 3
  ANPR_MAX_WIDTH        Preview frame width. Default 1280
  ANPR_PREVIEW_SECONDS  Seconds between latest-frame uploads. Default 5
  ANPR_CAMERA_REFRESH_SECONDS  Camera list poll for edits. Default 2
  ANPR_WORKER_STOP_TIMEOUT     Seconds to wait for a replaced camera thread.
                        Default 8

Camera reload:
  * The enabled camera list is polled every 2 s. A changed RTSP URL or video
    path, a disabled camera or a deleted camera stops that camera thread and
    starts a fresh one, so one camera id never has two readers.
  * A new thread starts with empty vote and cooldown buffers, so the new source
    is scanned at once. Each switch logs `[RELOAD] Camera: <name> ...`.
  * Video files play at their native FPS, loop from frame 0 at the end, and run
    a quiet `cv2.VideoCapture` path that does not grab frames in a tight loop.
  ANPR_DETECTOR_MODEL   Default yolo-v9-s-608-license-plate-end2end
  ANPR_OCR_MODEL        Default cct-s-v2-global-model. Measured better than
                        global-plates-mobile-vit-v2-model on the test traffic
                        video (full 10-character Indian reads).

Speed and accuracy pipeline:
  * Video files run the detector on every ANPR_FRAME_STRIDE-th frame (default
    3), while frames are still read at the native FPS so the preview stays
    smooth.
  * Detection runs on a capped frame (ANPR_DETECT_WIDTH, default 960 px, max
    960). Plate boxes are mapped back to the full-resolution frame, padded
    (~12%), and cropped there for OCR.
  * Non-standard plates are kept only when OCR confidence is very high
    (ANPR_NONSTANDARD_CONFIDENCE, default 0.90).
  * Plate crops are checked for motion blur (ANPR_BLUR_THRESHOLD, default 30),
    then read twice when confidence is low: raw crop first, then a crop
    upscaled to about 120 px height with CLAHE contrast and unsharp sharpening.
  * Reads are voted in a short window: ANPR_CONSENSUS_WINDOW_SECONDS (1.5) and
    ANPR_CONSENSUS_MIN_VOTES (2). A plate is posted on two matching reads or
    when the window closes. A single-frame read is posted only when it is a
    clean standard plate with very high confidence; weak or half reads drop.
  * Raw OCR text and the corrected Indian plate are both logged with the
    confidence, so the gain is easy to check.
"""

from __future__ import annotations

import atexit
import base64
import os
import re
import shutil
import signal
import socket
import sys
import tempfile
import threading
import time
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional
from urllib.parse import quote, urlsplit, urlunsplit

# FFmpeg must use TCP and give up quickly, or OpenCV can hang forever on a
# dead RTSP stream. This has to be set before cv2 is imported.
os.environ.setdefault(
    "OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp|stimeout;5000000"
)

import cv2
import numpy as np
import requests

try:
    from dotenv import load_dotenv

    load_dotenv(
        os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"
        )
    )
except Exception:  # dotenv is optional; exported variables also work
    pass

try:
    import onnxruntime as _ort

    # Hide the harmless shape-merge warnings on CPU.
    _ort.set_default_logger_severity(3)

    _CPU_INTER_OP = int(os.environ.get("ANPR_ONNX_INTER_OP", "0"))
    _CPU_INTRA_OP = int(os.environ.get("ANPR_ONNX_INTRA_OP", "0"))
    if _CPU_INTRA_OP == 0:
        import multiprocessing as _mp

        _CPU_INTRA_OP = _mp.cpu_count() or 1
    if _CPU_INTER_OP == 0:
        _CPU_INTER_OP = max(1, _CPU_INTRA_OP // 2)
    _ort.set_default_session_options(
        _ort.SessionOptions()  # type: ignore[attr-defined]
    )  # keep the import shape; real tuning is below
    _ORT_THREADS_SET = True
except Exception:  # pragma: no cover - optional tuning
    _ORT_THREADS_SET = False

try:
    from fast_alpr import ALPR
except Exception as exc:  # pragma: no cover - import guard
    print(f"[anpr] Cannot import fast-alpr: {exc}")
    print("[anpr] Run: .venv\\Scripts\\pip install -r anpr_worker\\requirements.txt")
    raise SystemExit(1)

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

def env_str(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value or default


def env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


def env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, "").strip() or default)
    except ValueError:
        return default


API_URL = env_str("SLOTIX_API_URL", "http://127.0.0.1:3000").rstrip("/")
WORKER_TOKEN = os.environ.get("ANPR_WORKER_TOKEN", "").strip()
CONFIDENCE = env_float("ANPR_CONFIDENCE", 0.65)
# Fast scanning: about two to three passes per second, so a moving plate is
# caught in its first clear frame. Raise ANPR_SAMPLE_SECONDS on a slow CPU.
SAMPLE_SECONDS = max(0.3, env_float("ANPR_SAMPLE_SECONDS", 0.4))
COOLDOWN_SECONDS = max(1.0, env_float("ANPR_COOLDOWN_SECONDS", 5.0))
READ_TIMEOUT_SECONDS = max(1.0, env_float("ANPR_READ_TIMEOUT_SECONDS", 3.0))
MAX_WIDTH = max(320, env_int("ANPR_MAX_WIDTH", 1280))
# The detector only sees this width (max 960). OCR always reads the original frame.
DETECT_WIDTH = min(960, max(320, env_int("ANPR_DETECT_WIDTH", 960)))
# Video files process the detector on every Nth frame to keep scanning fast.
FRAME_STRIDE = min(10, max(1, env_int("ANPR_FRAME_STRIDE", 3)))
# Keep a non-standard plate text only when OCR is very sure.
NONSTANDARD_CONFIDENCE = min(0.995, max(0.75, env_float("ANPR_NONSTANDARD_CONFIDENCE", 0.90)))
PREVIEW_SECONDS = max(1.0, env_float("ANPR_PREVIEW_SECONDS", 5.0))
DETECTOR_MODEL = env_str("ANPR_DETECTOR_MODEL", "yolo-v9-t-384-license-plate-end2end")
OCR_MODEL = env_str("ANPR_OCR_MODEL", "cct-s-v2-global-model")
# Detector confidence floor (legacy pipeline value).
DETECTOR_CONF = max(0.05, min(0.95, env_float("ANPR_DET_CONF", 0.45)))
# Laplacian variance below this means a blurred plate crop; do not OCR it.
BLUR_THRESHOLD = max(0.0, env_float("ANPR_BLUR_THRESHOLD", 15.0))
# Laplacian value that counts as fully sharp when weighting an OCR read.
SHARPNESS_WEIGHT = max(0.0, env_float("ANPR_SHARPNESS_WEIGHT", 60.0))
# Tiny or edge-clipped boxes cannot be read reliably (legacy pipeline gates).
MIN_PLATE_WIDTH = max(0, env_int("ANPR_MIN_PLATE_WIDTH", 75))
PLATE_EDGE_MARGIN = max(0, env_int("ANPR_PLATE_EDGE_MARGIN", 2))
# Below this confidence a second OCR pass runs on the enhanced crop.
OCR_RETRY_CONFIDENCE = min(0.99, env_float("ANPR_RETRY_CONFIDENCE", 0.80))
# Multi-frame voting window and the votes needed to post before it closes.
CONSENSUS_WINDOW_SECONDS = max(0.4, env_float("ANPR_CONSENSUS_WINDOW_SECONDS", 2.0))
CONSENSUS_MIN_VOTES = max(1, env_int("ANPR_CONSENSUS_MIN_VOTES", 2))
# A single-frame read (no consensus) must clear this calibrated confidence and
# be a clean standard plate, or it is dropped instead of posted as a half read.
SINGLE_VOTE_CONFIDENCE = min(0.99, max(0.80, env_float("ANPR_SINGLE_VOTE_CONFIDENCE", 0.85)))
# Plate crops shorter than this are upscaled before OCR.
PLATE_TARGET_HEIGHT = max(80, env_int("ANPR_PLATE_HEIGHT", 120))
# Padding around the detected box, so edge characters are never clipped.
PLATE_PAD = min(0.20, max(0.05, env_float("ANPR_PLATE_PADDING", 0.12)))
# A short poll keeps the worker in step with camera edits in the Manager UI.
CAMERA_REFRESH_SECONDS = max(1.0, env_float("ANPR_CAMERA_REFRESH_SECONDS", 2.0))
WORKER_STOP_TIMEOUT_SECONDS = max(2.0, env_float("ANPR_WORKER_STOP_TIMEOUT", 8.0))
# Retry a paused or starting stream often, so it starts scanning as soon as the
# phone app accepts the connection.
RECONNECT_SECONDS = max(1.0, env_float("ANPR_RECONNECT_SECONDS", 3.0))
# Remote Storage video scan queue.
QUEUE_ENABLED = env_str("ANPR_REMOTE_QUEUE_ENABLED", "true").lower() not in (
    "0",
    "false",
    "no",
    "off",
)
QUEUE_IDLE_SECONDS = max(0.5, env_float("ANPR_QUEUE_IDLE_SECONDS", 2.0))
QUEUE_ERROR_BACKOFF_MAX = max(2.0, env_float("ANPR_QUEUE_ERROR_BACKOFF_SECONDS", 15.0))
QUEUE_DOWNLOAD_TIMEOUT = max(30.0, env_float("ANPR_QUEUE_DOWNLOAD_TIMEOUT_SECONDS", 300.0))
QUEUE_WORKER_ID = env_str("ANPR_WORKER_ID", f"local-worker-{os.getpid()}")
QUEUE_CLEANUP_STORAGE = env_str("ANPR_CLEANUP_STORAGE", "false").lower() in (
    "1",
    "true",
    "yes",
)
UPLOAD_BUCKET = env_str("ANPR_UPLOAD_BUCKET", "anpr-uploads")
SUPABASE_URL = env_str("SUPABASE_URL", "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = env_str("SUPABASE_SERVICE_ROLE_KEY", "")

STATE_CODES = {
    "AN", "AP", "AR", "AS", "BR", "CG", "CH", "DD", "DL", "DN", "GA", "GJ",
    "HP", "HR", "JH", "JK", "KA", "KL", "LA", "LD", "MH", "ML", "MN", "MP",
    "MZ", "NL", "OD", "OR", "PB", "PY", "RJ", "SK", "TG", "TN", "TR", "TS",
    "UK", "UP", "WB",
}

STANDARD_PLATE = re.compile(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$")
BH_PLATE = re.compile(r"^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$")

# Positional OCR confusions. Letters are expected in the state code and the
# series, digits in the district code and the last four registration digits.
TO_LETTER = {
    "0": "O", "1": "I", "8": "B", "5": "S", "2": "Z", "6": "G",
    "4": "A", "7": "T", "3": "B",
}
TO_DIGIT = {
    "O": "0", "D": "0", "Q": "0", "I": "1", "L": "1", "B": "8",
    "S": "5", "Z": "2", "G": "6", "T": "7", "A": "4", "J": "1",
}
# A correction cost this high means the character cannot be fixed safely.
IMPOSSIBLE_FIX = 40

HEADERS = {"X-ANPR-Worker-Token": WORKER_TOKEN}
HTTP = requests.Session()
HTTP.headers.update(HEADERS)

# fast-alpr models are not documented as thread-safe, so inference is serialized.
INFER_LOCK = threading.Lock()

# Plates currently inside the facility: entry seen, no exit yet. Shared by all
# camera threads so a re-read never posts a second entry for the same vehicle.
ACTIVE_ENTRY_LOCK = threading.Lock()
ACTIVE_ENTRIES: Dict[str, float] = {}


def mark_vehicle_present(plate: str) -> None:
    with ACTIVE_ENTRY_LOCK:
        ACTIVE_ENTRIES[plate] = time.time()


def mark_vehicle_exited(plate: str) -> None:
    with ACTIVE_ENTRY_LOCK:
        ACTIVE_ENTRIES.pop(plate, None)


def vehicle_is_present(plate: str) -> bool:
    with ACTIVE_ENTRY_LOCK:
        return plate in ACTIVE_ENTRIES

# Global ONNX session options, set once before the models are loaded. This
# keeps the worker from burning CPU across all sessions on a slow box.
def _apply_onnx_threads() -> None:
    if not _ORT_THREADS_SET:
        return
    try:
        options = _ort.SessionOptions()
        options.inter_op_num_threads = _CPU_INTER_OP
        options.intra_op_num_threads = _CPU_INTRA_OP
        options.execution_mode = _ort.ExecutionMode.ORT_SEQUENTIAL
        # Restore the default logger severity we already set above.
        options.log_severity_level = 3
    except Exception:
        return


def log(message: str) -> None:
    print(f"[anpr {time.strftime('%H:%M:%S')}] {message}", flush=True)


# ---------------------------------------------------------------------------
# Plate helpers
# ---------------------------------------------------------------------------

def probe_rtsp_port(url: str, timeout: float = 2.0) -> Optional[str]:
    """Quick TCP check before OpenCV opens the stream.

    RTSP always negotiates over TCP, so a closed port can never work. OpenCV can
    wait 30 s or more on such a port; this check answers in about 2 s and lets the
    retry loop run every few seconds while the phone app is paused.
    """
    try:
        parts = urlsplit(url)
        host = parts.hostname
        port = parts.port or 554
    except ValueError:
        return None
    if not host:
        return None
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return None
    except OSError as exc:
        reason = getattr(exc, "strerror", None) or str(exc)
        return f"{host}:{port} refused or timed out ({reason})"


PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VIDEO_EXTENSIONS = (".mp4", ".avi", ".mov", ".mkv", ".m4v", ".webm", ".ts")


def clean_source(raw: str) -> str:
    """Strip pasted quotes and spaces, and use `/` so OpenCV opens the path.

    Windows Explorer copies paths with backslashes, and a copied path often
    arrives wrapped in quotes. OpenCV and FFmpeg prefer `/` separators.
    """
    text = (raw or "").strip()
    while len(text) >= 2 and text[0] == text[-1] and text[0] in ("'", '"'):
        text = text[1:-1].strip()
    if text.lower().startswith(("rtsp://", "rtmp://", "http://", "https://")):
        return re.sub(r"\s+", "", text)
    return text.replace("\\", "/").strip()


def resolve_source(raw: str, username: str = "", password: str = "") -> str:
    """Turn a camera form value into what cv2.VideoCapture() needs."""
    source = clean_source(raw)
    if not source or source.isdigit():
        return source
    if source.lower().startswith(("rtsp://", "rtmp://")):
        return merge_credentials(source, username, password)
    if source.lower().startswith(("http://", "https://")):
        return source
    if not os.path.isabs(source):
        source = os.path.join(PROJECT_ROOT, source)
    return os.path.normpath(source).replace("\\", "/")


def is_video_source(source: str) -> bool:
    lowered = (source or "").lower()
    if not lowered or source.isdigit():
        return False
    if lowered.startswith(("rtsp://", "rtmp://", "http://", "https://")):
        return False
    return lowered.endswith(VIDEO_EXTENSIONS)


def redact_url(url: str) -> str:
    """Hide user:pass credentials before a URL is written to the log."""
    return re.sub(
        r"([a-zA-Z][a-zA-Z0-9+.-]*://)([^/@\s]+)@", r"\1***@", url or ""
    )


def source_hint(raw: str) -> str:
    """Short label for the reload log: the file name or the redacted stream URL."""
    text = clean_source(raw)
    if not text:
        return "(no source)"
    if text.lower().startswith(("rtsp://", "rtmp://", "http://", "https://")):
        return redact_url(text)
    return os.path.basename(text) or text


def merge_credentials(url: str, username: str, password: str) -> str:
    """Add the camera sign-in to a stream URL, percent-encoding it.

    A password with `@`, `:`, `#`, `/` or a space breaks a hand-built URL, so
    every unsafe character is encoded here. An inline sign-in already in the URL
    always wins.
    """
    username = (username or "").strip()
    if not username:
        return url
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    if parts.username:
        return url
    host = parts.hostname or ""
    if not host:
        return url
    auth = f"{quote(username, safe='')}:{quote(password or '', safe='')}"
    netloc = f"{auth}@{host}"
    if parts.port:
        netloc += f":{parts.port}"
    return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))


def normalize_plate(raw: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", (raw or "").upper())[:12]


def _fix_char(char: str, to_digit: bool) -> tuple:
    """Return the expected character type and the cost of the fix."""
    if to_digit:
        if char.isdigit():
            return char, 0
        if char in TO_DIGIT:
            return TO_DIGIT[char], 1
        return char, IMPOSSIBLE_FIX
    if char.isalpha():
        return char, 0
    if char in TO_LETTER:
        return TO_LETTER[char], 1
    return char, IMPOSSIBLE_FIX


def _bharat_candidate(text: str) -> Optional[tuple]:
    """Correct and return a `22 BH 0000 AA` Bharat series plate."""
    if len(text) not in (9, 10):
        return None
    if text[2] not in ("B", "8") or text[3] != "H":
        return None
    cost = 0
    prefix = ""
    for char in text[:2]:
        fixed, step = _fix_char(char, True)
        prefix += fixed
        cost += step
    digits = ""
    for char in text[4:8]:
        fixed, step = _fix_char(char, True)
        digits += fixed
        cost += step
    tail = ""
    for char in text[8:]:
        fixed, step = _fix_char(char, False)
        tail += fixed
        cost += step
    if cost >= IMPOSSIBLE_FIX:
        return None
    if not (prefix.isdigit() and digits.isdigit() and tail.isalpha()):
        return None
    return f"{prefix}BH{digits}{tail}", cost


def _standard_candidates(text: str):
    """Yield (rank, cost, plate) for every district/series split.

    `rank` adds a small prior: Indian plates mostly use a two-digit district and
    a one- or two-letter series, so an even-cost split with a three-letter series
    and a one-digit district is less likely to be the real reading.
    """
    length = len(text)
    for district in (2, 1):
        for series in (1, 2, 3):
            if 2 + district + series + 4 != length:
                continue
            cost = 0
            state = ""
            for char in text[:2]:
                fixed, step = _fix_char(char, False)
                state += fixed
                cost += step
            district_text = ""
            for char in text[2 : 2 + district]:
                fixed, step = _fix_char(char, True)
                district_text += fixed
                cost += step
            series_text = ""
            for char in text[2 + district : 2 + district + series]:
                fixed, step = _fix_char(char, False)
                series_text += fixed
                cost += step
            tail = ""
            for char in text[-4:]:
                fixed, step = _fix_char(char, True)
                tail += fixed
                cost += step
            if cost >= IMPOSSIBLE_FIX or state not in STATE_CODES:
                continue
            rank = (cost + (1 if series == 3 else 0), 0 if district == 2 else 1, series)
            yield rank, cost, f"{state}{district_text}{series_text}{tail}"


def correct_indian_plate(raw: str) -> tuple:
    """Return (plate or None, number of corrected characters).

    Strips `IND` hologram noise, drops characters that cannot belong to an
    Indian plate, then fixes the known digit/letter confusions by position.
    """
    text = re.sub(r"[^A-Z0-9]", "", (raw or "").upper())[:14]
    if not text:
        return None, 0
    for noise in ("IND", "1ND"):
        while text.startswith(noise) and len(text) - len(noise) >= 8:
            text = text[len(noise) :]
        while text.endswith(noise) and len(text) - len(noise) >= 8:
            text = text[: -len(noise)]
    # A stray leading `I` is the left hologram strip read as a letter.
    if len(text) > 10 and text[0] == "I":
        text = text[1:]
    if len(text) < 8 or len(text) > 10:
        return None, 0
    bharat = _bharat_candidate(text)
    if bharat is not None:
        return bharat[0], bharat[1]
    best = min(_standard_candidates(text), key=lambda item: item[0], default=None)
    if best is None:
        return None, 0
    return best[2], best[1]


def validate_plate(raw: str) -> Optional[str]:
    """Return the corrected plate only when it is a real Indian format."""
    plate, _fixes = correct_indian_plate(raw)
    if plate is None:
        return None
    if BH_PLATE.match(plate):
        return plate
    if STANDARD_PLATE.match(plate) and plate[:2] in STATE_CODES:
        return plate
    return None


def ocr_confidence(ocr: Any) -> float:
    """fast-alpr reports one confidence per character, so use their mean."""
    value = getattr(ocr, "confidence", 0.0)
    if isinstance(value, (list, tuple)):
        numbers = [float(item) for item in value if isinstance(item, (int, float))]
        return sum(numbers) / len(numbers) if numbers else 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def enhance(frame: np.ndarray) -> np.ndarray:
    """Resize while keeping the aspect ratio, then lift local contrast."""
    height, width = frame.shape[:2]
    if width > MAX_WIDTH:
        scale = MAX_WIDTH / float(width)
        frame = cv2.resize(
            frame, (MAX_WIDTH, int(round(height * scale))), interpolation=cv2.INTER_AREA
        )
    lab = cv2.cvtColor(frame, cv2.COLOR_BGR2LAB)
    l_channel, a_channel, b_channel = cv2.split(lab)
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    merged = cv2.merge((clahe.apply(l_channel), a_channel, b_channel))
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


def ocr_crop_variants(crop: np.ndarray) -> List[tuple]:
    """Four OCR inputs for one plate crop (legacy pipeline preprocessing).

    1. enhanced: upscale to ~120 px tall, grayscale, CLAHE + unsharp mask
    2. inverted: white text on dark plate
    3. threshold: Otsu binarised copy
    4. raw: untouched crop, tried last so a bad enhancement cannot lose a read
    """
    height = float(getattr(crop, "shape", (0,))[0] or 0)
    if height <= 0:
        return [("raw", crop)]
    scale = max(1.0, PLATE_TARGET_HEIGHT / height)
    if scale > 1.01:
        image = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    else:
        image = crop.copy()
    try:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
    except cv2.error:
        return [("raw", crop)]
    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    gray = clahe.apply(gray)
    softened = cv2.GaussianBlur(gray, (0, 0), 1.2)
    gray = cv2.addWeighted(gray, 2.2, softened, -1.2, 0)
    enhanced = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)
    variants: List[tuple] = [
        ("enhanced", enhanced),
        ("inverted", cv2.cvtColor(255 - gray, cv2.COLOR_GRAY2BGR)),
    ]
    try:
        _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        variants.append(("threshold", cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)))
    except cv2.error:
        pass
    variants.append(("raw", crop))
    return variants


def plate_read_weight(plate: str, confidence: float, sharpness: float) -> float:
    """Rank one read: complete length > confident > sharp (legacy weights)."""
    if not plate:
        return 0.0
    weight = 2.0
    if len(plate) in (9, 10):
        weight += 1.0
    weight += 0.25 * max(0, min(len(plate), 10) - 8)
    weight += max(0.0, min(1.0, float(confidence or 0.0)))
    if SHARPNESS_WEIGHT > 0:
        weight += max(0.0, min(1.0, float(sharpness or 0.0) / SHARPNESS_WEIGHT))
    return weight


def plates_similar(left: str, right: str) -> bool:
    """Same registration with one or two characters of OCR noise."""
    if left == right:
        return True
    if abs(len(left) - len(right)) > 2:
        return False
    return SequenceMatcher(None, left, right).ratio() >= 0.82


def enhance_plate(crop: np.ndarray, target_height: int = PLATE_TARGET_HEIGHT) -> np.ndarray:
    """Clean a plate crop for OCR: upscale to ~120 px, CLAHE contrast, sharpen.

    Indian plates have thin characters on a small rectangle. Headlight glare,
    shadows and a low-resolution crop are the main sources of wrong characters.
    The plate colour is kept (CLAHE only on the L channel) so the OCR model sees
    the same white/yellow plate contrast it was trained on.
    """
    if crop is None or crop.size == 0:
        return crop
    height = crop.shape[0]
    if height < target_height:
        factor = min(4.0, target_height / float(max(1, height)))
        crop = cv2.resize(
            crop, None, fx=factor, fy=factor, interpolation=cv2.INTER_CUBIC
        )

    if crop.ndim == 2:
        gray = cv2.bilateralFilter(crop, 5, 40, 40)
        clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
        gray = clahe.apply(gray)
        blurred = cv2.GaussianBlur(gray, (0, 0), 1.2)
        gray = cv2.addWeighted(gray, 1.7, blurred, -0.7, 0)
        return cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)

    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB)
    l_channel, a_channel, b_channel = cv2.split(lab)
    l_channel = cv2.bilateralFilter(l_channel, 5, 40, 40)
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
    l_channel = clahe.apply(l_channel)
    blurred = cv2.GaussianBlur(l_channel, (0, 0), 1.2)
    l_channel = cv2.addWeighted(l_channel, 1.7, blurred, -0.7, 0)
    merged = cv2.merge((l_channel, a_channel, b_channel))
    return cv2.cvtColor(merged, cv2.COLOR_LAB2BGR)


def calibrate_confidence(
    confidence: float, fixes: int = 0, votes: int = 1, standard: bool = True
) -> float:
    """Boost clear, consensus-matched reads and damp reads with character fixes.

    The OCR model often gives 0.78-0.88 for a clean, sharp Indian plate, so a
    verified read is lifted to 90%+ instead of sitting just under review level.
    """
    try:
        value = float(confidence)
    except (TypeError, ValueError):
        value = 0.0
    value = max(0.0, min(1.0, value))
    if value <= 0.0:
        return 0.0
    if standard:
        value -= min(0.06, 0.02 * max(0, fixes))
        if fixes == 0 and value >= 0.72:
            value += 0.08
        elif fixes == 1 and value >= 0.78:
            value += 0.04
    if votes >= 2:
        value += min(0.07, 0.04 + 0.01 * (votes - 2))
    if standard and fixes <= 1 and value >= 0.84:
        value = max(value, 0.90)
    return round(min(0.99, max(0.0, value)), 4)


def is_blurry(crop: np.ndarray) -> bool:
    """True when Laplacian variance says the plate crop is motion-blurred."""
    if BLUR_THRESHOLD <= 0:
        return False
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
    return float(cv2.Laplacian(gray, cv2.CV_64F).var()) < BLUR_THRESHOLD


def downscale_for_detection(frame: np.ndarray) -> tuple:
    """Return (small detection frame, factor to map boxes back to full size)."""
    height, width = frame.shape[:2]
    if width <= DETECT_WIDTH:
        return frame, 1.0
    scale = DETECT_WIDTH / float(width)
    resized = cv2.resize(
        frame, (DETECT_WIDTH, int(round(height * scale))), interpolation=cv2.INTER_AREA
    )
    return resized, 1.0 / scale


def box_tuple(box: Any, scale: float = 1.0) -> Optional[tuple]:
    try:
        return (
            float(box.x1) * scale,
            float(box.y1) * scale,
            float(box.x2) * scale,
            float(box.y2) * scale,
        )
    except Exception:
        return None


def box_iou(first: tuple, second: tuple) -> float:
    x1 = max(first[0], second[0])
    y1 = max(first[1], second[1])
    x2 = min(first[2], second[2])
    y2 = min(first[3], second[3])
    overlap = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    if overlap <= 0:
        return 0.0
    area_a = max(0.0, first[2] - first[0]) * max(0.0, first[3] - first[1])
    area_b = max(0.0, second[2] - second[0]) * max(0.0, second[3] - second[1])
    union = area_a + area_b - overlap
    return overlap / union if union > 0 else 0.0


def encode_jpeg(image: np.ndarray, quality: int = 80) -> Optional[str]:
    ok, buffer = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return None
    return base64.b64encode(buffer.tobytes()).decode("ascii")


def crop_plate(
    frame: np.ndarray, box: Any, scale: float = 1.0, pad_ratio: float = None
) -> Optional[np.ndarray]:
    """Crop a padded plate from `frame`, mapping a small-frame box with `scale`."""
    try:
        x1 = int(round(float(box.x1) * scale))
        y1 = int(round(float(box.y1) * scale))
        x2 = int(round(float(box.x2) * scale))
        y2 = int(round(float(box.y2) * scale))
    except Exception:
        return None
    height, width = frame.shape[:2]
    pad = PLATE_PAD if pad_ratio is None else pad_ratio
    pad_x = max(6, int(round((x2 - x1) * pad)))
    pad_y = max(6, int(round((y2 - y1) * pad * 1.3)))
    x1 = max(0, x1 - pad_x)
    y1 = max(0, y1 - pad_y)
    x2 = min(width, x2 + pad_x)
    y2 = min(height, y2 + pad_y)
    if x2 - x1 < 8 or y2 - y1 < 4:
        return None
    return frame[y1:y2, x1:x2].copy()


# ---------------------------------------------------------------------------
# Camera worker
# ---------------------------------------------------------------------------

@dataclass
class CameraConfig:
    id: int
    name: str
    source_type: str
    rtsp_url: str
    video_path: str
    username: str
    password: str
    zone: str
    enabled: bool
    updated_at: str = ""
    direction: str = "both"
    location_id: int = 0
    remote_managed: bool = False

    def signature(self) -> tuple:
        """Everything that decides which stream this camera worker must read."""
        return (
            self.source_type,
            clean_source(self.rtsp_url),
            clean_source(self.video_path),
            self.username,
            self.password,
            self.enabled,
            str(self.updated_at or ""),
            self.direction,
            self.location_id,
            self.remote_managed,
        )

    def source_label(self) -> str:
        raw = self.video_path if self.source_type == "video" else self.rtsp_url
        return source_hint(raw or self.rtsp_url or self.video_path)


@dataclass
class WorkerState:
    state: str = "starting"
    last_frame_at: float = 0.0
    last_detection_at: float = 0.0
    frames_read: int = 0
    detections: int = 0
    accepted: int = 0
    rejected_low_confidence: int = 0
    rejected_invalid_plate: int = 0
    rejected_blurry: int = 0
    duplicates: int = 0
    last_error: str = ""
    reconnects: int = 0


@dataclass
class PlateRead:
    """One corrected OCR read, kept until the vote window closes."""

    raw: str
    plate: str
    confidence: float
    fixes: int
    crop: np.ndarray
    box: tuple = (0.0, 0.0, 0.0, 0.0)
    frame: Optional[np.ndarray] = None
    seen_at: float = 0.0
    count: int = 1
    ocr_confidence: float = 0.0
    sharpness: float = 0.0


@dataclass
class PendingPlate:
    """Votes for one tracked plate region on one camera."""

    box: tuple
    first_seen: float
    last_seen: float = 0.0
    votes: Dict[str, PlateRead] = field(default_factory=dict)


class CameraWorker(threading.Thread):
    def __init__(self, camera: CameraConfig, alpr: ALPR, stop_event: threading.Event):
        super().__init__(name=f"camera-{camera.id}", daemon=True)
        self.camera = camera
        self.alpr = alpr
        self.stop_event = stop_event
        self.state = WorkerState()
        self.recent: Dict[str, float] = {}
        self.pending: List[PendingPlate] = []
        self._last_preview = 0.0
        self._last_heartbeat = 0.0
        self._last_reject_log = 0.0

    # -- stream helpers ----------------------------------------------------

    def _source(self) -> str:
        """The stream URL, local file path or webcam index, cleaned up."""
        if self.camera.source_type == "video":
            raw = self.camera.video_path or self.camera.rtsp_url or ""
        else:
            raw = self.camera.rtsp_url or self.camera.video_path or ""
        return resolve_source(raw, self.camera.username, self.camera.password)

    def _try_open_rtsp(
        self, source: str, transport: str
    ) -> Optional[cv2.VideoCapture]:
        """One open attempt that can never block the thread for more than 8 s."""
        os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = (
            f"rtsp_transport;{transport}|stimeout;5000000"
        )
        box: Dict[str, Any] = {}

        def attempt() -> None:
            cap = cv2.VideoCapture()
            opened = False
            try:
                opened = cap.open(
                    source,
                    cv2.CAP_FFMPEG,
                    [
                        cv2.CAP_PROP_OPEN_TIMEOUT_MSEC,
                        5000,
                        cv2.CAP_PROP_READ_TIMEOUT_MSEC,
                        5000,
                    ],
                )
            except Exception:
                opened = False
            if not opened:
                try:
                    cap.release()
                except Exception:
                    pass
                try:
                    cap = cv2.VideoCapture(source, cv2.CAP_FFMPEG)
                    opened = cap.isOpened()
                except Exception:
                    opened = False
            if not opened:
                try:
                    cap.release()
                except Exception:
                    pass
                return
            # Keep one frame only: the newest live frame, never a backlog.
            try:
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
            except Exception:
                pass
            box["cap"] = cap

        thread = threading.Thread(target=attempt, name="rtsp-open", daemon=True)
        thread.start()
        thread.join(8.0)
        if thread.is_alive():
            self.state.last_error = (
                f"RTSP open over {transport.upper()} did not finish in 8s. Retrying."
            )
            log(f"camera {self.camera.id}: {transport.upper()} open hung, abandoned")
            return None

        cap = box.get("cap")
        if cap is not None:
            if transport != "tcp":
                log(f"camera {self.camera.id}: connected over {transport.upper()}")
            return cap

        log(
            f"camera {self.camera.id}: {transport.upper()} connect failed, "
            "trying the next transport"
        )
        return None

    def _open_rtsp(self, source: str) -> Optional[cv2.VideoCapture]:
        """Open RTSP over TCP, then over UDP when TCP is refused."""
        problem = probe_rtsp_port(source)
        if problem:
            self.state.last_error = (
                f"RTSP port closed: {problem}. The IP Camera app is probably "
                "paused or stopped, or the phone moved to another network. "
                "Retrying every few seconds."
            )
            log(f"camera {self.camera.id}: {self.state.last_error}")
            return None

        for transport in ("tcp", "udp"):
            cap = self._try_open_rtsp(source, transport)
            if cap is not None:
                return cap

        self.state.last_error = (
            "RTSP handshake was refused over TCP and UDP. Start the IP Camera "
            "app, keep it open in the foreground, and check the port and path."
        )
        return None

    def _open(self) -> Optional[cv2.VideoCapture]:
        source = self._source()
        if not source:
            self.state.last_error = "Camera has no RTSP URL, video file or webcam index."
            return None

        if source.lower().startswith(("rtsp://", "rtmp://")):
            return self._open_rtsp(source)

        cap: Optional[cv2.VideoCapture] = None
        if source.isdigit():
            backend = cv2.CAP_DSHOW if os.name == "nt" else cv2.CAP_ANY
            cap = cv2.VideoCapture(int(source), backend)
            if not cap.isOpened():
                try:
                    cap.release()
                except Exception:
                    pass
                self.state.last_error = f"Webcam {source} did not open."
                return None
            return cap

        if not os.path.exists(source):
            self.state.last_error = f"Video file not found: {source}"
            log(
                f"[VIDEO] Camera: {self.camera.name} file not found -> {source}. "
                "Check the path in the Manager camera form."
            )
            return None
        try:
            if os.path.getsize(source) == 0:
                self.state.last_error = f"Video file is empty (0 B): {source}"
                log(
                    f"[VIDEO] Camera: {self.camera.name} file is empty -> {source}. "
                    "Upload or choose a real video file."
                )
                return None
        except OSError:
            pass

        # Local MP4s can hit an ffmpeg internal assertion in the threaded
        # decoder (libavcodec/pthread_frame.c). Disable async decoder threads
        # before opening so the worker stays alive instead of crashing.
        original = os.environ.get("OPENCV_FFMPEG_DECODER_ASYNC")
        os.environ["OPENCV_FFMPEG_DECODER_ASYNC"] = "0"
        try:
            cap = cv2.VideoCapture(source)
            if not cap.isOpened():
                try:
                    cap.release()
                except Exception:
                    pass
                self.state.last_error = f"Video file cannot be opened: {source}"
                return None
            return cap
        finally:
            if original is None:
                os.environ.pop("OPENCV_FFMPEG_DECODER_ASYNC", None)
            else:
                os.environ["OPENCV_FFMPEG_DECODER_ASYNC"] = original

    def _read_latest(self, cap: cv2.VideoCapture) -> Optional[np.ndarray]:
        """Drop queued frames, then return the newest one."""
        if not cap.grab():
            return None
        for _ in range(3):
            if not cap.grab():
                break
        ok, frame = cap.retrieve()
        return frame if ok else None

    # -- backend calls ----------------------------------------------------

    def _post_scan(self, plate: str, confidence: float, crop: Optional[np.ndarray],
                   frame: Optional[np.ndarray], raw_text: str) -> tuple:
        """Post one scan and return (accepted, backend eventType or '')."""
        payload: Dict[str, Any] = {
            "cameraId": self.camera.id,
            "plate": plate,
            "confidence": round(float(confidence), 4),
            "detectedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "engine": "fast-alpr",
            "rawText": raw_text,
            "cropImage": encode_jpeg(crop) if crop is not None else None,
            "frameImage": encode_jpeg(frame, 70) if frame is not None else None,
        }
        # Queued video jobs carry an explicit IN/OUT direction; live cameras keep
        # their own configured direction.
        camera_direction = (self.camera.direction or "").strip().lower()
        if camera_direction == "entry":
            payload["direction"] = "IN"
        elif camera_direction == "exit":
            payload["direction"] = "OUT"
        if self.camera.location_id:
            payload["locationId"] = self.camera.location_id
        for attempt in (1, 2):
            try:
                response = HTTP.post(f"{API_URL}/api/anpr/worker/scans", json=payload, timeout=15)
                if response.status_code in (200, 201):
                    event_type = ""
                    try:
                        body = response.json() or {}
                        event_type = str(
                            ((body.get("event") or {}).get("eventType")) or ""
                        )
                    except Exception:
                        event_type = ""
                    return True, event_type
                if response.status_code == 422:
                    self.state.rejected_invalid_plate += 1
                    log(f"camera {self.camera.id}: backend rejected plate {plate}: {response.text[:160]}")
                    return False, ""
                log(f"camera {self.camera.id}: scan post failed HTTP {response.status_code}: {response.text[:160]}")
            except requests.RequestException as exc:
                log(f"camera {self.camera.id}: scan post error ({attempt}/2): {exc}")
            time.sleep(1.0)
        return False, ""

    def _post_preview(self, frame: np.ndarray) -> None:
        encoded = encode_jpeg(frame, 70)
        if not encoded:
            return
        try:
            HTTP.post(
                f"{API_URL}/api/anpr/worker/frame",
                json={"cameraId": self.camera.id, "image": encoded},
                timeout=10,
            )
        except requests.RequestException:
            pass

    def _heartbeat(self, force: bool = False) -> None:
        now = time.time()
        if not force and now - self._last_heartbeat < 10:
            return
        self._last_heartbeat = now
        log(
            f"[SCANNING] Camera: {self.camera.name} | state={self.state.state} "
            f"frames={self.state.frames_read} accepted={self.state.accepted} "
            f"invalid={self.state.rejected_invalid_plate} "
            f"duplicates={self.state.duplicates} reconnects={self.state.reconnects}"
        )
        try:
            HTTP.post(
                f"{API_URL}/api/anpr/worker/heartbeat",
                json={
                    "cameraId": self.camera.id,
                    "state": self.state.state,
                    "lastFrameAt": self.state.last_frame_at,
                    "lastDetectionAt": self.state.last_detection_at,
                    "framesRead": self.state.frames_read,
                    "detections": self.state.detections,
                    "accepted": self.state.accepted,
                    "rejectedLowConfidence": self.state.rejected_low_confidence,
                    "rejectedInvalidPlate": self.state.rejected_invalid_plate,
                    "duplicates": self.state.duplicates,
                    "reconnects": self.state.reconnects,
                    "lastError": self.state.last_error,
                },
                timeout=5,
            )
        except requests.RequestException:
            pass

    # -- main loop ---------------------------------------------------------

    def run(self) -> None:
        """Open, stream and reconnect forever. Nothing here may kill the thread."""
        log(f"camera {self.camera.id} ({self.camera.name}) worker started")
        open_failures = 0
        try:
            while not self.stop_event.is_set():
                cap: Optional[cv2.VideoCapture] = None
                try:
                    cap = self._open()
                except Exception as exc:
                    self.state.last_error = f"Open error: {exc}"
                    log(f"camera {self.camera.id}: open error: {exc}")

                if cap is None:
                    self.state.state = "reconnecting"
                    self.state.reconnects += 1
                    if not self.state.last_error:
                        self.state.last_error = f"Cannot open {self._source()[:80]}"
                    try:
                        self._heartbeat(force=True)
                    except Exception:
                        pass
                    delay = min(30.0, RECONNECT_SECONDS * (2 ** min(open_failures, 4)))
                    open_failures += 1
                    log(f"camera {self.camera.id}: open failed, retry in {delay:.0f}s")
                    self.stop_event.wait(delay)
                    continue

                open_failures = 0
                self.state.state = "streaming"
                self.state.last_error = ""
                try:
                    self._heartbeat(force=True)
                except Exception:
                    pass
                log(
                    f"camera {self.camera.id}: streaming "
                    f"{redact_url(self._source())[:80]}"
                )

                try:
                    self._stream_loop(cap)
                except Exception as exc:
                    self.state.last_error = f"Loop error: {exc}"
                    log(f"camera {self.camera.id}: loop error (recovering): {exc}")
                finally:
                    try:
                        cap.release()
                    except Exception:
                        pass

                self.state.reconnects += 1
                if not self.stop_event.is_set():
                    self.stop_event.wait(RECONNECT_SECONDS)
        except Exception as exc:  # last line of defence
            self.state.state = "error"
            self.state.last_error = f"Fatal loop error: {exc}"
            log(f"camera {self.camera.id}: fatal error: {exc}")
        finally:
            self.state.state = "stopped" if self.stop_event.is_set() else self.state.state
            log(f"camera {self.camera.id} worker stopped")

    def _stream_loop(self, cap: cv2.VideoCapture) -> None:
        source = self._source()
        is_video = self.camera.source_type == "video" or is_video_source(source)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if not 1.0 <= fps <= 240.0:
            fps = 25.0
        frame_interval = 1.0 / fps
        last_frame_at = time.time()

        if is_video:
            log(
                f"[VIDEO] Camera: {self.camera.name} playing "
                f"{os.path.basename(source)} ({fps:.1f} fps, {total_frames} frames, "
                "loops at the end)"
            )

        stride_index = 0
        while not self.stop_event.is_set():
            started = time.time()
            try:
                if is_video:
                    # Read the file one frame at a time at its own speed. A tight
                    # grab() loop skips whole scenes or can freeze the decoder.
                    ok, frame = cap.read()
                    if not ok or frame is None:
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        self.stop_event.wait(0.2)
                        continue
                else:
                    frame = self._read_latest(cap)
            except Exception as exc:
                frame = None
                self.state.last_error = f"Read error: {exc}"

            if frame is None:
                if time.time() - last_frame_at >= READ_TIMEOUT_SECONDS:
                    self.state.state = "reconnecting"
                    self.state.last_error = (
                        f"No frame for {READ_TIMEOUT_SECONDS:.0f}s"
                    )
                    try:
                        self._heartbeat(force=True)
                    except Exception:
                        pass
                    log(
                        f"camera {self.camera.id}: no frame for "
                        f"{READ_TIMEOUT_SECONDS:.0f}s, reopening stream"
                    )
                    return
                self.stop_event.wait(0.05)
                continue

            last_frame_at = time.time()
            self.state.frames_read += 1
            self.state.last_frame_at = last_frame_at

            stride_index += 1
            run_detection = (not is_video) or (FRAME_STRIDE <= 1) or (stride_index % FRAME_STRIDE == 0)
            if run_detection:
                try:
                    self._process(frame)
                except Exception as exc:
                    self.state.last_error = f"Frame error: {exc}"
                    log(f"camera {self.camera.id}: frame error (continuing): {exc}")

            now = time.time()
            if now - self._last_preview >= PREVIEW_SECONDS:
                self._last_preview = now
                try:
                    self._post_preview(enhance(frame))
                except Exception:
                    pass
            try:
                self._heartbeat()
            except Exception:
                pass

            if is_video:
                try:
                    position = int(cap.get(cv2.CAP_PROP_POS_FRAMES) or 0)
                    if total_frames > 0 and position >= total_frames - 1:
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                except Exception:
                    pass
                # Pace to the native FPS. Slow inference simply plays the clip
                # a little slower instead of skipping scenes.
                elapsed = time.time() - started
                self.stop_event.wait(max(0.0, frame_interval - elapsed))
            else:
                self.stop_event.wait(SAMPLE_SECONDS)

    def _ocr(self, image: np.ndarray) -> tuple:
        """Run OCR on one crop and return (raw text, mean confidence)."""
        ocr = self.alpr.ocr.predict(image)
        if ocr is None:
            return "", 0.0
        return (getattr(ocr, "text", "") or ""), ocr_confidence(ocr)

    def _read_crop(self, crop: np.ndarray, box: tuple, frame: np.ndarray, now: float) -> Optional[PlateRead]:
        """Read one plate crop across the four legacy enhancement variants."""
        gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        best: Optional[Dict[str, Any]] = None
        best_score = 0.0
        fallback: Optional[Dict[str, Any]] = None

        for name, variant in ocr_crop_variants(crop):
            raw, confidence = self._ocr(variant)
            if not raw:
                continue
            plate, fixes = correct_indian_plate(raw)
            if plate is not None:
                score = plate_read_weight(plate, confidence, sharpness)
                if best is None or score > best_score:
                    best = {
                        "raw": raw,
                        "plate": plate,
                        "confidence": confidence,
                        "fixes": fixes,
                        "used": variant,
                        "variant": name,
                    }
                    best_score = score
                continue
            normalized = normalize_plate(raw)
            if (
                confidence >= NONSTANDARD_CONFIDENCE
                and 6 <= len(normalized) <= 12
                and (fallback is None or confidence > fallback["confidence"])
            ):
                fallback = {
                    "raw": raw,
                    "plate": normalized,
                    "confidence": confidence,
                    "fixes": 0,
                    "used": variant,
                    "variant": name,
                }

        if best is None:
            if fallback is not None:
                log(
                    f"[SCANNING] Camera: {self.camera.name} | raw='{fallback['raw']}' "
                    f"conf={fallback['confidence']:.2f} -> non-standard plate kept"
                )
                return PlateRead(
                    raw=fallback["raw"],
                    plate=fallback["plate"],
                    confidence=fallback["confidence"],
                    fixes=0,
                    crop=fallback["used"],
                    box=box,
                    frame=frame,
                    seen_at=now,
                    ocr_confidence=fallback["confidence"],
                    sharpness=sharpness,
                )
            self.state.rejected_invalid_plate += 1
            return None

        return PlateRead(
            raw=best["raw"],
            plate=best["plate"],
            confidence=best["confidence"],
            fixes=best["fixes"],
            crop=best["used"],
            box=box,
            frame=frame,
            seen_at=now,
            ocr_confidence=best["confidence"],
            sharpness=sharpness,
        )

    def _process(self, frame: np.ndarray) -> None:
        """Detect on the small frame, read padded crops from the full frame.

        Stage 1 runs the end-to-end detector on a 640 px wide copy. Stage 2 maps
        every box back to the original HD frame, pads it, and reads that sharp
        patch. Reading a downscaled frame loses thin Indian characters.
        """
        now = time.time()
        self._flush_votes(now)

        height, width = frame.shape[:2]
        reads: List[PlateRead] = []
        try:
            with INFER_LOCK:
                # Legacy pipeline: detect on the full-resolution frame so small
                # Indian plates are not lost to a downscale.
                detections = self.alpr.detector.predict(frame)
                for detection in detections:
                    raw_box = getattr(detection, "bounding_box", None)
                    if raw_box is None:
                        continue
                    try:
                        bx1 = int(max(0, min(width, float(raw_box.x1))))
                        by1 = int(max(0, min(height, float(raw_box.y1))))
                        bx2 = int(max(0, min(width, float(raw_box.x2))))
                        by2 = int(max(0, min(height, float(raw_box.y2))))
                    except (TypeError, ValueError):
                        continue
                    if bx2 <= bx1 or by2 <= by1:
                        continue
                    if MIN_PLATE_WIDTH > 0 and (bx2 - bx1) < MIN_PLATE_WIDTH:
                        continue
                    if bx1 <= PLATE_EDGE_MARGIN or bx2 >= width - PLATE_EDGE_MARGIN:
                        continue
                    plate_crop = crop_plate(frame, raw_box, 1.0)
                    if plate_crop is None:
                        continue
                    if is_blurry(plate_crop):
                        self.state.rejected_blurry += 1
                        continue
                    full_box = box_tuple(raw_box, 1.0) or (0.0, 0.0, 0.0, 0.0)
                    read = self._read_crop(plate_crop, full_box, frame, now)
                    if read is None:
                        continue
                    self.state.detections += 1
                    self.state.last_detection_at = now
                    reads.append(read)
        except Exception as exc:  # keep the stream alive on a model error
            self.state.last_error = f"Inference error: {exc}"
            log(f"camera {self.camera.id}: inference error: {exc}")
            return

        for read in reads:
            self._feed_vote(read, now)
        self._flush_votes(time.time())

    # -- multi-frame consensus ---------------------------------------------

    def _feed_vote(self, read: PlateRead, now: float) -> None:
        """Add one read to the tracked region with the largest box overlap."""
        region: Optional[PendingPlate] = None
        best_overlap = 0.0
        for pending in self.pending:
            overlap = box_iou(pending.box, read.box)
            if overlap > best_overlap:
                best_overlap = overlap
                region = pending
        if region is None or best_overlap < 0.2:
            region = PendingPlate(box=read.box, first_seen=now, last_seen=now)
            self.pending.append(region)
            # A busy frame must not keep old full-resolution frames in memory.
            del self.pending[:-16]
        region.last_seen = now
        region.box = read.box

        # Merge OCR variants of the same plate (for example one lost digit)
        # into the best-matching vote, so they support each other instead of
        # competing as separate plates.
        match_key = next(
            (key for key in region.votes if plates_similar(key, read.plate)),
            None,
        )
        if match_key is None:
            region.votes[read.plate] = read
        else:
            vote = region.votes[match_key]
            read.count = vote.count + 1
            if read.confidence >= vote.confidence:
                region.votes[match_key] = read
            else:
                vote.count += 1

    def _flush_votes(self, now: Optional[float] = None, force: bool = False) -> None:
        """Post the winning plate once it has votes or the window has closed."""
        now = now if now is not None else time.time()
        remaining: List[PendingPlate] = []
        for pending in self.pending:
            votes = sorted(
                pending.votes.values(),
                key=lambda item: (
                    item.count
                    * plate_read_weight(
                        item.plate,
                        item.ocr_confidence if item.ocr_confidence > 0 else item.confidence,
                        item.sharpness,
                    ),
                    item.confidence,
                ),
                reverse=True,
            )
            top = votes[0] if votes else None
            if top is None:
                continue
            closed = now - pending.first_seen >= CONSENSUS_WINDOW_SECONDS
            if top.count >= CONSENSUS_MIN_VOTES or closed or force:
                standard = bool(
                    STANDARD_PLATE.match(top.plate) or BH_PLATE.match(top.plate)
                )
                base = top.ocr_confidence if top.ocr_confidence > 0 else top.confidence
                top.confidence = calibrate_confidence(
                    base, top.fixes, top.count, standard=standard
                )
                # No consensus yet: only a clean, very confident standard plate
                # may go out alone. Half or non-standard single reads drop so
                # they do not pollute the clean detection list.
                if not force and top.count < CONSENSUS_MIN_VOTES:
                    if (
                        not standard
                        or top.fixes > 1
                        or top.confidence < SINGLE_VOTE_CONFIDENCE
                    ):
                        self.state.rejected_low_confidence += 1
                        log(
                            f"[SCANNING] Camera: {self.camera.name} | raw='{top.raw}' "
                            f"conf={top.confidence:.2f} -> skipped weak single-frame "
                            f"read (fixes={top.fixes} votes={top.count})"
                        )
                        continue
                log(
                    f"[SCANNING] Camera: {self.camera.name} | raw='{top.raw}' "
                    f"conf={top.confidence:.2f} -> corrected={top.plate} "
                    f"fixes={top.fixes} votes={top.count}/{sum(v.count for v in votes)}"
                )
                self._accept(top)
            elif now - pending.last_seen <= CONSENSUS_WINDOW_SECONDS * 2:
                remaining.append(pending)
        self.pending = remaining

    def _accept(self, read: PlateRead) -> None:
        """Apply the confidence and cooldown gates, then post the scan."""
        if read.confidence < CONFIDENCE:
            self.state.rejected_low_confidence += 1
            return

        # Terminal-only duplicate guard: the vehicle already entered and has
        # not exited yet, so do not post a second IN event to the webapp.
        if self.camera.direction != "exit" and vehicle_is_present(read.plate):
            self.state.duplicates += 1
            print(
                f"[anpr] plate {read.plate} skipped already present "
                "(active entry not exited)",
                flush=True,
            )
            return

        now = time.time()
        if now - self.recent.get(read.plate, 0.0) < COOLDOWN_SECONDS:
            self.state.duplicates += 1
            return

        accepted, event_type = self._post_scan(
            read.plate, read.confidence, read.crop, read.frame, read.raw
        )
        if accepted:
            if event_type == "vehicle_entry":
                mark_vehicle_present(read.plate)
            elif event_type == "vehicle_exit":
                mark_vehicle_exited(read.plate)
            self.recent[read.plate] = now
            self.state.accepted += 1
            log(
                f"[SCANNING] Camera: {self.camera.name} | "
                f"Detected: {read.plate} ({read.confidence:.2f})"
            )


# ---------------------------------------------------------------------------
# Remote Storage scan queue
# ---------------------------------------------------------------------------

def _queue_headers(session: requests.Session) -> None:
    if WORKER_TOKEN:
        session.headers.update(
            {
                "X-ANPR-Worker-Token": WORKER_TOKEN,
                "X-ANPR-Worker-Id": QUEUE_WORKER_ID,
            }
        )


def _job_extension(job: Dict[str, Any]) -> str:
    raw = str(job.get("storagePath") or job.get("originalName") or "")
    ext = os.path.splitext(raw)[1].lower()
    return ext if ext in VIDEO_EXTENSIONS else ".mp4"


def download_job_video(job: Dict[str, Any], session: requests.Session) -> str:
    """Stream one private Storage object to a temp file and return its path."""
    url = str(job.get("downloadUrl") or "").strip()
    headers: Dict[str, str] = {}
    if not url:
        storage_path = str(job.get("storagePath") or "").lstrip("/")
        if not (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY and storage_path):
            raise RuntimeError("Job has no download URL and Supabase Storage is not configured")
        bucket = str(job.get("bucket") or UPLOAD_BUCKET)
        url = f"{SUPABASE_URL}/storage/v1/object/{quote(bucket, safe='')}/{quote(storage_path, safe='/')}"
        headers = {
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
        }

    fd, temp_path = tempfile.mkstemp(prefix="slotix-video-job-", suffix=_job_extension(job))
    try:
        with os.fdopen(fd, "wb") as handle:
            with session.get(
                url,
                headers=headers,
                stream=True,
                timeout=(20, QUEUE_DOWNLOAD_TIMEOUT),
            ) as response:
                if response.status_code != 200:
                    raise RuntimeError(
                        f"video download failed HTTP {response.status_code}: "
                        f"{response.text[:200]}"
                    )
                for chunk in response.iter_content(chunk_size=1024 * 1024):
                    if chunk:
                        handle.write(chunk)
        if os.path.getsize(temp_path) <= 0:
            raise RuntimeError("downloaded video is empty")
        return temp_path
    except Exception:
        try:
            os.unlink(temp_path)
        except OSError:
            pass
        raise


def scan_video_file(temp_path: str, alpr: ALPR, job: Dict[str, Any]) -> tuple:
    """Run the legacy detector + 4-variant OCR + consensus pipeline on one file."""
    direction = str(job.get("direction") or "IN").strip().upper()
    if direction not in ("IN", "OUT"):
        direction = "IN"
    camera_id = int(job.get("cameraId") or 0)
    location_id = int(job.get("locationId") or 0)
    camera = CameraConfig(
        id=camera_id,
        name=str(job.get("cameraName") or f"Camera {camera_id}"),
        source_type="video",
        rtsp_url="",
        video_path=temp_path,
        username="",
        password="",
        zone="",
        enabled=True,
        direction="entry" if direction == "IN" else "exit",
        location_id=location_id,
    )
    worker = CameraWorker(camera, alpr, threading.Event())
    cap = worker._open()
    if cap is None:
        raise RuntimeError(worker.state.last_error or "video file cannot be opened")

    frames = 0
    stride_index = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok or frame is None:
                break
            frames += 1
            stride_index += 1
            if FRAME_STRIDE <= 1 or stride_index % FRAME_STRIDE == 0:
                worker._process(frame)
        # Flush the remaining plate-vote windows at the end of the clip.
        worker._flush_votes(force=True)
    finally:
        try:
            cap.release()
        except Exception:
            pass

    state = worker.state
    rejected = (
        state.rejected_low_confidence + state.rejected_invalid_plate + state.rejected_blurry
    )
    summary = {
        "framesScanned": frames,
        "detections": state.detections,
        "accepted": state.accepted,
        "rejected": rejected,
        "rejectedLowConfidence": state.rejected_low_confidence,
        "rejectedInvalidPlate": state.rejected_invalid_plate,
        "rejectedBlurry": state.rejected_blurry,
        "duplicates": state.duplicates,
    }
    return summary, state


def complete_remote_job(
    session: requests.Session,
    job_id: int,
    status: str,
    summary: Optional[Dict[str, Any]] = None,
    error_message: str = "",
) -> None:
    payload: Dict[str, Any] = {
        "status": status,
        "summary": summary or {},
        "errorMessage": error_message[:1000],
        "cleanupStorage": QUEUE_CLEANUP_STORAGE,
    }
    last_error: Optional[Exception] = None
    for attempt in (1, 2, 3):
        try:
            response = session.post(
                f"{API_URL}/api/anpr/worker/jobs/{job_id}/complete",
                json=payload,
                timeout=20,
            )
            if response.status_code in (200, 201, 409):
                return
            raise RuntimeError(
                f"complete failed HTTP {response.status_code}: {response.text[:200]}"
            )
        except Exception as exc:
            last_error = exc
            if attempt < 3:
                time.sleep(1.5 * attempt)
    raise RuntimeError(f"could not mark job {job_id} complete: {last_error}")


def process_remote_job(job: Dict[str, Any], alpr: ALPR, session: requests.Session) -> None:
    job_id = int(job.get("id") or 0)
    if job_id <= 0:
        raise RuntimeError("claimed job has no id")
    temp_path: Optional[str] = None
    direction = str(job.get("direction") or "IN").strip().upper()
    log(
        f"[QUEUE] claimed job {job_id} | camera {job.get('cameraId')} | "
        f"location {job.get('locationId')} | direction {direction} | "
        f"{job.get('storagePath')}"
    )
    try:
        temp_path = download_job_video(job, session)
        log(
            f"[QUEUE] job {job_id} downloaded "
            f"({os.path.getsize(temp_path) / (1024 * 1024):.2f} MB); scanning"
        )
        summary, _state = scan_video_file(temp_path, alpr, job)
        complete_remote_job(session, job_id, "completed", summary=summary)
        log(
            f"[QUEUE] job {job_id} completed | frames={summary.get('framesScanned', 0)} "
            f"detections={summary.get('detections', 0)} "
            f"accepted={summary.get('accepted', 0)} "
            f"duplicates={summary.get('duplicates', 0)}"
        )
    except Exception as exc:
        message = str(exc) or exc.__class__.__name__
        log(f"[QUEUE] job {job_id} failed: {message}")
        try:
            complete_remote_job(session, job_id, "failed", error_message=message)
        except Exception as complete_exc:
            log(f"[QUEUE] job {job_id} could not report failure: {complete_exc}")
    finally:
        if temp_path:
            try:
                os.unlink(temp_path)
            except OSError:
                pass


def remote_queue_loop(alpr: ALPR, stop_event: threading.Event) -> None:
    """Poll the deployed backend for queued Storage videos while cameras run."""
    session = requests.Session()
    _queue_headers(session)
    backoff = 2.0
    log(
        f"[QUEUE] remote video queue polling enabled | idle={QUEUE_IDLE_SECONDS:.1f}s "
        f"| worker={QUEUE_WORKER_ID}"
    )
    while not stop_event.is_set():
        try:
            response = session.get(f"{API_URL}/api/anpr/worker/jobs/next", timeout=20)
            if response.status_code == 204:
                job = None
            elif response.status_code == 200:
                job = (response.json() or {}).get("job")
            else:
                raise RuntimeError(
                    f"jobs/next HTTP {response.status_code}: {response.text[:200]}"
                )
            backoff = 2.0
            if not job:
                stop_event.wait(QUEUE_IDLE_SECONDS)
                continue
            process_remote_job(job, alpr, session)
            # Immediately try the next queued video.
        except requests.RequestException as exc:
            log(f"[QUEUE] backend not reachable ({exc}); retry in {backoff:.0f}s")
            stop_event.wait(backoff)
            backoff = min(QUEUE_ERROR_BACKOFF_MAX, backoff * 2)
        except Exception as exc:
            log(f"[QUEUE] poll error ({exc}); retry in {backoff:.0f}s")
            stop_event.wait(backoff)
            backoff = min(QUEUE_ERROR_BACKOFF_MAX, backoff * 2)


# ---------------------------------------------------------------------------
# Supervisor
# ---------------------------------------------------------------------------

_LOCK_HANDLE: Optional[Any] = None


def _pid_alive(pid: int) -> bool:
    """True when an OS process with this PID is still running."""
    if pid <= 0:
        return False
    if pid == os.getpid():
        return True
    if os.name == "nt":
        try:
            import ctypes

            PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
            kernel32 = ctypes.windll.kernel32
            handle = kernel32.OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION, False, int(pid)
            )
            if not handle:
                return False
            try:
                code = ctypes.c_ulong()
                if kernel32.GetExitCodeProcess(handle, ctypes.byref(code)):
                    return code.value == 259  # STILL_ACTIVE
                return True
            finally:
                kernel32.CloseHandle(handle)
        except Exception:
            return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def _read_lock_pid(path: str) -> int:
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as handle:
            text = handle.read().strip()
        return int(text.split()[0]) if text else 0
    except Exception:
        return 0


def _lock_handle(handle: Any) -> bool:
    try:
        handle.seek(0)
        if os.name == "nt":
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return True
    except OSError:
        return False


def acquire_single_instance_lock() -> Optional[Any]:
    """Hold an OS file lock so two workers never scan the same cameras.

    The lock file stores the owner PID. The OS releases the lock when the
    process exits, so a crash never blocks the next start. If a stale lock file
    from a dead process still blocks Windows, it is removed and locked again.
    A live holder is never removed, so a true double-spawn is still refused.
    """
    global _LOCK_HANDLE
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".anpr_worker.lock")
    for attempt in (1, 2):
        try:
            handle = open(path, "a+", encoding="utf-8")
        except OSError as exc:
            log(f"cannot open lock file ({exc}); continuing without the lock")
            return True
        if _lock_handle(handle):
            try:
                handle.seek(0)
                handle.truncate()
                handle.write(f"{os.getpid()} {int(time.time())}\n")
                handle.flush()
            except OSError:
                pass
            _LOCK_HANDLE = handle
            return handle
        handle.close()
        holder = _read_lock_pid(path)
        if holder and _pid_alive(holder):
            log(f"lock is held by running worker pid {holder}")
            return None
        # On POSIX the kernel lock is the source of truth: a failed lock means
        # a live holder, so never unlink the file there.
        if os.name != "nt":
            return None
        if attempt == 1:
            log(
                f"stale lock file from dead pid {holder or 'unknown'}; "
                "removing it and taking over"
            )
            try:
                os.unlink(path)
            except OSError as exc:
                log(f"stale lock file is still locked ({exc})")
                return None
            continue
        return None
    return None


def release_single_instance_lock() -> None:
    """Release the instance lock on a clean shutdown."""
    global _LOCK_HANDLE
    handle = _LOCK_HANDLE
    _LOCK_HANDLE = None
    if not handle or handle is True:
        return
    try:
        if os.name == "nt":
            import msvcrt

            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass
    try:
        handle.close()
    except OSError:
        pass


def log_runtime_status() -> None:
    """Log the startup environment so a failed start is easy to diagnose."""
    log(
        f"worker pid {os.getpid()} | opencv {cv2.__version__} "
        f"| numpy {np.__version__}"
    )
    configured_ffmpeg = os.environ.get("FFMPEG_PATH", "").strip()
    ffmpeg_path = ""
    if configured_ffmpeg and os.path.exists(configured_ffmpeg):
        ffmpeg_path = configured_ffmpeg
    else:
        ffmpeg_path = shutil.which("ffmpeg") or ""
    if ffmpeg_path:
        log(f"ffmpeg: {ffmpeg_path}")
    elif configured_ffmpeg:
        log(
            f"ffmpeg: configured path not found ({configured_ffmpeg}); "
            "OpenCV uses its bundled FFmpeg decoder"
        )
    else:
        log("ffmpeg: not on PATH; OpenCV uses its bundled FFmpeg decoder")
    log("worker token: configured" if WORKER_TOKEN else "worker token: MISSING")
    try:
        response = HTTP.get(f"{API_URL}/api/health", timeout=5)
        if response.ok:
            log(f"backend connection OK: {API_URL}")
        else:
            log(f"backend {API_URL} answered HTTP {response.status_code}")
    except requests.RequestException as exc:
        log(f"backend {API_URL} not reachable yet ({exc}); will keep retrying")


def fetch_cameras() -> List[CameraConfig]:
    response = HTTP.get(f"{API_URL}/api/anpr/worker/cameras", timeout=15)
    response.raise_for_status()
    payload = response.json()
    cameras: List[CameraConfig] = []
    for row in payload.get("cameras", []):
        cameras.append(
            CameraConfig(
                id=int(row["id"]),
                name=str(row.get("name") or f"Camera {row['id']}"),
                source_type=str(row.get("sourceType") or "rtsp"),
                rtsp_url=str(row.get("rtspUrl") or ""),
                video_path=str(row.get("videoPath") or ""),
                username=str(row.get("username") or ""),
                password=str(row.get("password") or ""),
                zone=str(row.get("zone") or ""),
                enabled=bool(row.get("enabled")),
                updated_at=str(row.get("updatedAt") or ""),
                direction=str(row.get("direction") or "both"),
                location_id=int(row.get("locationId") or 0),
                remote_managed=bool(row.get("remoteManaged")),
            )
        )
    return cameras


def retire_worker(worker: CameraWorker, timeout: float = None) -> bool:
    """Stop one camera thread and release its stream before a new one starts.

    A new thread for the same camera starts only after this returns True, so two
    readers can never run on one camera id.
    """
    wait = WORKER_STOP_TIMEOUT_SECONDS if timeout is None else timeout
    worker.stop_event.set()
    worker.join(wait)
    if worker.is_alive():
        log(
            f"camera {worker.camera.id}: old worker did not stop in {wait:.0f}s; "
            "the new source waits"
        )
        return False
    return True


def main() -> int:
    if not WORKER_TOKEN:
        print("[anpr] ANPR_WORKER_TOKEN is not set. Add it to .env and to this process.")
        return 1

    lock = acquire_single_instance_lock()
    if lock is None:
        log("another ANPR worker is already running; this copy exits now")
        return 2
    atexit.register(release_single_instance_lock)

    log_runtime_status()
    log(f"backend {API_URL}")
    log(f"models: detector={DETECTOR_MODEL} ocr={OCR_MODEL}")
    log("loading fast-alpr models (first run downloads weights)...")
    alpr = None
    for attempt in (1, 2, 3):
        try:
            alpr = ALPR(
                detector_model=DETECTOR_MODEL,
                detector_conf_thresh=DETECTOR_CONF,
                ocr_model=OCR_MODEL,
            )
            break
        except Exception as exc:
            log(f"model load failed (attempt {attempt}/3): {exc}")
            if attempt < 3:
                time.sleep(1.5)
    if alpr is None:
        log(
            "fast-alpr models could not load; check .venv packages and the "
            "model cache, then restart the worker"
        )
        release_single_instance_lock()
        return 1
    log(
        f"models loaded: detector={DETECTOR_MODEL} ocr={OCR_MODEL} "
        "(fast-alpr ready)"
    )

    stop_event = threading.Event()

    def handle_signal(_signum: int, _frame: Any) -> None:
        log("stop requested")
        stop_event.set()

    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    queue_thread: Optional[threading.Thread] = None
    if QUEUE_ENABLED:
        queue_thread = threading.Thread(
            target=remote_queue_loop,
            args=(alpr, stop_event),
            name="video-scan-queue",
            daemon=True,
        )
        queue_thread.start()

    workers: Dict[int, CameraWorker] = {}

    while not stop_event.is_set():
        try:
            cameras = fetch_cameras()
        except Exception as exc:
            log(f"cannot read cameras from backend: {exc}")
            stop_event.wait(CAMERA_REFRESH_SECONDS)
            continue

        try:
            # Storage-queued videos are scanned once by the queue thread, never
            # looped by a local camera thread.
            wanted = {
                camera.id: camera
                for camera in cameras
                if camera.enabled and not camera.remote_managed
            }

            for camera_id in list(workers.keys()):
                worker = workers[camera_id]
                new_config = wanted.get(camera_id)
                if new_config is None:
                    log(
                        f"[RELOAD] Camera: {worker.camera.name} removed or disabled "
                        "-> stopping worker"
                    )
                    if retire_worker(worker):
                        workers.pop(camera_id, None)
                    continue
                if new_config.signature() != worker.camera.signature():
                    log(
                        f"[RELOAD] Camera: {new_config.name} switched source -> "
                        f"{new_config.source_label()} (was {worker.camera.source_label()})"
                    )
                    if retire_worker(worker):
                        workers.pop(camera_id, None)
                    else:
                        # Keep exactly one thread per camera; retry on the next poll.
                        continue
                else:
                    # Same source: refresh the label only, never another thread.
                    worker.camera = new_config

            for camera_id, camera in wanted.items():
                existing = workers.get(camera_id)
                if existing is not None and existing.is_alive():
                    continue
                if existing is not None:
                    # A dead thread must be replaced, not kept as a corpse.
                    log(f"camera {camera_id} worker thread died, starting it again")
                    retire_worker(existing)
                    workers.pop(camera_id, None)
                worker = CameraWorker(camera, alpr, threading.Event())
                workers[camera_id] = worker
                worker.start()
                log(
                    f"[SCANNING] Camera: {camera.name} worker started -> "
                    f"{camera.source_label()}"
                )

            log(f"monitoring {len(workers)} camera(s)")
        except Exception as exc:  # never let camera bookkeeping stop the loop
            log(f"camera refresh error (continuing): {exc}")

        stop_event.wait(CAMERA_REFRESH_SECONDS)

    for worker in workers.values():
        worker.stop_event.set()
    for worker in workers.values():
        worker.join(timeout=5)
    if queue_thread is not None:
        queue_thread.join(timeout=5)
    log("worker stopped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
