import type {
  BookmarkRecord,
  KeyframeRecord,
  RecordingPreset,
  SensitivityLevel,
  SessionRecord,
  SessionType,
} from '../types';
import { AudioLevelMonitor } from './audioUtils';
import { db } from './db';
import { formatTime, generateId } from './format';
import { captureVideoSnapshot, SlideChangeDetector } from './frameDetector';
import {
  clearActiveRecordingMeta,
  createMediaChunkWriter,
  markActiveRecordingMeta,
  saveMediaBlob,
  type ChunkWriter,
} from './opfs';
import { patchWebmDuration } from './webmDuration';

export interface StartRecordingConfig {
  title: string;
  type: SessionType;
  preset: RecordingPreset;
  language: string;
  includeMic: boolean;
  autoCaptureSlides: boolean;
  slideSensitivity: SensitivityLevel;
  previewVideoEl: HTMLVideoElement;
  onKeyframeCaptured: (kf: KeyframeRecord) => void;
  onBookmarkAdded: (bm: BookmarkRecord) => void;
  onStatsUpdate: (stats: RecordingLiveStats) => void;
  onStreamEndedByBrowser: () => void;
}

export interface RecordingLiveStats {
  elapsedSec: number;
  writtenBytes: number;
  systemAudioLevel: number;
  micAudioLevel: number;
  hasSystemAudio: boolean;
  hasMicAudio: boolean;
}

