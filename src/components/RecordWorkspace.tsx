import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  ExternalLink,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { RecordingController, type RecordingLiveStats } from '../lib/recorderEngine';
import { formatBytes, formatDateSlug, formatTime } from '../lib/format';
import { useAppStore } from '../store/useAppStore';
import type {
  BookmarkRecord,
  KeyframeRecord,
  RecordingPreset,
  SensitivityLevel,
  SessionType,
} from '../types';

interface FeedItem {
  id: string;
  kind: 'keyframe' | 'bookmark';
  timestampSec: number;
  label: string;
  thumbUrl?: string;
}

export function RecordWorkspace() {
  const {
    settings,
    isRecording,
    setIsRecording,
    refreshSessions,
    openSessionInStudio,
    unfinishedRecording,
    recoverUnfinishedRecording,
    discardUnfinishedRecording,
    pushToast,
  } = useAppStore();

  const [title, setTitle] = useState(() => `線上課程_${formatDateSlug(Date.now())}`);
  const [sessionType, setSessionType] = useState<SessionType>(settings.defaultSessionType);
  const [preset, setPreset] = useState<RecordingPreset>(settings.defaultPreset);
  const [language, setLanguage] = useState(settings.defaultLanguage);
  const [includeMic, setIncludeMic] = useState(settings.includeMicByDefault);
  const [autoSlides, setAutoSlides] = useState(settings.autoCaptureSlides);
  const [sensitivity, setSensitivity] = useState<SensitivityLevel>(settings.slideSensitivity);

  const [isPaused, setIsPaused] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [stats, setStats] = useState<RecordingLiveStats>({
    elapsedSec: 0,
    writtenBytes: 0,
    systemAudioLevel: 0,
    micAudioLevel: 0,
    hasSystemAudio: false,
    hasMicAudio: false,
  });
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [bookmarkNote, setBookmarkNote] = useState('');
  const [pipActive, setPipActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controllerRef = useRef<RecordingController | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  const thumbUrlsRef = useRef<string[]>([]);

  // Warn user before accidentally closing tab during recording
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isRecording) {
        e.preventDefault();
        e.returnValue = '錄影仍在進行中，確定要離開嗎？';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isRecording]);

  // Cleanup object URLs on unmount
  useEffect(() => {
    return () => {
      thumbUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      pipWindowRef.current?.close();
    };
  }, []);

  const pushKeyframeToFeed = (kf: KeyframeRecord) => {
    const url = URL.createObjectURL(kf.blob);
    thumbUrlsRef.current.push(url);
    setFeed((prev) => [
      {
        id: kf.id,
        kind: 'keyframe',
        timestampSec: kf.timestampSec,
        label: kf.label,
        thumbUrl: url,
      },
      ...prev,
    ]);
  };

  const pushBookmarkToFeed = (bm: BookmarkRecord) => {
    setFeed((prev) => [
      {
        id: bm.id,
        kind: 'bookmark',
        timestampSec: bm.timestampSec,
        label: bm.note,
      },
      ...prev,
    ]);
  };

  const handleStart = async () => {
    if (!videoRef.current) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      pushToast('error', '此瀏覽器不支援 getDisplayMedia 螢幕錄製，請使用 Chrome 或 Edge。');
      return;
    }

    try {
      thumbUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      thumbUrlsRef.current = [];
      setFeed([]);

      const controller = new RecordingController();
      controllerRef.current = controller;

      const { hasSystemAudio, hasMicAudio } = await controller.start({
        title,
        type: sessionType,
        preset,
        language,
        includeMic,
        autoCaptureSlides: autoSlides,
        slideSensitivity: sensitivity,
        previewVideoEl: videoRef.current,
        onKeyframeCaptured: pushKeyframeToFeed,
        onBookmarkAdded: pushBookmarkToFeed,
        onStatsUpdate: setStats,
        onStreamEndedByBrowser: () => {
          void handleStop();
        },
      });

      setIsRecording(true);
      setIsPaused(false);

      if (!hasSystemAudio && !hasMicAudio) {
        pushToast(
          'warning',
          '偵測不到音訊軌！macOS 請確認分享「Chrome 分頁」並勾選左下角「同時分享分頁音訊」。'
        );
      } else if (!hasSystemAudio) {
        pushToast(
          'warning',
          '未偵測到分頁音訊（目前僅有麥克風）。若需錄製老師聲音，請勾選「同時分享分頁音訊」。'
        );
      } else {
        pushToast('success', '已開始錄製！可開啟「懸浮控制條」並切換至課程分頁專心上課。');
      }
    } catch (err) {
      controllerRef.current = null;
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('cancel') && !msg.toLowerCase().includes('denied')) {
        pushToast('error', `啟動錄製失敗：${msg}`);
      }
    }
  };

  const handleTogglePause = () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (isPaused) {
      ctrl.resume();
      setIsPaused(false);
    } else {
      ctrl.pause();
      setIsPaused(true);
    }
  };

  const handleStop = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl || isSaving) return;
    setIsSaving(true);
    try {
      pipWindowRef.current?.close();
      pipWindowRef.current = null;
      setPipActive(false);

      const saved = await ctrl.stopAndSave(title);
      controllerRef.current = null;
      setIsRecording(false);
      setIsPaused(false);
      await refreshSessions();
      pushToast('success', `錄製已儲存（${formatTime(saved.durationSec)}），已進入回放與 AI 工作台`);
      openSessionInStudio(saved.id);
    } catch (err) {
      pushToast('error', `儲存錄影時發生錯誤：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleManualSnapshot = async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const kf = await ctrl.captureManualKeyframe();
    if (kf) {
      pushToast('info', `已擷取畫面 [${formatTime(kf.timestampSec)}]`);
    }
  };

  const handleAddBookmark = async (customNote?: string) => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    const text = (customNote ?? bookmarkNote).trim();
    const bm = await ctrl.addBookmark(text, true);
    if (!customNote) setBookmarkNote('');
    pushToast('success', `已標記重點 [${formatTime(bm.timestampSec)}]`);
  };

  const handleOpenDocumentPiP = async () => {
    const docPip = (
      window as unknown as {
        documentPictureInPicture?: {
          requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;

    if (!docPip) {
      pushToast('info', '此瀏覽器不支援 Document Picture-in-Picture 懸浮控制條（建議使用最新版 Chrome / Edge）。');
      return;
    }

    try {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.focus();
        return;
      }

      const pipWin = await docPip.requestWindow({ width: 340, height: 156 });
      pipWindowRef.current = pipWin;
      setPipActive(true);

      pipWin.document.head.innerHTML = `<style>
        body { margin: 0; padding: 12px; background: #14161a; color: #f2f3f5; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
        .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
        .rec { display: inline-flex; align-items: center; gap: 6px; font-family: monospace; font-size: 14px; font-weight: 600; color: #e5484d; }
        .dot { width: 8px; height: 8px; border-radius: 50%; background: #e5484d; }
        .btns { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px; }
        button { padding: 8px 6px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: #1b1e24; color: #f2f3f5; font-size: 12px; cursor: pointer; font-weight: 500; }
        button:hover { background: #262a33; }
        button.stop { background: #e5484d; border-color: transparent; color: #fff; }
        .note-row { display: flex; gap: 6px; margin-top: 8px; }
        input { flex: 1; padding: 6px 8px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.12); background: #0d0e11; color: #fff; font-size: 12px; }
      </style>`;

      pipWin.document.body.innerHTML = `
        <div class="row">
          <span class="rec"><span class="dot"></span><span id="pip-timer">00:00</span></span>
          <span style="font-size:11px;color:#98a0ab">RecNote 懸浮控制</span>
        </div>
        <div class="btns">
          <button id="pip-snap">📸 截圖</button>
          <button id="pip-bm">🔖 標記重點</button>
          <button id="pip-stop" class="stop">⏹ 結束儲存</button>
        </div>
        <div class="note-row">
          <input id="pip-note" placeholder="快速輸入重點書籤後按 Enter..." />
        </div>
      `;

      const timerEl = pipWin.document.getElementById('pip-timer');
      const interval = pipWin.setInterval(() => {
        if (timerEl && controllerRef.current) {
          timerEl.textContent = formatTime(controllerRef.current.getElapsedSec(), true);
        }
      }, 400);

      pipWin.document.getElementById('pip-snap')?.addEventListener('click', () => {
        void handleManualSnapshot();
      });
      pipWin.document.getElementById('pip-bm')?.addEventListener('click', () => {
        const input = pipWin.document.getElementById('pip-note') as HTMLInputElement | null;
        void handleAddBookmark(input?.value || '重點標記');
        if (input) input.value = '';
      });
      pipWin.document.getElementById('pip-note')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const input = e.target as HTMLInputElement;
          void handleAddBookmark(input.value || '重點標記');
          input.value = '';
        }
      });
      pipWin.document.getElementById('pip-stop')?.addEventListener('click', () => {
        void handleStop();
      });

      pipWin.addEventListener('pagehide', () => {
        pipWin.clearInterval(interval);
        setPipActive(false);
        pipWindowRef.current = null;
      });
    } catch {
      pushToast('warning', '無法開啟懸浮控制條');
    }
  };

  return (
    <div>
      {unfinishedRecording && !isRecording && (
        <div className="recovery-banner" role="alert">
          <div className="recovery-banner-text">
            <AlertTriangle size={18} style={{ color: 'var(--amber)', flexShrink: 0 }} />
            <div>
              偵測到上次異常中斷的錄影：<strong>{unfinishedRecording.title}</strong>（已寫入本機{' '}
              <span className="mono">
                {formatBytes(unfinishedRecording.videoSizeBytes + unfinishedRecording.audioSizeBytes)}
              </span>
              ），是否復原至課程庫？
            </div>
          </div>
          <div className="recovery-banner-actions">
            <button
              type="button"
              className="btn btn-amber btn-sm"
              onClick={() => void recoverUnfinishedRecording()}
            >
              <RotateCcw size={14} />
              立即復原
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void discardUnfinishedRecording()}
            >
              <Trash2 size={14} />
              清除暫存
            </button>
          </div>
        </div>
      )}

      <div className="page-header">
        <div>
          <h1 className="page-heading">線上課程與會議錄製工作台</h1>
          <p className="page-desc">
            串流寫入本機 OPFS 防當機，自動偵測投影片切換截圖，錄完即可轉錄、同步回放與匯出給 Coding Agent。
          </p>
        </div>
      </div>

      <div className="record-grid">
        {/* Left: Stage Preview & Controls */}
        <section className="panel">
          <div className="panel-body">
            <div className="stage-preview">
              <video
                ref={videoRef}
                muted
                playsInline
                style={{ display: isRecording ? 'block' : 'none' }}
              />

              {!isRecording && (
                <div className="stage-empty">
                  <div className="stage-empty-icon">
                    <Monitor size={24} />
                  </div>
                  <h2>準備錄製課程分頁或會議視窗</h2>
                  <p>
                    按下「開始錄製」後，在瀏覽器彈窗中選擇你要上的課程分頁即可。所有影音資料皆存於本機磁碟，不會自動上傳雲端。
                  </p>
                  <div className="macos-tip">
                    <strong>macOS Chrome / Edge 錄音小提醒：</strong>
                    選擇上方的 <strong>「Chrome 分頁」</strong> 頁籤，並確認左下角有勾選{' '}
                    <strong>「同時分享分頁音訊（Also share tab audio）」</strong>，即可清楚收錄老師講課聲音！
                  </div>
                </div>
              )}

              {isRecording && (
                <div className="stage-hud">
                  <div className="hud-pill">
                    <span className="live-dot" style={{ animationPlayState: isPaused ? 'paused' : 'running' }} />
                    {isPaused ? '已暫停' : '錄製中'} · {formatTime(stats.elapsedSec, true)}
                  </div>
                  <div className="hud-pill">
                    已串流寫盤 {formatBytes(stats.writtenBytes)}
                  </div>
                </div>
              )}
            </div>

            {/* Primary Control Dock */}
            <div className="control-dock">
              <div className="control-dock-group">
                {!isRecording ? (
                  <button
                    id="btn-start-recording"
                    type="button"
                    className="btn btn-record btn-lg"
                    onClick={() => void handleStart()}
                  >
                    <Radio size={17} />
                    選擇分頁並開始錄製
                  </button>
                ) : (
                  <>
                    <button
                      id="btn-pause-recording"
                      type="button"
                      className="btn btn-lg"
                      onClick={handleTogglePause}
                    >
                      {isPaused ? <Play size={16} /> : <Pause size={16} />}
                      {isPaused ? '繼續錄製' : '暫停'}
                    </button>
                    <button
                      id="btn-stop-recording"
                      type="button"
                      className="btn btn-record btn-lg"
                      disabled={isSaving}
                      onClick={() => void handleStop()}
                    >
                      <Square size={15} />
                      {isSaving ? '封裝與修補時間軸中...' : '結束並儲存'}
                    </button>
                  </>
                )}
              </div>

              {isRecording && (
                <div className="control-dock-group">
                  <button
                    type="button"
                    className="btn btn-amber"
                    onClick={() => void handleManualSnapshot()}
                  >
                    <Camera size={15} />
                    手動截圖
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => void handleOpenDocumentPiP()}
                  >
                    <ExternalLink size={15} />
                    {pipActive ? '懸浮控制中' : '懸浮控制條'}
                  </button>
                </div>
              )}
            </div>

            {/* Live Audio Level Meters when recording */}
            {isRecording && (
              <div className="audio-meters">
                <div className="meter-box">
                  <div className="meter-header">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Volume2 size={14} />
                      分頁／系統音訊
                    </span>
                    <span className="mono" style={{ color: stats.hasSystemAudio ? 'var(--teal)' : 'var(--rec-red)' }}>
                      {stats.hasSystemAudio ? '已收音' : '未擷取'}
                    </span>
                  </div>
                  <div className="meter-track">
                    <div
                      className={`meter-fill ${stats.systemAudioLevel > 0.85 ? 'warn' : ''}`}
                      style={{ width: `${Math.round(stats.systemAudioLevel * 100)}%` }}
                    />
                  </div>
                </div>

                <div className="meter-box">
                  <div className="meter-header">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {stats.hasMicAudio ? <Mic size={14} /> : <MicOff size={14} />}
                      麥克風混音
                    </span>
                    <span className="mono" style={{ color: stats.hasMicAudio ? 'var(--teal)' : 'var(--text-muted)' }}>
                      {stats.hasMicAudio ? '已混入' : '關閉'}
                    </span>
                  </div>
                  <div className="meter-track">
                    <div
                      className={`meter-fill ${stats.micAudioLevel > 0.85 ? 'warn' : ''}`}
                      style={{ width: `${Math.round(stats.micAudioLevel * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Pre-recording Configuration */}
            <div className="setup-grid">
              <label className="field-group">
                <span className="field-label">課程／會議標題</span>
                <input
                  id="input-session-title"
                  className="input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：React 19 進階效能優化 Ch.3"
                />
              </label>

              <label className="field-group">
                <span className="field-label">類型</span>
                <select
                  className="select"
                  value={sessionType}
                  disabled={isRecording}
                  onChange={(e) => setSessionType(e.target.value as SessionType)}
                >
                  <option value="course">線上課程</option>
                  <option value="meeting">線上會議</option>
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">語音語言（供轉錄使用）</span>
                <select
                  className="select"
                  value={language}
                  disabled={isRecording}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  <option value="zh">繁體中文 / 華語</option>
                  <option value="en">English</option>
                  <option value="auto">自動偵測（中英混合）</option>
                </select>
              </label>
            </div>

            <div className="two-col" style={{ marginTop: 12 }}>
              <label className="field-group">
                <span className="field-label">畫質與容量預設</span>
                <select
                  className="select"
                  value={preset}
                  disabled={isRecording}
                  onChange={(e) => setPreset(e.target.value as RecordingPreset)}
                >
                  <option value="course-720p">課程投影片模式（720p @ 15fps，1hr ≈ 400MB）</option>
                  <option value="hd-1080p">高畫質動態模式（1080p @ 30fps）</option>
                  <option value="audio-slides">純音訊＋投影片截圖（1hr ≈ 30MB）</option>
                </select>
              </label>

              <label className="field-group">
                <span className="field-label">投影片自動截圖靈敏度</span>
                <select
                  className="select"
                  value={sensitivity}
                  disabled={isRecording || !autoSlides}
                  onChange={(e) => setSensitivity(e.target.value as SensitivityLevel)}
                >
                  <option value="low">低（大幅切換簡報頁才截圖）</option>
                  <option value="medium">中（簡報翻頁／切換 IDE，推薦）</option>
                  <option value="high">高（較頻繁擷取畫面變化）</option>
                </select>
              </label>
            </div>

            <div className="two-col" style={{ marginTop: 12 }}>
              <div className="toggle-row">
                <div className="toggle-info">
                  <span className="toggle-title">同時混入我的麥克風</span>
                  <span className="toggle-sub">開會發言或課堂提問時開啟</span>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={includeMic}
                    disabled={isRecording}
                    onChange={(e) => setIncludeMic(e.target.checked)}
                  />
                  <span className="switch-slider" />
                </label>
              </div>

              <div className="toggle-row">
                <div className="toggle-info">
                  <span className="toggle-title">自動偵測投影片切換截圖</span>
                  <span className="toggle-sub">讓 Coding Agent 也能看懂課程畫面</span>
                </div>
                <label className="switch">
                  <input
                    type="checkbox"
                    checked={autoSlides}
                    disabled={isRecording}
                    onChange={(e) => setAutoSlides(e.target.checked)}
                  />
                  <span className="switch-slider" />
                </label>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Live Keyframes & Bookmarks Feed */}
        <aside className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              <Bookmark size={15} style={{ color: 'var(--amber)' }} />
              即時重點與投影片擷取
            </h2>
            <span className="tag mono">{feed.length} 筆</span>
          </div>

          <div className="panel-body">
            <div className="quick-bookmark-bar" style={{ marginTop: 0, marginBottom: 12 }}>
              <input
                className="input"
                type="text"
                disabled={!isRecording}
                placeholder={isRecording ? '輸入重點備註按 Enter 標記並截圖...' : '開始錄製後可隨時打重點書籤'}
                value={bookmarkNote}
                onChange={(e) => setBookmarkNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && isRecording) {
                    void handleAddBookmark();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-amber"
                disabled={!isRecording}
                onClick={() => void handleAddBookmark()}
              >
                標記
              </button>
            </div>

            <div className="feed-list">
              {feed.length === 0 ? (
                <div className="feed-empty">
                  開始錄製後，系統每 3.5 秒會自動比對畫面變化並擷取投影片截圖；你也可以隨時手動截圖或輸入書籤筆記。
                </div>
              ) : (
                feed.map((item) => (
                  <div key={item.id} className="feed-item">
                    {item.thumbUrl && (
                      <img src={item.thumbUrl} alt={item.label} className="feed-thumb" />
                    )}
                    <div className="feed-meta">
                      <span className="feed-time">
                        [{formatTime(item.timestampSec)}]{' '}
                        {item.kind === 'bookmark' ? '書籤' : '關鍵畫面'}
                      </span>
                      <span className="feed-label" title={item.label}>
                        {item.label}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
