import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * Expands a leading "~" to the user's home directory and resolves the absolute path.
 */
export function resolveNotesDir(rawDir) {
  const input = (rawDir || process.env.RECNOTE_DIR || '~/course-notes').trim();
  if (input === '~') return os.homedir();
  if (input.startsWith('~/')) {
    return path.join(os.homedir(), input.slice(2));
  }
  return path.resolve(input);
}

/**
 * Parses lightweight YAML frontmatter from session.md when metadata.json is absent.
 */
export function parseFrontmatter(markdown) {
  const match = markdown.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const result = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    const rawVal = line.slice(idx + 1).trim();
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    result[key] = unquoted;
  }
  return result;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readTextSafe(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Lists all exported RecNote Studio session bundles inside `notesDir`,
 * sorted newest-first.
 */
export async function listExportedSessions(notesDir, options = {}) {
  const { type = 'all', limit = 30 } = options;
  const rootDir = resolveNotesDir(notesDir);

  let entries;
  try {
    entries = await fs.readdir(rootDir, { withFileTypes: true });
  } catch {
    return { rootDir, exists: false, sessions: [] };
  }

  const sessions = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const folderPath = path.join(rootDir, entry.name);
    const sessionMdPath = path.join(folderPath, 'session.md');
    const metadataPath = path.join(folderPath, 'metadata.json');

    const hasSessionMd = await fileExists(sessionMdPath);
    const hasMetadata = await fileExists(metadataPath);
    if (!hasSessionMd && !hasMetadata) continue;

    const [metadata, sessionMd, stat, hasSummary, hasNotes] = await Promise.all([
      hasMetadata ? readJsonSafe(metadataPath) : Promise.resolve(null),
      hasSessionMd ? readTextSafe(sessionMdPath) : Promise.resolve(null),
      fs.stat(folderPath),
      fileExists(path.join(folderPath, 'summary.md')),
      fileExists(path.join(folderPath, 'notes.md')),
    ]);

    const fm = sessionMd ? parseFrontmatter(sessionMd) : {};
    const sessionType = metadata?.type || fm.type || 'course';
    if (type !== 'all' && sessionType !== type) continue;

    const framesDir = path.join(folderPath, 'frames');
    let frameCount = Array.isArray(metadata?.frames) ? metadata.frames.length : 0;
    if (frameCount === 0 && (await fileExists(framesDir))) {
      try {
        const frameFiles = await fs.readdir(framesDir);
        frameCount = frameFiles.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).length;
      } catch {
        frameCount = 0;
      }
    }

    const createdAtIso = metadata?.createdAt || fm.date || stat.mtime.toISOString();
    const sortTs = Date.parse(createdAtIso) || stat.mtimeMs;

    sessions.push({
      folderName: entry.name,
      absolutePath: folderPath,
      title: metadata?.title || fm.title || entry.name,
      type: sessionType,
      date: createdAtIso,
      durationSec: Number(metadata?.durationSec ?? fm.duration_seconds ?? 0),
      language: metadata?.language || fm.language || 'zh',
      bookmarkCount: Array.isArray(metadata?.bookmarks)
        ? metadata.bookmarks.length
        : Number(fm.bookmarks ?? 0),
      frameCount,
      hasSummary,
      hasNotes,
      sortTs,
    });
  }

  sessions.sort((a, b) => b.sortTs - a.sortTs);

  return {
    rootDir,
    exists: true,
    sessions: sessions.slice(0, Math.max(1, limit)).map(({ sortTs: _s, ...rest }) => rest),
  };
}

/**
 * Resolves either `"latest"` or a concrete folderName safely inside `notesDir`
 * (blocking path traversal attempts).
 */
export async function resolveSessionFolder(notesDir, folderName) {
  const rootDir = resolveNotesDir(notesDir);

  if (!folderName || folderName === 'latest') {
    const listed = await listExportedSessions(rootDir, { limit: 1 });
    if (listed.sessions.length === 0) {
      throw new Error(`在資料夾 ${rootDir} 中找不到任何已匯出的 RecNote 課程／會議資料夾。`);
    }
    return listed.sessions[0].folderName;
  }

  const normalized = path.basename(folderName);
  if (normalized !== folderName || folderName.includes('..')) {
    throw new Error(`不合法的資料夾名稱：${folderName}`);
  }

  const target = path.join(rootDir, normalized);
  if (!(await fileExists(target))) {
    throw new Error(`找不到課程資料夾：${target}`);
  }
  return normalized;
}

/**
 * Loads full session details (session.md, metadata, frames, summary, notes).
 */
