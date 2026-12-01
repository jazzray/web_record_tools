/**
 * Audio processing utilities for:
 * 1) Real-time VU level monitoring during recording
 * 2) Decoding WebM/MP4/MP3 audio blobs to 16kHz mono Float32Array for local Whisper
 * 3) Encoding 16kHz mono PCM slices to compact WAV blobs for chunked cloud Whisper APIs
 */

export async function decodeAudioTo16kMono(blob: Blob): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const audioCtx = new AudioContext({ sampleRate: 16000 });
  try {
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
    const numChannels = audioBuffer.numberOfChannels;
    const length = audioBuffer.length;

    if (numChannels === 1) {
      return new Float32Array(audioBuffer.getChannelData(0));
    }

    // Downmix multi-channel audio to mono
    const mono = new Float32Array(length);
    for (let ch = 0; ch < numChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        mono[i] += channelData[i] / numChannels;
      }
    }
    return mono;
  } finally {
    await audioCtx.close().catch(() => {});
  }
}

export function encodeFloat32ToWavBlob(samples: Float32Array, sampleRate = 16000): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Splits a long audio recording into ~10-minute 16kHz mono WAV chunks (~19MB each),
 * safely staying beneath OpenAI / Groq Whisper's 25MB upload limit.
 */
export async function sliceAudioForCloudApi(
  blob: Blob,
  chunkDurationSec = 600
): Promise<Array<{ blob: Blob; offsetSec: number; fileName: string }>> {
  const MAX_DIRECT_BYTES = 22 * 1024 * 1024;
  if (blob.size <= MAX_DIRECT_BYTES && blob.type.startsWith('audio/')) {
    const ext = blob.type.includes('mp4')
      ? 'm4a'
      : blob.type.includes('mpeg')
        ? 'mp3'
        : blob.type.includes('wav')
          ? 'wav'
          : 'webm';
    return [{ blob, offsetSec: 0, fileName: `audio.${ext}` }];
  }

  const samples = await decodeAudioTo16kMono(blob);
  const sampleRate = 16000;
  const samplesPerChunk = chunkDurationSec * sampleRate;
  const chunks: Array<{ blob: Blob; offsetSec: number; fileName: string }> = [];

  for (let start = 0, idx = 0; start < samples.length; start += samplesPerChunk, idx++) {
    const slice = samples.subarray(start, Math.min(samples.length, start + samplesPerChunk));
    chunks.push({
      blob: encodeFloat32ToWavBlob(slice, sampleRate),
      offsetSec: start / sampleRate,
      fileName: `chunk_${idx}.wav`,
    });
  }

  return chunks;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Base64 轉換失敗'));
    reader.readAsDataURL(blob);
  });
}

export class AudioLevelMonitor {
  private analyser: AnalyserNode;
  private data: Uint8Array<ArrayBuffer>;

  constructor(audioCtx: AudioContext, source: AudioNode) {
    this.analyser = audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.75;
    source.connect(this.analyser);
    this.data = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
  }

  /** Returns normalized RMS volume 0..1 */
  getLevel(): number {
    this.analyser.getByteTimeDomainData(this.data);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = (this.data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.data.length);
    return Math.min(1, rms * 3.2);
  }
}
