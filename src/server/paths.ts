import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * One canonical project root for every media path.
 *
 * Anchored to this file (never process.cwd()), so the Node backend and the
 * Python ANPR worker always agree on where uploaded camera videos live, even
 * when the server is started from another folder.
 */
const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(MODULE_DIR, '..', '..');
export const UPLOADS_DIR = path.join(PROJECT_ROOT, 'uploads');
export const CAMERA_VIDEO_DIR = path.join(UPLOADS_DIR, 'camera-videos');
export const CAMERA_FRAME_DIR = path.join(UPLOADS_DIR, 'camera-frames');
export const ANPR_EVIDENCE_DIR = path.join(UPLOADS_DIR, 'anpr');
export const ANPR_LIVE_FRAME_DIR = path.join(ANPR_EVIDENCE_DIR, 'live');

/** Strips quotes pasted around a path or URL (for example "C:\\videos\\gate.mp4"). */
export function stripOuterQuotes(value: string): string {
  let text = String(value ?? '').trim();
  while (
    text.length >= 2 &&
    text[0] === text[text.length - 1] &&
    (text[0] === '"' || text[0] === "'")
  ) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

/**
 * Resolves a stored video path to one canonical absolute path with `/` slashes.
 *
 * Relative paths resolve from the project root, never process.cwd(). A path
 * copied from another machine that still points at `uploads/camera-videos/<file>`
 * is remapped to the canonical uploads folder when that file exists here.
 */
export function resolveVideoFilePath(videoPath: string): string {
  const cleaned = stripOuterQuotes(videoPath).replace(/\\/g, '/');
  if (!cleaned) return '';
  const absolute = path.isAbsolute(cleaned)
    ? path.normalize(cleaned)
    : path.resolve(PROJECT_ROOT, cleaned);
  const normalized = absolute.replace(/\\/g, '/');
  if (existsSync(normalized)) return normalized;

  const base = path.basename(cleaned);
  if (base && /upload(s)?\/camera-videos\//i.test(cleaned.replace(/\\/g, '/'))) {
    const candidate = path.join(CAMERA_VIDEO_DIR, base).replace(/\\/g, '/');
    if (existsSync(candidate)) return candidate;
  }
  return normalized;
}

/** True when the path points inside the canonical uploads/camera-videos folder. */
export function isManagedCameraVideo(videoPath: string | null | undefined): boolean {
  if (!videoPath) return false;
  const full = resolveVideoFilePath(videoPath);
  if (!full) return false;
  const rel = path.relative(CAMERA_VIDEO_DIR, full);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}
