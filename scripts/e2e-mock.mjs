import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const userscriptPath = resolve(root, "psn-free-checkout.user.js");
const artifactDir = existsSync("/opt/cursor/artifacts")
  ? "/opt/cursor/artifacts"
  : resolve(root, "artifacts");
mkdirSync(artifactDir, { recursive: true });

if (!existsSync(userscriptPath)) {
  throw new Error("Build psn-free-checkout.user.js before running the mock test.");
}

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  let filePath = url.pathname === "/" ? "/mock/free-cart.html" : url.pathname;
  if (filePath === "/psn-free-checkout.user.js") {
    res.writeHead(200, { "content-type": mime[".js"] });
    res.end(readFileSync(userscriptPath));
    return;
  }
  const abs = resolve(root, "." + filePath);
  if (!abs.startsWith(root) || !existsSync(abs)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  res.writeHead(200, { "content-type": mime[extname(abs)] || "application/octet-stream" });
  res.end(readFileSync(abs));
});

await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
const { port } = server.address();
const origin = `http://127.0.0.1:${port}`;

const userscript = readFileSync(userscriptPath, "utf8").replace(
  /^\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==\s*/,
  "",
);

const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined,
  args: ["--no-sandbox"],
});

async function openPage(path) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  await page.addInitScript(() => {
    // Userscript falls back to localStorage when GM_* is absent.
    localStorage.removeItem("psn-free-checkout-v1");
    sessionStorage.removeItem("psn-free-checkout-session-v1");
  });
  await page.goto(origin + path, { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: userscript });
  await page.waitForSelector("#psn-free-checkout-host");
  return page;
}

async function clickStart(page) {
  const host = page.locator("#psn-free-checkout-host");
  await host.locator("#pfc-start").click();
}

try {
  const free = await openPage("/mock/free-cart.html");
  await clickStart(free);
  await free.waitForSelector("#result[data-clicked='1']", { timeout: 8000 });
  await free.waitForSelector("#done");
  await free.waitForFunction(() => {
    const host = document.getElementById("psn-free-checkout-host");
    const count = host?.shadowRoot?.getElementById("pfc-count")?.textContent;
    return count === "1";
  }, { timeout: 8000 });
  await free.screenshot({
    path: join(artifactDir, "free_cart_checkout_completed.png"),
    fullPage: true,
  });
  const freeThankYou = await free.locator("#done").getAttribute("data-thankyou");
  if (freeThankYou !== "1") throw new Error("Free cart did not confirm the free checkout.");
  await free.close();

  const paid = await openPage("/mock/paid-cart.html");
  await clickStart(paid);
  await paid.waitForTimeout(1500);
  const clicked = await paid.locator("#result").getAttribute("data-clicked");
  const funds = await paid.locator("#result").getAttribute("data-funds");
  if (clicked === "1") throw new Error("Paid cart clicked confirm.");
  if (funds === "1") throw new Error("Paid cart clicked add funds.");
  const status = await paid.locator("#psn-free-checkout-host").locator("#pfc-status").textContent();
  if (!status || !/pausiert|nicht kostenlos|0,01|0\.01|not free|not zero/i.test(status)) {
    throw new Error(`Paid cart did not pause. Status: ${status}`);
  }
  await paid.screenshot({
    path: join(artifactDir, "paid_cart_aborted.png"),
    fullPage: true,
  });
  await paid.close();

  console.log("E2E mock checks passed");
  console.log("screenshots:", artifactDir);
} finally {
  await browser.close();
  server.close();
}
