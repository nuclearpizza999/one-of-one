import { type Shape, type Variation, borderSvg, cardHeightUnits, renderPng } from "@one-of-one/card";

export type PrintVia = "download" | "share";

export interface PrintInput {
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  place: string;
  date: string;
  coords: string;
  variation: Variation | null;
  /** Draw the card's border texture; false prints the plain white mat. */
  border: boolean;
  /** The print shape. */
  shape: Shape;
  /** Save the file, or open the share sheet. */
  via: PrintVia;
}

export function slug(s: string): string {
  return (
    s
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "") || "print"
  );
}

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

/** Draw the print and hand it over. Returns the status line to show. Throws when the render itself fails. */
export async function printCard(input: PrintInput): Promise<string> {
  const borderDoc =
    input.border && input.variation
      ? borderSvg(input.variation, cardHeightUnits(input.naturalWidth, input.naturalHeight, input.shape), input.shape)
      : undefined;
  const r = await renderPng({
    image: input.image,
    naturalWidth: input.naturalWidth,
    naturalHeight: input.naturalHeight,
    place: input.place,
    date: input.date,
    coords: input.coords,
    number: null,
    border: borderDoc,
    shape: input.shape,
  });
  const name = `one-of-one-${slug(input.place)}${input.shape === "card" ? "" : `-${input.shape}`}.png`;
  const file = new File([r.blob], name, { type: "image/png" });
  const notes = [
    r.fontsLoaded ? "" : "Printed with a fallback font.",
    r.reduced ? "Saved at a smaller size than full print resolution." : "",
    borderDoc && !r.borderDrawn ? "Printed without the border." : "",
  ].filter(Boolean);
  return [await handOver(file, input.via), ...notes].join(" ");
}
