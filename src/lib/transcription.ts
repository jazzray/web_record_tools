import type { AppSettings, TranscriptionProvider, TranscriptSegment } from '../types';
import { blobToBase64, decodeAudioTo16kMono, sliceAudioForCloudApi } from './audioUtils';
import { generateId } from './format';

export interface TranscribeProgress {
  status: string;
  progress: number; // 0..100
}

export async function transcribeAudioBlob(
  audioBlob: Blob,
  provider: TranscriptionProvider,
  language: string,
  settings: AppSettings,
  onProgress?: (p: TranscribeProgress) => void
): Promise<TranscriptSegment[]> {
  if (provider === 'groq') {
    return transcribeWithWhisperCompatibleApi({
      audioBlob,
      apiKey: settings.groqApiKey.trim(),
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      model: settings.groqModel || 'whisper-large-v3-turbo',
      language,
      providerLabel: 'Groq Whisper',
      onProgress,
    });
  }

  if (provider === 'openai') {
    const base = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    return transcribeWithWhisperCompatibleApi({
      audioBlob,
      apiKey: settings.openaiApiKey.trim(),
      endpoint: `${base}/audio/transcriptions`,
      model: settings.openaiTranscribeModel || 'whisper-1',
      language,
      providerLabel: 'OpenAI Whisper',
      onProgress,
    });
  }

  if (provider === 'gemini') {
    return transcribeWithGemini(audioBlob, language, settings, onProgress);
  }

  return transcribeWithLocalBrowserWhisper(audioBlob, language, settings, onProgress);
}

