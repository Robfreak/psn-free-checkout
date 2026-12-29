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

function fileFor(pathname) {
  if (pathname === "/de-de/pages/latest" || pathname === "/de-de/pages/latest/") return "/mock/latest.html";
  if (pathname === "/de-de/pages/cart" || pathname === "/de-de/pages/cart/") return "/mock/store.html";
  if (pathname === "/unified/cart") return "/mock/cart-iframe.html";
  if (pathname.startsWith("/post-purchase/order-confirmation/")) return "/mock/confirm.html";
  if (pathname === "/" || pathname === "/de-de/" || pathname === "/mock/store.html") return "/mock/store.html";
  return pathname;
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const mapped = fileFor(url.pathname);
  const abs = resolve(root, "." + mapped);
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

const userscript = readFileSync(userscriptPath, "utf8");

const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined,
  args: ["--no-sandbox"],
});

async function openStore(paid) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 860 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__PSN_FREE_CHECKOUT_TEST__ = true;
    if (window.top === window && !sessionStorage.getItem("pfc-test-boot")) {
      localStorage.removeItem("psn-free-checkout-v1");
      localStorage.removeItem("psn-free-checkout-runtime-v1");
      sessionStorage.removeItem("psn-free-checkout-session-mark");
      sessionStorage.setItem("pfc-test-boot", "1");
    }
  });
  await page.addInitScript({ content: userscript });
  await page.goto(`${origin}/mock/store.html${paid ? "?paid=1" : ""}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#psn-free-checkout-host");
  return { context, page };
}

async function clickStart(page) {
  await page.locator("#psn-free-checkout-host").locator("#pfc-start").click();
}

try {
  const free = await openStore(false);
  await clickStart(free.page);
  await free.page.waitForURL(/order-confirmation\/MOCK-ORDER-1001/, { timeout: 16000 });
  await free.page.waitForFunction(() => {
    const host = document.getElementById("psn-free-checkout-host");
    return host?.shadowRoot?.getElementById("pfc-count")?.textContent === "1";
  }, { timeout: 8000 });
  const order = await free.page.locator("#psn-free-checkout-host").locator("#pfc-order").textContent();
  if (order !== "MOCK-ORDER-1001") throw new Error(`Unexpected order number in panel: ${order}`);
  const copyLabel = await free.page.locator("#psn-free-checkout-host").locator("#pfc-copy").textContent();
  if (copyLabel !== "Log kopieren") throw new Error(`Missing copy-log button: ${copyLabel}`);
  const freeLog = await free.page.locator("#psn-free-checkout-host").locator("#pfc-log").textContent();
  if (!freeLog || !/loaded in iframe/.test(freeLog) || !/purchase click done/.test(freeLog)) {
    throw new Error(`Free cart log missing iframe decisions: ${freeLog}`);
  }
  await free.page.screenshot({
    path: join(artifactDir, "free_cart_checkout_completed.png"),
    fullPage: true,
  });
  await free.context.close();

  const paid = await openStore(true);
  await clickStart(paid.page);
  await paid.page.waitForSelector("#cart-frame:not([hidden])", { timeout: 8000 });
  await paid.page.waitForFunction(() => {
    const host = document.getElementById("psn-free-checkout-host");
    const frame = host?.shadowRoot?.getElementById("pfc-frame")?.textContent || "";
    return /gemeldet|reported/i.test(frame);
  }, { timeout: 8000 });
  await paid.page.waitForFunction(() => {
    const host = document.getElementById("psn-free-checkout-host");
    const status = host?.shadowRoot?.getElementById("pfc-status")?.textContent || "";
    return /pausiert|paused/i.test(status);
  }, { timeout: 10000 });
  if (paid.page.url().includes("order-confirmation")) {
    throw new Error("Paid cart reached the confirmation page.");
  }
  const frame = paid.page.frameLocator("#cart-frame");
  const clicked = await frame.locator("#result").getAttribute("data-clicked");
  if (clicked === "1") throw new Error("Paid cart clicked the purchase button.");
  const consent = await frame.locator("#verification-oneCommerceSIEEWarnings").isChecked();
  if (consent) throw new Error("Paid cart ticked the consent checkbox.");
  const status = await paid.page.locator("#psn-free-checkout-host").locator("#pfc-status").textContent();
  if (!status || !/nicht kostenlos|0,01|0\.01|not free|not zero/i.test(status)) {
    throw new Error(`Paid cart did not pause for a paid item. Status: ${status}`);
  }
  if (/passwort|password/i.test(status || "")) {
    throw new Error(`Paid cart paused with a false password block: ${status}`);
  }
  const paidLog = await paid.page.locator("#psn-free-checkout-host").locator("#pfc-log").textContent();
  if (!paidLog || !/loaded in iframe/.test(paidLog) || !/item 2 price/.test(paidLog)) {
    throw new Error(`Paid cart log missing iframe price decisions: ${paidLog}`);
  }
  await paid.page.screenshot({
    path: join(artifactDir, "paid_cart_aborted.png"),
    fullPage: true,
  });
  await paid.context.close();

  console.log("E2E mock checks passed");
  console.log("screenshots:", artifactDir);
} finally {
  await browser.close();
  server.close();
}
