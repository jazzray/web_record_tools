import { useEffect } from 'react';
import { X } from 'lucide-react';
import { LibraryView } from './components/LibraryView';
import { Navbar } from './components/Navbar';
import { RecordWorkspace } from './components/RecordWorkspace';
import { ReplayStudio } from './components/ReplayStudio';
import { SettingsModal } from './components/SettingsModal';
import { useAppStore } from './store/useAppStore';

export function App() {
  const { activeView, init, toasts, dismissToast } = useAppStore();

  useEffect(() => {
    void init();
  }, [init]);

  return (
    <div className="app-shell">
      <Navbar />

      <main className="app-main">
        {activeView === 'record' && <RecordWorkspace />}
        {activeView === 'library' && <LibraryView />}
        {activeView === 'studio' && <ReplayStudio />}
      </main>

      <SettingsModal />

      {toasts.length > 0 && (
        <div className="toast-stack" role="region" aria-label="系統通知">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              <span>{t.text}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: 2 }}
                onClick={() => dismissToast(t.id)}
                aria-label="關閉通知"
              >
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
