import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { PNG } from "pngjs";
import { freshEmail, signIn } from "./auth";

/** Picks a shape (and a border) on the open Print sheet and saves; resolves with the saved file's name and path. */
async function saveFromSheet(page: Page, options: { shape?: "Card" | "Gallery" | "Thin"; border?: "Plain" | "Border" } = {}) {
  const sheet = page.getByRole("dialog", { name: "Print" });
  await expect(sheet).toBeVisible();
  await sheet.locator(".print-field", { hasText: "Shape" }).getByRole("button", { name: options.shape ?? "Card", exact: true }).click();
  if (options.border) await sheet.locator(".print-field", { hasText: "Border" }).getByRole("button", { name: options.border, exact: true }).click();
  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Download print", exact: true }).click();
  const dl = await download;
  return { name: dl.suggestedFilename(), path: (await dl.path())! };
}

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

test.use({ storageState: { cookies: [], origins: [] } });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "canShare", { value: undefined, configurable: true });
    Object.defineProperty(Navigator.prototype, "share", { value: undefined, configurable: true });
  });
});

test("opens a saved card with its caption, border and intro, goes back, and prints it", async ({ page }) => {
  await signIn(page, freshEmail());
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(path.resolve("apps/web/public/dev/seoul.jpg"));
  await expect(page.locator(".oo-line-place")).toHaveText("Seoul, South Korea");
  const card = page.locator("figure.oo-card");
  const shown = {
    texture: await card.getAttribute("data-texture"),
    tone: await card.getAttribute("data-tone"),
    tier: await card.getAttribute("data-tier"),
    intro: (await page.locator(".oo-frame").getAttribute("class"))!.match(/oo-intro-\w+/)![0],
  };
  await page.getByRole("button", { name: "Add to board" }).click();
  await expect(page).toHaveURL(/\/board$/);
  await page.getByRole("link", { name: "Seoul, South Korea" }).click();
  await expect(page).toHaveURL(/\/card\/[0-9a-f-]{36}$/);

  await expect(page.locator(".oo-line-place")).toHaveText("Seoul, South Korea");
  await expect(page.locator(".oo-line-date")).toHaveText("July 1st, 2026");
  await expect(page.locator(".oo-line-coords")).toHaveText("37.5563° N, 126.9236° E");
  await expect(page.locator(".oo-num")).toHaveText("");
  await expect(card).toHaveAttribute("data-texture", shown.texture!);
  await expect(card).toHaveAttribute("data-tone", shown.tone!);
  await expect(card).toHaveAttribute("data-tier", shown.tier!);
  await expect(card).toHaveAttribute("data-editable", "false");
  await expect(page.locator(".oo-frame")).toHaveClass(new RegExp(shown.intro));
  await expect(page.getByRole("button", { name: "Add to board" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Replay intro" })).toBeEnabled();

  await page.getByRole("button", { name: "Print", exact: true }).click();
  const dl = await saveFromSheet(page);
  expect(dl.name).toBe("one-of-one-seoul-south-korea.png");
  const png = PNG.sync.read(readFileSync(dl.path));
  expect(png.width).toBe(1000); // seoul.jpg is 900 px wide: the print is the original's size, not the rendition's
  await expect(page.getByRole("status")).toContainText("Print saved.");

  await page.getByRole("link", { name: "Back" }).click();
  await expect(page).toHaveURL(/\/board$/);
});

test("an opened card downloads a Gallery print, even where the browser can share files", async ({ page }) => {
  await allowSharing(page);
  await signIn(page, freshEmail());
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(path.resolve("apps/web/public/dev/seoul.jpg"));
  await expect(page.locator(".oo-line-place")).toHaveText("Seoul, South Korea");
  await page.getByRole("button", { name: "Add to board" }).click();
  await expect(page).toHaveURL(/\/board$/);
  await page.getByRole("link", { name: "Seoul, South Korea" }).click();
  await expect(page).toHaveURL(/\/card\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Print", exact: true }).click();
  const dl = await saveFromSheet(page, { shape: "Gallery" });
  expect(dl.name).toMatch(/-gallery\.png$/);
  const png = PNG.sync.read(readFileSync(dl.path));
  expect(png.width).toBe(Math.round((900 * 100) / 94)); // 957: Gallery's photo is 94% of the print's width
  expect(await shared(page)).toEqual([]);
});

test("someone else's card is not found", async ({ page, browser }) => {
  await signIn(page, freshEmail());
  await page.goto("/make");
  await page.getByTestId("photo-input").setInputFiles(path.resolve("apps/web/public/dev/portrait.png"));
  await expect(page.locator("img.oo-photo")).toBeVisible();
  await page.getByRole("button", { name: "Add to board" }).click();
  await expect(page).toHaveURL(/\/board$/);
  const href = await page.getByRole("link", { name: /./ }).and(page.locator(".tile")).first().getAttribute("href");

  const other = await browser.newContext();
  const page2 = await other.newPage();
  await signIn(page2, freshEmail());
  const r = await page2.goto(href!);
  expect(r?.status()).toBe(404);
  await other.close();
});
