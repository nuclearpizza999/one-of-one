import { crc32 } from "node:zlib";
import { describe, expect, it } from "vitest";
import { physChunk, withDpi } from "../src/pngDpi";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

const ihdr = chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
const srgb = chunk("sRGB", Buffer.from([0]));
const idat = chunk("IDAT", Buffer.from("not really pixels"));
const iend = chunk("IEND", Buffer.alloc(0));
const phys300 = chunk("pHYs", Buffer.from([0, 0, 0x2e, 0x23, 0, 0, 0x2e, 0x23, 1]));
const phys72 = chunk("pHYs", Buffer.from([0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1]));

const png = (...chunks: Buffer[]) => new Blob([new Uint8Array(Buffer.concat([SIGNATURE, ...chunks]))], { type: "image/png" });
const bytes = async (b: Blob) => Buffer.from(await b.arrayBuffer());

describe("physChunk", () => {
  it("says 11811 pixels per metre both ways for 300 dpi, with a valid CRC", () => {
    expect(Buffer.from(physChunk(300))).toEqual(phys300);
    expect(phys300.readUInt32BE(8)).toBe(11811);
  });
});

describe("withDpi", () => {
  it("puts the chunk right after IHDR and leaves every other byte alone", async () => {
    const out = await withDpi(png(ihdr, srgb, idat, iend), 300);
    expect(out.type).toBe("image/png");
    expect(await bytes(out)).toEqual(Buffer.concat([SIGNATURE, ihdr, phys300, srgb, idat, iend]));
  });
  it("replaces a pHYs the browser wrote", async () => {
    const out = await withDpi(png(ihdr, srgb, phys72, idat, iend), 300);
    expect(await bytes(out)).toEqual(Buffer.concat([SIGNATURE, ihdr, phys300, srgb, idat, iend]));
  });
  it("rejects what is not a PNG", async () => {
    await expect(withDpi(new Blob(["png"]), 300)).rejects.toThrow("Not a PNG");
    await expect(withDpi(new Blob(["x".repeat(200)]), 300)).rejects.toThrow("Not a PNG");
  });
  it("rejects a PNG that ends before its pixels", async () => {
    await expect(withDpi(png(ihdr, srgb), 300)).rejects.toThrow("no IDAT");
  });
});
