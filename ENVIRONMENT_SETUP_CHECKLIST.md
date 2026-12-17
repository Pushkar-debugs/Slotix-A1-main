# Slotix AI — Environment Setup Checklist

All variables were checked against `src/`, `server.ts` and `anpr_worker/`.

Only variables prefixed with `VITE_` reach browser code. Never prefix database
passwords, signing keys or tokens with `VITE_`.

## Required

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URI. `SQL_*` variables also work as a fallback. |
| `AUTH_SESSION_SECRET` | Signs local sign-in sessions (kept across restarts). |
| `QR_SIGNING_SECRET` | Signs gate QR passes. |
| `ANPR_WORKER_TOKEN` | Shared secret for the Python worker. |

## ANPR worker (local fast-alpr)

| Variable | Default | Purpose |
| --- | --- | --- |
| `ANPR_WORKER_ENABLED` | `false` | `true` starts the worker with the server. |
| `ANPR_WORKER_AUTOSTART` | `true` | Supervise and restart the worker. |
| `ANPR_PYTHON` | `.venv/Scripts/python.exe` | Python used for the worker. |
| `ANPR_OCR_MODEL` | `cct-s-v2-global-model` | fast-alpr OCR model. |
| `ANPR_DETECTOR_MODEL` | `yolo-v9-s-608-license-plate-end2end` | Plate detector (runs on the small frame only). |
| `ANPR_DETECT_WIDTH` | `640` | Width of the frame used for detection. OCR reads full-resolution crops. |
| `ANPR_PLATE_PADDING` | `0.12` | Extra margin around the plate box before cropping. |
| `ANPR_BLUR_THRESHOLD` | `30` | Laplacian variance under this value skips the crop. `0` disables the check. |
| `ANPR_RETRY_CONFIDENCE` | `0.80` | Reads under this confidence get one enhanced OCR pass. |
| `ANPR_CONSENSUS_WINDOW_SECONDS` | `1.5` | Multi-frame voting window. |
| `ANPR_CONSENSUS_MIN_VOTES` | `2` | Matching reads posted before the window closes. |
| `ANPR_CONFIDENCE` | `0.65` | Minimum accepted confidence. |
| `ANPR_SAMPLE_SECONDS` | `0.4` | Seconds between scans per camera (RTSP only). |
| `ANPR_CAMERA_REFRESH_SECONDS` | `2` | How often the worker re-reads the camera list for edits. |
| `ANPR_WORKER_STOP_TIMEOUT` | `8` | Seconds to wait for a replaced camera thread to stop. |
| `ANPR_COOLDOWN_SECONDS` | `5` | Duplicate window per camera and plate. |
| `ANPR_RECONNECT_SECONDS` | `3` | Wait before retrying a dead stream. |
| `ANPR_PREVIEW_SECONDS` | `5` | Seconds between live-frame uploads. |

## Database

| Variable | Purpose |
| --- | --- |
| `DATABASE_SSL` | `require`, `disable`, `true` or `no-verify`. |
| `REQUIRE_DB_ON_STARTUP` | `true` stops the server when the database is down. |

## Payments and maps

| Variable | Purpose |
| --- | --- |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Test or live keys. |
| `RAZORPAY_WEBHOOK_SECRET` | Webhook signature check. |
| `ALLOW_LIVE_PAYMENTS` | `true` enables live-mode payments. |
| `VITE_GOOGLE_MAPS_API_KEY` | Browser maps key. |
| `GOOGLE_MAPS_SERVER_API_KEY` | Server geocoding key. |

## Media and cameras

| Variable | Purpose |
| --- | --- |
| `FFMPEG_PATH` / `FFPROBE_PATH` | Bundled ffmpeg binaries. |
| `CAMERA_STREAM_FPS` | MJPEG preview frame rate (1–30). |
| `RTSP_CAPTURE_TIMEOUT_MS` | Single-frame capture timeout. |
