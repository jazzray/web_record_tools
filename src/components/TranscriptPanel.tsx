import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Cpu,
  Edit3,
  FileUp,
  Search,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { db } from '../lib/db';
import { formatTime, parseSubtitleText } from '../lib/format';
import { transcribeAudioBlob, type TranscribeProgress } from '../lib/transcription';
import { useAppStore } from '../store/useAppStore';
import type {
  SessionRecord,
  TranscriptionProvider,
  TranscriptSegment,
} from '../types';

interface Props {
  session: SessionRecord;
  audioBlob: Blob | null;
  videoBlob: Blob | null;
  segments: TranscriptSegment[];
  currentTimeSec: number;
  onSeek: (sec: number) => void;
  onSegmentsChanged: (segments: TranscriptSegment[], provider: string) => Promise<void>;
}

export function TranscriptPanel({
  session,
  audioBlob,
  videoBlob,
  segments,
  currentTimeSec,
  onSeek,
  onSegmentsChanged,
}: Props) {
  const { settings, setSettingsOpen, pushToast } = useAppStore();

  const [provider, setProvider] = useState<TranscriptionProvider>(() => {
    if (settings.groqApiKey) return 'groq';
    if (settings.openaiApiKey) return 'openai';
    if (settings.geminiApiKey) return 'gemini';
    return 'local-whisper';
  });
  const [language, setLanguage] = useState(session.language || settings.defaultLanguage || 'zh');
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<TranscribeProgress | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);

  const subFileRef = useRef<HTMLInputElement | null>(null);
  const activeRowRef = useRef<HTMLDivElement | null>(null);

  const activeSegmentId = useMemo(() => {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (currentTimeSec >= seg.startSec && currentTimeSec <= seg.endSec + 0.35) {
        return seg.id;
      }
    }
    return null;
  }, [segments, currentTimeSec]);

  useEffect(() => {
    if (autoScroll && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeSegmentId, autoScroll]);

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter((s) => s.text.toLowerCase().includes(q));
  }, [segments, searchQuery]);

  const handleTranscribe = async () => {
    const media = audioBlob || videoBlob;
    if (!media) {
      pushToast('error', '找不到可用的音訊或影片檔案可供轉錄。');
      return;
    }

    setIsRunning(true);
    setProgress({ status: '正在初始化轉錄流程...', progress: 2 });
    try {
      const result = await transcribeAudioBlob(media, provider, language, settings, setProgress);
      await onSegmentsChanged(result, provider);
      pushToast('success', `轉錄完成！共產出 ${result.length} 段時間軸逐字稿`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      pushToast('error', msg);
      if (msg.includes('API Key')) {
        setSettingsOpen(true);
      }
    } finally {
      setIsRunning(false);
      setTimeout(() => setProgress(null), 1500);
    }
  };

  const handleImportSubtitle = async (file: File) => {
    try {
      const raw = await file.text();
      const parsed = parseSubtitleText(raw);
      if (parsed.length === 0) {
        pushToast('warning', '無法從檔案解析出逐字稿內容');
        return;
      }
      await onSegmentsChanged(parsed, 'imported-subtitle');
      pushToast('success', `已匯入 ${parsed.length} 段字幕並與播放器同步`);
    } catch (err) {
      pushToast('error', `匯入字幕失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveEdit = async (segId: string) => {
    const updated = segments.map((s) =>
      s.id === segId ? { ...s, text: editingText.trim() || s.text } : s
    );
    setEditingId(null);
    const existing = await db.transcripts.get(session.id);
    await onSegmentsChanged(updated, existing?.provider || 'edited');
  };

  return (
    <div className="studio-pane">
      {/* Transcription Engine Bar */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          padding: 12,
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <div className="two-col">
          <label className="field-group">
            <span className="field-label">語音轉錄引擎</span>
            <select
              id="select-transcribe-provider"
              className="select"
              value={provider}
              disabled={isRunning}
              onChange={(e) => setProvider(e.target.value as TranscriptionProvider)}
            >
              <option value="groq">Groq Whisper（BYOK · 最快推薦）</option>
              <option value="openai">OpenAI Whisper（BYOK）</option>
              <option value="gemini">Google Gemini（BYOK · 多語強）</option>
              <option value="local-whisper">純瀏覽器離線 Whisper（免 Key · WebGPU）</option>
            </select>
          </label>

          <label className="field-group">
            <span className="field-label">辨識語言</span>
            <select
              className="select"
              value={language}
              disabled={isRunning}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="zh">繁體中文 / 華語</option>
              <option value="en">English</option>
              <option value="auto">自動偵測</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button
            id="btn-start-transcribe"
            type="button"
            className="btn btn-primary"
            disabled={isRunning}
            onClick={() => void handleTranscribe()}
          >
            {provider === 'local-whisper' ? <Cpu size={15} /> : <Wand2 size={15} />}
            {isRunning
              ? '轉錄進行中...'
              : segments.length > 0
                ? '重新轉錄'
                : '開始語音轉文字'}
          </button>

          <input
            ref={subFileRef}
            type="file"
            accept=".vtt,.srt,.txt"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportSubtitle(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            className="btn btn-sm"
            disabled={isRunning}
            onClick={() => subFileRef.current?.click()}
          >
            <FileUp size={14} />
            匯入 SRT / VTT
          </button>

          {provider !== 'local-whisper' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSettingsOpen(true)}
            >
              設定 API Key
            </button>
          )}
        </div>

        {provider === 'local-whisper' && (
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            離線模式使用 <span className="mono">{settings.localWhisperModel}</span> 直接在瀏覽器 Web Worker 推論，首次執行會下載並快取模型權重（macOS Apple Silicon 支援 WebGPU 加速）。
          </div>
        )}
      </div>

      {progress && (
        <div className="progress-wrap">
          <div className="progress-header">
            <span>{progress.status}</span>
            <span className="mono">{progress.progress}%</span>
          </div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${progress.progress}%` }} />
          </div>
        </div>
      )}

      {/* Search & Auto-scroll Controls */}
      {segments.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="search-wrap" style={{ maxWidth: 'none' }}>
            <Search size={14} />
            <input
              className="input"
              type="search"
              placeholder={`搜尋 ${segments.length} 段逐字稿關鍵字...`}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              color: 'var(--text-secondary)',
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              style={{ accentColor: 'var(--teal)' }}
            />
            自動捲動
          </label>
        </div>
      )}

      {/* Synced Transcript List */}
      {segments.length === 0 ? (
        <div className="feed-empty" style={{ padding: '40px 16px' }}>
          <Sparkles size={20} style={{ marginBottom: 8, opacity: 0.5 }} />
          <div>尚未產生逐字稿。</div>
          <div style={{ marginTop: 4 }}>
            點擊上方「開始語音轉文字」（支援 Groq / OpenAI / Gemini 或純瀏覽器離線 Whisper），或直接匯入外部 SRT/VTT 字幕檔。
          </div>
        </div>
      ) : (
        <div className="transcript-list">
          {filteredSegments.map((seg) => {
            const isActive = seg.id === activeSegmentId;
            const isEditing = editingId === seg.id;
            return (
              <div
                key={seg.id}
                ref={isActive ? activeRowRef : null}
                className={`transcript-row ${isActive ? 'active' : ''}`}
                onClick={() => {
                  if (!isEditing) onSeek(seg.startSec);
                }}
              >
                <span className="transcript-ts">{formatTime(seg.startSec)}</span>
                <div style={{ minWidth: 0 }}>
                  {isEditing ? (
                    <div style={{ display: 'flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                      <input
                        className="input"
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveEdit(seg.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        autoFocus
                      />
                      <button
                        type="button"
                        className="btn btn-teal btn-sm"
                        onClick={() => void handleSaveEdit(seg.id)}
                      >
                        <Check size={13} />
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className="transcript-text">{seg.text}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 5px', opacity: 0.5 }}
                        title="修正專有名詞或文字"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingId(seg.id);
                          setEditingText(seg.text);
                        }}
                      >
                        <Edit3 size={12} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {filteredSegments.length === 0 && (
            <div className="feed-empty">
              <Upload size={16} style={{ opacity: 0.4, marginBottom: 4 }} />
              <div>找不到包含「{searchQuery}」的逐字稿段落</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
