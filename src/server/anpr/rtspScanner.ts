/**
 * Camera scan bridge.
 *
 * The in-process Node scanner and its cloud helpers were removed. All plate
 * scanning is done by the local Python fast-alpr worker
 * (`anpr_worker/anpr_worker.py`), which reads the enabled cameras from
 * `/api/anpr/worker/cameras` and posts accepted plates to
 * `/api/anpr/worker/scans`.
 *
 * These helpers stay so camera CRUD code can call one place without knowing
 * which engine runs, and they never start a second scanner.
 */

export interface ScanCamera {
  id: number;
  name: string;
  rtspUrl: string | null;
  sourceType?: string | null;
  videoPath?: string | null;
  username?: string | null;
  password?: string | null;
  zone?: string | null;
  locationId: number;
  enabled?: boolean;
  direction?: string | null;
}

export async function startCameraScan(_camera: ScanCamera): Promise<void> {
  // The worker polls the camera table, so there is nothing to start here.
}

export function stopCameraScan(_cameraId: number): void {
  // The worker drops a disabled camera on its next refresh (about 15 s).
}

export async function startAllEnabledCameras(): Promise<void> {
  console.log(
    '[ANPR] Local fast-alpr worker owns scanning. It starts with this server and restarts itself if it exits.'
  );
}

export async function updateCameraScanState(camera: ScanCamera): Promise<void> {
  stopCameraScan(camera.id);
  notifyCameraSourceChanged(camera.id);
}

/**
 * Source-change signal between the backend and the local Python worker.
 *
 * `sourceRevision` is returned to the worker with the camera list. When it
 * changes, the worker closes the stale VideoCapture handle and restarts that
 * camera from frame 0 with empty vote and cooldown buffers. A short fresh-source
 * window also lets the first read through the server duplicate cooldown, so a
 * re-uploaded clip detects its plate again right away.
 */
const sourceRevisions = new Map<number, number>();
const freshSourceUntil = new Map<number, number>();
const FRESH_SOURCE_WINDOW_MS = 25_000;

export function notifyCameraSourceChanged(cameraId: number): number {
  const next = (sourceRevisions.get(cameraId) ?? 0) + 1;
  sourceRevisions.set(cameraId, next);
  freshSourceUntil.set(cameraId, Date.now() + FRESH_SOURCE_WINDOW_MS);
  return next;
}

export function bumpCameraSourceRevision(cameraId: number): number {
  return notifyCameraSourceChanged(cameraId);
}

export function getCameraSourceRevision(cameraId: number): number {
  return sourceRevisions.get(cameraId) ?? 0;
}

export function isCameraFreshSource(cameraId: number): boolean {
  const until = freshSourceUntil.get(cameraId) ?? 0;
  return until > Date.now();
}

export function consumeCameraFreshSource(cameraId: number): void {
  freshSourceUntil.delete(cameraId);
}
