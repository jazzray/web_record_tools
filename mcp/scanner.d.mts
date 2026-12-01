export interface ExportedSessionSummary {
  folderName: string;
  absolutePath: string;
  title: string;
  type: string;
  date: string;
  durationSec: number;
  language: string;
  bookmarkCount: number;
  frameCount: number;
  hasSummary: boolean;
  hasNotes: boolean;
}

export interface ExportedFrameInfo {
  file: string;
  absolutePath: string;
  timestampSec: number;
  timestamp: string;
  source: string;
  label: string;
}

export function resolveNotesDir(rawDir?: string): string;
export function parseFrontmatter(markdown: string): Record<string, string>;

export function listExportedSessions(
  notesDir: string,
  options?: { type?: 'all' | 'course' | 'meeting'; limit?: number }
): Promise<{
  rootDir: string;
  exists: boolean;
  sessions: ExportedSessionSummary[];
}>;

export function resolveSessionFolder(notesDir: string, folderName?: string): Promise<string>;

export function readExportedSession(
  notesDir: string,
  folderName?: string
): Promise<{
  folderName: string;
  absolutePath: string;
  metadata: Record<string, unknown> | null;
  sessionMarkdown: string;
  summaryMarkdown: string | null;
  notesMarkdown: string | null;
  promptTemplateMarkdown: string | null;
  frames: ExportedFrameInfo[];
}>;

export function listSessionFrames(
  notesDir: string,
  folderName?: string,
  options?: { startSec?: number; endSec?: number; maxFrames?: number }
): Promise<ExportedFrameInfo[]>;

export function searchExportedSessions(
  notesDir: string,
  query: string,
  options?: { limit?: number }
): Promise<
  Array<{
    folderName: string;
    title: string;
    type: string;
    date: string;
    absolutePath: string;
    matches: Array<{
      file: string;
      lineNumber: number;
      timestamp: string | null;
      excerpt: string;
    }>;
  }>
>;

export function writeSessionNotes(
  notesDir: string,
  folderName: string,
  content: string,
  fileName?: string
): Promise<{
  folderName: string;
  fileName: string;
  absolutePath: string;
}>;
