# Print download Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Print sheet can download the print as a file on any device, with the photo at its native size and the PNG tagged 300 dpi.

**Architecture:** `packages/card` draws the print uncapped, falls back to smaller sizes only when the device can't draw it, and tags the PNG through a new `pngDpi.ts`. `apps/web/lib/print.ts` splits the hand-over from the render, so Download and Share are two explicit paths. The Print sheet's one action becomes Share (where supported) and Download.

**Tech Stack:** TypeScript, React 19, Next.js App Router, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-print-download-design.md`

## Global Constraints

- **Working tree:** run every command from this worktree's root, on branch `print-download`. No new dependencies. `packages/card` has no app imports.
- **Geometry does not move.** `layout.ts` is untouched and `e2e/equivalence.spec.ts` passes unchanged.
- **Values:** fallback widths `[4800, 2400]`; 300 dpi, which is 11811 pixels per metre; the download's object URL lives 60 seconds.
- **Labels:** "Share print" and "Download print". Download is last and filled. "Save print" goes.
- **Status lines:** "Print saved.", "Print shared.", "Share cancelled.", "Couldn't open the share sheet, so the print was downloaded."
- **Prose and comments** use British spelling ("colour").
- **Commits:** one plain descriptive sentence, a blank line, then the Co-Authored-By line.
- **Playwright** runs on port 3100 through a config outside the repo, because port 3000 is in use by the main checkout's dev server.

## File map

| File | Change |
| --- | --- |
| `packages/card/src/pngDpi.ts`, `packages/card/test/pngDpi.test.ts` | Create: `physChunk`, `withDpi` |
| `packages/card/src/renderPng.ts`, `packages/card/test/renderPng.test.ts` | No cap, fallback widths, blank-canvas check, dpi tag |
| `packages/card/src/index.ts` | Exports |
| `apps/web/lib/print.ts`, `apps/web/lib/print.test.ts` | `PrintVia`, `canSharePrints`, `handOver` |
| `apps/web/components/PrintSheet.tsx`, `Icon.tsx` | Share and Download cells, two icons |
| `apps/web/app/make/MakeScreen.tsx`, `apps/web/app/card/[id]/CardScreen.tsx` | Pass `via` on |
| `e2e/make.spec.ts`, `e2e/card.spec.ts` | New label, sharing browsers, dpi |
| `SPEC.md`, `CLAUDE.md` | Export line, Print screen, icons, Print sheet |

---

### Task 1: The dpi tag

**Files:** Create `packages/card/src/pngDpi.ts`, `packages/card/test/pngDpi.test.ts`.

**Interfaces:**
- Produces: `physChunk(dpi: number): Uint8Array<ArrayBuffer>`; `withDpi(blob: Blob, dpi: number): Promise<Blob>`, which rejects when the blob is not a PNG.

- [ ] **Step 1: Write the failing test** in `packages/card/test/pngDpi.test.ts`

```ts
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
```

- [ ] **Step 2:** `npm test -w packages/card -- pngDpi`. Expected: FAIL, cannot find `../src/pngDpi`.

- [ ] **Step 3: Implement** `packages/card/src/pngDpi.ts`

```ts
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
```

- [ ] **Step 4:** `npm test -w packages/card -- pngDpi`. Expected: 5 passed.
- [ ] **Step 5: Commit** "Add withDpi, which tags a PNG with its print resolution without reading the whole file".

---

### Task 2: Draw the print at native size

**Files:** Modify `packages/card/src/renderPng.ts`, `packages/card/src/index.ts`, `packages/card/test/renderPng.test.ts`.

**Interfaces:**
- Consumes: `withDpi(blob, dpi)` from Task 1.
- Produces: `PRINT_FALLBACK_WIDTHS = [4800, 2400]`, `PRINT_DPI = 300`; `printDimensions(naturalW, naturalH, cap = Infinity, shape = "card")`; `Ctx2D.getImageData(x, y, w, h): { data: ArrayLike<number> }`. `PRINT_CAP` and `RenderPngInput.cap` are gone. `RenderPngResult` keeps its fields.

- [ ] **Step 1: Change the tests** in `packages/card/test/renderPng.test.ts`

`fakeCtx` takes the alpha its canvas reads back, `function fakeCtx(alpha = 255)`, and gains `getImageData: () => ({ data: [255, 255, 255, alpha] })`. The import of `PRINT_CAP` goes. In `printDimensions`:

```ts
  it("keeps the photo's native width, however large", () => {
    expect(printDimensions(900, 1200)).toEqual({
      photoW: 900, photoH: 1200, scale: 1, W: 1000, u: 10, H: 1410, shape: "card",
    });
    expect(printDimensions(8064, 6048)).toMatchObject({ photoW: 8064, photoH: 6048, scale: 1, W: 8960 });
  });
  it("caps the photo's width when given a cap, and scales the height", () => {
    expect(printDimensions(6000, 4000, 4800)).toEqual({
      photoW: 4800, photoH: 3200, scale: 0.8, W: 5333, u: 53.33, H: 4320, shape: "card",
    });
    expect(printDimensions(6000, 4000, 2400)).toMatchObject({ photoW: 2400, photoH: 1600, W: 2667 });
  });
