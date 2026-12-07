const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The signature (8) and IHDR (4 length, 4 type, 13 data, 4 CRC), which always comes first. */
const IHDR_END = 33;
const PHYS = 0x70485973;
const IDAT = 0x49444154;

/** CRC-32 as PNG defines it, over a chunk's type and data. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** A PNG pHYs chunk: the print resolution, which PNG stores in pixels per metre. */
export function physChunk(dpi: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(21);
  const view = new DataView(bytes.buffer);
  const perMetre = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  view.setUint32(4, PHYS);
  view.setUint32(8, perMetre);
  view.setUint32(12, perMetre);
  view.setUint8(16, 1); // the unit is the metre
  view.setUint32(17, crc32(bytes.subarray(4, 17)));
  return bytes;
}

/**
 * The same PNG, saying its dpi. Works on slices, so a print of 100 MB is never read into memory.
 * Rejects when the blob is not a PNG.
 */
export async function withDpi(blob: Blob, dpi: number): Promise<Blob> {
  const start = new Uint8Array(await blob.slice(0, IHDR_END).arrayBuffer());
  if (start.length < IHDR_END || SIGNATURE.some((b, i) => start[i] !== b)) throw new Error("Not a PNG");

  const parts: BlobPart[] = [start, physChunk(dpi)];
  let keepFrom = IHDR_END;
  // pHYs may only come before the pixels, so the walk over chunk headers stops at the first IDAT.
  for (let at = IHDR_END; ; ) {
    const head = new DataView(await blob.slice(at, at + 8).arrayBuffer());
    if (head.byteLength < 8) throw new Error("A PNG with no IDAT");
    const type = head.getUint32(4);
    if (type === IDAT) break;
    const end = at + 12 + head.getUint32(0);
    if (type === PHYS) {
      parts.push(blob.slice(keepFrom, at));
      keepFrom = end;
    }
    at = end;
  }
  parts.push(blob.slice(keepFrom));
  return new Blob(parts, { type: blob.type });
}
