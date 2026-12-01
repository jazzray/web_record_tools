import type {
  AppSettings,
  BookmarkRecord,
  KeyframeRecord,
  SessionRecord,
  SummaryProvider,
  SummaryTemplateId,
  TranscriptSegment,
} from '../types';
import { blobToBase64 } from './audioUtils';
import { formatDateTime, formatTime } from './format';

export interface SummaryTemplate {
  id: SummaryTemplateId;
  name: string;
  description: string;
  systemPrompt: string;
}

export const SUMMARY_TEMPLATES: SummaryTemplate[] = [
  {
    id: 'course-notes',
    name: '技術課程筆記',
    description: '整理核心概念、步驟架構、程式碼與專有名詞，附回放時間戳與複習問題。',
    systemPrompt: `你是一位頂尖的資深工程師與學習筆記專家。請根據提供的線上課程逐字稿、書籤與（如有）投影片截圖，以繁體中文撰寫一份高密度、結構清晰的課程筆記。
請務必包含以下章節：
1. **課程總覽（TL;DR）**：3~5 句話掌握本堂課的核心價值與解決的問題。
2. **核心概念與架構拆解**：依講解順序分章節整理，每個關鍵段落請附上 \`[MM:SS]\` 時間戳方便回放。
3. **實作步驟 / 程式碼 / 指令整理**：若有提及指令、API、架構圖或設定方式，請整理成清晰的程式碼區塊或條列。
4. **常見陷阱與最佳實踐（Best Practices & Pitfalls）**：特別標出講者強調的注意事項與使用者標記的書籤重點。
5. **課後複習自測題（3~5 題）**：幫助快速檢驗是否真的吸收。`,
  },
  {
    id: 'meeting-minutes',
    name: '會議紀要 & Action Items',
    description: '提煉會議結論、關鍵決策、待辦清單（負責人／期限）與待釐清風險。',
    systemPrompt: `你是一位專業的技術專案經理（TPM）。請根據提供的會議逐字稿與書籤，以繁體中文產出一份精準且可執行的會議紀要（Meeting Minutes）。
請務必包含以下章節：
1. **會議摘要（Executive Summary）**：會議目的與核心結論。
2. **關鍵決策（Decisions Made）**：條列已定案事項，並附上討論對應的 \`[MM:SS]\` 時間戳。
3. **待辦事項（Action Items）**：使用 Markdown 表格列出「項目 / 負責人（若未提及標註待確認）/ 預期時程 / 備註」。
4. **討論脈絡與不同觀點**：重點整理各議題的考量與取捨（Trade-offs）。
5. **風險與未決問題（Open Questions / Blockers）**：需要下次追蹤的議題。`,
  },
  {
    id: 'code-cheatsheet',
    name: 'Coding Agent 開發規格 / Cheat Sheet',
    description: '將課程或技術討論轉為可讓 Coding Agent 直接參考的實作規格與指令速查表。',
    systemPrompt: `你是一位軟體架構師。請將這份課程或技術會議紀錄整理成一份「Coding Agent 可直接參考的技術規格與速查表（Cheat Sheet）」，使用繁體中文撰寫並保留精確的英文技術術語。
請包含：
1. **技術棧與核心元件清單**
2. **關鍵實作模式與程式碼範例**（盡可能根據逐字稿與畫面還原精確 API、參數與指令）
3. **系統邊界條件與限制（Constraints & Edge Cases）**
4. **建議的實作 Checklist**（以 \`- [ ]\` 格式呈現）
5. **時間戳索引**（方便開發者回看原片細節）`,
  },
  {
    id: 'tldr',
    name: '30 秒快速精煉',
    description: '極簡條列核心重點、關鍵金句與最重要時間點。',
    systemPrompt: `請將以下課程／會議內容精煉為繁體中文快速摘要：
1. **一句話總結**
2. **5~8 個最關鍵重點**（每點附上 \`[MM:SS]\` 時間戳）
3. **立刻可以採取的 3 個下一步行動**`,
  },
  {
    id: 'custom',
    name: '自訂 Prompt 模板',
    description: '使用你在「設定」中自訂的 Prompt 指令。',
    systemPrompt: '',
  },
];

export function getTemplatePrompt(templateId: SummaryTemplateId, settings: AppSettings): string {
  if (templateId === 'custom') {
    return (
      settings.customSummaryPrompt.trim() ||
      SUMMARY_TEMPLATES[0].systemPrompt
    );
  }
  return (
    SUMMARY_TEMPLATES.find((t) => t.id === templateId)?.systemPrompt ??
    SUMMARY_TEMPLATES[0].systemPrompt
  );
}

