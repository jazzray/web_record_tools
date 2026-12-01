import { db } from './db';
import type { SessionType, UnfinishedRecordingInfo } from '../types';

const OPFS_DIR_NAME = 'recnote_media';
const ACTIVE_RECORDING_LS_KEY = 'recnote_active_recording_v1';

export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

async function getMediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
}

export interface ChunkWriter {
  storageMode: 'opfs' | 'idb';
  append: (chunk: Blob) => Promise<void>;
  finalize: () => Promise<{ blob: Blob; sizeBytes: number }>;
  abort: () => Promise<void>;
  getWrittenBytes: () => number;
}

/**
 * Creates a crash-safe streaming chunk writer backed by OPFS when supported,
 * gracefully falling back to in-memory chunks persisted to IndexedDB.
 */
export async function createMediaChunkWriter(
  sessionId: string,
  kind: 'video' | 'audio',
  fileName: string,
  mimeType: string
): Promise<ChunkWriter> {
  let writtenBytes = 0;

  if (isOpfsSupported()) {
    try {
      const dir = await getMediaDir();
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      // Serialize writes so chunks always land in strict chronological order.
      let writeChain = Promise.resolve();
      let closed = false;

      return {
        storageMode: 'opfs',
        append: async (chunk: Blob) => {
          if (closed || chunk.size === 0) return;
          writtenBytes += chunk.size;
          writeChain = writeChain.then(async () => {
            if (!closed) {
              await writable.write(chunk);
            }
          });
          await writeChain;
        },
        finalize: async () => {
          await writeChain;
          if (!closed) {
            closed = true;
            await writable.close();
          }
          const file = await fileHandle.getFile();
          const typedBlob = new Blob([file], { type: mimeType || file.type });
          return { blob: typedBlob, sizeBytes: file.size };
        },
        abort: async () => {
          try {
            await writeChain;
            if (!closed) {
              closed = true;
              await writable.abort();
            }
          } catch {
            // ignore abort cleanup failures
          }
        },
        getWrittenBytes: () => writtenBytes,
      };
    } catch {
      // Fallback to IndexedDB below if createWritable is unavailable (e.g. Safari quirks)
    }
  }

  const chunks: Blob[] = [];
  return {
    storageMode: 'idb',
    append: async (chunk: Blob) => {
      if (chunk.size === 0) return;
      chunks.push(chunk);
      writtenBytes += chunk.size;
    },
    finalize: async () => {
      const blob = new Blob(chunks, { type: mimeType });
      await db.mediaBlobs.put({
        key: `${sessionId}:${kind}`,
        sessionId,
        kind,
        blob,
      });
      return { blob, sizeBytes: blob.size };
    },
    abort: async () => {
      chunks.length = 0;
    },
    getWrittenBytes: () => writtenBytes,
  };
}

export async function saveMediaBlob(
  sessionId: string,
  kind: 'video' | 'audio',
  fileName: string,
  blob: Blob
): Promise<'opfs' | 'idb'> {
  if (isOpfsSupported()) {
    try {
      const dir = await getMediaDir();
      const fileHandle = await dir.getFileHandle(fileName, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'opfs';
    } catch {
      // fallback to IDB
    }
  }

  await db.mediaBlobs.put({
    key: `${sessionId}:${kind}`,
    sessionId,
    kind,
    blob,
  });
  return 'idb';
}

export async function readMediaBlob(
  sessionId: string,
  kind: 'video' | 'audio',
  storageMode: 'opfs' | 'idb',
  fileName: string,
  mimeType: string
): Promise<Blob | null> {
  if (storageMode === 'opfs' && isOpfsSupported() && fileName) {
    try {
      const dir = await getMediaDir();
      const handle = await dir.getFileHandle(fileName);
      const file = await handle.getFile();
      if (file.size > 0) {
        return mimeType && file.type !== mimeType ? new Blob([file], { type: mimeType }) : file;
      }
    } catch {
      // Fall through to IDB check
    }
  }

  const row = await db.mediaBlobs.get(`${sessionId}:${kind}`);
  return row ? row.blob : null;
}

export async function deleteMediaFiles(
  sessionId: string,
  videoFileName?: string,
  audioFileName?: string
): Promise<void> {
  if (isOpfsSupported()) {
    try {
      const dir = await getMediaDir();
      if (videoFileName) {
        await dir.removeEntry(videoFileName).catch(() => {});
      }
      if (audioFileName) {
        await dir.removeEntry(audioFileName).catch(() => {});
      }
    } catch {
      // ignore
    }
  }
  await db.mediaBlobs.where('sessionId').equals(sessionId).delete();
}

export function markActiveRecordingMeta(meta: {
  sessionId: string;
  title: string;
  type: SessionType;
  startedAt: number;
  videoFileName: string;
  audioFileName: string;
  hasVideo: boolean;
}): void {
  try {
    localStorage.setItem(ACTIVE_RECORDING_LS_KEY, JSON.stringify(meta));
  } catch {
    // ignore quota issues
  }
}

export function clearActiveRecordingMeta(): void {
  try {
    localStorage.removeItem(ACTIVE_RECORDING_LS_KEY);
  } catch {
    // ignore
  }
}

/**
 * Checks whether a previous browser session crashed or was closed mid-recording
 * and still has recoverable OPFS media files on disk.
 */
export async function detectUnfinishedRecording(): Promise<UnfinishedRecordingInfo | null> {
  try {
    const raw = localStorage.getItem(ACTIVE_RECORDING_LS_KEY);
    if (!raw || !isOpfsSupported()) return null;
    const meta = JSON.parse(raw) as {
      sessionId: string;
      title: string;
      type: SessionType;
      startedAt: number;
      videoFileName: string;
      audioFileName: string;
      hasVideo: boolean;
    };

    const existing = await db.sessions.get(meta.sessionId);
    if (existing) {
      clearActiveRecordingMeta();
      return null;
    }

    const dir = await getMediaDir();
    let videoSizeBytes = 0;
    let audioSizeBytes = 0;

    if (meta.videoFileName) {
      try {
        const vh = await dir.getFileHandle(meta.videoFileName);
        videoSizeBytes = (await vh.getFile()).size;
      } catch {
        // missing
      }
    }
    if (meta.audioFileName) {
      try {
        const ah = await dir.getFileHandle(meta.audioFileName);
        audioSizeBytes = (await ah.getFile()).size;
      } catch {
        // missing
      }
    }

    if (videoSizeBytes === 0 && audioSizeBytes === 0) {
      clearActiveRecordingMeta();
      return null;
    }

    return {
      ...meta,
      videoSizeBytes,
      audioSizeBytes,
    };
  } catch {
    return null;
  }
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      return { usage: est.usage ?? 0, quota: est.quota ?? 0 };
    } catch {
      return null;
    }
  }
  return null;
}
