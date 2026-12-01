import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  listExportedSessions,
  listSessionFrames,
  readExportedSession,
  searchExportedSessions,
  writeSessionNotes,
} from '../../mcp/scanner.mjs';

const tempDirs: string[] = [];

async function makeTempNotesDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'recnote-mcp-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
});

describe('MCP local session scanner', () => {
  it('lists, reads latest, searches, lists frames, and saves notes safely', async () => {
    const root = await makeTempNotesDir();

    const s1 = path.join(root, '2026-11-28_react-hooks');
    const s2 = path.join(root, '2026-12-01_docker-networking');
    await fs.mkdir(path.join(s1, 'frames'), { recursive: true });
    await fs.mkdir(path.join(s2, 'frames'), { recursive: true });

    await fs.writeFile(
      path.join(s1, 'metadata.json'),
      JSON.stringify({
        title: 'React Hooks 實戰',
        type: 'course',
        createdAt: '2026-11-28T10:00:00.000Z',
        durationSec: 1800,
        bookmarks: [{ timestampSec: 120, note: 'useEffect cleanup' }],
        frames: [],
      })
    );
    await fs.writeFile(
      path.join(s1, 'session.md'),
      '# React Hooks 實戰\n- `[02:00]` 這裡講解 useEffect cleanup 避免記憶體外洩\n'
    );

    await fs.writeFile(
      path.join(s2, 'metadata.json'),
      JSON.stringify({
        title: 'Docker Networking 深入解析',
        type: 'course',
        createdAt: '2026-12-01T10:00:00.000Z',
        durationSec: 2400,
        bookmarks: [{ timestampSec: 300, note: 'Bridge DNS' }],
        frames: [
          {
            file: 'frames/001_00-05-00_slide.jpg',
            timestampSec: 300,
            timestamp: '05:00',
            source: 'auto-slide',
            label: '畫面切換 05:00',
          },
        ],
      })
    );
    await fs.writeFile(
      path.join(s2, 'session.md'),
      '# Docker Networking 深入解析\n- `[05:00]` user-defined bridge 會自動啟用內建 DNS 解析\n'
    );
    await fs.writeFile(path.join(s2, 'frames', '001_00-05-00_slide.jpg'), Buffer.from([0xff, 0xd8]));

    const listed = await listExportedSessions(root);
    expect(listed.exists).toBe(true);
    expect(listed.sessions).toHaveLength(2);
    expect(listed.sessions[0].folderName).toBe('2026-12-01_docker-networking');

    const latest = await readExportedSession(root, 'latest');
    expect(latest.folderName).toBe('2026-12-01_docker-networking');
    expect(latest.sessionMarkdown).toContain('內建 DNS 解析');
    expect(latest.frames).toHaveLength(1);

    const frames = await listSessionFrames(root, 'latest', { startSec: 200, endSec: 400 });
    expect(frames).toHaveLength(1);
    expect(frames[0].timestamp).toBe('05:00');

    const hits = await searchExportedSessions(root, 'useEffect');
    expect(hits).toHaveLength(1);
    expect(hits[0].folderName).toBe('2026-11-28_react-hooks');
    expect(hits[0].matches[0].timestamp).toBe('02:00');

    const saved = await writeSessionNotes(root, 'latest', '# 整理後筆記\n- 重點 1\n');
    expect(saved.fileName).toBe('notes.md');
    const written = await fs.readFile(path.join(s2, 'notes.md'), 'utf8');
    expect(written).toContain('# 整理後筆記');

    // Path traversal guard
    await expect(readExportedSession(root, '../etc')).rejects.toThrow(/不合法/);
    await expect(writeSessionNotes(root, 'latest', 'bad', 'evil.sh')).rejects.toThrow(/\.md/);
  });
});
