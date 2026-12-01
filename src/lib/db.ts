import Dexie, { type Table } from 'dexie';
import type {
  BookmarkRecord,
  KeyframeRecord,
  SessionRecord,
  SummaryRecord,
  TranscriptRecord,
} from '../types';

export interface MediaBlobFallback {
  key: string; // e.g., `${sessionId}:video` or `${sessionId}:audio`
  sessionId: string;
  kind: 'video' | 'audio';
  blob: Blob;
}

export interface KeyValueRecord {
  key: string;
  value: unknown;
}

const BOUND_EXPORT_DIR_KEY = 'bound_export_dir_handle';

class RecNoteDatabase extends Dexie {
  sessions!: Table<SessionRecord, string>;
  keyframes!: Table<KeyframeRecord, string>;
  bookmarks!: Table<BookmarkRecord, string>;
  transcripts!: Table<TranscriptRecord, string>;
  summaries!: Table<SummaryRecord, string>;
  mediaBlobs!: Table<MediaBlobFallback, string>;
  kv!: Table<KeyValueRecord, string>;

  constructor() {
    super('recnote_studio_db');
    this.version(1).stores({
      sessions: 'id, createdAt, updatedAt, type, title',
      keyframes: 'id, sessionId, timestampSec, source',
      bookmarks: 'id, sessionId, timestampSec, createdAt',
      transcripts: 'sessionId, updatedAt',
      summaries: 'id, sessionId, createdAt, templateId',
      mediaBlobs: 'key, sessionId, kind',
    });
    this.version(2).stores({
      sessions: 'id, createdAt, updatedAt, type, title',
      keyframes: 'id, sessionId, timestampSec, source',
      bookmarks: 'id, sessionId, timestampSec, createdAt',
      transcripts: 'sessionId, updatedAt',
      summaries: 'id, sessionId, createdAt, templateId',
      mediaBlobs: 'key, sessionId, kind',
      kv: 'key',
    });
  }
}

export const db = new RecNoteDatabase();

export async function getAllSessions(): Promise<SessionRecord[]> {
  return db.sessions.orderBy('createdAt').reverse().toArray();
}

export async function getSessionBundleData(sessionId: string) {
  const [session, keyframes, bookmarks, transcript, summaries] = await Promise.all([
    db.sessions.get(sessionId),
    db.keyframes.where('sessionId').equals(sessionId).sortBy('timestampSec'),
    db.bookmarks.where('sessionId').equals(sessionId).sortBy('timestampSec'),
    db.transcripts.get(sessionId),
    db.summaries.where('sessionId').equals(sessionId).reverse().sortBy('createdAt'),
  ]);

  return { session, keyframes, bookmarks, transcript, summaries };
}

export async function deleteSessionCompletely(sessionId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.sessions, db.keyframes, db.bookmarks, db.transcripts, db.summaries, db.mediaBlobs],
    async () => {
      await db.sessions.delete(sessionId);
      await db.keyframes.where('sessionId').equals(sessionId).delete();
      await db.bookmarks.where('sessionId').equals(sessionId).delete();
      await db.transcripts.delete(sessionId);
      await db.summaries.where('sessionId').equals(sessionId).delete();
      await db.mediaBlobs.where('sessionId').equals(sessionId).delete();
    }
  );
}

export async function saveBoundExportDir(handle: FileSystemDirectoryHandle): Promise<void> {
  await db.kv.put({ key: BOUND_EXPORT_DIR_KEY, value: handle });
}

export async function getBoundExportDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const row = await db.kv.get(BOUND_EXPORT_DIR_KEY);
    return (row?.value as FileSystemDirectoryHandle | undefined) ?? null;
  } catch {
    return null;
  }
}

export async function clearBoundExportDir(): Promise<void> {
  await db.kv.delete(BOUND_EXPORT_DIR_KEY);
}