```

In `renderPng`, `fakeCanvasFactory(maxWidth, blankAbove = Infinity)` makes contexts with `fakeCtx(w > blankAbove ? 0 : 255)`, and the retry tests become:

```ts
  it("draws a 48 MP photo at its native size in every shape", async () => {
    for (const shape of ["card", "gallery", "thin"] as const) {
      const { createCanvas, contexts } = fakeCanvasFactory(10_000);
      const r = await renderPng({ ...spec, image, naturalWidth: 8064, naturalHeight: 6048, shape, createCanvas, toBlob });
      expect(r.reduced).toBe(false);
      expect(contexts[0]!.calls.find((c) => c[0] === "drawImage")!.slice(4)).toEqual([8064, 6048]);
    }
  });

  it("falls back to 4800 px, then 2400 px, when the canvas cannot be made", async () => {
    const at4800 = fakeCanvasFactory(6000);
    expect(
      await renderPng({ ...spec, image, naturalWidth: 8064, naturalHeight: 6048, createCanvas: at4800.createCanvas, toBlob }),
    ).toMatchObject({ width: 5333, reduced: true });
    const at2400 = fakeCanvasFactory(3000);
    expect(
      await renderPng({ ...spec, image, naturalWidth: 8064, naturalHeight: 6048, createCanvas: at2400.createCanvas, toBlob }),
    ).toMatchObject({ width: 2667, reduced: true });
  });

  it("never falls back to a size that is not smaller than the photo", async () => {
    const { createCanvas, made } = fakeCanvasFactory(10_000);
    const failing = async () => { throw new Error("toBlob returned null"); };
    await expect(
      renderPng({ ...spec, image, naturalWidth: 4032, naturalHeight: 3024, createCanvas, toBlob: failing }),
    ).rejects.toThrow("toBlob returned null");
    expect(made.map((m) => m.w)).toEqual([4480, 2667]);
  });

  it("treats a canvas that drew nothing as a failure and tries the next size", async () => {
    const { createCanvas, made } = fakeCanvasFactory(10_000, 6000);
    const r = await renderPng({ ...spec, image, naturalWidth: 8064, naturalHeight: 6048, createCanvas, toBlob });
    expect(made.map((m) => m.w)).toEqual([8960, 5333]);
    expect(r).toMatchObject({ width: 5333, reduced: true });
  });

  it("tags the PNG 300 dpi", async () => {
    const { createCanvas } = fakeCanvasFactory(10_000);
    // The smallest PNG withDpi accepts: the signature, IHDR and the start of IDAT.
    const raw = new Uint8Array(45);
    raw.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    raw.set([0x49, 0x44, 0x41, 0x54], 37);
    const r = await renderPng({
      ...spec, image, naturalWidth: 900, naturalHeight: 1200, createCanvas,
      toBlob: async () => new Blob([raw], { type: "image/png" }),
    });
    const out = new DataView(await r.blob.arrayBuffer());
    expect(out.byteLength).toBe(45 + 21);
    expect(out.getUint32(41)).toBe(11811);
  });
