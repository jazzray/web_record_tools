export function formatTime(seconds: number, forceHours = false): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0 || forceHours) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatVttTime(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}.${pad(ms, 3)}`;
}

export function formatTimeFileTag(seconds: number): string {
  return formatTime(seconds, true).replace(/:/g, '-');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateSlug(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function sanitizeFolderName(name: string): string {
  const withoutControls = Array.from(name.trim())
    .filter((ch) => ch.charCodeAt(0) >= 32)
    .join('');
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 64);
  return cleaned || 'untitled_session';
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Parse SRT or WebVTT text into normalized TranscriptSegment items.
 */
export function parseSubtitleText(
  raw: string
): Array<{ id: string; startSec: number; endSec: number; text: string }> {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .replace(/^WEBVTT[^\n]*\n*/i, '')
    .split(/\n{2,}/);

  const timeRegex =
    /(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})/;

  const segments: Array<{ id: string; startSec: number; endSec: number; text: string }> = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeLineIndex = lines.findIndex((l) => timeRegex.test(l));
    if (timeLineIndex === -1) continue;

    const match = lines[timeLineIndex].match(timeRegex);
    if (!match) continue;

    const startSec =
      (match[1] ? Number(match[1]) * 3600 : 0) +
      Number(match[2]) * 60 +
      Number(match[3]) +
      Number(match[4]) / 1000;
    const endSec =
      (match[5] ? Number(match[5]) * 3600 : 0) +
      Number(match[6]) * 60 +
      Number(match[7]) +
      Number(match[8]) / 1000;

    const text = lines
      .slice(timeLineIndex + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();

    if (text) {
      segments.push({
        id: generateId('seg'),
        startSec,
        endSec: Math.max(endSec, startSec + 0.5),
        text,
      });
    }
  }

  // Fallback: if plain text without timestamps, split by lines
  if (segments.length === 0) {
    const plainLines = normalized
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    plainLines.forEach((line, idx) => {
      segments.push({
        id: generateId('seg'),
        startSec: idx * 5,
        endSec: (idx + 1) * 5,
        text: line,
      });
    });
  }

  return segments;
}
