/**
 * Plate boxes on the Feed tiles. Each visible tile grabs the picture it is showing every few seconds, sends it to /api/anpr/read (the plate
 * reader alone: no AI description, so it is quick and costs nothing per call) and keeps what comes back. A few requests run at once, so six
 * tiles do not hit the plate reader together; a server without a plate reader is asked again only every few minutes.
 */
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { mergeFeed, platesFromAnswer, type PlateView } from './plateView';

export type ScanState = 'unknown' | 'ready' | 'not-configured' | 'error';
interface Snapshot { enabled: boolean; state: ScanState; message: string }

const KEY = 'omnisee-plate-boxes';
const MAX_CONCURRENT = 2;
const NOT_CONFIGURED_RETRY_MS = 5 * 60_000;
const SCAN_MAX_SIDE = 1920;

const readEnabled = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
let snap: Snapshot = { enabled: readEnabled(), state: 'unknown', message: '' };
const listeners = new Set<() => void>();
const set = (next: Partial<Snapshot>) => { snap = { ...snap, ...next }; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function usePlateScanStore(): Snapshot { return useSyncExternalStore(subscribe, () => snap, () => snap); }
export function setPlateBoxesEnabled(on: boolean) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not persisted */ } set({ enabled: on }); }

let blockedUntil = 0;
let running = 0;
const waiting: Array<() => void> = [];
async function inSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  running++;
  try { return await fn(); } finally { running--; waiting.shift()?.(); }
}

type Picture = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;

/** The picture a tile is showing right now: its playing video, else its refreshed still. */
export function findPicture(root: HTMLElement): Picture | null {
  for (const v of Array.from(root.querySelectorAll('video'))) if (v.videoWidth > 0 && v.readyState >= 2 && !v.paused) return v;
  for (const i of Array.from(root.querySelectorAll('img'))) if (i.complete && i.naturalWidth >= 320) return i;
  for (const c of Array.from(root.querySelectorAll('canvas'))) if (c.width >= 320) return c; // a simulated camera
  return null;
}

const sizeOf = (p: Picture) => (p instanceof HTMLVideoElement ? { w: p.videoWidth, h: p.videoHeight } : p instanceof HTMLCanvasElement ? { w: p.width, h: p.height } : { w: p.naturalWidth, h: p.naturalHeight });

export function captureJpeg(p: Picture, maxSide = SCAN_MAX_SIDE, quality = 0.8): { base64: string; aspect: number } {
  const { w, h } = sizeOf(p);
  if (!w || !h) throw new Error('no picture yet');
  const k = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.drawImage(p, 0, 0, canvas.width, canvas.height);
  const base64 = canvas.toDataURL('image/jpeg', quality).split(',')[1]; // throws SecurityError when the picture comes from another origin without CORS
  if (!base64) throw new Error('could not capture the picture');
  return { base64, aspect: w / h };
}

async function readPlates(imageBase64: string): Promise<unknown> {
  const res = await fetch('/api/anpr/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ imageBase64 }) });
  if (res.status === 503) { blockedUntil = Date.now() + NOT_CONFIGURED_RETRY_MS; set({ state: 'not-configured', message: '' }); throw new Error('not configured'); }
  if (!res.ok) {
    const message = ((await res.json().catch(() => ({}))) as { error?: string }).error || `answered ${res.status}`;
    set({ state: 'error', message });
    throw new Error(message);
  }
  set({ state: 'ready', message: '' });
  return res.json();
}

export interface ScanResult { reads: PlateView[]; aspect: number; at: number }

/** What one tile's scanning is doing, in words a person can act on (shown on the Focus tile). */
export type TileScan = { kind: 'starting' } | { kind: 'no-picture' } | { kind: 'ok'; at: number; count: number } | { kind: 'blocked' } | { kind: 'not-configured' } | { kind: 'error'; message: string };

/** The state a failed scan puts a tile in. A canvas that the browser refuses to read is the usual reason on a cross-origin stream. */
export function scanFailure(e: unknown): TileScan {
  const err = e as { name?: string; message?: string } | null;
  if (err?.name === 'SecurityError') return { kind: 'blocked' };
  if (err?.message === 'not configured') return { kind: 'not-configured' };
  return { kind: 'error', message: err?.message || 'scan failed' };
}

/** Next wait after `fails` failed scans in a row: the interval, doubling up to a minute. */
export function backoffMs(intervalMs: number, fails: number): number { return Math.min(60_000, intervalMs * 2 ** Math.min(fails, 6)); }

export function usePlateScan({ rootRef, active, intervalMs }: { rootRef: RefObject<HTMLElement | null>; active: boolean; intervalMs: number }) {
  const { enabled } = usePlateScanStore();
  const [result, setResult] = useState<ScanResult | null>(null);
  const [feed, setFeed] = useState<Array<PlateView & { at: number }>>([]);
  const [scan, setScan] = useState<TileScan>({ kind: 'starting' });
  useEffect(() => {
    if (!enabled || !active) { setResult(null); return; }
    let stopped = false, timer: ReturnType<typeof setTimeout> | undefined, fails = 0, lastVideoTime = -1;
    const tick = async () => {
      if (stopped) return;
      let wait = intervalMs;
      if (document.hidden || Date.now() < blockedUntil) wait = Math.max(intervalMs, 10_000);
      else {
        try {
          const root = rootRef.current, pic = root ? findPicture(root) : null;
          // A paused or frozen video has nothing new to read.
          if (!pic) setScan({ kind: 'no-picture' });
          else if (pic instanceof HTMLVideoElement && pic.currentTime === lastVideoTime) wait = intervalMs;
          else {
            if (pic instanceof HTMLVideoElement) lastVideoTime = pic.currentTime;
            const { base64, aspect } = captureJpeg(pic);
            const body = await inSlot(() => readPlates(base64));
            if (stopped) return;
            const reads = platesFromAnswer(body), at = Date.now();
            setResult({ reads, aspect, at });
            setScan({ kind: 'ok', at, count: reads.length });
            if (reads.length > 0) setFeed((f) => mergeFeed(f, reads, at));
            fails = 0;
          }
        } catch (e) { fails++; wait = backoffMs(intervalMs, fails); setScan(scanFailure(e)); }
      }
      if (!stopped) timer = setTimeout(() => void tick(), wait);
    };
    timer = setTimeout(() => void tick(), 500 + Math.random() * intervalMs); // staggered, so the tiles do not all scan together
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [enabled, active, intervalMs, rootRef]);
  return { result, feed, scan };
}