```

"throws when both attempts fail" becomes "throws when every size fails". "returns a blob at full size" stays: its three-byte blob is not a PNG, which proves a failed tag still returns the print. The per-shape test passes `Infinity` for `PRINT_CAP`, and its last line becomes `expect(printDimensions(6864, 5152, 4800, "gallery")).toMatchObject({ photoW: 4800, W: 5106 });`.

- [ ] **Step 2:** `npm test -w packages/card -- renderPng`. Expected: FAIL on the native-size, fallback, blank-canvas and dpi tests.

- [ ] **Step 3: Implement** in `packages/card/src/renderPng.ts`

```ts
/** Photo widths to try, in pixels, when the device cannot draw the photo at its native width. */
export const PRINT_FALLBACK_WIDTHS = [4800, 2400];

/** The resolution the PNG states: a 3600 px wide print opens at 12 inches. */
export const PRINT_DPI = 300;
```

`printDimensions` defaults `cap = Infinity`. `Ctx2D` gains `getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };`. `RenderPngInput.cap` goes. The body of `renderPng` after the border is loaded:

```ts
  const widths = [input.naturalWidth, ...PRINT_FALLBACK_WIDTHS.filter((w) => w < input.naturalWidth)];

  let lastError: unknown;
  for (const width of widths) {
    const dims = printDimensions(input.naturalWidth, input.naturalHeight, width, input.shape ?? "card");
    let canvas: CanvasTarget | null = null;
    try {
      canvas = createCanvas(dims.W, dims.H);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Could not get a 2d context");
      drawCard(ctx, input.image, dims, input, borderImage);
      // Some browsers take a canvas that is too big and draw nothing. The mat fills the whole print, so its last pixel is opaque.
      if (ctx.getImageData(dims.W - 1, dims.H - 1, 1, 1).data[3] !== 255) throw new Error("The canvas drew nothing");
      const blob = await toBlob(canvas);
      return {
        // The tag is never worth losing a print over.
        blob: await withDpi(blob, PRINT_DPI).catch(() => blob),
        width: dims.W,
        height: dims.H,
        fontsLoaded,
        reduced: dims.photoW < input.naturalWidth,
        borderDrawn: borderImage !== null,
      };
    } catch (e) {
      lastError = e;
    } finally {
      // Give the memory back now: phones count a canvas against their limit until it is collected.
      if (canvas) canvas.width = canvas.height = 0;
    }
  }
```

`index.ts` exports `PRINT_DPI, PRINT_FALLBACK_WIDTHS` in place of `PRINT_CAP`.

- [ ] **Step 4:** `npm test -w packages/card` and `npm run typecheck`. Expected: all pass.
- [ ] **Step 5: Commit** "Draw the print with the photo at its native size, fall back to 4800 and 2400 px only when the device cannot, and tag it 300 dpi".

---

### Task 3: Share and Download on the Print sheet

**Files:** Modify `apps/web/lib/print.ts`, `apps/web/lib/print.test.ts`, `apps/web/components/PrintSheet.tsx`, `apps/web/components/Icon.tsx`, `apps/web/app/make/MakeScreen.tsx`, `apps/web/app/card/[id]/CardScreen.tsx`, `e2e/make.spec.ts`, `e2e/card.spec.ts`, `SPEC.md`, `CLAUDE.md`.

**Interfaces:**
- Consumes: `renderPng` from Task 2.
- Produces: `type PrintVia = "download" | "share"`; `canSharePrints(): boolean`; `handOver(file: File, via: PrintVia): Promise<string>`; `PrintInput.via`; `PrintChoice.via`; `PrintSheetProps.onPrint` in place of `onSave`.

- [ ] **Step 1: Write the failing unit tests** in `apps/web/lib/print.test.ts`

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canSharePrints, handOver, slug } from "./print";

const file = new File(["png"], "one-of-one-seoul.png", { type: "image/png" });

describe("handOver", () => {
  const link = { href: "", download: "", click: vi.fn() };
  const share = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { share });
    vi.stubGlobal("document", { createElement: () => link });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:print");
    vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    link.click.mockReset();
    share.mockReset();
  });

  it("downloads without touching the share sheet, even where there is one", async () => {
    expect(await handOver(file, "download")).toBe("Print saved.");
    expect(share).not.toHaveBeenCalled();
    expect(link).toMatchObject({ href: "blob:print", download: "one-of-one-seoul.png" });
    expect(link.click).toHaveBeenCalledOnce();
  });
  it("keeps the download's URL for a minute, so a large file is not cut off", async () => {
    await handOver(file, "download");
    vi.advanceTimersByTime(59_000);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:print");
  });
  it("shares the file", async () => {
    share.mockResolvedValue(undefined);
    expect(await handOver(file, "share")).toBe("Print shared.");
    expect(share).toHaveBeenCalledWith({ files: [file] });
    expect(link.click).not.toHaveBeenCalled();
  });
  it("downloads nothing when the person closes the share sheet", async () => {
    share.mockRejectedValue(new DOMException("closed", "AbortError"));
    expect(await handOver(file, "share")).toBe("Share cancelled.");
    expect(link.click).not.toHaveBeenCalled();
  });
  it("downloads and says so when the browser refuses to share", async () => {
    share.mockRejectedValue(new DOMException("too late", "NotAllowedError"));
    expect(await handOver(file, "share")).toBe("Couldn't open the share sheet, so the print was downloaded.");
    expect(link.click).toHaveBeenCalledOnce();
  });
});

describe("canSharePrints", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("asks the browser about a PNG file", () => {
    const canShare = vi.fn((data: { files: File[] }) => data.files[0]!.type === "image/png");
    vi.stubGlobal("navigator", { share: () => {}, canShare });
    expect(canSharePrints()).toBe(true);
  });
  it("is false where files, or anything, cannot be shared", () => {
    vi.stubGlobal("navigator", { share: () => {}, canShare: () => false });
    expect(canSharePrints()).toBe(false);
    vi.stubGlobal("navigator", {});
    expect(canSharePrints()).toBe(false);
  });
});
```

