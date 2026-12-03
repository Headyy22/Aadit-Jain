// Visual check at phone (390px) and desktop widths using the seeded sample edition.
// Usage: npm run seed && npm run visual   (needs Playwright; Chromium path overridable via CHROMIUM_PATH)
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const PORT = 18080, auth = "Basic " + Buffer.from("me:secret").toString("base64");
const srv = spawn("node", ["--disable-warning=ExperimentalWarning", "src/server.ts"], {
  env: { ...process.env, PORT: String(PORT), BASIC_AUTH_USER: "me", BASIC_AUTH_PASS: "secret", DISABLE_SCHEDULER: "1", ANTHROPIC_API_KEY: "unused" }, stdio: "inherit",
});
await new Promise((r) => setTimeout(r, 1500));
mkdirSync("docs", { recursive: true });
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
let failed = false;
try {
  for (const [name, width, height] of [["phone", 390, 844], ["desktop", 1280, 900]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, extraHTTPHeaders: { authorization: auth } });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".lead");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const stamps = await page.locator(".stamp").count();
    const free = await page.locator(".event").count();
    await page.screenshot({ path: `docs/${name}.png`, fullPage: true });
    await page.click("button[data-f=free]");
    const onlyFree = await page.locator("#culture .events").first().locator(".event").count();
    await page.click("button[data-f=paid]");
    const paid = await page.locator("#culture .events").first().locator(".event .stamp").count();
    await page.locator(".story").first().click();
    await page.waitForSelector("dialog[open]");
    await page.screenshot({ path: `docs/${name}-sheet.png` });
    const fonts = await page.evaluate(async () => { await document.fonts.ready; return getComputedStyle(document.querySelector("h1")).fontFamily; });
    console.log(`${name} ${width}px: horizontal overflow=${overflow}px, free stamps=${stamps}, free-filter shows ${onlyFree} (of ${free}), stamps under Paid=${paid}, js errors=${errors.length}, h1 font=${fonts.slice(0, 30)}`);
    if (overflow > 0 || paid !== 0 || errors.length) failed = true;
    await ctx.close();
  }
} finally { await browser.close(); srv.kill(); }
process.exit(failed ? 1 : 0);
