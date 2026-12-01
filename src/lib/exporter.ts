import JSZip from 'jszip';
import type {
  AppSettings,
  BookmarkRecord,
  CodingAgentTarget,
  ExportOptions,
  KeyframeRecord,
  SessionRecord,
  SummaryRecord,
  TranscriptSegment,
} from '../types';
import {
  formatDateSlug,
  formatDateTime,
  formatTime,
  formatTimeFileTag,
  formatVttTime,
  sanitizeFolderName,
} from './format';
import { getTemplatePrompt } from './summary';

export interface CodingAgentProfile {
  id: CodingAgentTarget;
  name: string;
  shortName: string;
  tagline: string;
  steps: string[];
}

export const CODING_AGENT_PROFILES: CodingAgentProfile[] = [
  {
    id: 'antigravity',
    name: 'Antigravity (agy)',
    shortName: 'Antigravity',
    tagline: '免 API Key，直接讀取本機匯出資料夾中的 session.md 與投影片截圖 frames/',
    steps: [
      '在下方「綁定本機課程資料夾」（例如 ~/course-notes，建議放在你平常開啟的 Workspace 內）。',
      '錄完課程後，到「回放與 AI → Agent 匯出」點一下「寫入已綁定資料夾」。',
      '在 Antigravity 對話框貼上自動產生的指令，即可同時閱讀逐字稿與投影片圖片生成筆記。',
    ],
  },
  {
    id: 'claude-code',
    name: 'Claude Code (claude)',
    shortName: 'Claude Code',
    tagline: '支援終端機 CLI 一行指令或互動模式讀取課程包與 AGENTS.md',
    steps: [
      '在下方「綁定本機課程資料夾」（例如 ~/course-notes）並填入你的本機路徑提示。',
      '匯出課程包後，該資料夾會自動包含 session.md、frames/ 截圖與 AGENTS.md。',
      '在終端機直接貼上產生的 `claude "..."` 指令（或在 Claude Code 貼上對話提示）即可產出筆記。',
    ],
  },
  {
    id: 'codex',
    name: 'OpenAI Codex CLI (codex)',
    shortName: 'Codex',
    tagline: '原生支援 AGENTS.md 導讀檔，打開資料夾就能精準讀懂課程結構',
    steps: [
      '在下方「綁定本機課程資料夾」（例如 ~/course-notes），並開啟「匯出時自動產生 AGENTS.md」。',
      '錄製完成後一鍵匯出至綁定資料夾。',
      '在終端機執行自動產生的 `codex "..."` 指令，Codex 會自動依 AGENTS.md 閱讀逐字稿與截圖。',
    ],
  },
  {
    id: 'cursor',
    name: 'Cursor IDE',
    shortName: 'Cursor',
    tagline: '在 Cursor Agent / Composer 直接以 @ 參照 session.md 與 frames/',
    steps: [
      '將你的 Cursor 筆記資料夾（或專案內 docs/courses/）設為「預設匯出資料夾」。',
      '課程錄完後一鍵匯出，資料夾會立即出現在 Cursor 檔案樹中。',
      '複製產生的 `@...` 提示貼到 Cursor Agent，即可自動產出結構化 Markdown 筆記。',
    ],
  },
];

export function buildFrameFileName(kf: KeyframeRecord, index: number): string {
  const tag = formatTimeFileTag(kf.timestampSec);
  const kind =
    kf.source === 'bookmark'
      ? 'bookmark'
      : kf.source === 'manual'
        ? 'manual'
        : 'slide';
  return `${String(index + 1).padStart(3, '0')}_${tag}_${kind}.jpg`;
}

export function buildWebVtt(segments: TranscriptSegment[]): string {
  const lines = ['WEBVTT', ''];
  segments.forEach((seg, idx) => {
    lines.push(String(idx + 1));
    lines.push(`${formatVttTime(seg.startSec)} --> ${formatVttTime(seg.endSec)}`);
    const prefix = seg.speaker ? `${seg.speaker}: ` : '';
    lines.push(`${prefix}${seg.text}`);
    lines.push('');
  });
  return lines.join('\n');
}