- [ ] **Step 2:** `npm test -w apps/web -- print`. Expected: FAIL, `handOver` is not a function.

- [ ] **Step 3: Implement** in `apps/web/lib/print.ts`. `PrintInput` gains `/** Save the file, or open the share sheet. */ via: PrintVia;`. The end of `printCard`, after `notes`, becomes `return [await handOver(file, input.via), ...notes].join(" ");`, and its comment "Draw the print and hand it over. Returns the status line to show. Throws when the render itself fails."

```ts
export type PrintVia = "download" | "share";

/** Whether this browser's share sheet takes a PNG file. */
export function canSharePrints(): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  return navigator.canShare({ files: [new File(["png"], "print.png", { type: "image/png" })] });
}

/** Give the file to the person. Returns the status line. Sharing that the browser refuses becomes a download. */
export async function handOver(file: File, via: PrintVia): Promise<string> {
  let status = "Print saved.";
  if (via === "share") {
    try {
      await navigator.share({ files: [file] });
      return "Print shared.";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return "Share cancelled.";
      // Browsers allow sharing for a few seconds after a tap, and a very large print can take longer to draw.
      status = "Couldn't open the share sheet, so the print was downloaded.";
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return status;
}
```

- [ ] **Step 4: The sheet.** `Icon.tsx`: add after `printer` (and to `IconName` if it is a written-out union)

```tsx
  share: (
    <>
      <path d="M12 15.5v-12M7.5 8L12 3.5 16.5 8" />
      <path d="M8 11H5v9.5h14V11h-3" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.5v12M7.5 11l4.5 4.5 4.5-4.5" />
      <path d="M4 16v4.5h16V16" />
    </>
  ),
```

`PrintSheet.tsx`: `PrintChoice` gains `via: PrintVia`; `onSave` becomes `onPrint`; the component reads `const [canShare] = useState(canSharePrints);` (the sheet only ever mounts after a tap, so never on the server); the header comment says "Share and Download" for "Save"; the last strip's cells are

```tsx
            cells={[
              ...(canShare
                ? [{ label: "Share print", icon: "share" as const, onClick: () => onPrint({ shape, border, via: "share" }) }]
                : []),
              { label: "Download print", icon: "download", selected: true, onClick: () => onPrint({ shape, border, via: "download" }) },
            ]}
```

`MakeScreen.tsx` and `CardScreen.tsx`: pass `via: choice.via` to `printCard`, and `onPrint={(choice) => void onPrint(choice)}` to the sheet.

- [ ] **Step 5:** `npm test -w apps/web -- print`, `npm run typecheck`, `npm run lint`. Expected: all pass.

- [ ] **Step 6: Playwright.** In both specs `"Save print"` becomes `"Download print"`. Each spec gets this helper:

