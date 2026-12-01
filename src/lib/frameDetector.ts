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

export async function captureVideoSnapshot(
  video: HTMLVideoElement,
  maxWidth = 1280,
  quality = 0.82
): Promise<{ blob: Blob; width: number; height: number } | null> {
  if (!video.videoWidth || !video.videoHeight) return null;

  const scale = Math.min(1, maxWidth / video.videoWidth);
  const width = Math.max(1, Math.round(video.videoWidth * scale));
  const height = Math.max(1, Math.round(video.videoHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, width, height);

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
  private lastSample: Uint8ClampedArray | null = null;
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
    this.lastSample = null;
    this.lastCapturedAtSec = -999;
  }

  async inspect(
    video: HTMLVideoElement,
    elapsedSec: number,
    sensitivity: SensitivityLevel,
    sessionId: string
  ): Promise<KeyframeRecord | null> {
    if (!this.diffCtx || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      return null;
    }

    this.diffCtx.drawImage(video, 0, 0, DIFF_WIDTH, DIFF_HEIGHT);
    const currSample = this.diffCtx.getImageData(0, 0, DIFF_WIDTH, DIFF_HEIGHT).data;

    let diffScore = 1;
    let shouldCapture = false;

    if (!this.lastSample) {
      shouldCapture = true;
    } else {
      diffScore = computeFrameDiff(this.lastSample, currSample);
      const threshold = SENSITIVITY_THRESHOLDS[sensitivity];
      if (diffScore >= threshold && elapsedSec - this.lastCapturedAtSec >= this.minCooldownSec) {
        shouldCapture = true;
      }
    }

    this.lastSample = new Uint8ClampedArray(currSample);

    if (!shouldCapture) return null;

    const snap = await captureVideoSnapshot(video);
    if (!snap) return null;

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
