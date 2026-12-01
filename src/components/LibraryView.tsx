import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Clock,
  FileText,
  HardDrive,
  Image,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { formatBytes, formatDateTime, formatTime } from '../lib/format';
import { getStorageEstimate } from '../lib/opfs';
import { importLocalMediaFile, useAppStore } from '../store/useAppStore';
import type { SessionType } from '../types';

export function LibraryView() {
  const {
    sessions,
    settings,
    setActiveView,
    openSessionInStudio,
    deleteSession,
    refreshSessions,
    pushToast,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | SessionType>('all');
  const [isImporting, setIsImporting] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void getStorageEstimate().then(setStorageInfo);
  }, [sessions.length]);

  const filtered = sessions.filter((s) => {
    if (filterType !== 'all' && s.type !== filterType) return false;
    if (query.trim() && !s.title.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const handleImportFile = async (file: File) => {
    setIsImporting(true);
    try {
      const rec = await importLocalMediaFile(
        file,
        filterType === 'meeting' ? 'meeting' : 'course',
        settings.defaultLanguage
      );
      await refreshSessions();
      pushToast('success', `已匯入「${rec.title}」，可立即進行轉錄、擷取畫面與摘要`);
      openSessionInStudio(rec.id);
    } catch (err) {
      pushToast('error', `匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-heading">課程與會議紀錄庫</h1>
          <p className="page-desc">
            所有錄製內容均儲存在本機瀏覽器磁碟（OPFS / IndexedDB）。點擊任一項目進入同步回放、轉錄與 Agent 匯出。
          </p>
        </div>

        {storageInfo && (
          <div className="tag mono" style={{ padding: '6px 10px' }}>
            <HardDrive size={13} />
            本機已用 {formatBytes(storageInfo.usage)} / {formatBytes(storageInfo.quota)}
          </div>
        )}
      </div>

      <div className="library-toolbar">
        <div className="toolbar-left">
          <div className="search-wrap">
            <Search size={15} />
            <input
              className="input"
              type="search"
              placeholder="搜尋課程或會議名稱..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="segmented" role="group" aria-label="篩選類型">
            <button
              type="button"
              className={filterType === 'all' ? 'active' : ''}
              onClick={() => setFilterType('all')}
            >
              全部
            </button>
            <button
              type="button"
              className={filterType === 'course' ? 'active' : ''}
              onClick={() => setFilterType('course')}
            >
              線上課程
            </button>
            <button
              type="button"
              className={filterType === 'meeting' ? 'active' : ''}
              onClick={() => setFilterType('meeting')}
            >
              會議紀錄
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,audio/*,.webm,.mp4,.mov,.mp3,.m4a,.wav"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
          <button
            id="btn-import-media"
            type="button"
            className="btn"
            disabled={isImporting}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} />
            {isImporting ? '匯入中...' : '匯入本機影片／音檔'}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setActiveView('record')}
          >
            <Radio size={15} />
            新增錄製
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="panel">
          <div className="panel-body" style={{ textAlign: 'center', padding: '56px 24px' }}>
            <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>
              {sessions.length === 0
                ? '目前還沒有任何課程或會議錄影。立即開始第一次錄製，或匯入現有的課程影片檔！'
                : '找不到符合條件的紀錄。'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setActiveView('record')}
            >
              前往錄製工作台
            </button>
          </div>
        </div>
      ) : (
        <div className="session-grid">
          {filtered.map((s) => (
            <article
              key={s.id}
              className="session-card"
              onClick={() => openSessionInStudio(s.id)}
            >
              <div className="session-card-top">
                <h2 className="session-card-title">{s.title}</h2>
                <span className="tag">
                  {s.type === 'course' ? <BookOpen size={12} /> : <Users size={12} />}
                  {s.type === 'course' ? '課程' : '會議'}
                </span>
              </div>

              <div className="session-card-meta">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} />
                  {formatTime(s.durationSec, true)}
                </span>
                <span>{formatDateTime(s.createdAt)}</span>
                <span>{formatBytes(s.videoSizeBytes + s.audioSizeBytes)}</span>
              </div>

              <div className="session-card-footer">
                <div className="session-badges">
                  <span className="tag">
                    <Image size={11} />
                    {s.keyframeCount} 截圖
                  </span>
                  {s.hasTranscript && (
                    <span className="tag tag-teal">
                      <FileText size={11} />
                      已轉錄
                    </span>
                  )}
                  {s.hasSummary && (
                    <span className="tag tag-amber">
                      <Sparkles size={11} />
                      已摘要
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-danger-ghost btn-sm"
                  aria-label="刪除紀錄"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm(`確定要永久刪除「${s.title}」及其錄影檔案嗎？`)) {
                      void deleteSession(s.id);
                    }
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
