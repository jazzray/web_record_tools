import JSZip from 'jszip';
import type {
  AppSettings,
  BookmarkRecord,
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
    '> 此檔案由 **RecNote Studio** 匯出，專為 Coding Agent（Claude Code / Cursor / Codex / Antigravity）與多模態 LLM 設計。',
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

export function buildCodingAgentInstruction(session: SessionRecord): string {
  const folder = buildFolderName(session);
  const roleDesc =
    session.type === 'course'
      ? '一份結構化的技術課程筆記，整理核心概念、架構步驟、投影片／畫面中的程式碼與指令範例，並保留 `[MM:SS]` 時間戳與課後複習問題'
      : '一份精準的會議紀要，整理會議結論、關鍵決策、Action Items 表格（含負責人與時程）與待追蹤風險，並保留 `[MM:SS]` 時間戳';

  return `請閱讀 \`${folder}/session.md\` 以及裡面引用的 \`${folder}/frames/\` 關鍵畫面截圖，幫我整理成${roleDesc}，並將結果儲存為 \`${folder}/notes.md\`。`;
}

export function isDirectoryPickerSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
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

function collectTextFiles(payload: ExportPayload) {
  const { session, keyframes, bookmarks, segments, latestSummary, options, settings } = payload;
  const files: Array<{ path: string; content: string | Blob }> = [];

  if (options.includeSessionMd) {
    files.push({
      path: 'session.md',
      content: buildAgentSessionMarkdown({ session, keyframes, bookmarks, segments }),
    });
  }

  if (options.includePromptTemplate) {
    const promptBody = getTemplatePrompt(options.summaryTemplateId, settings);
    const agentPrompt = [
      '# AI / Coding Agent 摘要提示詞模板',
      '',
      '## 建議給 Coding Agent（Claude Code / Cursor / Codex / Antigravity）的指令',
      '',
      '```text',
      buildCodingAgentInstruction(session),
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

/**
 * Writes the Agent Bundle directly into a user-selected local directory using
 * the File System Access API (Chrome / Edge on macOS & Windows).
 */
export async function exportBundleToLocalFolder(payload: ExportPayload): Promise<string> {
  const picker = (window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;

  if (!picker) {
    throw new Error('此瀏覽器不支援直接寫入本機資料夾，請改用「下載 ZIP 壓縮包」。');
  }

  const rootHandle = await picker({ mode: 'readwrite' });
  const folderName = buildFolderName(payload.session);
  const sessionDir = await rootHandle.getDirectoryHandle(folderName, { create: true });

  const files = collectTextFiles(payload);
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

  return folderName;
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

  const files = collectTextFiles(payload);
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