export function buildContextMarkdown(
  session: SessionRecord,
  segments: TranscriptSegment[],
  bookmarks: BookmarkRecord[],
  keyframes: KeyframeRecord[]
): string {
  const lines: string[] = [
    `# ${session.title}`,
    `- 類型：${session.type === 'course' ? '線上課程' : '線上會議'}`,
    `- 日期：${formatDateTime(session.createdAt)}`,
    `- 時長：${formatTime(session.durationSec, true)}`,
    '',
  ];

  if (bookmarks.length > 0) {
    lines.push('## 使用者標記的重點書籤');
    for (const bm of bookmarks) {
      lines.push(`- [${formatTime(bm.timestampSec)}] ${bm.note || '重點標記'}`);
    }
    lines.push('');
  }

  if (keyframes.length > 0) {
    lines.push(`## 擷取到的投影片／畫面切換時間點（共 ${keyframes.length} 張）`);
    for (const kf of keyframes) {
      lines.push(`- [${formatTime(kf.timestampSec)}] ${kf.label} (${kf.source})`);
    }
    lines.push('');
  }

  lines.push('## 時間軸逐字稿');
  if (segments.length === 0) {
    lines.push('（尚無逐字稿，請依書籤與畫面資訊整理）');
  } else {
    for (const seg of segments) {
      const speakerPrefix = seg.speaker ? `**${seg.speaker}**: ` : '';
      lines.push(`- [${formatTime(seg.startSec)}] ${speakerPrefix}${seg.text}`);
    }
  }

  return lines.join('\n');
}

export function buildCopyablePromptPackage(
  session: SessionRecord,
  segments: TranscriptSegment[],
  bookmarks: BookmarkRecord[],
  keyframes: KeyframeRecord[],
  templateId: SummaryTemplateId,
  settings: AppSettings
): string {
  const prompt = getTemplatePrompt(templateId, settings);
  const context = buildContextMarkdown(session, segments, bookmarks, keyframes);
  return `${prompt}\n\n---\n\n${context}`;
}

export async function generateSummaryWithLLM(opts: {
  provider: SummaryProvider;
  templateId: SummaryTemplateId;
  session: SessionRecord;
  segments: TranscriptSegment[];
  bookmarks: BookmarkRecord[];
  keyframes: KeyframeRecord[];
  includeKeyframesForGemini?: boolean;
  settings: AppSettings;
}): Promise<{ content: string; model: string }> {
  const {
    provider,
    templateId,
    session,
    segments,
    bookmarks,
    keyframes,
    includeKeyframesForGemini,
    settings,
  } = opts;

  const systemPrompt = getTemplatePrompt(templateId, settings);
  const userContent = buildContextMarkdown(session, segments, bookmarks, keyframes);

  if (provider === 'openai') {
    const apiKey = settings.openaiApiKey.trim();
    if (!apiKey) {
      throw new Error('尚未設定 OpenAI API Key，請先點擊右上角「設定」填入。');
    }
    const base = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = settings.openaiChatModel || 'gpt-4o-mini';

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`OpenAI 摘要失敗 (HTTP ${res.status}): ${text.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return {
      content: data.choices?.[0]?.message?.content?.trim() || '（模型未回傳內容）',
      model,
    };
  }

  if (provider === 'anthropic') {
    const apiKey = settings.anthropicApiKey.trim();
    if (!apiKey) {
      throw new Error('尚未設定 Anthropic Claude API Key，請先點擊右上角「設定」填入。');
    }
    const model = settings.anthropicModel || 'claude-sonnet-4-20250514';

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: 'user', content: userContent }],
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Anthropic 摘要失敗 (HTTP ${res.status}): ${text.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const content = (data.content || [])
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join('\n\n');
    return { content: content || '（模型未回傳內容）', model };
  }

  if (provider === 'gemini') {
    const apiKey = settings.geminiApiKey.trim();
    if (!apiKey) {
      throw new Error('尚未設定 Google Gemini API Key，請先點擊右上角「設定」填入。');
    }
    const model = settings.geminiModel || 'gemini-2.5-flash';
    const parts: Array<Record<string, unknown>> = [
      { text: `${systemPrompt}\n\n---\n\n${userContent}` },
    ];

    // Optionally attach up to 12 evenly sampled keyframe screenshots for true multimodal slide understanding
    if (includeKeyframesForGemini && keyframes.length > 0) {
      const maxFrames = 12;
      const step = Math.max(1, Math.floor(keyframes.length / maxFrames));
      const picked = keyframes.filter((_, idx) => idx % step === 0).slice(0, maxFrames);
      for (const kf of picked) {
        const b64 = await blobToBase64(kf.blob);
        parts.push({
          text: `投影片／畫面截圖 [${formatTime(kf.timestampSec)}] ${kf.label}`,
        });
        parts.push({
          inlineData: {
            mimeType: kf.mimeType || 'image/jpeg',
            data: b64,
          },
        });
      }
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0.3 },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Gemini 摘要失敗 (HTTP ${res.status}): ${text.slice(0, 240)}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const content =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '（模型未回傳內容）';
    return { content, model };
  }

  // Ollama local LLM
  const baseUrl = (settings.ollamaBaseUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = settings.ollamaModel || 'qwen2.5:7b';
  const res = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Ollama 連線或摘要失敗 (HTTP ${res.status})。請確認本機已啟動 Ollama 且開啟 CORS（OLLAMA_ORIGINS="*"）。${text.slice(0, 180)}`
    );
  }

  const data = (await res.json()) as { message?: { content?: string } };
  return {
    content: data.message?.content?.trim() || '（Ollama 未回傳內容）',
    model,
  };
}