/**
 * Generates an AGENTS.md guide file inside the exported folder so any Coding Agent
 * (Antigravity, Codex, Claude Code, Cursor) automatically understands the bundle layout.
 */
export function buildAgentGuideMarkdown(session: SessionRecord): string {
  const isCourse = session.type === 'course';
  return [
    '# AGENTS.md — RecNote Studio 課程／會議素材導讀',
    '',
    '此資料夾由 **RecNote Studio** 匯出，包含一段線上' + (isCourse ? '課程' : '會議') + '的完整多模態素材。',
    '',
    '## 檔案結構說明',
    '- `session.md`：**主要閱讀入口**。包含 YAML 中繼資料、使用者重點書籤，以及依時間軸交錯排列的逐字稿與關鍵畫面圖片路徑。',
    '- `frames/*.jpg`：錄影期間自動偵測投影片／程式碼切換與手動截取的高清畫面，檔名包含時間戳 `HH-MM-SS`。請直接檢視與重點段落相鄰的圖片，補足口語未念出的程式碼、架構圖與簡報內容。',
    '- `PROMPT_TEMPLATE.md`：使用者偏好的摘要格式與提示詞。',
    '- `subtitles.vtt`：標準 WebVTT 字幕檔。',
    '- `metadata.json`：結構化時間戳、書籤與影格清單。',
    '- `audio.webm` / `recording.webm`（選配）：原始音訊／錄影檔。',
    '',
    '## Agent 產出規範建議',
    '1. 優先閱讀 `session.md`，並搭配檢視 `frames/` 中的關鍵投影片／程式碼截圖。',
    '2. 在摘要中保留 `[MM:SS]` 時間戳，方便使用者回到 RecNote Studio 點擊跳轉回放。',
    '3. 特別強調 `session.md` 頂部「使用者標記重點（Bookmarks）」提到的段落。',
    '4. 預設將最終整理好的筆記輸出為同目錄下的 `notes.md`（繁體中文，保留精確英文技術術語與程式碼區塊）。',
    '',
  ].join('\n');
}

/**
 * Generates an Agent-ready Markdown document (inspired by Clipy AREC & Minutes)
 * interleaving keyframe screenshots with timestamped transcript segments and bookmarks.
 */