```ts
/** Makes the browser one that can share files, as Chrome on a Mac is. What is shared lands on window.shared. */
async function allowSharing(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; type: string; size: number }[] };
    w.shared = [];
    Object.defineProperty(Navigator.prototype, "canShare", { value: () => true, configurable: true });
    Object.defineProperty(Navigator.prototype, "share", {
      value: async (data: { files: File[] }) => {
        w.shared.push(...data.files.map((f) => ({ name: f.name, type: f.type, size: f.size })));
      },
      configurable: true,
    });
  });
}
const shared = (page: Page) => page.evaluate(() => (window as unknown as { shared: { name: string; type: string; size: number }[] }).shared);
```

`make.spec.ts` gains:

```ts
test("where the browser can share files, Download print still downloads and Share print shares", async ({ page }) => {
  await allowSharing(page);
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(seoul);
  await expect(page.locator(".oo-line-place")).toHaveText("Seoul, South Korea");

  await page.getByRole("button", { name: "Print", exact: true }).click();
  expect((await saveFromSheet(page)).name).toBe("one-of-one-seoul-south-korea.png");
  await expect(page.getByRole("status")).toContainText("Print saved.");
  expect(await shared(page)).toEqual([]);

  await page.getByRole("button", { name: "Print", exact: true }).click();
  await page.getByRole("button", { name: "Share print", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Print shared.");
  expect(await shared(page)).toEqual([{ name: "one-of-one-seoul-south-korea-gallery.png", type: "image/png", size: expect.any(Number) }]);
});

test("where the browser cannot share files, the sheet only offers Download", async ({ page }) => {
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(portrait);
  await page.getByRole("button", { name: "Print", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Print" });
  await expect(sheet.getByRole("button", { name: "Download print", exact: true })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Share print", exact: true })).toHaveCount(0);
});

test("the downloaded print says 300 dpi", async ({ page }) => {
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(portrait);
  await page.getByRole("button", { name: "Print", exact: true }).click();
  const png = readFileSync((await saveFromSheet(page)).path);
  // pHYs follows the signature and IHDR: its type at byte 37, then pixels per metre across and down, then the unit.
  expect(png.toString("latin1", 37, 41)).toBe("pHYs");
  expect([png.readUInt32BE(41), png.readUInt32BE(45), png[49]]).toEqual([11811, 11811, 1]);
});
```

In `card.spec.ts`, "an opened card saves a Gallery print" calls `await allowSharing(page);` first and ends with `expect(await shared(page)).toEqual([]);`, so the saved card is covered in a sharing browser too. `make.spec.ts` needs both helpers; so does `card.spec.ts`.

- [ ] **Step 7:** Run the whole Playwright suite. Expected: all pass, equivalence included.

- [ ] **Step 8: Docs**
  - `SPEC.md`, Card geometry, the export line: "Export renders at the photo's native resolution to a PNG tagged 300 dpi, so a 3600 px wide print opens at 12 inches. There is no size cap (decided Dec 7, 2026); only a device that can't draw the full size gets the photo at 4800 px wide, then 2400, and the status line says so."
  - `SPEC.md`, Screens, 6 Print, second column: append "; until ordering arrives with the vendor, a share button (where the browser can share files) and a filled download button in place of size, paper, price and bag".
  - `SPEC.md`, Icons: add "share, download" after "printer".
  - `CLAUDE.md`, the Print sheet line: "and Save." becomes "then Share (only where the browser can share files) and Download."

- [ ] **Step 9: Commit** "Offer Share and Download on the Print sheet, so a print can be saved as a file on every device".

---

### Task 4: Check a 48 MP print on the Mac

No files change unless something is wrong.

- [ ] **Step 1:** Make an 8064 × 6048 JPEG outside the repo. On Make, in a real Chromium, pick it and print it in every texture in the registry, through Download print.
- [ ] **Step 2:** For each: the PNG is 8579 px wide in Gallery, the status line has no "smaller size" or "without the border" note, and the time and file size are written down.
- [ ] **Step 3:** Draw the same border at 4800 and compare the two by eye at the same scale. A texture that looks different stops the merge.
- [ ] **Step 4:** `npm test`, `npm run typecheck`, `npm run lint`, `npm run check:prod`. Expected: all pass.
