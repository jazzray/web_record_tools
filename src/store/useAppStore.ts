import { create } from 'zustand';
import {
  clearBoundExportDir,
  db,
  deleteSessionCompletely,
  getAllSessions,
  getBoundExportDir,
  saveBoundExportDir,
} from '../lib/db';
import {
  clearActiveRecordingMeta,
  deleteMediaFiles,
  detectUnfinishedRecording,
  saveMediaBlob,
} from '../lib/opfs';
import { generateId } from '../lib/format';
import type {
  AppSettings,
  SessionRecord,
  ToastMessage,
  UnfinishedRecordingInfo,
} from '../types';

const SETTINGS_LS_KEY = 'recnote_studio_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  preferredCodingAgent: 'antigravity',
  agentWorkspacePathHint: '~/course-notes',
  autoIncludeAgentGuide: true,

  defaultPreset: 'course-720p',
  defaultSessionType: 'course',
  defaultLanguage: 'zh',
  autoCaptureSlides: true,
  slideSensitivity: 'medium',
  includeMicByDefault: false,

  groqApiKey: '',
  groqModel: 'whisper-large-v3-turbo',
  openaiApiKey: '',
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiTranscribeModel: 'whisper-1',
  openaiChatModel: 'gpt-4o-mini',
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  anthropicApiKey: '',
  anthropicModel: 'claude-sonnet-4-20250514',
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'qwen2.5:7b',
  localWhisperModel: 'onnx-community/whisper-small',

  customSummaryPrompt: '',
};

function loadPersistedSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_LS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export type ActiveView = 'record' | 'library' | 'studio';

interface AppState {
  activeView: ActiveView;
  activeSessionId: string | null;
  sessions: SessionRecord[];
  isLoadingSessions: boolean;
  isRecording: boolean;
  settings: AppSettings;
  settingsOpen: boolean;
  boundExportDir: FileSystemDirectoryHandle | null;
  unfinishedRecording: UnfinishedRecordingInfo | null;
  toasts: ToastMessage[];

  init: () => Promise<void>;
  refreshSessions: () => Promise<void>;
  setActiveView: (view: ActiveView) => void;
  openSessionInStudio: (sessionId: string) => void;
  setIsRecording: (val: boolean) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
  setSettingsOpen: (open: boolean) => void;
  bindExportFolder: () => Promise<FileSystemDirectoryHandle | null>;
  unbindExportFolder: () => Promise<void>;
  deleteSession: (sessionId: string) => Promise<void>;
  renameSession: (sessionId: string, title: string) => Promise<void>;
  recoverUnfinishedRecording: () => Promise<void>;
  discardUnfinishedRecording: () => Promise<void>;
  pushToast: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;
}

