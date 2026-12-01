import { pipeline, env, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

// Always load models from Hugging Face Hub directly in the browser (no local /models path needed)
env.allowLocalModels = false;
env.useBrowserCache = true;

let cachedPipeline: AutomaticSpeechRecognitionPipeline | null = null;
let cachedModelId = '';

interface TranscribeRequest {
  type: 'transcribe';
  modelId: string;
  language: string;
  audio: Float32Array;
}

self.addEventListener('message', async (event: MessageEvent<TranscribeRequest>) => {
  const { type, modelId, language, audio } = event.data;
  if (type !== 'transcribe') return;

  try {
    const hasWebGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
    const device = hasWebGpu ? 'webgpu' : 'wasm';

    if (!cachedPipeline || cachedModelId !== modelId) {
      self.postMessage({
        type: 'status',
        status: `正在載入本機 Whisper 模型（${device.toUpperCase()}）...`,
        progress: 5,
      });

      const asr = await pipeline('automatic-speech-recognition', modelId, {
        device,
        dtype: device === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            self.postMessage({
              type: 'status',
              status: `下載模型權重：${info.file ?? ''} (${Math.round(info.progress)}%)`,
              progress: Math.min(55, Math.round(5 + info.progress * 0.5)),
            });
          }
        },
      });
      cachedPipeline = asr as AutomaticSpeechRecognitionPipeline;
      cachedModelId = modelId;
    }

    self.postMessage({
      type: 'status',
      status: '模型就緒，正在本機辨識語音（長音檔需數分鐘，請勿關閉分頁）...',
      progress: 60,
    });

    const langCode = language && language !== 'auto' ? language : undefined;

    const result = await cachedPipeline(audio, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
      ...(langCode ? { language: langCode, task: 'transcribe' } : {}),
    });

    const single = Array.isArray(result) ? result[0] : result;
    const chunks = (single?.chunks ?? []) as Array<{
      text: string;
      timestamp: [number, number | null];
    }>;

    const segments =
      chunks.length > 0
        ? chunks
            .map((c, idx) => ({
              id: `local_${idx}`,
              startSec: Number.isFinite(c.timestamp?.[0]) ? c.timestamp[0] : idx * 5,
              endSec:
                typeof c.timestamp?.[1] === 'number' && Number.isFinite(c.timestamp[1])
                  ? c.timestamp[1]
                  : (Number.isFinite(c.timestamp?.[0]) ? c.timestamp[0] : idx * 5) + 4,
              text: (c.text ?? '').trim(),
            }))
            .filter((s) => s.text.length > 0)
        : single?.text
          ? [
              {
                id: 'local_0',
                startSec: 0,
                endSec: Math.max(1, audio.length / 16000),
                text: String(single.text).trim(),
              },
            ]
          : [];

    self.postMessage({
      type: 'complete',
      segments,
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
