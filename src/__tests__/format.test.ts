import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatTime,
  formatVttTime,
  parseSubtitleText,
  sanitizeFolderName,
} from '../lib/format';

describe('format utilities', () => {
  it('formats durations accurately', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(75)).toBe('01:15');
    expect(formatTime(3665)).toBe('01:01:05');
    expect(formatTime(75, true)).toBe('00:01:15');
  });

  it('formats WebVTT timestamps with milliseconds', () => {
    expect(formatVttTime(65.25)).toBe('00:01:05.250');
    expect(formatVttTime(3600)).toBe('01:00:00.000');
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15.0 MB');
  });

  it('sanitizes folder names across macOS/Windows', () => {
    expect(sanitizeFolderName('React 19: Hooks / Perf?')).toBe('React_19_Hooks_Perf');
    expect(sanitizeFolderName('   ')).toBe('untitled_session');
  });

  it('parses SRT and WebVTT subtitles into timed segments', () => {
    const srt = `1
00:00:01,000 --> 00:00:04,500
大家好，今天來看 React 19

2
00:00:05,000 --> 00:00:09,200
重點是 <b>useTransition</b>
`;
    const parsed = parseSubtitleText(srt);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].startSec).toBe(1);
    expect(parsed[0].endSec).toBe(4.5);
    expect(parsed[0].text).toBe('大家好，今天來看 React 19');
    expect(parsed[1].text).toBe('重點是 useTransition');
  });
});
