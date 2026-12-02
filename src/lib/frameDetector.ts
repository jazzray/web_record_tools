import type { KeyframeRecord, SensitivityLevel } from '../types';
import { formatTime, generateId } from './format';

const DIFF_WIDTH = 160;
const DIFF_HEIGHT = 90;

export const SENSITIVITY_THRESHOLDS: Record<SensitivityLevel, number> = {
  low: 0.14, // major slide transitions only
  medium: 0.08, // balanced for slides + IDE tab switches
  high: 0.04, // catches incremental code scrolling / annotations
};

/**
 * Computes normalized Mean Absolute Difference (0..1) between two equal-sized RGBA buffers.
 * Uses luminance weighting to stay robust against subtle video codec chroma noise.
 */
export function computeFrameDiff(prev: Uint8ClampedArray, curr: Uint8ClampedArray): number {
  const len = Math.min(prev.length, curr.length);
  if (len === 0) return 0;

  let totalDiff = 0;
  let pixels = 0;

  for (let i = 0; i < len; i += 4) {
    const lumPrev = prev[i] * 0.299 + prev[i + 1] * 0.587 + prev[i + 2] * 0.114;
    const lumCurr = curr[i] * 0.299 + curr[i + 1] * 0.587 + curr[i + 2] * 0.114;
    totalDiff += Math.abs(lumPrev - lumCurr);
    pixels += 1;
  }

  return pixels > 0 ? totalDiff / (pixels * 255) : 0;
}

export type FrameSource = HTMLVideoElement | ImageBitmap;

function getFrameDimensions(source: FrameSource): { width: number; height: number } {
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    return { width: source.width, height: source.height };
  }
  const video = source as HTMLVideoElement;
  if (video.readyState < 2) {
    return { width: 0, height: 0 };
  }
  return { width: video.videoWidth, height: video.videoHeight };
}

export function shouldCaptureSlideChange(
  lastCapturedSample: Uint8ClampedArray | null,
  currSample: Uint8ClampedArray,
  elapsedSec: number,
  lastCapturedAtSec: number,
  minCooldownSec: number,
  sensitivity: SensitivityLevel
): { shouldCapture: boolean; diffScore: number } {
  if (!lastCapturedSample) {
    return { shouldCapture: true, diffScore: 1 };
  }
  const diffScore = computeFrameDiff(lastCapturedSample, currSample);
  const threshold = SENSITIVITY_THRESHOLDS[sensitivity];
  const shouldCapture =
    diffScore >= threshold && elapsedSec - lastCapturedAtSec >= minCooldownSec;
  return { shouldCapture, diffScore };
}

export async function captureVideoSnapshot(
  source: FrameSource,
  maxWidth = 1280,
  quality = 0.82
): Promise<{ blob: Blob; width: number; height: number } | null> {
  const { width: srcWidth, height: srcHeight } = getFrameDimensions(source);
  if (!srcWidth || !srcHeight) return null;

  const scale = Math.min(1, maxWidth / srcWidth);
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(source, 0, 0, width, height);

  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          resolve(null);
          return;
        }
        resolve({ blob, width, height });
      },
      'image/jpeg',
      quality
    );
  });
}

export class SlideChangeDetector {
  private diffCanvas: HTMLCanvasElement;
  private diffCtx: CanvasRenderingContext2D | null;
  private lastCapturedSample: Uint8ClampedArray | null = null;
  private lastCapturedAtSec = -999;
  private minCooldownSec: number;

  constructor(minCooldownSec = 6) {
    this.diffCanvas = document.createElement('canvas');
    this.diffCanvas.width = DIFF_WIDTH;
    this.diffCanvas.height = DIFF_HEIGHT;
    this.diffCtx = this.diffCanvas.getContext('2d', { willReadFrequently: true });
    this.minCooldownSec = minCooldownSec;
  }

  reset(): void {
    this.lastCapturedSample = null;
    this.lastCapturedAtSec = -999;
  }

  async inspect(
    video: HTMLVideoElement,
    elapsedSec: number,
    sensitivity: SensitivityLevel,
    sessionId: string
  ): Promise<KeyframeRecord | null> {
    return this.inspectFrame(video, elapsedSec, sensitivity, sessionId);
  }

  async inspectFrame(
    source: FrameSource,
    elapsedSec: number,
    sensitivity: SensitivityLevel,
    sessionId: string
  ): Promise<KeyframeRecord | null> {
    const { width: srcWidth, height: srcHeight } = getFrameDimensions(source);
    if (!this.diffCtx || !srcWidth || !srcHeight) {
      return null;
    }

    this.diffCtx.drawImage(source, 0, 0, DIFF_WIDTH, DIFF_HEIGHT);
    const currSample = this.diffCtx.getImageData(0, 0, DIFF_WIDTH, DIFF_HEIGHT).data;

    // Compare against the last *captured* frame so gradual scrolling/motion cannot drift past the threshold
    const { shouldCapture, diffScore } = shouldCaptureSlideChange(
      this.lastCapturedSample,
      currSample,
      elapsedSec,
      this.lastCapturedAtSec,
      this.minCooldownSec,
      sensitivity
    );

    if (!shouldCapture) return null;

    const snap = await captureVideoSnapshot(source);
    if (!snap) return null;

    this.lastCapturedSample = new Uint8ClampedArray(currSample);
    this.lastCapturedAtSec = elapsedSec;
    return {
      id: generateId('kf'),
      sessionId,
      timestampSec: Math.round(elapsedSec * 10) / 10,
      source: 'auto-slide',
      label: `畫面切換 ${formatTime(elapsedSec)}`,
      diffScore: Math.round(diffScore * 1000) / 1000,
      mimeType: 'image/jpeg',
      blob: snap.blob,
      width: snap.width,
      height: snap.height,
    };
  }
}

/**
 * Scans an imported video Blob at fixed intervals and extracts distinct slide/scene keyframes.
 */
export async function extractKeyframesFromVideoBlob(
  videoBlob: Blob,
  sessionId: string,
  sensitivity: SensitivityLevel,
  onProgress?: (pct: number) => void
): Promise<{ keyframes: KeyframeRecord[]; durationSec: number }> {
  const url = URL.createObjectURL(videoBlob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('無法解析影片中繼資料'));
    });

    const durationSec = Number.isFinite(video.duration) ? video.duration : 0;
    if (durationSec <= 0 || !video.videoWidth) {
      return { keyframes: [], durationSec };
    }

    // Sample up to ~120 evenly-spaced points (at least every 5s, at most every 30s)
    const stepSec = Math.max(5, Math.min(30, Math.floor(durationSec / 100) || 5));
    const detector = new SlideChangeDetector(stepSec);
    const keyframes: KeyframeRecord[] = [];

    for (let t = 0; t < durationSec; t += stepSec) {
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = Math.min(t, Math.max(0, durationSec - 0.1));
      });

      const kf = await detector.inspect(video, t, sensitivity, sessionId);
      if (kf) {
        kf.source = 'imported';
        keyframes.push(kf);
      }
      onProgress?.(Math.min(100, Math.round((t / durationSec) * 100)));
    }

    onProgress?.(100);
    return { keyframes, durationSec };
  } finally {
    URL.revokeObjectURL(url);
  }
}
