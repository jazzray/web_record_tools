#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  listExportedSessions,
  listSessionFrames,
  readExportedSession,
  resolveNotesDir,
  searchExportedSessions,
  writeSessionNotes,
} from './scanner.mjs';

function parseCliDirArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir' && argv[i + 1]) {
      return argv[i + 1];
    }
    if (argv[i].startsWith('--dir=')) {
      return argv[i].slice('--dir='.length);
    }
  }
  return process.env.RECNOTE_DIR || '~/course-notes';
}

const NOTES_DIR = resolveNotesDir(parseCliDirArg(process.argv.slice(2)));

const server = new McpServer({
  name: 'recnote-studio',
  version: '1.0.0',
});

server.registerTool(
  'list_sessions',
  {
    title: '列出已匯出的課程與會議紀錄',
    description:
      '掃描本機 RecNote Studio 課程匯出資料夾，列出所有課程與會議紀錄（預設由最新到最舊），包含標題、時長、書籤數、截圖數與是否已整理筆記。',
    inputSchema: {
      type: z
        .enum(['all', 'course', 'meeting'])
        .optional()
        .default('all')
        .describe('篩選紀錄類型：all、course（課程）或 meeting（會議）'),
      limit: z.number().int().min(1).max(100).optional().default(20).describe('最多回傳筆數'),
    },
  },
  async ({ type, limit }) => {
    const result = await listExportedSessions(NOTES_DIR, { type, limit });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);

server.registerTool(
  'get_session',
  {
    title: '讀取指定課程／會議的逐字稿與投影片清單',
    description:
      '讀取某堂課程或會議的 session.md（時間軸逐字稿與書籤）、metadata.json、已存在的 summary.md／notes.md，以及所有投影片／程式碼截圖清單。folderName 可傳入 "latest" 自動取得最新一堂課。',
    inputSchema: {
      folderName: z
        .string()
        .optional()
        .default('latest')
        .describe('課程資料夾名稱，或傳入 "latest" 取得最新匯出的紀錄'),
    },
  },
  async ({ folderName }) => {
    const data = await readExportedSession(NOTES_DIR, folderName);
    const header = [
      `# RecNote Session: ${data.folderName}`,
      `- 目錄路徑：${data.absolutePath}`,
      `- 投影片／截圖數量：${data.frames.length}`,
      `- 已有網頁摘要 (summary.md)：${data.summaryMarkdown ? '是' : '否'}`,
      `- 已有整理筆記 (notes.md)：${data.notesMarkdown ? '是' : '否'}`,
      '',
      '## 截圖檔案索引（可呼叫 get_session_frames 檢視圖片）',
      ...data.frames.map((f) => `- [${f.timestamp}] ${f.label} -> ${f.absolutePath}`),
      '',
      '---',
      '',
      data.sessionMarkdown || '（session.md 為空）',
    ].join('\n');

    return {
      content: [{ type: 'text', text: header }],
    };
  }
);

server.registerTool(
  'search_sessions',
  {
    title: '跨堂課全文搜尋逐字稿與筆記',
    description:
      '在所有已匯出的 RecNote 課程與會議紀錄（session.md、notes.md、summary.md）中搜尋關鍵字，回傳符合的課程名稱、段落摘錄與 [MM:SS] 時間戳。',
    inputSchema: {
      query: z.string().min(1).describe('搜尋關鍵字（例如：Docker、useEffect、Action Items）'),
      limit: z.number().int().min(1).max(50).optional().default(15).describe('最多回傳幾堂課'),
    },
  },
  async ({ query, limit }) => {
    const hits = await searchExportedSessions(NOTES_DIR, query, { limit });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              notesDir: NOTES_DIR,
              query,
              totalMatchedSessions: hits.length,
              results: hits,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.registerTool(
  'get_session_frames',
  {
    title: '取得課程投影片／程式碼畫面截圖',
    description:
      '取得指定課程（或 "latest"）的投影片／程式碼關鍵截圖清單，並可設定 includeImages=true 直接回傳圖片內容供多模態模型閱讀畫面上的程式碼與簡報。可搭配 startSec / endSec 鎖定特定時間區段。',
    inputSchema: {
      folderName: z.string().optional().default('latest').describe('課程資料夾名稱，或 "latest"'),
      startSec: z.number().min(0).optional().describe('起始秒數（選填）'),
      endSec: z.number().min(0).optional().describe('結束秒數（選填）'),
      maxFrames: z
        .number()
        .int()
        .min(1)
        .max(12)
        .optional()
        .default(6)
        .describe('最多回傳幾張截圖（預設 6，最多 12 以避免超過 context 限制）'),
      includeImages: z
        .boolean()
        .optional()
        .default(true)
        .describe('是否直接附帶圖片內容供視覺檢視'),
    },
  },
  async ({ folderName, startSec, endSec, maxFrames, includeImages }) => {
    const frames = await listSessionFrames(NOTES_DIR, folderName, {
      startSec,
      endSec,
      maxFrames,
    });

    const content = [
      {
        type: 'text',
        text: JSON.stringify({ count: frames.length, frames }, null, 2),
      },
    ];

    if (includeImages) {
      for (const f of frames) {
        try {
          const buf = await fs.readFile(f.absolutePath);
          const ext = path.extname(f.absolutePath).toLowerCase();
          const mimeType =
            ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
          content.push({
            type: 'text',
            text: `畫面截圖 [${f.timestamp}] ${f.label} (${f.file})`,
          });
          content.push({
            type: 'image',
            data: buf.toString('base64'),
            mimeType,
          });
        } catch {
          // Skip unreadable image file gracefully
        }
      }
    }

    return { content };
  }
);

server.registerTool(
  'save_session_notes',
  {
    title: '將整理好的課程筆記／會議紀要寫回課程資料夾',
    description:
      '將 Coding Agent 整理完成的 Markdown 課程筆記或會議紀要寫入對應課程資料夾（預設檔名為 notes.md）。',
    inputSchema: {
      folderName: z.string().optional().default('latest').describe('課程資料夾名稱，或 "latest"'),
      content: z.string().min(1).describe('完整的 Markdown 筆記內容'),
      fileName: z
        .string()
        .optional()
        .default('notes.md')
        .describe('輸出檔名（須為 .md 結尾，預設 notes.md）'),
    },
  },
  async ({ folderName, content, fileName }) => {
    const saved = await writeSessionNotes(NOTES_DIR, folderName, content, fileName);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              ok: true,
              message: `已成功儲存筆記至 ${saved.absolutePath}`,
              ...saved,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[recnote-mcp] Ready. Watching exported bundles in: ${NOTES_DIR}`);
}

main().catch((err) => {
  console.error('[recnote-mcp] Fatal error:', err);
  process.exit(1);
});
