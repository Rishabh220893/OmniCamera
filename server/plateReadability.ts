/**
 * Can this camera's picture be used for plate reading at all? Plate OCR needs pixels: a plate that is only a few dozen pixels wide
 * cannot be read by any model, however good. These are rules of thumb from how plate OCR models are trained, not measurements on this
 * deployment's cameras, so they are shown as guidance ("roughly") and are meant to be replaced by a measurement on real frames.
 */
export const PLATE_WIDTH_GOOD_PX = 100;
export const PLATE_WIDTH_MARGINAL_PX = 60;
/** The width the plate detector shrinks every picture to (anpr-service default detector: yolo-v9-t-640). */
export const DETECTOR_INPUT_PX = 640;

export type Readability = 'good' | 'marginal' | 'poor';

export function readabilityOf(widthPx: number): Readability {
  return widthPx >= PLATE_WIDTH_GOOD_PX ? 'good' : widthPx >= PLATE_WIDTH_MARGINAL_PX ? 'marginal' : 'poor';
}

export interface DiagnosedPlate {
  text: string;
  confidence: number;
  widthPx: number;
  heightPx: number;
  readability: Readability;
  /** Left, top, right, bottom as fractions (0-1) of the picture, for drawing the box over any size of the same picture. */
  box: [number, number, number, number];
  crop?: string;
}

export type VerdictLevel = 'readable' | 'marginal' | 'too-small' | 'none-found';

export interface FrameVerdict {
  level: VerdictLevel;
  headline: string;
  advice: string[];
}

/** Fractions of the picture for a pixel box; clamped, so a box a hair outside the picture still draws. */
export function boxFractions(bbox: [number, number, number, number], width: number, height: number): [number, number, number, number] {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  if (!width || !height) return [0, 0, 0, 0];
  return [c(bbox[0] / width), c(bbox[1] / height), c(bbox[2] / width), c(bbox[3] / height)];
}

/** What the picture, and the plates read in it, say about whether plate reading will work on this camera. */
export function assessFrame(frame: { width: number; height: number }, plates: Array<Pick<DiagnosedPlate, 'widthPx' | 'readability'>>): FrameVerdict {
  const advice: string[] = [];
  if (frame.width < 1280) {
    advice.push(`The picture is only ${frame.width}×${frame.height}. Check that this camera is read from its main stream, not a low-resolution sub-stream or a downscaled preview.`);
  }
  if (plates.length === 0) {
    // The detector looks at the picture shrunk to DETECTOR_INPUT_PX wide, so a plate has to survive that shrink.
    const shrink = Math.max(1, frame.width / DETECTOR_INPUT_PX);
    const needed = Math.ceil(shrink * 30);
    advice.push(`No plate was detected. If one is visible on screen, it is probably too small: at ${frame.width} px wide the detector sees the picture shrunk ${shrink.toFixed(1)}×, so a plate needs to be roughly ${needed}+ px wide to be found, and ${PLATE_WIDTH_GOOD_PX}+ px to be read reliably.`);
    advice.push('If no vehicle was in view, try again when one is close to the camera.');
    return { level: 'none-found', headline: 'No plate found in this picture', advice };
  }
  const widest = Math.max(...plates.map((p) => p.widthPx));
  const level = readabilityOf(widest);
  if (level === 'good') return { level: 'readable', headline: `Plates are readable here (widest ${widest} px)`, advice };
  if (level === 'marginal') {
    advice.push(`The widest plate is ${widest} px: readable but error-prone. Plates ${PLATE_WIDTH_GOOD_PX}+ px wide read reliably. A closer camera position, a zoom or a plate zone on this spot would help.`);
    return { level: 'marginal', headline: `Plates are borderline (widest ${widest} px)`, advice };
  }
  advice.push(`The widest plate is only ${widest} px: any reading is likely wrong. This view is too wide for plates; use a camera or zoom preset aimed at where vehicles pass slowly.`);
  return { level: 'too-small', headline: `Plates are too small to trust (widest ${widest} px)`, advice };
}
