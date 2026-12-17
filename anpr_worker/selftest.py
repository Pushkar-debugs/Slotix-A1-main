"""Offline check for the Slotix AI local ANPR stack.

Loads the fast-alpr models, samples frames from a video file (or an RTSP URL)
and prints what the pipeline reads. It writes nothing to the database.

Usage:
  .venv\\Scripts\\python.exe anpr_worker\\selftest.py
  .venv\\Scripts\\python.exe anpr_worker\\selftest.py uploads\\camera-videos\\clip.mp4
  .venv\\Scripts\\python.exe anpr_worker\\selftest.py rtsp://user:pass@host/stream
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import cv2

sys.path.insert(0, str(Path(__file__).resolve().parent))
from anpr_worker import (  # noqa: E402
    BLUR_THRESHOLD,
    CONFIDENCE,
    DETECT_WIDTH,
    DETECTOR_MODEL,
    OCR_MODEL,
    OCR_RETRY_CONFIDENCE,
    correct_indian_plate,
    crop_plate,
    downscale_for_detection,
    enhance_plate,
    is_blurry,
    ocr_confidence,
)
from fast_alpr import ALPR  # noqa: E402


def main() -> int:
    source = sys.argv[1] if len(sys.argv) > 1 else str(
        Path(__file__).resolve().parent.parent
        / "uploads"
        / "camera-videos"
        / "1796754221317-1796753167656-Traffic_Signal.mp4"
    )
    print(f"source: {source}")
    print(
        f"models: detector={DETECTOR_MODEL} ocr={OCR_MODEL} threshold={CONFIDENCE} "
        f"detect_width={DETECT_WIDTH} blur={BLUR_THRESHOLD} retry_below={OCR_RETRY_CONFIDENCE}"
    )

    started = time.time()
    alpr = ALPR(detector_model=DETECTOR_MODEL, ocr_model=OCR_MODEL)
    print(f"models loaded in {time.time() - started:.1f}s")

    cap = cv2.VideoCapture(source, cv2.CAP_FFMPEG) if source.lower().startswith("rtsp") else cv2.VideoCapture(source)
    if not cap.isOpened():
        print("cannot open the source")
        return 1

    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    fps = cap.get(cv2.CAP_PROP_FPS) or 25
    print(f"frames={frames} fps={fps:.1f}")

    offsets = [5, 20, 40, 60, 80, 100, 110, 115]
    hits = 0
    for seconds in offsets:
        if frames > 0:
            cap.set(cv2.CAP_PROP_POS_FRAMES, min(frames - 1, int(seconds * fps)))
        ok, frame = cap.read()
        if not ok:
            print(f"t={seconds}s: read failed")
            continue
        run_start = time.time()
        detect_frame, scale = downscale_for_detection(frame)
        detections = alpr.detector.predict(detect_frame)
        results = []
        for detection in detections:
            plate_crop = crop_plate(frame, getattr(detection, "bounding_box", None), scale)
            if plate_crop is None:
                continue
            if is_blurry(plate_crop):
                results.append(("", 0.0, None, 0, True))
                continue
            ocr = alpr.ocr.predict(plate_crop)
            raw = getattr(ocr, "text", "") if ocr is not None else ""
            confidence = ocr_confidence(ocr) if ocr is not None else 0.0
            plate, fixes = correct_indian_plate(raw)
            if plate is None or confidence < OCR_RETRY_CONFIDENCE:
                enhanced = alpr.ocr.predict(enhance_plate(plate_crop))
                raw_2 = getattr(enhanced, "text", "") if enhanced is not None else ""
                confidence_2 = ocr_confidence(enhanced) if enhanced is not None else 0.0
                plate_2, fixes_2 = correct_indian_plate(raw_2)
                if plate_2 is not None and (plate is None or confidence_2 > confidence):
                    raw, confidence, plate, fixes = raw_2, confidence_2, plate_2, fixes_2
            results.append((raw, confidence, plate, fixes, False))
        elapsed = (time.time() - run_start) * 1000
        if not results:
            print(f"t={seconds}s: no plate ({elapsed:.0f} ms)")
            continue
        for raw, confidence, plate, fixes, blurred in results:
            if blurred:
                print(f"t={seconds}s: blurred plate crop skipped")
                continue
            verdict = f"ACCEPT {plate}" if plate and confidence >= CONFIDENCE else (
                "REJECT invalid" if plate is None else f"LOW CONF {plate}"
            )
            hits += 1 if plate and confidence >= CONFIDENCE else 0
            print(
                f"t={seconds}s: raw='{raw}' {confidence:.2f} -> {verdict} "
                f"fixes={fixes} ({elapsed:.0f} ms)"
            )
        print(f"t={seconds}s: inference {elapsed:.0f}ms")

    cap.release()
    print(f"accepted reads in this run: {hits}/{len(offsets)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