function pickSupportedMimeType(candidates: string[]): string {
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function getPresetParams(preset: RecordingPreset) {
  if (preset === 'hd-1080p') {
    return {
      width: 1920,
      height: 1080,
      frameRate: 30,
      videoBitsPerSecond: 2_500_000,
      audioBitsPerSecond: 96_000,
      recordVideo: true,
    };
  }
  if (preset === 'audio-slides') {
    return {
      width: 1280,
      height: 720,
      frameRate: 5,
      videoBitsPerSecond: 0,
      audioBitsPerSecond: 64_000,
      recordVideo: false,
    };
  }
  // course-720p (default: crisp slides & code with compact file size)
  return {
    width: 1280,
    height: 720,
    frameRate: 15,
    videoBitsPerSecond: 900_000,
    audioBitsPerSecond: 64_000,
    recordVideo: true,
  };
}

export class RecordingController {
  private sessionId = '';
  private title = '';
  private type: SessionType = 'course';
  private preset: RecordingPreset = 'course-720p';
  private language = 'zh';
  private startedAt = 0;

  private displayStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private mixedAudioStream: MediaStream | null = null;
  private combinedStream: MediaStream | null = null;

  private videoRecorder: MediaRecorder | null = null;
  private audioRecorder: MediaRecorder | null = null;
  private videoWriter: ChunkWriter | null = null;
  private audioWriter: ChunkWriter | null = null;
  private videoMimeType = '';
  private audioMimeType = '';
  private videoFileName = '';
  private audioFileName = '';

  private sysMonitor: AudioLevelMonitor | null = null;
  private micMonitor: AudioLevelMonitor | null = null;
  private hasSystemAudio = false;
  private hasMicAudio = false;

  private previewVideoEl: HTMLVideoElement | null = null;
  private imageCapture: { grabFrame: () => Promise<ImageBitmap> } | null = null;
  private slideDetector = new SlideChangeDetector(6);
  private autoCaptureSlides = true;
  private slideSensitivity: SensitivityLevel = 'medium';

  private isPaused = false;
  private accumulatedMs = 0;
  private lastResumedAt = 0;
  private statsTimer: number | null = null;
  private slideTimer: number | null = null;
  private slideTimerWorker: Worker | null = null;
  private slideTimerWorkerUrl: string | null = null;
  private isInspectingSlide = false;
  private isStopping = false;

  private keyframes: KeyframeRecord[] = [];
  private bookmarks: BookmarkRecord[] = [];
  private onKeyframeCaptured?: (kf: KeyframeRecord) => void;
  private onBookmarkAdded?: (bm: BookmarkRecord) => void;

  async start(config: StartRecordingConfig): Promise<{
    sessionId: string;
    hasSystemAudio: boolean;
    hasMicAudio: boolean;
  }> {
    this.sessionId = generateId('sess');
    this.title = config.title.trim() || `未命名${config.type === 'course' ? '課程' : '會議'}`;
    this.type = config.type;
    this.preset = config.preset;
    this.language = config.language;
    this.autoCaptureSlides = config.autoCaptureSlides;
    this.slideSensitivity = config.slideSensitivity;
    this.previewVideoEl = config.previewVideoEl;
    this.onKeyframeCaptured = config.onKeyframeCaptured;
    this.onBookmarkAdded = config.onBookmarkAdded;
    this.keyframes = [];
    this.bookmarks = [];
    this.slideDetector.reset();

    const params = getPresetParams(config.preset);

    // 1. Capture screen / tab video + system/tab audio
    this.displayStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        width: { ideal: params.width },
        height: { ideal: params.height },
        frameRate: { ideal: params.frameRate, max: params.frameRate },
      },
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      } as MediaTrackConstraints,
      // Prefer capturing another browser tab smoothly (Chrome/Edge)
      // @ts-expect-error Chrome-specific display media hints
      preferCurrentTab: false,
      selfBrowserSurface: 'exclude',
      systemAudio: 'include',
    });

    // 2. Optionally capture microphone
    if (config.includeMic) {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        this.micStream = null;
      }
    }

    // 3. Mix display audio + mic audio via Web Audio API
    const displayAudioTracks = this.displayStream.getAudioTracks();
    const micAudioTracks = this.micStream?.getAudioTracks() ?? [];
    this.hasSystemAudio = displayAudioTracks.length > 0;
    this.hasMicAudio = micAudioTracks.length > 0;

    this.audioCtx = new AudioContext();
    const destination = this.audioCtx.createMediaStreamDestination();

    if (this.hasSystemAudio) {
      const sysSrc = this.audioCtx.createMediaStreamSource(new MediaStream(displayAudioTracks));
      const sysGain = this.audioCtx.createGain();
      sysGain.gain.value = 1.0;
      sysSrc.connect(sysGain);
      sysGain.connect(destination);
      this.sysMonitor = new AudioLevelMonitor(this.audioCtx, sysGain);
    }

    if (this.hasMicAudio) {
      const micSrc = this.audioCtx.createMediaStreamSource(new MediaStream(micAudioTracks));
      const micGain = this.audioCtx.createGain();
      micGain.gain.value = 1.0;
      micSrc.connect(micGain);
      micGain.connect(destination);
      this.micMonitor = new AudioLevelMonitor(this.audioCtx, micGain);
    }

    this.mixedAudioStream = destination.stream;

    // Attach preview video & initialize ImageCapture for background-tab-safe frame grabbing
    this.previewVideoEl.srcObject = this.displayStream;
    this.previewVideoEl.muted = true;
    await this.previewVideoEl.play().catch(() => {});

    this.imageCapture = null;
    const captureVideoTrack = this.displayStream.getVideoTracks()[0];
    const ImageCaptureCtor = (
      globalThis as unknown as {
        ImageCapture?: new (track: MediaStreamTrack) => { grabFrame: () => Promise<ImageBitmap> };
      }
    ).ImageCapture;
    if (captureVideoTrack && ImageCaptureCtor) {
      try {
        this.imageCapture = new ImageCaptureCtor(captureVideoTrack);
      } catch {
        this.imageCapture = null;
      }
    }

    // 4. Prepare OPFS crash-safe streaming chunk writers
    this.videoMimeType = pickSupportedMimeType([
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ]);
    this.audioMimeType = pickSupportedMimeType([
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
    ]);

    this.videoFileName = params.recordVideo ? `${this.sessionId}_video.webm` : '';
    this.audioFileName = `${this.sessionId}_audio.webm`;

    if (params.recordVideo) {
      this.videoWriter = await createMediaChunkWriter(
        this.sessionId,
        'video',
        this.videoFileName,
        this.videoMimeType || 'video/webm'
      );
    }

    if (this.hasSystemAudio || this.hasMicAudio) {
      this.audioWriter = await createMediaChunkWriter(
        this.sessionId,
        'audio',
        this.audioFileName,
        this.audioMimeType || 'audio/webm'
      );
    }

    this.startedAt = Date.now();
    this.lastResumedAt = this.startedAt;
    this.accumulatedMs = 0;
    this.isPaused = false;
    this.isStopping = false;

    markActiveRecordingMeta({
      sessionId: this.sessionId,
      title: this.title,
      type: this.type,
      startedAt: this.startedAt,
      videoFileName: this.videoFileName,
      audioFileName: this.audioFileName,
      hasVideo: params.recordVideo,
    });

    // 5. Start dual MediaRecorders (video+audio for replay + lightweight audio-only for fast AI transcription)
    if (params.recordVideo && this.videoWriter) {
      const tracks: MediaStreamTrack[] = [...this.displayStream.getVideoTracks()];
      if (this.hasSystemAudio || this.hasMicAudio) {
        tracks.push(...this.mixedAudioStream.getAudioTracks());
      }
      this.combinedStream = new MediaStream(tracks);
      this.videoRecorder = new MediaRecorder(this.combinedStream, {
        ...(this.videoMimeType ? { mimeType: this.videoMimeType } : {}),
        videoBitsPerSecond: params.videoBitsPerSecond,
        audioBitsPerSecond: params.audioBitsPerSecond,
      });
      this.videoRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          void this.videoWriter?.append(ev.data);
        }
      };
      this.videoRecorder.start(5000);
    }

    if ((this.hasSystemAudio || this.hasMicAudio) && this.audioWriter) {
      this.audioRecorder = new MediaRecorder(this.mixedAudioStream, {
        ...(this.audioMimeType ? { mimeType: this.audioMimeType } : {}),
        audioBitsPerSecond: params.audioBitsPerSecond,
      });
      this.audioRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          void this.audioWriter?.append(ev.data);
        }
      };
      this.audioRecorder.start(5000);
    }

    // Listen for user clicking browser's native "Stop sharing" button
    const videoTrack = this.displayStream.getVideoTracks()[0];
    if (videoTrack) {
      videoTrack.addEventListener('ended', () => {
        if (!this.isStopping) {
          config.onStreamEndedByBrowser();
        }
      });
    }

    // 6. Start live stats & slide-change detection timers
    this.statsTimer = window.setInterval(() => {
      onStatsTick();
    }, 250);

    const onStatsTick = () => {
      const elapsedSec = this.getElapsedSec();
      const writtenBytes =
        (this.videoWriter?.getWrittenBytes() ?? 0) + (this.audioWriter?.getWrittenBytes() ?? 0);
      config.onStatsUpdate({
        elapsedSec,
        writtenBytes,
        systemAudioLevel: this.isPaused ? 0 : (this.sysMonitor?.getLevel() ?? 0),
        micAudioLevel: this.isPaused ? 0 : (this.micMonitor?.getLevel() ?? 0),
        hasSystemAudio: this.hasSystemAudio,
        hasMicAudio: this.hasMicAudio,
      });
    };

    const onSlideTick = () => {
      if (!this.autoCaptureSlides || this.isPaused || this.isStopping || this.isInspectingSlide) {
        return;
      }
      this.isInspectingSlide = true;
      void this.inspectLiveSlide()
        .then((kf) => {
          if (kf) {
            this.keyframes.push(kf);
            void db.keyframes.put(kf);
            this.onKeyframeCaptured?.(kf);
          }
        })
        .finally(() => {
          this.isInspectingSlide = false;
        });
    };

    // Use a lightweight Web Worker timer so Chrome does not throttle slide checks in background tabs
    this.startSlideTimer(onSlideTick, 3500);

    return {
      sessionId: this.sessionId,
      hasSystemAudio: this.hasSystemAudio,
      hasMicAudio: this.hasMicAudio,
    };
  }

  private startSlideTimer(onTick: () => void, intervalMs: number): void {
    this.stopSlideTimer();
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      try {
        const code = `const id = setInterval(() => postMessage(0), ${intervalMs}); onmessage = () => { clearInterval(id); close(); };`;
        const blob = new Blob([code], { type: 'application/javascript' });
        this.slideTimerWorkerUrl = URL.createObjectURL(blob);
        this.slideTimerWorker = new Worker(this.slideTimerWorkerUrl);
        this.slideTimerWorker.onmessage = () => onTick();
        return;
      } catch {
        this.stopSlideTimer();
      }
    }
    this.slideTimer = window.setInterval(onTick, intervalMs);
  }

  private stopSlideTimer(): void {
    if (this.slideTimerWorker) {
      try {
        this.slideTimerWorker.postMessage('stop');
        this.slideTimerWorker.terminate();
      } catch {
        // ignore
      }
      this.slideTimerWorker = null;
    }
    if (this.slideTimerWorkerUrl) {
      URL.revokeObjectURL(this.slideTimerWorkerUrl);
      this.slideTimerWorkerUrl = null;
    }
    if (this.slideTimer !== null) {
      clearInterval(this.slideTimer);
      this.slideTimer = null;
    }
  }

  private async grabLiveBitmap(): Promise<ImageBitmap | null> {
    if (!this.imageCapture) return null;
    const videoTrack = this.displayStream?.getVideoTracks()[0];
    if (!videoTrack || videoTrack.readyState !== 'live') return null;
    try {
      return await this.imageCapture.grabFrame();
    } catch {
      return null;
    }
  }

  private async inspectLiveSlide(): Promise<KeyframeRecord | null> {
    const elapsedSec = this.getElapsedSec();
    const bitmap = await this.grabLiveBitmap();
    if (bitmap) {
      try {
        return await this.slideDetector.inspectFrame(
          bitmap,
          elapsedSec,
          this.slideSensitivity,
          this.sessionId
        );
      } finally {
        bitmap.close();
      }
    }
    if (!this.previewVideoEl) return null;
    return this.slideDetector.inspect(
      this.previewVideoEl,
      elapsedSec,
      this.slideSensitivity,
      this.sessionId
    );
  }

  private async captureLiveSnapshot(): Promise<{ blob: Blob; width: number; height: number } | null> {
    const bitmap = await this.grabLiveBitmap();
    if (bitmap) {
      try {
        return await captureVideoSnapshot(bitmap);
      } finally {
        bitmap.close();
      }
    }
    if (!this.previewVideoEl) return null;
    return captureVideoSnapshot(this.previewVideoEl);
  }

  getElapsedSec(): number {
    const runningMs = this.isPaused ? 0 : Date.now() - this.lastResumedAt;
    return Math.max(0, (this.accumulatedMs + runningMs) / 1000);
  }

  pause(): void {
    if (this.isPaused) return;
    this.accumulatedMs += Date.now() - this.lastResumedAt;
    this.isPaused = true;
    if (this.videoRecorder?.state === 'recording') this.videoRecorder.pause();
    if (this.audioRecorder?.state === 'recording') this.audioRecorder.pause();
  }

  resume(): void {
    if (!this.isPaused) return;
    this.lastResumedAt = Date.now();
    this.isPaused = false;
    if (this.videoRecorder?.state === 'paused') this.videoRecorder.resume();
    if (this.audioRecorder?.state === 'paused') this.audioRecorder.resume();
  }

  async captureManualKeyframe(label?: string): Promise<KeyframeRecord | null> {
    const snap = await this.captureLiveSnapshot();
    if (!snap) return null;

    const elapsedSec = Math.round(this.getElapsedSec() * 10) / 10;
    const kf: KeyframeRecord = {
      id: generateId('kf'),
      sessionId: this.sessionId,
      timestampSec: elapsedSec,
      source: 'manual',
      label: label?.trim() || `手動截圖 ${formatTime(elapsedSec)}`,
      diffScore: 1,
      mimeType: 'image/jpeg',
      blob: snap.blob,
      width: snap.width,
      height: snap.height,
    };
    this.keyframes.push(kf);
    await db.keyframes.put(kf);
    this.onKeyframeCaptured?.(kf);
    return kf;
  }

  async addBookmark(note: string, captureFrame = true): Promise<BookmarkRecord> {
    const elapsedSec = Math.round(this.getElapsedSec() * 10) / 10;
    let keyframeId: string | undefined;

    if (captureFrame) {
      const snap = await this.captureLiveSnapshot();
      if (snap) {
        const kf: KeyframeRecord = {
          id: generateId('kf'),
          sessionId: this.sessionId,
          timestampSec: elapsedSec,
          source: 'bookmark',
          label: note.trim() ? `書籤：${note.trim().slice(0, 32)}` : `重點書籤 ${formatTime(elapsedSec)}`,
          diffScore: 1,
          mimeType: 'image/jpeg',
          blob: snap.blob,
          width: snap.width,
          height: snap.height,
        };
        this.keyframes.push(kf);
        await db.keyframes.put(kf);
        this.onKeyframeCaptured?.(kf);
        keyframeId = kf.id;
      }
    }

    const bm: BookmarkRecord = {
      id: generateId('bm'),
      sessionId: this.sessionId,
      timestampSec: elapsedSec,
      note: note.trim() || `重點標記 (${formatTime(elapsedSec)})`,
      keyframeId,
      createdAt: Date.now(),
    };
    this.bookmarks.push(bm);
    await db.bookmarks.put(bm);
    this.onBookmarkAdded?.(bm);
    return bm;
  }

  async stopAndSave(finalTitle?: string): Promise<SessionRecord> {
    this.isStopping = true;
    const totalDurationSec = Math.max(1, Math.round(this.getElapsedSec() * 10) / 10);

    if (this.statsTimer !== null) {
      clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.stopSlideTimer();
    this.imageCapture = null;

    const stopRecorder = (rec: MediaRecorder | null) =>
      new Promise<void>((resolve) => {
        if (!rec || rec.state === 'inactive') {
          resolve();
          return;
        }
        rec.addEventListener('stop', () => resolve(), { once: true });
        try {
          rec.stop();
        } catch {
          resolve();
        }
      });

    await Promise.all([stopRecorder(this.videoRecorder), stopRecorder(this.audioRecorder)]);

    // Stop media tracks cleanly
    this.displayStream?.getTracks().forEach((t) => t.stop());
    this.micStream?.getTracks().forEach((t) => t.stop());
    if (this.previewVideoEl) {
      this.previewVideoEl.srcObject = null;
    }
    await this.audioCtx?.close().catch(() => {});

    let videoSizeBytes = 0;
    let audioSizeBytes = 0;
    let storageMode: 'opfs' | 'idb' = this.videoWriter?.storageMode ?? this.audioWriter?.storageMode ?? 'idb';

    if (this.videoWriter) {
      const { blob } = await this.videoWriter.finalize();
      // Patch WebM duration metadata so playback seeking works reliably
      const patched = await patchWebmDuration(blob, totalDurationSec * 1000);
      storageMode = await saveMediaBlob(this.sessionId, 'video', this.videoFileName, patched);
      videoSizeBytes = patched.size;
    }

    if (this.audioWriter) {
      const { blob } = await this.audioWriter.finalize();
      const patched = await patchWebmDuration(blob, totalDurationSec * 1000);
      const audioMode = await saveMediaBlob(this.sessionId, 'audio', this.audioFileName, patched);
      if (!this.videoWriter) storageMode = audioMode;
      audioSizeBytes = patched.size;
    }

    const session: SessionRecord = {
      id: this.sessionId,
      title: finalTitle?.trim() || this.title,
      type: this.type,
      createdAt: this.startedAt,
      updatedAt: Date.now(),
      durationSec: totalDurationSec,
      preset: this.preset,
      videoMimeType: this.videoMimeType || 'video/webm',
      audioMimeType: this.audioMimeType || 'audio/webm',
      videoSizeBytes,
      audioSizeBytes,
      hasVideo: videoSizeBytes > 0,
      hasAudio: audioSizeBytes > 0,
      storageMode,
      videoFileName: videoSizeBytes > 0 ? this.videoFileName : '',
      audioFileName: audioSizeBytes > 0 ? this.audioFileName : '',
      language: this.language,
      tags: [],
      hasTranscript: false,
      hasSummary: false,
      keyframeCount: this.keyframes.length,
      bookmarkCount: this.bookmarks.length,
    };

    await db.sessions.put(session);
    clearActiveRecordingMeta();
    return session;
  }
}
