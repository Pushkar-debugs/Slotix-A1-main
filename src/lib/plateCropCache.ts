import { useEffect, useState } from 'react';
import { apiBlobWithError } from '../services/api';

export interface CropEventRef {
  id: number;
  cropPath?: string;
  cropUrl?: string | null;
  hasLocalCrop?: boolean;
}

/** In-memory signed URL cache for this browser session (path -> url + expiry). */
const sessionCropCache = new Map<string, { url: string; expiresAt: number }>();
const localCropUrlCache = new Map<number, string>();
const localCropInflight = new Map<number, Promise<string | null>>();
const localCropMissing = new Set<number>();
const cropWarnedReasons = new Set<string>();

if (typeof window !== 'undefined') {
  window.addEventListener('slotix:api-cache-cleared', () => {
    sessionCropCache.clear();
    for (const url of localCropUrlCache.values()) {
      URL.revokeObjectURL(url);
    }
    localCropUrlCache.clear();
    localCropInflight.clear();
    localCropMissing.clear();
    cropWarnedReasons.clear();
  });
}

function warnCropIssueOnce(reason: string): void {
  if (cropWarnedReasons.has(reason)) return;
  cropWarnedReasons.add(reason);
  console.warn(`[Slotix Crops] Crop preview fallback: ${reason}`);
}

export function cacheCropUrls(events: Array<CropEventRef | null | undefined>): void {
  const now = Date.now();
  for (const event of events) {
    if (event?.cropPath && event.cropUrl) {
      sessionCropCache.set(event.cropPath, { url: event.cropUrl, expiresAt: now + 9 * 60 * 1000 });
    }
  }
  if (sessionCropCache.size > 1500) {
    for (const [key, value] of sessionCropCache) {
      if (value.expiresAt <= now) sessionCropCache.delete(key);
    }
  }
}

export function evictCropCache(paths: string[]): Map<string, { url: string; expiresAt: number }> {
  const snapshot = new Map<string, { url: string; expiresAt: number }>();
  for (const raw of paths) {
    const path = raw.trim();
    if (!path) continue;
    const prev = sessionCropCache.get(path);
    if (prev) snapshot.set(path, prev);
    sessionCropCache.delete(path);
  }
  return snapshot;
}

export function restoreCropCache(snapshot: Map<string, { url: string; expiresAt: number }>): void {
  for (const [path, entry] of snapshot) {
    sessionCropCache.set(path, entry);
  }
}

export function evictLocalCropCache(eventIds: number[]): void {
  for (const id of eventIds) {
    const existing = localCropUrlCache.get(id);
    if (existing) {
      URL.revokeObjectURL(existing);
      localCropUrlCache.delete(id);
    }
    localCropMissing.delete(id);
  }
}

export function resolveCropUrl(event: CropEventRef | null | undefined): string | null {
  if (!event) return null;
  if (event.cropUrl) return event.cropUrl;
  if (event.cropPath) {
    const cached = sessionCropCache.get(event.cropPath);
    if (cached && cached.expiresAt > Date.now()) return cached.url;
  }
  return null;
}

export async function fetchLocalCropUrl(eventId: number): Promise<string | null> {
  const cached = localCropUrlCache.get(eventId);
  if (cached) return cached;
  if (localCropMissing.has(eventId)) return null;

  const existingPromise = localCropInflight.get(eventId);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    try {
      const result = await apiBlobWithError(`/api/vehicle-logbook/events/${eventId}/crop`);
      if ('error' in result) {
        if (result.status !== 404) {
          warnCropIssueOnce(`HTTP ${result.status ?? 'error'} (${result.error})`);
        }
        localCropMissing.add(eventId);
        return null;
      }
      if (result.blob.size === 0) {
        warnCropIssueOnce(`empty image response for event #${eventId}`);
        localCropMissing.add(eventId);
        return null;
      }
      const objectUrl = URL.createObjectURL(result.blob);
      localCropUrlCache.set(eventId, objectUrl);
      return objectUrl;
    } catch (err) {
      warnCropIssueOnce(err instanceof Error ? err.message : 'network error');
      localCropMissing.add(eventId);
      return null;
    } finally {
      localCropInflight.delete(eventId);
    }
  })();

  localCropInflight.set(eventId, promise);
  return promise;
}

export function useCropImageUrl(event: CropEventRef | null | undefined): string | null {
  const directUrl = resolveCropUrl(event);
  const eventId = event?.id ?? null;
  const shouldFetchFallback = Boolean(eventId && !directUrl && (event?.hasLocalCrop ?? true));
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(() =>
    eventId && event?.hasLocalCrop ? (localCropUrlCache.get(eventId) ?? null) : null
  );

  useEffect(() => {
    if (directUrl || !eventId || !event?.hasLocalCrop) {
      if (!shouldFetchFallback || !event?.hasLocalCrop) setFallbackUrl(null);
      if (!event?.hasLocalCrop) return;
    }
    if (directUrl || !eventId) {
      setFallbackUrl(null);
      return;
    }
    const cached = localCropUrlCache.get(eventId);
    if (cached) {
      setFallbackUrl(cached);
      return;
    }
    let active = true;
    void fetchLocalCropUrl(eventId).then((url) => {
      if (active) setFallbackUrl(url);
    });
    return () => {
      active = false;
    };
  }, [directUrl, eventId, event?.hasLocalCrop, shouldFetchFallback]);

  return directUrl ?? fallbackUrl;
}
