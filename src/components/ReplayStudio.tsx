import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Camera,
  FileText,
  FolderOutput,
  Image as ImageIcon,
  ScanSearch,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, getSessionBundleData } from '../lib/db';
import { buildWebVtt } from '../lib/exporter';
import { formatTime, generateId } from '../lib/format';
import { captureVideoSnapshot, extractKeyframesFromVideoBlob } from '../lib/frameDetector';
import { readMediaBlob } from '../lib/opfs';
import { useAppStore } from '../store/useAppStore';
import type {
  BookmarkRecord,
  KeyframeRecord,
  SessionRecord,
  SummaryRecord,
  TranscriptSegment,
} from '../types';
import { ExportPanel } from './ExportPanel';
import { SummaryPanel } from './SummaryPanel';
import { TranscriptPanel } from './TranscriptPanel';

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

export function ReplayStudio() {
  const {
    activeSessionId,
    sessions,
    settings,
    setActiveView,
    openSessionInStudio,
    renameSession,
    refreshSessions,
    pushToast,
  } = useAppStore();

  const resolvedId = activeSessionId ?? sessions[0]?.id ?? null;

  const [session, setSession] = useState<SessionRecord | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [keyframes, setKeyframes] = useState<KeyframeRecord[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [summaries, setSummaries] = useState<SummaryRecord[]>([]);
  const [videoBlob, setVideoBlob] = useState<Blob | null>(null);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [frameUrls, setFrameUrls] = useState<Record<string, string>>({});

  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [rightTab, setRightTab] = useState<'transcript' | 'summary' | 'export'>('transcript');
  const [frameFilter, setFrameFilter] = useState<'all' | 'bookmark'>('all');
  const [bookmarkInput, setBookmarkInput] = useState('');
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [isScanningFrames, setIsScanningFrames] = useState(false);
  const [scanPct, setScanPct] = useState(0);

  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  // Load session data + OPFS/IDB blobs
  useEffect(() => {
    if (!resolvedId) return;
    let cancelled = false;
    const createdUrls: string[] = [];

    const load = async () => {
      const data = await getSessionBundleData(resolvedId);
      if (cancelled || !data.session) return;

      const s = data.session;
      setSession(s);
      setTitleDraft(s.title);
      setKeyframes(data.keyframes);
      setBookmarks(data.bookmarks);
      setSegments(data.transcript?.segments ?? []);
      setSummaries(data.summaries);

      const urlMap: Record<string, string> = {};
      for (const kf of data.keyframes) {
        const u = URL.createObjectURL(kf.blob);
        urlMap[kf.id] = u;
        createdUrls.push(u);
      }
      setFrameUrls(urlMap);

      const [vBlob, aBlob] = await Promise.all([
        s.hasVideo
          ? readMediaBlob(s.id, 'video', s.storageMode, s.videoFileName, s.videoMimeType)
          : Promise.resolve(null),
        s.hasAudio
          ? readMediaBlob(s.id, 'audio', s.storageMode, s.audioFileName, s.audioMimeType)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;

      setVideoBlob(vBlob);
      setAudioBlob(aBlob);

      if (vBlob) {
        const vu = URL.createObjectURL(vBlob);
        createdUrls.push(vu);
        setVideoUrl(vu);
      } else {
        setVideoUrl(null);
      }

      if (aBlob) {
        const au = URL.createObjectURL(aBlob);
        createdUrls.push(au);
        setAudioUrl(au);
      } else {
        setAudioUrl(null);
      }
    };

    void load();

    return () => {
      cancelled = true;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [resolvedId]);

  // Build WebVTT subtitle track URL whenever segments update
  const vttUrl = useMemo(() => {
    if (segments.length === 0) return null;
    const vttBlob = new Blob([buildWebVtt(segments)], { type: 'text/vtt' });
    return URL.createObjectURL(vttBlob);
  }, [segments]);

  useEffect(() => {
    return () => {
      if (vttUrl) URL.revokeObjectURL(vttUrl);
    };
  }, [vttUrl]);

  // Keyboard shortcuts for fast course review
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      const el = mediaRef.current;
      if (!el) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (el.paused) void el.play();
        else el.pause();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        el.currentTime = Math.min(el.duration || 999999, el.currentTime + 5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSeek = (sec: number) => {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, sec);
    setCurrentTimeSec(sec);
    if (el.paused) {
      void el.play().catch(() => {});
    }
  };

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = rate;
    }
  };

  const handleCaptureCurrentFrame = async (note?: string) => {
    if (!session || !(mediaRef.current instanceof HTMLVideoElement)) return;
    const snap = await captureVideoSnapshot(mediaRef.current);
    if (!snap) return;

    const ts = Math.round(mediaRef.current.currentTime * 10) / 10;
    const kf: KeyframeRecord = {
      id: generateId('kf'),
      sessionId: session.id,
      timestampSec: ts,
      source: note ? 'bookmark' : 'manual',
      label: note ? `書籤：${note}` : `手動截圖 ${formatTime(ts)}`,
      diffScore: 1,
      mimeType: 'image/jpeg',
      blob: snap.blob,
      width: snap.width,
      height: snap.height,
    };

    await db.keyframes.put(kf);
    const url = URL.createObjectURL(kf.blob);
    setFrameUrls((prev) => ({ ...prev, [kf.id]: url }));
    const nextKf = [...keyframes, kf].sort((a, b) => a.timestampSec - b.timestampSec);
    setKeyframes(nextKf);
    await db.sessions.update(session.id, { keyframeCount: nextKf.length, updatedAt: Date.now() });
    await refreshSessions();
    return kf;
  };

  const handleAddBookmark = async () => {
    if (!session) return;
    const ts = Math.round((mediaRef.current?.currentTime ?? currentTimeSec) * 10) / 10;
    const note = bookmarkInput.trim() || `重點標記 (${formatTime(ts)})`;

    let keyframeId: string | undefined;
    if (mediaRef.current instanceof HTMLVideoElement) {
      const kf = await handleCaptureCurrentFrame(note);
      keyframeId = kf?.id;
    }

    const bm: BookmarkRecord = {
      id: generateId('bm'),
      sessionId: session.id,
      timestampSec: ts,
      note,
      keyframeId,
      createdAt: Date.now(),
    };
    await db.bookmarks.put(bm);
    const nextBm = [...bookmarks, bm].sort((a, b) => a.timestampSec - b.timestampSec);
    setBookmarks(nextBm);
    setBookmarkInput('');
    await db.sessions.update(session.id, { bookmarkCount: nextBm.length, updatedAt: Date.now() });
    await refreshSessions();
    pushToast('success', `已在 [${formatTime(ts)}] 新增書籤`);
  };

  const handleDeleteKeyframe = async (kfId: string) => {
    if (!session) return;
    await db.keyframes.delete(kfId);
    const nextKf = keyframes.filter((k) => k.id !== kfId);
    setKeyframes(nextKf);
    await db.sessions.update(session.id, { keyframeCount: nextKf.length, updatedAt: Date.now() });
    await refreshSessions();
  };

  const handleScanImportedFrames = async () => {
    if (!session || !videoBlob) return;
    setIsScanningFrames(true);
    setScanPct(0);
    try {
      const { keyframes: extracted } = await extractKeyframesFromVideoBlob(
        videoBlob,
        session.id,
        settings.slideSensitivity,
        setScanPct
      );
      const fresh = extracted.filter(
        (kf) => !keyframes.some((existing) => Math.abs(existing.timestampSec - kf.timestampSec) < 4)
      );
      if (fresh.length === 0) {
        pushToast('info', '未偵測到額外的投影片切換畫面');
        return;
      }
      await db.keyframes.bulkPut(fresh);
      const newUrlMap: Record<string, string> = {};
      for (const kf of fresh) {
        newUrlMap[kf.id] = URL.createObjectURL(kf.blob);
      }
      setFrameUrls((prev) => ({ ...prev, ...newUrlMap }));
      const merged = [...keyframes, ...fresh].sort((a, b) => a.timestampSec - b.timestampSec);
      setKeyframes(merged);
      await db.sessions.update(session.id, { keyframeCount: merged.length, updatedAt: Date.now() });
      await refreshSessions();
      pushToast('success', `已從影片補抓 ${fresh.length} 張投影片關鍵畫面！`);
    } catch (err) {
      pushToast('error', `掃描畫面失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsScanningFrames(false);
    }
  };

  const handleSegmentsChanged = async (nextSegments: TranscriptSegment[], provider: string) => {
    if (!session) return;
    setSegments(nextSegments);
    await db.transcripts.put({
      sessionId: session.id,
      provider,
      language: session.language,
      updatedAt: Date.now(),
      segments: nextSegments,
    });
    await db.sessions.update(session.id, {
      hasTranscript: nextSegments.length > 0,
      updatedAt: Date.now(),
    });
    await refreshSessions();
  };

  const handleSummaryCreated = async (summary: SummaryRecord) => {
    if (!session) return;
    setSummaries((prev) => [summary, ...prev]);
    await db.sessions.update(session.id, { hasSummary: true, updatedAt: Date.now() });
    await refreshSessions();
  };

  const visibleKeyframes = useMemo(() => {
    if (frameFilter === 'bookmark') {
      return keyframes.filter((k) => k.source === 'bookmark' || k.source === 'manual');
    }
    return keyframes;
  }, [keyframes, frameFilter]);

  if (!session) {
    return (
      <div className="panel">
        <div className="panel-body" style={{ textAlign: 'center', padding: '56px 24px' }}>
          <p style={{ margin: '0 0 14px', color: 'var(--text-secondary)' }}>
            尚未選擇課程或會議紀錄。
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setActiveView('library')}
          >
            前往課程庫選擇
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Top Studio Header */}
      <div className="studio-header">
        <div className="studio-title-group">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setActiveView('library')}
          >
            <ArrowLeft size={15} />
            返回課程庫
          </button>

          <input
            className="studio-title-input"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              if (titleDraft.trim() && titleDraft.trim() !== session.title) {
                void renameSession(session.id, titleDraft);
                setSession({ ...session, title: titleDraft.trim() });
              }
            }}
          />

          <span className="tag mono">{formatTime(session.durationSec, true)}</span>
        </div>

        {sessions.length > 1 && (
          <select
            className="select"
            style={{ width: 'auto', maxWidth: 260 }}
            value={session.id}
            onChange={(e) => openSessionInStudio(e.target.value)}
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="studio-grid">
        {/* Left: Synced Media Player + Keyframe Filmstrip + Bookmarks */}
        <section className="panel">
          <div className="panel-body">
            <div className="player-container">
              {videoUrl ? (
                <video
                  ref={(el) => {
                    mediaRef.current = el;
                  }}
                  className="player-video"
                  src={videoUrl}
                  controls
                  playsInline
                  onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
                >
                  {vttUrl && (
                    <track
                      label="逐字稿字幕"
                      kind="subtitles"
                      srcLang={session.language || 'zh'}
                      src={vttUrl}
                      default
                    />
                  )}
                </video>
              ) : audioUrl ? (
                <div className="player-audio-stage">
                  <div style={{ fontSize: 13 }}>純音訊模式（搭配下方投影片關鍵截圖回放）</div>
                  <audio
                    ref={(el) => {
                      mediaRef.current = el;
                    }}
                    src={audioUrl}
                    controls
                    onTimeUpdate={(e) => setCurrentTimeSec(e.currentTarget.currentTime)}
                  />
                </div>
              ) : (
                <div className="player-audio-stage">找不到此紀錄的媒體檔案</div>
              )}

              <div className="player-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className="mono" style={{ fontSize: 12.5, color: 'var(--teal)' }}>
                    {formatTime(currentTimeSec, true)}
                  </span>
                  <div className="speed-pills" role="group" aria-label="播放倍速">
                    {SPEEDS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`speed-pill ${playbackRate === r ? 'active' : ''}`}
                        onClick={() => handleSpeedChange(r)}
                      >
                        {r}x
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {videoUrl && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void handleCaptureCurrentFrame()}
                    >
                      <Camera size={13} />
                      擷取此幀
                    </button>
                  )}
                  {videoUrl && (
                    <button
                      type="button"
                      className="btn btn-amber btn-sm"
                      disabled={isScanningFrames}
                      onClick={() => void handleScanImportedFrames()}
                    >
                      <ScanSearch size={13} />
                      {isScanningFrames
                        ? `掃描中 ${scanPct}%`
                        : keyframes.length > 0
                          ? '補掃描投影片'
                          : '自動掃描投影片'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Bookmark Adder */}
            <div className="quick-bookmark-bar">
              <input
                className="input"
                type="text"
                placeholder={`在 [${formatTime(currentTimeSec)}] 新增重點書籤並截圖...`}
                value={bookmarkInput}
                onChange={(e) => setBookmarkInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddBookmark();
                }}
              />
              <button
                type="button"
                className="btn btn-amber"
                onClick={() => void handleAddBookmark()}
              >
                <Bookmark size={14} />
                標記
              </button>
            </div>

            {/* Keyframe / Slide Filmstrip */}
            <div className="filmstrip-section">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <ImageIcon size={14} style={{ color: 'var(--amber)' }} />
                  投影片與關鍵畫面時間軸（{visibleKeyframes.length}）
                </span>

                <div className="segmented">
                  <button
                    type="button"
                    className={frameFilter === 'all' ? 'active' : ''}
                    onClick={() => setFrameFilter('all')}
                  >
                    全部
                  </button>
                  <button
                    type="button"
                    className={frameFilter === 'bookmark' ? 'active' : ''}
                    onClick={() => setFrameFilter('bookmark')}
                  >
                    手動／書籤
                  </button>
                </div>
              </div>

              {visibleKeyframes.length === 0 ? (
                <div className="feed-empty" style={{ padding: '18px 10px' }}>
                  尚無關鍵畫面。可點擊上方「擷取此幀」或「自動掃描投影片」。
                </div>
              ) : (
                <div className="filmstrip-scroll">
                  {visibleKeyframes.map((kf) => {
                    const isNear = Math.abs(currentTimeSec - kf.timestampSec) <= 3;
                    const src = frameUrls[kf.id];
                    return (
                      <div
                        key={kf.id}
                        className={`filmstrip-card ${isNear ? 'active' : ''}`}
                        onClick={() => handleSeek(kf.timestampSec)}
                      >
                        {src && (
                          <img
                            src={src}
                            alt={kf.label}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setLightboxUrl(src);
                            }}
                          />
                        )}
                        <button
                          type="button"
                          className="filmstrip-del"
                          aria-label="刪除此截圖"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteKeyframe(kf.id);
                          }}
                        >
                          <Trash2 size={11} />
                        </button>
                        <div className="filmstrip-caption">
                          <span className="filmstrip-time">{formatTime(kf.timestampSec)}</span>
                          <span className="filmstrip-label" title={kf.label}>
                            {kf.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bookmarks List */}
            {bookmarks.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    marginBottom: 8,
                  }}
                >
                  重點書籤（{bookmarks.length}）
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {bookmarks.map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      className="btn btn-sm"
                      onClick={() => handleSeek(bm.timestampSec)}
                    >
                      <span className="mono" style={{ color: 'var(--amber)' }}>
                        {formatTime(bm.timestampSec)}
                      </span>
                      <span>{bm.note}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Transcript / AI Summary / Coding Agent Export */}
        <aside className="panel">
          <div className="studio-tabs" role="tablist">
            <button
              id="studio-tab-transcript"
              type="button"
              role="tab"
              aria-selected={rightTab === 'transcript'}
              className={`studio-tab ${rightTab === 'transcript' ? 'active' : ''}`}
              onClick={() => setRightTab('transcript')}
            >
              <FileText size={14} />
              逐字稿
            </button>

            <button
              id="studio-tab-summary"
              type="button"
              role="tab"
              aria-selected={rightTab === 'summary'}
              className={`studio-tab ${rightTab === 'summary' ? 'active' : ''}`}
              onClick={() => setRightTab('summary')}
            >
              <Sparkles size={14} />
              AI 摘要
            </button>

            <button
              id="studio-tab-export"
              type="button"
              role="tab"
              aria-selected={rightTab === 'export'}
              className={`studio-tab ${rightTab === 'export' ? 'active' : ''}`}
              onClick={() => setRightTab('export')}
            >
              <FolderOutput size={14} />
              Agent 匯出
            </button>
          </div>

          {rightTab === 'transcript' && (
            <TranscriptPanel
              session={session}
              audioBlob={audioBlob}
              videoBlob={videoBlob}
              segments={segments}
              currentTimeSec={currentTimeSec}
              onSeek={handleSeek}
              onSegmentsChanged={handleSegmentsChanged}
            />
          )}

          {rightTab === 'summary' && (
            <SummaryPanel
              session={session}
              segments={segments}
              bookmarks={bookmarks}
              keyframes={keyframes}
              summaries={summaries}
              onSummaryCreated={handleSummaryCreated}
            />
          )}

          {rightTab === 'export' && (
            <ExportPanel
              session={session}
              keyframes={keyframes}
              bookmarks={bookmarks}
              segments={segments}
              latestSummary={summaries[0]}
              videoBlob={videoBlob}
              audioBlob={audioBlob}
            />
          )}
        </aside>
      </div>

      {/* Lightbox for double-clicked slide preview */}
      {lightboxUrl && (
        <div className="modal-backdrop" onClick={() => setLightboxUrl(null)}>
          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
            <img src={lightboxUrl} alt="投影片放大預覽" className="lightbox-img" />
            <button
              type="button"
              className="btn btn-sm"
              style={{ position: 'absolute', top: 10, right: 10 }}
              onClick={() => setLightboxUrl(null)}
            >
              <X size={14} />
              關閉
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
