import { FolderOpen, PlaySquare, Radio, Settings } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function Navbar() {
  const {
    activeView,
    activeSessionId,
    sessions,
    isRecording,
    setActiveView,
    setSettingsOpen,
  } = useAppStore();

  return (
    <header className="navbar">
      <div
        className="navbar-brand"
        onClick={() => setActiveView('record')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setActiveView('record')}
      >
        <img src="/favicon.svg" alt="RecNote Studio" className="navbar-logo" />
        <span className="navbar-title">RecNote Studio</span>
        <span className="navbar-subtitle">課程／會議錄影 × AI 摘要</span>
      </div>

      <nav className="navbar-tabs" aria-label="主要導覽">
        <button
          id="nav-tab-record"
          type="button"
          className={`nav-tab ${activeView === 'record' ? 'active' : ''}`}
          onClick={() => setActiveView('record')}
        >
          <Radio size={15} />
          錄製工作台
        </button>

        <button
          id="nav-tab-library"
          type="button"
          className={`nav-tab ${activeView === 'library' ? 'active' : ''}`}
          onClick={() => setActiveView('library')}
        >
          <FolderOpen size={15} />
          課程庫
          <span className="count-badge">{sessions.length}</span>
        </button>

        <button
          id="nav-tab-studio"
          type="button"
          className={`nav-tab ${activeView === 'studio' ? 'active' : ''}`}
          onClick={() => setActiveView('studio')}
          disabled={!activeSessionId && sessions.length === 0}
        >
          <PlaySquare size={15} />
          回放與 AI
        </button>
      </nav>

      <div className="navbar-actions">
        {isRecording && (
          <div className="live-indicator" role="status">
            <span className="live-dot" />
            REC
          </div>
        )}

        <button
          id="btn-open-settings"
          type="button"
          className="btn btn-sm"
          onClick={() => setSettingsOpen(true)}
        >
          <Settings size={15} />
          Agent 串接與設定
        </button>
      </div>
    </header>
  );
}