export function buildAgentSessionMarkdown(opts: {
  session: SessionRecord;
  keyframes: KeyframeRecord[];
  bookmarks: BookmarkRecord[];
  segments: TranscriptSegment[];
}): string {
  const { session, keyframes, bookmarks, segments } = opts;

  const kfFileMap = new Map<string, string>();
  keyframes.forEach((kf, idx) => {
    kfFileMap.set(kf.id, `frames/${buildFrameFileName(kf, idx)}`);
  });

  const yamlTitle = session.title.replace(/"/g, '\\"');
  const lines: string[] = [
    '---',
    `id: "${session.id}"`,
    `title: "${yamlTitle}"`,
    `type: "${session.type}"`,
    `date: "${formatDateTime(session.createdAt)}"`,
    `duration: "${formatTime(session.durationSec, true)}"`,
    `duration_seconds: ${Math.round(session.durationSec)}`,
    `language: "${session.language}"`,
    `keyframes: ${keyframes.length}`,
    `bookmarks: ${bookmarks.length}`,
    `transcript_segments: ${segments.length}`,
    '---',
    '',
    `# ${session.title}`,
    '',
    '> 此檔案由 **RecNote Studio** 匯出，專為 Coding Agent（Antigravity / Claude Code / Codex / Cursor）與多模態 LLM 設計。',
    '> 所有時間戳皆對應 `recording.webm` 與 `audio.webm`，投影片／程式碼畫面截圖位於 `./frames/`。',
    '',
  ];

  if (bookmarks.length > 0) {
    lines.push('## 使用者標記重點（Bookmarks）');
    lines.push('');
    for (const bm of bookmarks) {
      const kfPath = bm.keyframeId ? kfFileMap.get(bm.keyframeId) : undefined;
      const imgRef = kfPath ? ` — 參考畫面：\`${kfPath}\`` : '';
      lines.push(`- \`[${formatTime(bm.timestampSec)}]\` ${bm.note || '重點標記'}${imgRef}`);
    }
    lines.push('');
  }

  // Merge keyframes and transcript segments chronologically
  type TimelineItem =
    | { kind: 'frame'; time: number; kf: KeyframeRecord; path: string }
    | { kind: 'transcript'; time: number; seg: TranscriptSegment };

  const timeline: TimelineItem[] = [
    ...keyframes.map((kf) => ({
      kind: 'frame' as const,
      time: kf.timestampSec,
      kf,
      path: kfFileMap.get(kf.id) || '',
    })),
    ...segments.map((seg) => ({
      kind: 'transcript' as const,
      time: seg.startSec,
      seg,
    })),
  ].sort((a, b) => a.time - b.time || (a.kind === 'frame' ? -1 : 1));

  lines.push('## 課程／會議時間軸（逐字稿與關鍵畫面）');
  lines.push('');

  if (timeline.length === 0) {
    lines.push('_尚無逐字稿或畫面截圖。可直接參考本資料夾內的 `audio.webm` 或 `recording.webm`。_');
  } else {
    for (const item of timeline) {
      if (item.kind === 'frame') {
        lines.push(`### [${formatTime(item.kf.timestampSec)}] ${item.kf.label}`);
        lines.push(`![${item.kf.label}](./${item.path})`);
        lines.push('');
      } else {
        const speaker = item.seg.speaker ? `**${item.seg.speaker}**：` : '';
        lines.push(`- \`[${formatTime(item.seg.startSec)}]\` ${speaker}${item.seg.text}`);
      }
    }
  }

  lines.push('');
  return lines.join('\n');
}

export function buildFolderName(session: SessionRecord): string {
  return `${formatDateSlug(session.createdAt)}_${sanitizeFolderName(session.title)}`;
}

export function buildCodingAgentInstruction(
  session: SessionRecord,
  agentTarget: CodingAgentTarget = 'antigravity',
  workspacePathHint = ''
): string {
  const folder = buildFolderName(session);
  const cleanBase = workspacePathHint.trim().replace(/\/+$/, '');
  const fullPath = cleanBase ? `${cleanBase}/${folder}` : folder;

  const roleDesc =
    session.type === 'course'
      ? '一份結構化的技術課程筆記，整理核心概念、架構步驟、投影片／畫面中的程式碼與指令範例，並保留 [MM:SS] 時間戳與課後複習問題'
      : '一份精準的會議紀要，整理會議結論、關鍵決策、Action Items 表格（含負責人與時程）與待追蹤風險，並保留 [MM:SS] 時間戳';

  const corePrompt = `請閱讀 ${fullPath}/session.md 以及裡面引用的 ${fullPath}/frames/ 關鍵畫面截圖，幫我整理成${roleDesc}，並將結果儲存為 ${fullPath}/notes.md。`;

  if (agentTarget === 'claude-code') {
    return `# 在終端機執行（或直接複製引號內的文字貼給 Claude Code）：\nclaude "${corePrompt}"`;
  }

  if (agentTarget === 'codex') {
    return `# 在終端機執行（Codex 會自動讀取 AGENTS.md）：\ncodex "${corePrompt}"`;
  }

  if (agentTarget === 'cursor') {
    return `@${folder}/session.md @${folder}/frames 請結合這份時間軸逐字稿與投影片截圖，幫我整理成${roleDesc}，並寫入 ${folder}/notes.md。`;
  }

  // Default: Antigravity (agy)
  return `請閱讀 \`${fullPath}/session.md\` 以及裡面引用的 \`${fullPath}/frames/\` 關鍵畫面截圖，幫我整理成${roleDesc}，並將結果儲存為 \`${fullPath}/notes.md\`。`;
}

export function buildMcpSetupSnippet(
  agentTarget: CodingAgentTarget,
  workspacePathHint = '~/course-notes'
): { title: string; code: string; sampleAsk: string } {
  const notesDir = workspacePathHint.trim() || '~/course-notes';
  const serverPath = '/path/to/web_record_tools/mcp/server.mjs';
  const sampleAsk =
    '幫我整理最新一堂課（latest）的技術課程筆記，檢視投影片截圖補上程式碼範例，並存成 notes.md';

  if (agentTarget === 'claude-code') {
    return {
      title: 'Claude Code 終端機註冊 MCP 指令（將路徑換成你本機的 web_record_tools 位置）',
      code: `claude mcp add recnote -- node ${serverPath} --dir ${notesDir}`,
      sampleAsk,
    };
  }

  if (agentTarget === 'codex') {
    return {
      title: 'OpenAI Codex CLI 註冊 MCP 指令（將路徑換成你本機的 web_record_tools 位置）',
      code: `codex mcp add recnote -- node ${serverPath} --dir ${notesDir}`,
      sampleAsk,
    };
  }

  if (agentTarget === 'cursor') {
    return {
      title: 'Cursor（.cursor/mcp.json）設定檔',
      code: JSON.stringify(
        {
          mcpServers: {
            recnote: {
              command: 'node',
              args: [serverPath, '--dir', notesDir],
            },
          },
        },
        null,
        2
      ),
      sampleAsk,
    };
  }

  // Antigravity (agy)
  return {
    title: 'Antigravity (agy) MCP 設定檔（mcp_config.json）',
    code: JSON.stringify(
      {
        mcpServers: {
          recnote: {
            command: 'node',
            args: [serverPath, '--dir', notesDir],
          },
        },
      },
      null,
      2
    ),
    sampleAsk,
  };
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

interface ExportPayload {
  session: SessionRecord;
  keyframes: KeyframeRecord[];
  bookmarks: BookmarkRecord[];
  segments: TranscriptSegment[];
  latestSummary?: SummaryRecord;
  videoBlob: Blob | null;
  audioBlob: Blob | null;
  options: ExportOptions;
  settings: AppSettings;
}

function collectBundleFiles(payload: ExportPayload) {
  const { session, keyframes, bookmarks, segments, latestSummary, options, settings } = payload;
  const files: Array<{ path: string; content: string | Blob }> = [];

  if (options.includeSessionMd) {
    files.push({
      path: 'session.md',
      content: buildAgentSessionMarkdown({ session, keyframes, bookmarks, segments }),
    });
  }

  if (options.includeAgentGuide) {
    files.push({
      path: 'AGENTS.md',
      content: buildAgentGuideMarkdown(session),
    });
  }

  if (options.includePromptTemplate) {
    const promptBody = getTemplatePrompt(options.summaryTemplateId, settings);
    const agentPrompt = [
      '# AI / Coding Agent 摘要提示詞模板',
      '',
      `## 建議指令（${settings.preferredCodingAgent}）`,
      '',
      '```text',
      buildCodingAgentInstruction(
        session,
        settings.preferredCodingAgent,
        settings.agentWorkspacePathHint
      ),
      '```',
      '',
      '## 詳細系統提示詞（可直接搭配 session.md 與 frames/ 使用）',
      '',
      promptBody,
      '',
    ].join('\n');
    files.push({ path: 'PROMPT_TEMPLATE.md', content: agentPrompt });
  }

  if (options.includeSummaryMd && latestSummary) {
    files.push({ path: 'summary.md', content: latestSummary.content });
  }

  if (options.includeSubtitlesVtt && segments.length > 0) {
    files.push({ path: 'subtitles.vtt', content: buildWebVtt(segments) });
  }

  if (options.includeMetadataJson) {
    const metadata = {
      id: session.id,
      title: session.title,
      type: session.type,
      createdAt: new Date(session.createdAt).toISOString(),
      durationSec: session.durationSec,
      language: session.language,
      preset: session.preset,
      bookmarks: bookmarks.map((b) => ({
        timestampSec: b.timestampSec,
        timestamp: formatTime(b.timestampSec),
        note: b.note,
      })),
      frames: keyframes.map((kf, idx) => ({
        file: `frames/${buildFrameFileName(kf, idx)}`,
        timestampSec: kf.timestampSec,
        timestamp: formatTime(kf.timestampSec),
        source: kf.source,
        label: kf.label,
      })),
    };
    files.push({ path: 'metadata.json', content: JSON.stringify(metadata, null, 2) });
  }

  if (options.includeFrames) {
    keyframes.forEach((kf, idx) => {
      files.push({
        path: `frames/${buildFrameFileName(kf, idx)}`,
        content: kf.blob,
      });
    });
  }

  if (options.includeAudio && payload.audioBlob) {
    const ext = payload.audioBlob.type.includes('mp4')
      ? 'm4a'
      : payload.audioBlob.type.includes('mpeg')
        ? 'mp3'
        : payload.audioBlob.type.includes('wav')
          ? 'wav'
          : 'webm';
    files.push({ path: `audio.${ext}`, content: payload.audioBlob });
  }

  if (options.includeVideo && payload.videoBlob) {
    const ext = payload.videoBlob.type.includes('mp4') ? 'mp4' : 'webm';
    files.push({ path: `recording.${ext}`, content: payload.videoBlob });
  }

  return files;
}

async function ensureWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const permHandle = handle as unknown as {
    queryPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
    requestPermission?: (opts: { mode: 'readwrite' }) => Promise<PermissionState>;
  };

  if (permHandle.queryPermission) {
    const current = await permHandle.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return true;
  }
  if (permHandle.requestPermission) {
    const requested = await permHandle.requestPermission({ mode: 'readwrite' });
    return requested === 'granted';
  }
  return true;
}

/**
 * Writes the Agent Bundle directly into a user-selected (or previously bound)
 * local directory using the File System Access API.
 */
export async function exportBundleToLocalFolder(
  payload: ExportPayload,
  existingDirHandle?: FileSystemDirectoryHandle | null
): Promise<string> {
  let rootHandle = existingDirHandle ?? null;

  if (rootHandle) {
    const ok = await ensureWritePermission(rootHandle);
    if (!ok) {
      throw new Error('未取得已綁定資料夾的寫入權限，請重新授權或選擇其他資料夾。');
    }
  } else {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (!picker) {
      throw new Error('此瀏覽器不支援直接寫入本機資料夾，請改用「下載 ZIP 壓縮包」。');
    }

    rootHandle = await picker({ mode: 'readwrite' });
  }

  const folderName = buildFolderName(payload.session);
  const sessionDir = await rootHandle.getDirectoryHandle(folderName, { create: true });

  const files = collectBundleFiles(payload);
  let framesDir: FileSystemDirectoryHandle | null = null;

  for (const f of files) {
    if (f.path.startsWith('frames/')) {
      if (!framesDir) {
        framesDir = await sessionDir.getDirectoryHandle('frames', { create: true });
      }
      const name = f.path.replace(/^frames\//, '');
      const fh = await framesDir.getFileHandle(name, { create: true });
      const writable = await fh.createWritable();
      await writable.write(f.content);
      await writable.close();
    } else {
      const fh = await sessionDir.getFileHandle(f.path, { create: true });
      const writable = await fh.createWritable();
      await writable.write(f.content);
      await writable.close();
    }
  }

  return `${rootHandle.name}/${folderName}`;
}

/**
 * Packages the Agent Bundle into a downloadable .zip archive (universal browser fallback).
 */
export async function exportBundleAsZip(
  payload: ExportPayload,
  onProgress?: (pct: number) => void
): Promise<string> {
  const zip = new JSZip();
  const folderName = buildFolderName(payload.session);
  const root = zip.folder(folderName);
  if (!root) throw new Error('無法建立 ZIP 目錄');

  const files = collectBundleFiles(payload);
  for (const f of files) {
    root.file(f.path, f.content);
  }

  const zipBlob = await zip.generateAsync(
    { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } },
    (meta) => onProgress?.(Math.round(meta.percent))
  );

  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${folderName}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  return `${folderName}.zip`;
}
