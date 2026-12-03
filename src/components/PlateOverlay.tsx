import { useEffect, useRef, useState } from 'react';
import { Loader2, ScanSearch, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { containRect, coverRect, readabilityLabel, type PlateView } from '../lib/plateView';
import { setPlateBoxesEnabled, usePlateScan, usePlateScanStore, type TileScan } from '../lib/plateScan';

const tone = (r?: PlateView['readability']) => (r === 'poor' ? 'border-red-400 text-red-200 bg-red-950/70' : r === 'marginal' ? 'border-amber-400 text-amber-200 bg-amber-950/70' : 'border-emerald-400 text-emerald-100 bg-emerald-950/70');

/** Boxes over the picture shown "contain" inside its parent. `aspect` is the picture's width / height. */
export function PlateBoxes({ reads, aspect, label = true, fit = 'contain', compact = false }: { reads: PlateView[]; aspect: number; label?: boolean; fit?: 'contain' | 'cover'; compact?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const r = (fit === 'cover' ? coverRect : containRect)(size.w, size.h, aspect);
  return (
    <div ref={ref} className="absolute inset-0 pointer-events-none overflow-hidden z-10" data-testid="plate-boxes">
      <div className="absolute" style={{ left: r.left, top: r.top, width: r.width, height: r.height }}>
        {reads.filter((p) => p.box).map((p) => {
          const [x1, y1, x2, y2] = p.box!;
          // A box near the top edge would push its label out of view: put the label under it instead.
          const labelBelow = r.top + y1 * r.height < 22;
          return (
            <div key={p.plate} className={cn('absolute border-2 rounded-[3px]', p.readability === 'poor' ? 'border-red-400' : p.readability === 'marginal' ? 'border-amber-400' : 'border-emerald-400')}
              style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }}>
              {label && <span className={cn('absolute left-[-2px] whitespace-nowrap rounded font-mono font-bold border', labelBelow ? 'top-full mt-0.5' : 'bottom-full mb-0.5', compact ? 'px-1 text-[9px]' : 'px-1.5 py-0.5 text-[11px]', tone(p.readability))}>{p.plate}{compact ? '' : ` · ${Math.round(p.confidence * 100)}%`}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The plates read on this camera during this visit, each with the plate cut out of the picture. */
export function PlateFeed({ feed, className }: { feed: Array<PlateView & { at: number }>; className?: string }) {
  if (feed.length === 0) return null;
  return (
    <div className={cn('absolute left-3 bottom-3 z-10 w-64 max-h-[55%] overflow-y-auto rounded-xl bg-black/75 border border-white/15 backdrop-blur-md p-2 space-y-1.5', className)} data-testid="plate-feed" aria-label="Plates read on this camera">
      <p className="px-1 text-[10px] uppercase tracking-wide text-white/50">Plates read</p>
      {feed.map((p) => (
        <div key={p.plate} className="flex items-center gap-2 rounded-lg bg-white/5 p-1.5" data-testid="plate-feed-item">
          {p.crop ? <img src={`data:image/jpeg;base64,${p.crop}`} alt={`Plate ${p.plate}`} className="h-9 w-20 rounded object-cover bg-black" /> : <div className="h-9 w-20 rounded bg-white/10" />}
          <div className="min-w-0">
            <p className="font-mono text-sm font-bold truncate">{p.plate}</p>
            <p className="text-[10px] text-white/60">{Math.round(p.confidence * 100)}%{p.readability ? ` · ${readabilityLabel(p.readability)}` : ''}{p.widthPx ? ` · ${p.widthPx}px` : ''} · {new Date(p.at).toLocaleTimeString()}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export interface PlateCheckResult {
  image: string; // data URL of the picture that was checked
  frame: { width: number; height: number };
  elapsedMs: number;
  plates: Array<PlateView & { text: string; widthPx: number; heightPx: number }>;
  verdict: { level: 'readable' | 'marginal' | 'too-small' | 'none-found'; headline: string; advice: string[] };
}

export function PlateCheckButton({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} disabled={busy} className="absolute top-3 left-3 z-10 h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-2 border bg-black/60 text-white border-white/25 hover:bg-black/80 backdrop-blur disabled:opacity-60" title="Can plates be read on this camera? Checks the picture on screen" data-testid="plate-check">
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanSearch className="w-3.5 h-3.5" />} Plate check
    </button>
  );
}

export function PlateCheckPanel({ result, error, onClose }: { result: PlateCheckResult | null; error: string | null; onClose: () => void }) {
  const level = result?.verdict.level;
  return (
    <div className="absolute right-3 top-14 z-20 w-[min(26rem,92%)] max-h-[85%] overflow-y-auto rounded-xl bg-black/90 border border-white/20 backdrop-blur-md" data-testid="plate-check-panel">
      <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
        <p className="text-sm font-semibold flex items-center gap-2"><ScanSearch className="w-4 h-4" /> Plate check</p>
        <button onClick={onClose} className="w-7 h-7 rounded-md bg-white/10 hover:bg-white/20 flex items-center justify-center" aria-label="Close plate check"><X className="w-3.5 h-3.5" /></button>
      </div>
      {error && <p className="p-3 text-xs text-red-300" role="alert">{error}</p>}
      {result && (
        <div className="p-3 space-y-3">
          <div className="relative rounded-lg overflow-hidden bg-black">
            <img src={result.image} alt="The picture that was checked" className="w-full block" />
            <PlateBoxes reads={result.plates} aspect={result.frame.width / Math.max(1, result.frame.height)} label={false} />
          </div>
          <p className={cn('text-sm font-semibold', level === 'readable' ? 'text-emerald-300' : level === 'marginal' ? 'text-amber-300' : 'text-red-300')} data-testid="plate-check-headline">{result.verdict.headline}</p>
          <p className="text-[11px] text-white/60">Picture {result.frame.width}×{result.frame.height} · checked in {Math.round(result.elapsedMs)} ms</p>
          {result.plates.length > 0 && (
            <ul className="space-y-1.5">
              {result.plates.map((p, i) => (
                <li key={`${p.text}-${i}`} className="flex items-center gap-2 rounded-lg bg-white/5 p-1.5">
                  {p.crop ? <img src={`data:image/jpeg;base64,${p.crop}`} alt={`Plate ${p.text}`} className="h-9 w-20 rounded object-cover bg-black" /> : <div className="h-9 w-20 rounded bg-white/10" />}
                  <div className="min-w-0"><p className="font-mono text-sm font-bold truncate">{p.text}</p><p className="text-[10px] text-white/60">{Math.round(p.confidence * 100)}% · {p.widthPx}×{p.heightPx}px · {readabilityLabel(p.readability)}</p></div>
                </li>
              ))}
            </ul>
          )}
          {result.verdict.advice.map((a, i) => <p key={i} className="text-xs text-white/80 leading-snug">{a}</p>)}
        </div>
      )}
    </div>
  );
}

/**
 * The plate boxes of one Feed tile (Focus, 1+5 Matrix, Wall Grid): scans the picture the tile shows with the plate reader alone (no AI
 * description) and draws a box with the plate text on each plate it reads. `rootRef` is the tile; the picture is whatever video or still it holds.
 */
export function PlateLayer({ rootRef, active, layout }: { rootRef: React.RefObject<HTMLElement | null>; active: boolean; layout: 'focus' | 'grid' }) {
  const interval = layout === 'focus' ? 3_000 : 6_000;
  const { result, feed, scan } = usePlateScan({ rootRef, active, intervalMs: interval });
  const [, setTick] = useState(0);
  const has = !!result && result.reads.length > 0;
  useEffect(() => {
    if (!has) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [has]);
  // A scan that is older than three intervals (the tile stopped, the camera froze) no longer says where a plate is.
  const fresh = has && Date.now() - result!.at < interval * 3 + 5_000;
  return (
    <>
      {fresh && <PlateBoxes reads={result!.reads} aspect={result!.aspect} fit="cover" compact={layout !== 'focus'} />}
      {layout === 'focus' && <PlateFeed feed={feed} className="bottom-11 w-56" />}
      {layout === 'focus' && <ScanChip scan={scan} />}
    </>
  );
}

/** The switch for the plate boxes on every Feed tile, with what the plate reader is doing. */
export function PlateBoxesToggle() {
  const { enabled, state, message } = usePlateScanStore();
  const note = !enabled ? 'Plate boxes are off' : state === 'not-configured' ? 'No plate reader is set up on the server (ANPR_SERVICE_URL)' : state === 'error' ? `The plate reader is not answering: ${message}` : state === 'ready' ? 'Reading plates on the cameras you see' : 'Plate boxes are on';
  return (
    <button onClick={() => setPlateBoxesEnabled(!enabled)} aria-pressed={enabled} title={note} data-testid="plate-boxes-toggle"
      className={cn('btn-ghost !px-3 !py-1.5 !rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap border', enabled ? 'bg-surface text-ink border-border shadow-xs' : 'text-ink-muted border-transparent')}>
      <ScanSearch className="w-3.5 h-3.5" strokeWidth={1.75} />
      <span className="hidden sm:inline">Plates</span>
      <span className={cn('w-1.5 h-1.5 rounded-full', !enabled ? 'bg-slate-400' : state === 'ready' ? 'bg-emerald-500' : state === 'unknown' ? 'bg-slate-400' : 'bg-amber-500')} />
    </button>
  );
}

/** One line on the Focus tile saying what the plate scan is doing, so "no boxes" is never a mystery. */
export function scanText(scan: TileScan): { text: string; warn: boolean } {
  switch (scan.kind) {
    case 'starting': return { text: 'Plate scan: starting…', warn: false };
    case 'no-picture': return { text: 'Plate scan: waiting for a picture from this camera', warn: false };
    case 'ok': return { text: `Plate scan ${new Date(scan.at).toLocaleTimeString()}: ${scan.count === 0 ? 'no plates found (too small, too far, or none in view)' : `${scan.count} plate${scan.count === 1 ? '' : 's'}`}`, warn: false };
    case 'blocked': return { text: "Plate scan blocked: the browser will not let the app read this stream's picture (cross-origin). Use the full-screen Plate check, or tell the developer.", warn: true };
    case 'not-configured': return { text: 'Plate scan off: the server has no plate reader (ANPR_SERVICE_URL)', warn: true };
    case 'error': return { text: `Plate reader error: ${scan.message}`, warn: true };
  }
}

function ScanChip({ scan }: { scan: TileScan }) {
  const { text, warn } = scanText(scan);
  return <p className={cn('absolute left-3 bottom-3 z-10 max-w-[70%] rounded-md px-2 py-1 text-[10px] leading-snug backdrop-blur', warn ? 'bg-amber-950/80 text-amber-200 border border-amber-500/40' : 'bg-black/60 text-white/75')} data-testid="plate-scan-status" role="status">{text}</p>;
}
