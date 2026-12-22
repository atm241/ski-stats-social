export interface AdaptiveResolutionOptions {
  max: number;
  min: number;
  /** frames slower than this (ms, on average) lower the resolution */
  slowMs?: number;
}

/**
 * Keeps dragging smooth on a hot or slow device: when frames run long for a moment, draw fewer pixels.
 * Goes down in steps and only creeps back up after a long smooth stretch, so it doesn't flicker between sizes.
 */
export function createAdaptiveResolution({ max, min, slowMs = 24 }: AdaptiveResolutionOptions) {
  const WINDOW = 20;
  let ratio = max;
  let sum = 0;
  let n = 0;
  let smooth = 0;
  return {
    get ratio() {
      return ratio;
    },
    /** Feed each frame's length while drawing back to back. Returns true when the ratio changed. */
    frame(ms: number): boolean {
      if (ms <= 0 || ms >= 100) return false; // a pause or a hiccup, not the drawing speed
      sum += ms;
      if (++n < WINDOW) return false;
      const avg = sum / n;
      sum = n = 0;
      if (avg > slowMs && ratio > min) {
        ratio = Math.max(min, ratio * 0.8);
        smooth = 0;
        return true;
      }
      smooth = avg < slowMs * 0.75 ? smooth + 1 : 0;
      if (smooth >= 30 && ratio < max) {
        ratio = Math.min(max, ratio * 1.12);
        smooth = 0;
        return true;
      }
      return false;
    },
  };
}
