# Print download: a full-quality file, saved straight to the device

Dec 7, 2026. The Print sheet has one action, Save print. It opens the share sheet wherever the browser can share files, and downloads only where it can't. On a Mac that leaves Alex copying the print from the share sheet and pasting it on the desktop. The file also falls short of full quality: a photo wider than 4800 px is shrunk to 4800, and the PNG carries no dpi.

## Decisions taken

- **Two actions on the Print sheet.** Download always saves the file. Share opens the share sheet and shows only where the browser can share files. Share stays because on an iPhone it is the way to save to Photos.
- **No size cap.** The print is drawn with the photo at its native size. Smaller sizes are used only when the device can't draw the full one.
- **300 dpi.** The PNG says so, so a 3600 px wide print opens at 12 inches.
- **Unchanged:** the card's geometry in every shape, lossless PNG, sRGB, the file names, and drawing from the original on a saved card. No database change.

## The Print sheet (`apps/web/components/PrintSheet.tsx`)

The last strip holds, left to right:

| Cell | Label | Icon | Shown |
|---|---|---|---|
| Share | "Share print" | `share`: an arrow up out of a box | when `navigator.canShare` accepts a PNG file |
| Download | "Download print" | `download`: an arrow down into a tray | always, filled |

Where the browser can't share files, Download fills the strip. Both icons are new in `Icon.tsx`, drawn like the rest (24 viewBox, 1.5 px stroke). "Save print" goes.

`PrintChoice` gains `via: "download" | "share"`. Make and the opened card pass it on to `printCard`. Either action closes the sheet and reports in the status line, as Save does today.

## Handing the file over (`apps/web/lib/print.ts`)

`PrintInput` gains `via`. Rendering is the same for both; only the last step differs.

| What happens | Status line |
|---|---|
| Download | "Print saved." |
| Share, completed | "Print shared." |
| Share, closed by the person | "Share cancelled." Nothing is downloaded. |
| Share, refused by the browser | The file is downloaded: "Couldn't open the share sheet, so the print was downloaded." |

The last case matters more now. Browsers allow sharing only for a few seconds after a tap, and a very large print can take longer than that to draw.

The existing notes (fallback font, smaller size, no border) still follow the status. The download's object URL is kept for 60 seconds instead of 1, so a large file isn't cut off.

## Drawing at full size (`packages/card/src/renderPng.ts`)

- `PRINT_CAP` is replaced by `PRINT_FALLBACK_WIDTHS = [4800, 2400]`. `printDimensions` defaults to no cap, and `RenderPngInput.cap`, which nothing passes, goes.
- `renderPng` tries the photo's native width, then each fallback narrower than it, and stops at the first that works. If none works it throws, and the screens show their existing message.
- `reduced` is true whenever the photo was drawn narrower than its native width.
- **A blank canvas counts as a failure.** Some browsers accept a canvas that is too big and draw nothing. The painter fills the whole print white first, so after drawing, the bottom-right pixel must be opaque; if it isn't, the next size is tried.

## The dpi tag (`packages/card/src/pngDpi.ts`, new)

`withDpi(blob, dpi)` returns the same PNG with a `pHYs` chunk placed right after `IHDR`: 11811 pixels per metre both ways for 300 dpi. It drops any `pHYs` the browser wrote. It slices the blob rather than reading it all, so a 100 MB file isn't copied into memory. The pixels are untouched. `renderPng` applies it to every PNG it returns. If tagging fails, the untagged PNG is returned, since the tag is never worth losing a print over.

## Tests

- **Card package**
  - Dimensions: an 8064 × 6048 photo stays 8064 wide in every shape.
  - Fallback: native fails, then 4800, then 2400; a photo narrower than a fallback skips it; a blank canvas moves to the next size; `reduced` is right each time.
  - `withDpi`: the chunk's position, value and CRC; an existing `pHYs` is replaced; every other byte is the same.
- **`lib/print`:** each row of the status table, and that Download never calls `navigator.share`.
- **Playwright**
  - Where the browser can share files, Download print still downloads, from Make and from a saved card. This is the Mac case that started this.
  - Share print is absent where the browser can't share files, and passes a PNG file to `navigator.share` where it can.
  - The downloaded PNG reads as 300 dpi.
  - The existing print tests use "Download print".
  - The equivalence suite passes unchanged, since the geometry doesn't move.
- **By hand, on the Mac, before merging:** print an 8064 × 6048 photo in every texture. Check that the border looks the same as at 4800, and note the time and file size. If a texture breaks at that size, that gets solved before this ships.

## Docs

- **SPEC.md**
  - Card geometry's export line: native resolution with no cap, 300 dpi, 4800 then 2400 px only when the device can't draw the full size.
  - Screens, Print: Share and Download until ordering arrives with the vendor.
  - Icons: add download and share.
- **CLAUDE.md:** the Print sheet line names Share and Download in place of Save.

## Out of scope

Paper sizes, papers, prices and ordering (build step 7, with the vendor); JPEG, TIFF or PDF files; wide-gamut or CMYK colour; downloading several cards at once; downloading the original photo without the card.
