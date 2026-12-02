import { describe, expect, it } from 'vitest';
import { computeFrameDiff, shouldCaptureSlideChange } from '../lib/frameDetector';

function makeSolidFrame(luma: number, pixels = 16): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(pixels * 4);
  for (let i = 0; i < pixels * 4; i += 4) {
    buf[i] = luma;
    buf[i + 1] = luma;
    buf[i + 2] = luma;
    buf[i + 3] = 255;
  }
  return buf;
}

describe('frameDetector slide change detection', () => {
  it('captures the first frame immediately when no previous capture exists', () => {
    const first = makeSolidFrame(50);
    const res = shouldCaptureSlideChange(null, first, 3.5, -999, 6, 'medium');
    expect(res.shouldCapture).toBe(true);
    expect(res.diffScore).toBe(1);
  });

  it('catches gradual cumulative changes against the last captured frame', () => {
    const captured = makeSolidFrame(0);
    // Small incremental step (~3.9% luminance shift) stays below medium threshold (8%)
    const step1 = makeSolidFrame(10);
    expect(computeFrameDiff(captured, step1)).toBeLessThan(0.08);
    expect(shouldCaptureSlideChange(captured, step1, 10, 0, 6, 'medium').shouldCapture).toBe(false);

    // Continued gradual motion (~9.8% total shift from last captured frame) triggers capture
    const step3 = makeSolidFrame(25);
    const res = shouldCaptureSlideChange(captured, step3, 17, 0, 6, 'medium');
    expect(res.diffScore).toBeGreaterThanOrEqual(0.08);
    expect(res.shouldCapture).toBe(true);
  });

  it('respects minimum cooldown even when frame changes sharply', () => {
    const captured = makeSolidFrame(0);
    const changed = makeSolidFrame(200);
    expect(shouldCaptureSlideChange(captured, changed, 3, 0, 6, 'medium').shouldCapture).toBe(false);
    expect(shouldCaptureSlideChange(captured, changed, 6, 0, 6, 'medium').shouldCapture).toBe(true);
  });
});
