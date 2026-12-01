import { useMemo, useState } from 'react';
import { Check, Copy, Download, FolderOutput, Terminal } from 'lucide-react';
import {
  buildAgentSessionMarkdown,
  buildCodingAgentInstruction,
  buildFolderName,
  exportBundleAsZip,
  exportBundleToLocalFolder,
  isDirectoryPickerSupported,
} from '../lib/exporter';
import { formatBytes } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import type {
  BookmarkRecord,
  ExportOptions,
  KeyframeRecord,
  SessionRecord,
  SummaryRecord,
  TranscriptSegment,
} from '../types';

interface Props {
  session: SessionRecord;
  keyframes: KeyframeRecord[];
  bookmarks: BookmarkRecord[];
  segments: TranscriptSegment[];
  latestSummary?: SummaryRecord;
  videoBlob: Blob | null;
  audioBlob: Blob | null;
}

export function ExportPanel({
  session,
  keyframes,
  bookmarks,
  segments,
  latestSummary,
  videoBlob,
  audioBlob,
}: Props) {
  const { settings, pushToast } = useAppStore();

  const [options, setOptions] = useState<ExportOptions>({
    includeSessionMd: true,
    includePromptTemplate: true,
    includeSummaryMd: Boolean(latestSummary),
    includeSubtitlesVtt: segments.length > 0,
    includeMetadataJson: true,
    includeFrames: keyframes.length > 0,
    includeAudio: Boolean(audioBlob),
    includeVideo: false, // keep Agent Bundle lightweight by default; user can opt-in
    summaryTemplateId: session.type === 'meeting' ? 'meeting-minutes' : 'course-notes',
  });

  const [isExporting, setIsExporting] = useState(false);
  const [zipPct, setZipPct] = useState<number | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);

  const folderName = useMemo(() => buildFolderName(session), [session]);
  const agentInstruction = useMemo(() => buildCodingAgentInstruction(session), [session]);

  const sessionMdPreview = useMemo(
    () =>
      buildAgentSessionMarkdown({
        session,
        keyframes,
        bookmarks,
        segments: segments.slice(0, 12),
      }),
    [session, keyframes, bookmarks, segments]
  );

  const toggle = (key: keyof ExportOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const payload = {
    session,
    keyframes,
    bookmarks,
    segments,
    latestSummary,
    videoBlob,
    audioBlob,
    options,
    settings,
  };

  const handleExportFolder = async () => {
    setIsExporting(true);
    try {
      const created = await exportBundleToLocalFolder(payload);
      pushToast('success', `已寫入本機資料夾「${created}/」，可直接交給 Coding Agent 讀取！`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('abort')) {
        pushToast('error', `匯出資料夾失敗：${msg}`);
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportZip = async () => {
    setIsExporting(true);
    setZipPct(0);
    try {
      const fileName = await exportBundleAsZip(payload, setZipPct);
      pushToast('success', `已打包下載「${fileName}」`);
    } catch (err) {
      pushToast('error', `ZIP 打包失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExporting(false);
      setTimeout(() => setZipPct(null), 1000);
    }
  };

  const handleCopyInstruction = async () => {
    await navigator.clipboard.writeText(agentInstruction);
    setCopiedCmd(true);
    pushToast('success', '已複製 Coding Agent 提示指令');
    setTimeout(() => setCopiedCmd(false), 2000);
  };

  const supportsDirPicker = isDirectoryPickerSupported();

  return (
    <div className="studio-pane">
      {/* Direct Coding Agent Handoff Box */}
      <div
        style={{
          padding: 12,
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Terminal size={14} style={{ color: 'var(--teal)' }} />
            Coding Agent 專屬課程包（資料夾）
          </span>
          <span className="tag mono">{folderName}/</span>
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          借鏡 Clipy AREC 與 Minutes 設計：將逐字稿、書籤與投影片截圖整合成標準 Markdown 資料夾，Claude Code / Cursor / Codex / Antigravity 直接讀取即可「看懂」整堂課。
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {supportsDirPicker && (
            <button
              id="btn-export-folder"
              type="button"
              className="btn btn-primary"
              disabled={isExporting}
              onClick={() => void handleExportFolder()}
            >
              <FolderOutput size={15} />
              {isExporting ? '寫入中...' : '一鍵匯出至本機資料夾'}
            </button>
          )}

          <button
            id="btn-export-zip"
            type="button"
            className={supportsDirPicker ? 'btn' : 'btn btn-primary'}
            disabled={isExporting}
            onClick={() => void handleExportZip()}
          >
            <Download size={15} />
            {zipPct !== null ? `打包 ZIP (${zipPct}%)...` : '下載 ZIP 壓縮包'}
          </button>
        </div>
      </div>

      {/* File Inclusion Checklist */}
      <div className="field-group">
        <span className="field-label">選擇要匯出的檔案內容</span>
        <div className="checklist-grid">
          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeSessionMd}
              onChange={() => toggle('includeSessionMd')}
            />
            <div>
              <div className="check-card-title">session.md</div>
              <div className="check-card-desc">時間軸逐字稿 + 截圖連結</div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeFrames}
              disabled={keyframes.length === 0}
              onChange={() => toggle('includeFrames')}
            />
            <div>
              <div className="check-card-title">frames/ ({keyframes.length} 張)</div>
              <div className="check-card-desc">自動／手動投影片截圖</div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includePromptTemplate}
              onChange={() => toggle('includePromptTemplate')}
            />
            <div>
              <div className="check-card-title">PROMPT_TEMPLATE.md</div>
              <div className="check-card-desc">摘要提示詞與 Agent 指令</div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeSubtitlesVtt}
              disabled={segments.length === 0}
              onChange={() => toggle('includeSubtitlesVtt')}
            />
            <div>
              <div className="check-card-title">subtitles.vtt</div>
              <div className="check-card-desc">標準 WebVTT 字幕檔</div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeSummaryMd}
              disabled={!latestSummary}
              onChange={() => toggle('includeSummaryMd')}
            />
            <div>
              <div className="check-card-title">summary.md</div>
              <div className="check-card-desc">
                {latestSummary ? '最新生成的 AI 摘要' : '尚未生成摘要'}
              </div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeMetadataJson}
              onChange={() => toggle('includeMetadataJson')}
            />
            <div>
              <div className="check-card-title">metadata.json</div>
              <div className="check-card-desc">結構化課程時間與書籤</div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeAudio}
              disabled={!audioBlob}
              onChange={() => toggle('includeAudio')}
            />
            <div>
              <div className="check-card-title">audio.webm</div>
              <div className="check-card-desc">
                {audioBlob ? formatBytes(audioBlob.size) : '無獨立音軌'}
              </div>
            </div>
          </label>

          <label className="check-card">
            <input
              type="checkbox"
              checked={options.includeVideo}
              disabled={!videoBlob}
              onChange={() => toggle('includeVideo')}
            />
            <div>
              <div className="check-card-title">recording.webm</div>
              <div className="check-card-desc">
                {videoBlob ? `${formatBytes(videoBlob.size)}（較大）` : '無影片檔'}
              </div>
            </div>
          </label>
        </div>
      </div>

      {/* Ready-to-paste Coding Agent Prompt */}
      <div className="field-group">
        <div className="field-label">
          <span>貼給 Claude Code / Cursor / Codex / Antigravity 的推薦指令</span>
          <button
            type="button"
            className="btn btn-teal btn-sm"
            onClick={() => void handleCopyInstruction()}
          >
            {copiedCmd ? <Check size={12} /> : <Copy size={12} />}
            {copiedCmd ? '已複製' : '複製指令'}
          </button>
        </div>
        <pre className="code-preview">{agentInstruction}</pre>
      </div>

      {/* Preview of session.md */}
      <div className="field-group">
        <span className="field-label">session.md 輸出預覽（前 12 段）</span>
        <pre className="code-preview">{sessionMdPreview}</pre>
      </div>
    </div>
  );
}