async function transcribeWithWhisperCompatibleApi(opts: {
  audioBlob: Blob;
  apiKey: string;
  endpoint: string;
  model: string;
  language: string;
  providerLabel: string;
  onProgress?: (p: TranscribeProgress) => void;
}): Promise<TranscriptSegment[]> {
  const { audioBlob, apiKey, endpoint, model, language, providerLabel, onProgress } = opts;

  if (!apiKey) {
    throw new Error(`尚未設定 ${providerLabel} API Key，請先點擊右上角「設定」填入。`);
  }

  onProgress?.({ status: '正在準備音訊切片...', progress: 10 });
  const chunks = await sliceAudioForCloudApi(audioBlob);
  const allSegments: TranscriptSegment[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const pct = Math.round(15 + (i / chunks.length) * 80);
    onProgress?.({
      status: `正在上傳至 ${providerLabel} 轉錄（第 ${i + 1} / ${chunks.length} 段）...`,
      progress: pct,
    });

    const formData = new FormData();
    formData.append('file', chunk.blob, chunk.fileName);
    formData.append('model', model);
    formData.append('response_format', 'verbose_json');
    if (language && language !== 'auto') {
      formData.append('language', language);
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
      body: formData,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`${providerLabel} 轉錄失敗 (HTTP ${res.status}): ${errBody.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      text?: string;
      segments?: Array<{ start: number; end: number; text: string }>;
    };

    if (Array.isArray(data.segments) && data.segments.length > 0) {
      for (const seg of data.segments) {
        const text = (seg.text || '').trim();
        if (!text) continue;
        allSegments.push({
          id: generateId('seg'),
          startSec: Math.round((seg.start + chunk.offsetSec) * 10) / 10,
          endSec: Math.round((seg.end + chunk.offsetSec) * 10) / 10,
          text,
        });
      }
    } else if (data.text) {
      allSegments.push({
        id: generateId('seg'),
        startSec: chunk.offsetSec,
        endSec: chunk.offsetSec + 60,
        text: data.text.trim(),
      });
    }
  }

  onProgress?.({ status: '轉錄完成！', progress: 100 });
  return allSegments;
}

async function transcribeWithGemini(
  audioBlob: Blob,
  language: string,
  settings: AppSettings,
  onProgress?: (p: TranscribeProgress) => void
): Promise<TranscriptSegment[]> {
  const apiKey = settings.geminiApiKey.trim();
  if (!apiKey) {
    throw new Error('尚未設定 Google Gemini API Key，請先點擊右上角「設定」填入。');
  }

  onProgress?.({ status: '正在準備音訊並切片以傳送至 Gemini...', progress: 12 });
  // Keep each inline audio chunk <= ~10 min (~19MB WAV or compact WebM)
  const chunks = await sliceAudioForCloudApi(audioBlob, 480);
  const model = settings.geminiModel || 'gemini-2.5-flash';
  const allSegments: TranscriptSegment[] = [];

  const langHint =
    language === 'zh'
      ? '請以繁體中文轉錄（保留英文專有名詞與程式碼術語）。'
      : language === 'en'
        ? 'Transcribe accurately in English.'
        : 'Transcribe in the original spoken language (use Traditional Chinese if Mandarin).';

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const pct = Math.round(18 + (i / chunks.length) * 76);
    onProgress?.({
      status: `正在透過 Gemini (${model}) 轉錄（第 ${i + 1} / ${chunks.length} 段）...`,
      progress: pct,
    });

    const base64Audio = await blobToBase64(chunk.blob);
    const mimeType = chunk.blob.type.split(';')[0] || 'audio/webm';

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `請將這段音訊精準轉錄為帶時間戳的 JSON 陣列。${langHint}
嚴格只輸出 JSON 陣列（不要加 markdown 標記或其他說明），每個項目格式為：
{"startSec": 數字秒數, "endSec": 數字秒數, "text": "逐字內容"}
每段約 10~25 秒，保留完整資訊、技術名詞與語意自然斷句。`,
              },
              {
                inlineData: {
                  mimeType,
                  data: base64Audio,
                },
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`Gemini 轉錄失敗 (HTTP ${res.status}): ${errBody.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '[]';
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();

    try {
      const parsed = JSON.parse(cleaned) as Array<{
        startSec?: number;
        endSec?: number;
        text?: string;
      }>;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const text = (item.text || '').trim();
          if (!text) continue;
          const start = Number(item.startSec) || 0;
          const end = Number(item.endSec) || start + 5;
          allSegments.push({
            id: generateId('seg'),
            startSec: Math.round((start + chunk.offsetSec) * 10) / 10,
            endSec: Math.round((Math.max(end, start + 0.5) + chunk.offsetSec) * 10) / 10,
            text,
          });
        }
      }
    } catch {
      if (cleaned) {
        allSegments.push({
          id: generateId('seg'),
          startSec: chunk.offsetSec,
          endSec: chunk.offsetSec + 30,
          text: cleaned,
        });
      }
    }
  }

  onProgress?.({ status: 'Gemini 轉錄完成！', progress: 100 });
  return allSegments;
}

async function transcribeWithLocalBrowserWhisper(
  audioBlob: Blob,
  language: string,
  settings: AppSettings,
  onProgress?: (p: TranscribeProgress) => void
): Promise<TranscriptSegment[]> {
  onProgress?.({ status: '正在解碼音訊為 16kHz 單聲道波形...', progress: 4 });
  const monoAudio = await decodeAudioTo16kMono(audioBlob);

  return new Promise<TranscriptSegment[]>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/whisper.worker.ts', import.meta.url), {
      type: 'module',
    });

    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data as
        | { type: 'status'; status: string; progress: number }
        | { type: 'complete'; segments: TranscriptSegment[] }
        | { type: 'error'; error: string };

      if (msg.type === 'status') {
        onProgress?.({ status: msg.status, progress: msg.progress });
      } else if (msg.type === 'complete') {
        worker.terminate();
        onProgress?.({ status: '本機 Whisper 轉錄完成！', progress: 100 });
        resolve(
          msg.segments.map((s) => ({
            ...s,
            id: generateId('seg'),
          }))
        );
      } else if (msg.type === 'error') {
        worker.terminate();
        reject(new Error(`本機 Whisper 轉錄失敗：${msg.error}`));
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      reject(new Error(`Whisper Worker 執行錯誤：${err.message}`));
    };

    worker.postMessage(
      {
        type: 'transcribe',
        modelId: settings.localWhisperModel || 'onnx-community/whisper-small',
        language,
        audio: monoAudio,
      },
      [monoAudio.buffer]
    );
  });
}
