import { cardFont, loadCardFonts } from "./fonts";
import { svgDataUrl } from "./border";
import { CARD, type Shape, geometryOf, layoutCard } from "./layout";
import { withDpi } from "./pngDpi";

/** Photo widths to try, in pixels, when the device cannot draw the photo at its native width. */
export const PRINT_FALLBACK_WIDTHS = [4800, 2400];

/** The resolution the PNG states: a 3600 px wide print opens at 12 inches. */
export const PRINT_DPI = 300;

export interface PrintDims {
  photoW: number;
  photoH: number;
  scale: number;
  W: number;
  H: number;
  u: number;
  shape: Shape;
}

/** Pixel dimensions of the print: the photo at its native width, or at the cap if that is narrower, and the shape around it. */
export function printDimensions(naturalW: number, naturalH: number, cap = Infinity, shape: Shape = "card"): PrintDims {
  const g = geometryOf(shape);
  const photoW = Math.min(naturalW, cap);
  const scale = photoW / naturalW;
  const photoH = Math.round(naturalH * scale);
  const W = Math.round((photoW * CARD.width) / g.photoWidth);
  const u = W / 100;
  const H = Math.round(g.mat * u + photoH + g.stripHeight * u);
  return { photoW, photoH, scale, W, H, u, shape };
}

/** The part of CanvasRenderingContext2D the painter uses, so a Node canvas or a test fake can stand in. */
export interface Ctx2D {
  fillStyle: string | CanvasGradient | CanvasPattern;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  fillRect(x: number, y: number, w: number, h: number): void;
  drawImage(image: CanvasImageSource, dx: number, dy: number, dw: number, dh: number): void;
  fillText(text: string, x: number, y: number, maxWidth?: number): void;
  measureText(text: string): { width: number };
  getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> };
}

export interface CanvasTarget {
  width: number;
  height: number;
  getContext(contextId: "2d"): Ctx2D | null;
}

/** Trim text to an ellipsis so it fits maxWidth, matching the screen's text-overflow. */
export function ellipsize(ctx: Pick<Ctx2D, "measureText">, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  for (let end = text.length - 1; end > 0; end -= 1) {
    const candidate = text.slice(0, end).trimEnd() + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) return candidate;
  }
  return ellipsis;
}

export interface DrawSpec {
  place: string;
  date: string;
  coords: string;
  number: number | null;
}

/** Draw the card onto a context whose canvas is dims.W by dims.H. Pure: no fonts loading, no blob. */
export function drawCard(
  ctx: Ctx2D,
  image: CanvasImageSource,
  dims: PrintDims,
  spec: DrawSpec,
  border: CanvasImageSource | null = null,
): void {
  const { photoW, photoH, W, H, u } = dims;
  const layout = layoutCard({ photoW, photoH, ...spec }, dims.shape);
  const fs = layout.text.fontSize * u;
  // Positions are measured down from the top, like the DOM's, so the caption keeps its distance from the photo whatever rounding H gets.
  const y = (baselineY: number) => baselineY * u;

  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  // The border sits on the mat, under the photo and the caption, exactly as on screen.
  if (border) ctx.drawImage(border, 0, 0, W, H);
  ctx.drawImage(image, layout.photo.x * u, layout.photo.y * u, photoW, photoH);

  ctx.textBaseline = "alphabetic";
  for (const line of layout.lines) {
    ctx.font = cardFont(line.weight, fs);
    ctx.fillStyle = line.color;
    ctx.textAlign = "left";
    const text =
      line.kind === "place" ? ellipsize(ctx, line.text, layout.text.placeMaxWidth * u) : line.text;
    ctx.fillText(text, layout.text.left * u, y(line.baselineY));
  }
  if (layout.number) {
    ctx.font = cardFont(CARD.weight, fs);
    ctx.fillStyle = CARD.ink;
    ctx.textAlign = "right";
    ctx.fillText(layout.number.text, layout.text.right * u, y(layout.number.baselineY));
  }
}

export interface RenderPngInput extends DrawSpec {
  image: CanvasImageSource;
  naturalWidth: number;
  naturalHeight: number;
  /** The print shape; the card by default. */
  shape?: Shape;
  /** Defaults to document.createElement("canvas"). Pass a Node canvas factory on a server. */
  createCanvas?: (width: number, height: number) => CanvasTarget;
  /** Defaults to HTMLCanvasElement.toBlob as image/png. */
  toBlob?: (canvas: CanvasTarget) => Promise<Blob>;
  /** The border SVG document from borderSvg(); drawn under the photo. Omit for the plain white mat. */
  border?: string;
  /** Loads the border as an image. Defaults to an Image element fed the data URL; resolves null when it fails. */
  loadImage?: (dataUrl: string) => Promise<CanvasImageSource | null>;
}

export interface RenderPngResult {
  blob: Blob;
  width: number;
  height: number;
  /** false when EB Garamond was not available and the fallback serif was drawn. */
  fontsLoaded: boolean;
  /** true when the device could not draw the photo at its native width and it was drawn narrower. */
  reduced: boolean;
  /** true when a border was requested and its image loaded and was drawn. */
  borderDrawn: boolean;
}

function domCanvas(width: number, height: number): CanvasTarget {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

function domToBlob(canvas: CanvasTarget): Promise<Blob> {
  return new Promise((resolve, reject) => {
    (canvas as HTMLCanvasElement).toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob returned null"))),
      "image/png",
    );
  });
}

function domLoadImage(dataUrl: string): Promise<CanvasImageSource | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/** Render the print PNG with the photo at its native width, or the widest fallback the device can draw. */
export async function renderPng(input: RenderPngInput): Promise<RenderPngResult> {
  const createCanvas = input.createCanvas ?? domCanvas;
  const toBlob = input.toBlob ?? domToBlob;
  const fontsLoaded = await loadCardFonts();
  const loadImage = input.loadImage ?? domLoadImage;
  const borderImage = input.border ? await loadImage(svgDataUrl(input.border)).catch(() => null) : null;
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
  throw lastError instanceof Error ? lastError : new Error("Could not render the card");
}