export const useAppStore = create<AppState>((set, get) => ({
  activeView: 'record',
  activeSessionId: null,
  sessions: [],
  isLoadingSessions: true,
  isRecording: false,
  settings: loadPersistedSettings(),
  settingsOpen: false,
  boundExportDir: null,
  unfinishedRecording: null,
  toasts: [],

  init: async () => {
    set({ isLoadingSessions: true });
    const [sessions, unfinished, boundDir] = await Promise.all([
      getAllSessions(),
      detectUnfinishedRecording(),
      getBoundExportDir(),
    ]);
    set({
      sessions,
      unfinishedRecording: unfinished,
      boundExportDir: boundDir,
      isLoadingSessions: false,
    });
  },

  refreshSessions: async () => {
    const sessions = await getAllSessions();
    set({ sessions });
  },

  setActiveView: (view) => set({ activeView: view }),

  openSessionInStudio: (sessionId) =>
    set({ activeSessionId: sessionId, activeView: 'studio' }),

  setIsRecording: (val) => set({ isRecording: val }),

  updateSettings: (patch) => {
    const next = { ...get().settings, ...patch };
    try {
      localStorage.setItem(SETTINGS_LS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    set({ settings: next });
  },

  setSettingsOpen: (open) => set({ settingsOpen: open }),

  bindExportFolder: async () => {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (!picker) {
      get().pushToast('warning', '此瀏覽器不支援綁定本機資料夾（建議使用 Chrome / Edge），匯出時可使用 ZIP 下載。');
      return null;
    }

    try {
      const handle = await picker({ mode: 'readwrite' });
      await saveBoundExportDir(handle);
      set({ boundExportDir: handle });
      get().pushToast('success', `已綁定預設匯出資料夾「${handle.name}/」`);
      return handle;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('abort')) {
        get().pushToast('error', `綁定資料夾失敗：${msg}`);
      }
      return null;
    }
  },

  unbindExportFolder: async () => {
    await clearBoundExportDir();
    set({ boundExportDir: null });
    get().pushToast('info', '已解除預設匯出資料夾綁定');
  },

  deleteSession: async (sessionId) => {
    const target = get().sessions.find((s) => s.id === sessionId);
    await deleteMediaFiles(sessionId, target?.videoFileName, target?.audioFileName);
    await deleteSessionCompletely(sessionId);
    const sessions = await getAllSessions();
    set((state) => ({
      sessions,
      activeSessionId: state.activeSessionId === sessionId ? null : state.activeSessionId,
      activeView: state.activeSessionId === sessionId ? 'library' : state.activeView,
    }));
    get().pushToast('info', '已刪除錄製紀錄與本地媒體檔案');
  },

  renameSession: async (sessionId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    await db.sessions.update(sessionId, { title: trimmed, updatedAt: Date.now() });
    await get().refreshSessions();
  },

  recoverUnfinishedRecording: async () => {
    const info = get().unfinishedRecording;
    if (!info) return;
    const keyframes = await db.keyframes.where('sessionId').equals(info.sessionId).count();
    const bookmarks = await db.bookmarks.where('sessionId').equals(info.sessionId).count();

    const approxSec = Math.max(10, Math.round((Date.now() - info.startedAt) / 1000));
    const recovered: SessionRecord = {
      id: info.sessionId,
      title: `${info.title}（已復原）`,
      type: info.type,
      createdAt: info.startedAt,
      updatedAt: Date.now(),
      durationSec: approxSec,
      preset: 'course-720p',
      videoMimeType: 'video/webm',
      audioMimeType: 'audio/webm',
      videoSizeBytes: info.videoSizeBytes,
      audioSizeBytes: info.audioSizeBytes,
      hasVideo: info.videoSizeBytes > 0,
      hasAudio: info.audioSizeBytes > 0,
      storageMode: 'opfs',
      videoFileName: info.videoSizeBytes > 0 ? info.videoFileName : '',
      audioFileName: info.audioSizeBytes > 0 ? info.audioFileName : '',
      language: get().settings.defaultLanguage,
      tags: ['recovered'],
      hasTranscript: false,
      hasSummary: false,
      keyframeCount: keyframes,
      bookmarkCount: bookmarks,
    };

    await db.sessions.put(recovered);
    clearActiveRecordingMeta();
    await get().refreshSessions();
    set({ unfinishedRecording: null, activeSessionId: recovered.id, activeView: 'studio' });
    get().pushToast('success', '已成功從本機 OPFS 復原上次未完成的錄影！');
  },

  discardUnfinishedRecording: async () => {
    const info = get().unfinishedRecording;
    if (!info) return;
    await deleteMediaFiles(info.sessionId, info.videoFileName, info.audioFileName);
    await deleteSessionCompletely(info.sessionId);
    clearActiveRecordingMeta();
    set({ unfinishedRecording: null });
    get().pushToast('info', '已清除未完成的暫存錄影');
  },

  pushToast: (kind, text) => {
    const id = generateId('toast');
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, kind, text }] }));
    window.setTimeout(() => {
      get().dismissToast(id);
    }, 4500);
  },

  dismissToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}));

export async function importLocalMediaFile(
  file: File,
  type: SessionRecord['type'],
  language: string
): Promise<SessionRecord> {
  const sessionId = generateId('sess');
  const isVideo = file.type.startsWith('video/') || /\.(webm|mp4|mov|mkv)$/i.test(file.name);
  const cleanTitle = file.name.replace(/\.[^.]+$/, '');
  const ext = file.name.split('.').pop()?.toLowerCase() || (isVideo ? 'mp4' : 'mp3');

  // Probe duration via HTMLMediaElement
  const durationSec = await new Promise<number>((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(isVideo ? 'video' : 'audio');
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      const d = Number.isFinite(el.duration) ? el.duration : 0;
      URL.revokeObjectURL(url);
      resolve(Math.round(d * 10) / 10);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    el.src = url;
  });

  const fileName = `${sessionId}_${isVideo ? 'video' : 'audio'}.${ext}`;
  const storageMode = await saveMediaBlob(sessionId, isVideo ? 'video' : 'audio', fileName, file);

  const session: SessionRecord = {
    id: sessionId,
    title: cleanTitle,
    type,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    durationSec,
    preset: isVideo ? 'hd-1080p' : 'audio-slides',
    videoMimeType: isVideo ? file.type || 'video/mp4' : '',
    audioMimeType: isVideo ? file.type || 'video/mp4' : file.type || 'audio/mpeg',
    videoSizeBytes: isVideo ? file.size : 0,
    audioSizeBytes: isVideo ? 0 : file.size,
    hasVideo: isVideo,
    hasAudio: !isVideo,
    storageMode,
    videoFileName: isVideo ? fileName : '',
    audioFileName: isVideo ? '' : fileName,
    language,
    tags: ['imported'],
    hasTranscript: false,
    hasSummary: false,
    keyframeCount: 0,
    bookmarkCount: 0,
  };

  await db.sessions.put(session);
  return session;
}