export async function readExportedSession(notesDir, folderName) {
  const rootDir = resolveNotesDir(notesDir);
  const resolvedFolder = await resolveSessionFolder(rootDir, folderName);
  const folderPath = path.join(rootDir, resolvedFolder);

  const [sessionMd, metadata, summaryMd, notesMd, promptTemplateMd] = await Promise.all([
    readTextSafe(path.join(folderPath, 'session.md')),
    readJsonSafe(path.join(folderPath, 'metadata.json')),
    readTextSafe(path.join(folderPath, 'summary.md')),
    readTextSafe(path.join(folderPath, 'notes.md')),
    readTextSafe(path.join(folderPath, 'PROMPT_TEMPLATE.md')),
  ]);

  const frames = await listSessionFrames(rootDir, resolvedFolder);

  return {
    folderName: resolvedFolder,
    absolutePath: folderPath,
    metadata,
    sessionMarkdown: sessionMd || '',
    summaryMarkdown: summaryMd,
    notesMarkdown: notesMd,
    promptTemplateMarkdown: promptTemplateMd,
    frames,
  };
}

/**
 * Lists frame images inside a session folder, optionally filtered by [startSec, endSec].
 */
export async function listSessionFrames(notesDir, folderName, options = {}) {
  const { startSec, endSec, maxFrames = 30 } = options;
  const rootDir = resolveNotesDir(notesDir);
  const resolvedFolder = await resolveSessionFolder(rootDir, folderName);
  const folderPath = path.join(rootDir, resolvedFolder);
  const metadata = await readJsonSafe(path.join(folderPath, 'metadata.json'));

  let items = [];

  if (Array.isArray(metadata?.frames) && metadata.frames.length > 0) {
    items = metadata.frames.map((f) => ({
      file: f.file,
      absolutePath: path.join(folderPath, f.file),
      timestampSec: Number(f.timestampSec) || 0,
      timestamp: f.timestamp || '00:00',
      source: f.source || 'auto-slide',
      label: f.label || path.basename(f.file),
    }));
  } else {
    const framesDir = path.join(folderPath, 'frames');
    if (await fileExists(framesDir)) {
      const files = (await fs.readdir(framesDir))
        .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
        .sort();
      items = files.map((f) => ({
        file: `frames/${f}`,
        absolutePath: path.join(framesDir, f),
        timestampSec: parseTimestampFromFilename(f),
        timestamp: formatSimpleTime(parseTimestampFromFilename(f)),
        source: f.includes('bookmark') ? 'bookmark' : f.includes('manual') ? 'manual' : 'auto-slide',
        label: f,
      }));
    }
  }

  if (typeof startSec === 'number') {
    items = items.filter((it) => it.timestampSec >= startSec);
  }
  if (typeof endSec === 'number') {
    items = items.filter((it) => it.timestampSec <= endSec);
  }

  return items.slice(0, Math.max(1, maxFrames));
}

function parseTimestampFromFilename(name) {
  const m = name.match(/(\d{2})-(\d{2})-(\d{2})/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function formatSimpleTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

/**
 * Full-text keyword search across all exported sessions (session.md, notes.md, summary.md).
 */
export async function searchExportedSessions(notesDir, query, options = {}) {
  const { limit = 20 } = options;
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];

  const listed = await listExportedSessions(notesDir, { limit: 200 });
  const results = [];

  for (const s of listed.sessions) {
    const candidates = [
      { file: 'session.md', path: path.join(s.absolutePath, 'session.md') },
      { file: 'notes.md', path: path.join(s.absolutePath, 'notes.md') },
      { file: 'summary.md', path: path.join(s.absolutePath, 'summary.md') },
    ];

    const matches = [];
    for (const c of candidates) {
      const content = await readTextSafe(c.path);
      if (!content) continue;
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.toLowerCase().includes(q)) {
          const tsMatch = line.match(/\[(\d{2}:\d{2}(?::\d{2})?)\]/);
          matches.push({
            file: c.file,
            lineNumber: i + 1,
            timestamp: tsMatch ? tsMatch[1] : null,
            excerpt: line.trim().slice(0, 220),
          });
          if (matches.length >= 6) break;
        }
      }
      if (matches.length >= 6) break;
    }

    if (matches.length > 0 || s.title.toLowerCase().includes(q)) {
      results.push({
        folderName: s.folderName,
        title: s.title,
        type: s.type,
        date: s.date,
        absolutePath: s.absolutePath,
        matches,
      });
      if (results.length >= limit) break;
    }
  }

  return results;
}

/**
 * Safely writes Markdown notes (default `notes.md`) into an exported session folder.
 */
export async function writeSessionNotes(notesDir, folderName, content, fileName = 'notes.md') {
  const rootDir = resolveNotesDir(notesDir);
  const resolvedFolder = await resolveSessionFolder(rootDir, folderName);
  const safeFileName = path.basename(fileName || 'notes.md');
  if (!safeFileName.endsWith('.md')) {
    throw new Error('僅允許寫入 .md 格式的筆記檔案');
  }
  const destPath = path.join(rootDir, resolvedFolder, safeFileName);
  await fs.writeFile(destPath, content, 'utf8');
  return { folderName: resolvedFolder, fileName: safeFileName, absolutePath: destPath };
}
