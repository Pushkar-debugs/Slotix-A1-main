import { existsSync } from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from './paths.ts';

const warnedMissing = new Set<string>();

/**
 * Resolve an external CLI tool in a predictable order:
 *   1. an explicit environment variable (absolute path to the executable),
 *   2. a project-local portable install under `tools/`,
 *   3. the bare binary name (resolved through the process PATH).
 *
 * An env var that points at a file missing on this machine is ignored, so a
 * leftover path from another computer never disables FFmpeg. Callers still
 * verify the tool by executing it.
 */
export function resolveToolPath(
  envVar: string,
  localCandidates: string[],
  binaryName: string
): string {
  const configured = process.env[envVar]?.trim();
  if (configured) {
    if (existsSync(configured)) return configured;
    if (!warnedMissing.has(envVar)) {
      warnedMissing.add(envVar);
      console.warn(
        `[tools] ${envVar} points to a missing file (${configured}); using ${binaryName} from the system PATH instead.`
      );
    }
  }

  for (const candidate of localCandidates) {
    const absolute = path.resolve(PROJECT_ROOT, candidate);
    if (existsSync(absolute)) return absolute;
  }

  return binaryName;
}

export function resolveFfmpegPath(): string {
  return resolveToolPath(
    'FFMPEG_PATH',
    [
      'tools/ffmpeg-bin/bin/ffmpeg.exe',
      'tools/ffmpeg/bin/ffmpeg.exe',
      'tools/ffmpeg-bin/bin/ffmpeg',
      'tools/ffmpeg/bin/ffmpeg',
    ],
    'ffmpeg'
  );
}

export function resolveFfprobePath(): string {
  return resolveToolPath(
    'FFPROBE_PATH',
    [
      'tools/ffmpeg-bin/bin/ffprobe.exe',
      'tools/ffmpeg/bin/ffprobe.exe',
      'tools/ffmpeg-bin/bin/ffprobe',
      'tools/ffmpeg/bin/ffprobe',
    ],
    'ffprobe'
  );
}

export function resolvePgDumpPath(): string {
  return resolveToolPath(
    'PG_DUMP_PATH',
    ['tools/pgsql/bin/pg_dump.exe', 'tools/pgsql/bin/pg_dump'],
    'pg_dump'
  );
}
