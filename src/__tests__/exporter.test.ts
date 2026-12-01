import { describe, expect, it } from 'vitest';
import {
  buildAgentGuideMarkdown,
  buildAgentSessionMarkdown,
  buildCodingAgentInstruction,
  buildWebVtt,
} from '../lib/exporter';
import { computeFrameDiff } from '../lib/frameDetector';
import type { BookmarkRecord, KeyframeRecord, SessionRecord, TranscriptSegment } from '../types';

const mockSession: SessionRecord = {
  id: 'sess_test123',
  title: 'Docker Networking 實戰',
  type: 'course',
  createdAt: new Date('2026-12-01T10:00:00Z').getTime(),
  updatedAt: new Date('2026-12-01T11:00:00Z').getTime(),
  durationSec: 125,
  preset: 'course-720p',
  videoMimeType: 'video/webm',
  audioMimeType: 'audio/webm',
  videoSizeBytes: 1024,
  audioSizeBytes: 512,
  hasVideo: true,
  hasAudio: true,
  storageMode: 'opfs',
  videoFileName: 'sess_test123_video.webm',
  audioFileName: 'sess_test123_audio.webm',
  language: 'zh',
  tags: [],
  hasTranscript: true,
  hasSummary: false,
  keyframeCount: 1,
  bookmarkCount: 1,
};

describe('Agent Bundle exporter & frame detector', () => {
  it('builds chronologically interleaved session.md with YAML frontmatter and frame links', () => {
    const keyframes: KeyframeRecord[] = [
      {
        id: 'kf_1',
        sessionId: mockSession.id,
        timestampSec: 10,
        source: 'auto-slide',
        label: '畫面切換 00:10',
        diffScore: 0.25,
        mimeType: 'image/jpeg',
        blob: new Blob(['fake'], { type: 'image/jpeg' }),
        width: 1280,
        height: 720,
      },
    ];
    const bookmarks: BookmarkRecord[] = [
      {
        id: 'bm_1',
        sessionId: mockSession.id,
        timestampSec: 10,
        note: '重要 Bridge DNS 示範',
        keyframeId: 'kf_1',
        createdAt: Date.now(),
      },
    ];
    const segments: TranscriptSegment[] = [
      { id: 'seg_1', startSec: 2, endSec: 8, text: '先看預設 bridge 模式' },
      { id: 'seg_2', startSec: 12, endSec: 20, text: '自建網路會啟用內建 DNS' },
    ];

    const md = buildAgentSessionMarkdown({
      session: mockSession,
      keyframes,
      bookmarks,
      segments,
    });

    expect(md).toContain('title: "Docker Networking 實戰"');
    expect(md).toContain('重要 Bridge DNS 示範');
    const timelineImg = '![畫面切換 00:10](./frames/001_00-00-10_slide.jpg)';
    expect(md).toContain(timelineImg);
    expect(md.indexOf('先看預設 bridge 模式')).toBeLessThan(md.indexOf(timelineImg));
    expect(md.indexOf(timelineImg)).toBeLessThan(md.indexOf('自建網路會啟用內建 DNS'));

    const vtt = buildWebVtt(segments);
    expect(vtt).toContain('WEBVTT');
    expect(vtt).toContain('00:00:02.000 --> 00:00:08.000');

    const agyCmd = buildCodingAgentInstruction(mockSession, 'antigravity', '~/course-notes');
    expect(agyCmd).toContain('~/course-notes/');
    expect(agyCmd).toContain('session.md');
    expect(agyCmd).toContain('frames/');

    const claudeCmd = buildCodingAgentInstruction(mockSession, 'claude-code', '~/course-notes');
    expect(claudeCmd).toContain('claude "');

    const codexCmd = buildCodingAgentInstruction(mockSession, 'codex', '~/course-notes');
    expect(codexCmd).toContain('codex "');

    const cursorCmd = buildCodingAgentInstruction(mockSession, 'cursor', '~/course-notes');
    expect(cursorCmd).toContain('@2026-12-01_Docker_Networking_實戰/session.md');

    const guide = buildAgentGuideMarkdown(mockSession);
    expect(guide).toContain('# AGENTS.md');
    expect(guide).toContain('frames/*.jpg');
  });

  it('computes normalized luminance diff between RGBA frame buffers', () => {
    const black = new Uint8ClampedArray(16).fill(0);
    const white = new Uint8ClampedArray(16).fill(255);
    expect(computeFrameDiff(black, black)).toBe(0);
    expect(computeFrameDiff(black, white)).toBeCloseTo(1, 5);
  });
});
