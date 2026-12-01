/**
 * Zero-dependency browser WebM duration metadata patcher.
 * Chrome's MediaRecorder writes WebM files with an unknown Segment size and no
 * Segment Info Duration element, causing HTML5 <video> to display Infinity duration
 * and break seeking. This helper patches or injects the EBML Duration element
 * (ID 0x4489, 8-byte IEEE-754 float in TimecodeScale units, default 1ms) inside
 * the Segment Info (0x1549A966) header in O(1) memory (only reads first 64KB).
 */

function readVintLength(firstByte: number): number {
  let mask = 0x80;
  let len = 1;
  while (len <= 8 && (firstByte & mask) === 0) {
    mask >>= 1;
    len += 1;
  }
  return len;
}

function readVintSize(bytes: Uint8Array, offset: number): { value: number; length: number } {
  const length = readVintLength(bytes[offset]);
  let value = bytes[offset] & ((1 << (8 - length)) - 1);
  for (let i = 1; i < length; i++) {
    value = value * 256 + bytes[offset + i];
  }
  return { value, length };
}

function encodeVintSize(value: number, byteLength: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(byteLength));
  let v = value;
  for (let i = byteLength - 1; i >= 0; i--) {
    out[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  out[0] |= 1 << (8 - byteLength);
  return out;
}

function findSequence(haystack: Uint8Array, needle: number[], start = 0): number {
  outer: for (let i = start; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/**
 * Returns a new Blob with the WebM Segment Info Duration patched to `durationMs`.
 * If the file is not WebM or structure is unexpected, safely returns the original Blob.
 */
export async function patchWebmDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob.type.includes('webm') || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob;
  }

  try {
    const headerLimit = Math.min(blob.size, 65536);
    const headerBuf = await blob.slice(0, headerLimit).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);

    // EBML Segment Info element ID: 0x15 0x49 0xA9 0x66
    const infoIdPos = findSequence(bytes, [0x15, 0x49, 0xa9, 0x66]);
    if (infoIdPos === -1) return blob;

    const sizeOffset = infoIdPos + 4;
    const { value: infoSize, length: sizeLen } = readVintSize(bytes, sizeOffset);
    const infoDataStart = sizeOffset + sizeLen;
    const infoDataEnd = Math.min(bytes.length, infoDataStart + infoSize);

    // Check TimecodeScale (0x2AD7B1), default is 1,000,000 ns (1 ms)
    let timecodeScaleNs = 1_000_000;
    const scalePos = findSequence(bytes, [0x2a, 0xd7, 0xb1], infoDataStart);
    if (scalePos !== -1 && scalePos < infoDataEnd) {
      const { value: sLen, length: slv } = readVintSize(bytes, scalePos + 3);
      let scaleVal = 0;
      for (let i = 0; i < sLen; i++) {
        scaleVal = scaleVal * 256 + bytes[scalePos + 3 + slv + i];
      }
      if (scaleVal > 0) timecodeScaleNs = scaleVal;
    }

    const durationTicks = (durationMs * 1_000_000) / timecodeScaleNs;

    // Look for existing Duration element (0x44 0x89) inside Info
    const existingDurPos = findSequence(bytes, [0x44, 0x89], infoDataStart);
    if (existingDurPos !== -1 && existingDurPos < infoDataEnd) {
      const { value: durLen, length: dlv } = readVintSize(bytes, existingDurPos + 2);
      const valOffset = existingDurPos + 2 + dlv;
      const patched = new Uint8Array(new ArrayBuffer(bytes.length));
      patched.set(bytes);
      const dv = new DataView(patched.buffer, valOffset, durLen);
      if (durLen === 4) {
        dv.setFloat32(0, durationTicks, false);
        return new Blob([patched, blob.slice(headerLimit)], { type: blob.type });
      }
      if (durLen === 8) {
        dv.setFloat64(0, durationTicks, false);
        return new Blob([patched, blob.slice(headerLimit)], { type: blob.type });
      }
    }

    // Inject new Duration element (ID 0x4489 + size 0x88 (8 bytes) + float64 = 11 bytes)
    const durationEl = new Uint8Array(new ArrayBuffer(11));
    durationEl[0] = 0x44;
    durationEl[1] = 0x89;
    durationEl[2] = 0x88; // VINT size = 8
    new DataView(durationEl.buffer, 3, 8).setFloat64(0, durationTicks, false);

    const newInfoSize = infoSize + durationEl.length;
    const maxForSizeLen = Math.pow(2, 7 * sizeLen) - 2;
    const newSizeLen = newInfoSize > maxForSizeLen ? sizeLen + 1 : sizeLen;
    const encodedNewSize = encodeVintSize(newInfoSize, newSizeLen);

    const beforeSize = bytes.slice(0, sizeOffset);
    const infoBody = bytes.slice(infoDataStart, infoDataEnd);
    const afterInfo = bytes.slice(infoDataEnd);

    return new Blob(
      [beforeSize, encodedNewSize, infoBody, durationEl, afterInfo, blob.slice(headerLimit)],
      { type: blob.type }
    );
  } catch {
    return blob;
  }
}
