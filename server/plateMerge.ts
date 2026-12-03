import type { PlateRead } from './anprClient';
import { boxFractions, readabilityOf, type Readability } from './plateReadability';

export type PlateSource = 'anpr' | 'gemini' | 'gemini-fallback';

/** One plate read as it is stored with a log entry. The extras are what the screens need to show where and how well it was read. */
export interface StoredPlateRead {
  plate: string; confidence: number; formatValid: boolean; corrected: boolean;
  /** Left, top, right, bottom as fractions of the picture the plate was read from. */
  box?: [number, number, number, number];
  widthPx?: number;
  readability?: Readability;
  /** The plate cut out of the picture, base64 JPEG (kept for the few most confident reads of a frame). */
  crop?: string;
}

/** Crops are stored with a log document, so only the most confident reads of a frame keep theirs. */
export const MAX_STORED_CROPS = 3;

export interface MergedPlates {
  plates: string[];
  reads: StoredPlateRead[];
  source: PlateSource;
}

const clean = (p: string) => String(p).toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Decides which plates a frame reports.
 *
 * - ANPR configured and answered: its plates are the plates — even if that is
 *   none. A general vision model asked for plates will happily invent
 *   plausible-looking ones, which is exactly what a watchlist alert must not
 *   be built on.
 * - ANPR not configured: Gemini's plates, as before.
 * - ANPR configured but failed (service down / timeout): fall back to
 *   Gemini's plates and say so, rather than silently losing plate reads.
 */
export function mergePlates(geminiPlates: string[], anpr: { reads: PlateRead[] } | { error: unknown } | null): MergedPlates {
  if (anpr && 'reads' in anpr) {
    const withCrop = new Set([...anpr.reads].sort((a, b) => b.confidence - a.confidence).slice(0, MAX_STORED_CROPS));
    const reads: StoredPlateRead[] = anpr.reads.map((r) => ({
      plate: clean(r.text), confidence: r.confidence, formatValid: r.formatValid, corrected: r.corrected,
      ...(r.imageWidth && r.imageHeight ? { box: boxFractions(r.bbox, r.imageWidth, r.imageHeight) } : {}),
      ...(r.widthPx !== undefined ? { widthPx: r.widthPx, readability: readabilityOf(r.widthPx) } : {}),
      ...(r.crop && withCrop.has(r) ? { crop: r.crop } : {}),
    }));
    return { plates: [...new Set(reads.map((r) => r.plate).filter(Boolean))], reads, source: 'anpr' };
  }
  const plates = [...new Set(geminiPlates.map(clean).filter(Boolean))];
  return { plates, reads: [], source: anpr ? 'gemini-fallback' : 'gemini' };
}
