/** What the screens need to draw a plate read: where it was, how well it was read, and the plate cut out of the picture. */
export type PlateReadability = 'good' | 'marginal' | 'poor';

export interface PlateView {
  plate: string;
  confidence: number;
  formatValid?: boolean;
  /** Left, top, right, bottom as fractions (0-1) of the picture. */
  box?: [number, number, number, number];
  widthPx?: number;
  readability?: PlateReadability;
  /** Base64 JPEG of the plate itself. */
  crop?: string;
}

/** Reads the `plate_reads` of an analysis answer without trusting its shape. */
export function platesFromAnswer(d: unknown): PlateView[] {
  const list = (d as { plate_reads?: unknown } | null)?.plate_reads;
  if (!Array.isArray(list)) return [];
  const out: PlateView[] = [];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    if (typeof x.plate !== 'string' || !x.plate) continue;
    const box = Array.isArray(x.box) && x.box.length === 4 && x.box.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (x.box as [number, number, number, number]) : undefined;
    out.push({
      plate: x.plate, confidence: Number(x.confidence) || 0, formatValid: x.formatValid === true,
      ...(box ? { box } : {}),
      ...(typeof x.widthPx === 'number' ? { widthPx: x.widthPx } : {}),
      ...(x.readability === 'good' || x.readability === 'marginal' || x.readability === 'poor' ? { readability: x.readability } : {}),
      ...(typeof x.crop === 'string' && x.crop ? { crop: x.crop } : {}),
    });
  }
  return out;
}

/**
 * Where a picture of `aspect` (width / height) lands inside a box of `cw` x `ch` when it is shown "contain" (whole picture, bars at the
 * sides or top): boxes given as fractions of the picture are drawn inside this rectangle, so they sit on the plate however the window is sized.
 */
export function containRect(cw: number, ch: number, aspect: number): { left: number; top: number; width: number; height: number } {
  if (!(cw > 0) || !(ch > 0) || !(aspect > 0)) return { left: 0, top: 0, width: Math.max(0, cw), height: Math.max(0, ch) };
  const boxAspect = cw / ch;
  if (aspect > boxAspect) { const height = cw / aspect; return { left: 0, top: (ch - height) / 2, width: cw, height }; }
  const width = ch * aspect;
  return { left: (cw - width) / 2, top: 0, width, height: ch };
}

/**
 * The same, for a picture shown "cover" (`object-cover`: it fills the box and the overflow is cropped, as in the Feed tiles). The rectangle
 * can be larger than the box, with negative offsets; a box given as fractions of the picture lands on the plate only with this mapping.
 */
export function coverRect(cw: number, ch: number, aspect: number): { left: number; top: number; width: number; height: number } {
  if (!(cw > 0) || !(ch > 0) || !(aspect > 0)) return { left: 0, top: 0, width: Math.max(0, cw), height: Math.max(0, ch) };
  if (aspect > cw / ch) { const width = ch * aspect; return { left: (cw - width) / 2, top: 0, width, height: ch }; }
  const height = cw / aspect;
  return { left: 0, top: (ch - height) / 2, width: cw, height };
}

/** Keeps the latest read of each plate, newest first, at most `max` plates: the feed beside the picture. */
export function mergeFeed(feed: Array<PlateView & { at: number }>, reads: PlateView[], at: number, max = 8): Array<PlateView & { at: number }> {
  const seen = new Set(reads.map((r) => r.plate));
  const mine = reads.map((r) => ({ ...r, at }));
  // A read without a crop must not wipe the crop kept from an earlier, better read of the same plate.
  const keep = feed.filter((f) => !seen.has(f.plate));
  const withOldCrop = mine.map((m) => (m.crop ? m : { ...m, crop: feed.find((f) => f.plate === m.plate)?.crop }));
  return [...withOldCrop, ...keep].slice(0, max);
}

export const readabilityLabel = (r?: PlateReadability) => (r === 'good' ? 'clear' : r === 'marginal' ? 'borderline' : r === 'poor' ? 'too small' : '');
