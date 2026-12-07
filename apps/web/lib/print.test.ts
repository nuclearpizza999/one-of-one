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

describe("slug", () => {
  it("folds accents to their letters", () => {
    expect(slug("Jimbōchō, Tokyo")).toBe("jimbocho-tokyo");
  });
  it("joins words with single hyphens", () => {
    expect(slug("Seoul, South Korea")).toBe("seoul-south-korea");
  });
  it("keeps letters of other scripts", () => {
    expect(slug("서울")).toBe("서울");
  });
  it("falls back to print when nothing is left", () => {
    expect(slug("")).toBe("print");
    expect(slug("  ,  ")).toBe("print");
  });
});
