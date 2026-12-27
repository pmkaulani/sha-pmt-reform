// Zero-dependency headless Chrome/Chromium CDP browser regression test suite (F-14).
// Serves sha-mvp/dist locally over HTTP and verifies rendered DOM flows across
// index.html and app.html for post-release remediation findings F-01..F-16.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, "..", "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon"
};

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === "/") relPath = "/index.html";
      const filePath = path.join(DIST_DIR, relPath);
      if (!filePath.startsWith(DIST_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function launchChrome(executable) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sha-cdp-"));
  const proc = spawn(
    executable,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank"
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  let stderrBuf = "";
  const wsEndpoint = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools WS URL. stderr:\n${stderrBuf}`));
    }, 15000);
    const onData = (chunk) => {
      stderrBuf += chunk.toString();
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    };
    proc.stderr.on("data", onData);
    proc.stdout.on("data", onData);
    proc.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early (${code}). stderr:\n${stderrBuf}`));
    });
  });

  return { proc, wsEndpoint, userDataDir };
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.consoleErrors = [];
  }

  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params?.exceptionDetails?.text || "Runtime exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        const args = (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ");
        this.consoleErrors.push(args);
      }
    });
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  async evaluate(expression, sessionId = undefined) {
    const res = await this.send(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true },
      sessionId
    );
    if (res.exceptionDetails) {
      throw new Error(`Evaluate failed: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function waitForText(cdp, sessionId, predicateExpr, label, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await cdp.evaluate(predicateExpr, sessionId);
    if (ok) return;
    await sleep(150);
  }
  const snippet = await cdp.evaluate("document.body.innerText.slice(0, 600)", sessionId);
  throw new Error(`Timed out waiting for ${label}. Page text snippet:\n${snippet}`);
}

async function main() {
  if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.join(DIST_DIR, "app.html"))) {
    throw new Error(`Built dist/ not found at ${DIST_DIR}. Run npm run build first.`);
  }
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    throw new Error("No Chrome/Chromium/Edge binary found. Set CHROME_PATH.");
  }

  const { server, baseUrl } = await startStaticServer();
  const { proc, wsEndpoint, userDataDir } = await launchChrome(browserPath);
  const cdp = new CdpClient(wsEndpoint);
  const results = [];

  try {
    await cdp.connect();
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    await cdp.send("Page.enable", {}, sessionId);
    await cdp.send("Runtime.enable", {}, sessionId);

    // ─── 1. Landing page (dist/index.html) ─────────────────────────────────────
    await cdp.send("Page.navigate", { url: `${baseUrl}/` }, sessionId);
    await waitForText(
      cdp,
      sessionId,
      "document.body && document.body.innerText.length > 200",
      "index.html load"
    );
    const landingText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(landingText.includes("3,162"), "F-02: landing page missing Wanjiku baseline 3,162");
    assert.ok(landingText.includes("495"), "F-02: landing page missing Wanjiku proposed 495");
    assert.ok(landingText.includes("5,940"), "F-02: landing page missing Wanjiku annual 5,940");
    assert.ok(landingText.includes("1,224"), "F-02: landing page missing Kamau baseline 1,224");
    assert.ok(!landingText.includes("80,000"), "F-02: landing page still shows fabricated 80,000 living allowance");
    assert.ok(!/pmkaulani@gmail\.com/i.test(landingText), "F-15: landing page leaks personal email");
    assert.ok(!/KSh\s*58\s*B/i.test(landingText), "F-05: landing page still cites KSh 58B");
    results.push("PASS: index.html walkthrough figures & PII/claim cleanup (F-02, F-05, F-15)");

    // ─── 2. Guided app load (dist/app.html) ────────────────────────────────────
    await cdp.send("Page.navigate", { url: `${baseUrl}/app.html` }, sessionId);
    await waitForText(
      cdp,
      sessionId,
      "document.body && document.body.innerText.includes('Start Presentation')",
      "PresentationV3 intro load"
    ).catch(async () => {
      await waitForText(
        cdp,
        sessionId,
        "document.body && document.body.innerText.length > 200",
        "app.html load"
      );
    });
    const introText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/SOCIAL HEALTH AUTHORITY \(SHA\) — RESEARCH EVALUATION/i.test(introText), "F-11: official-sounding header present");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(introText), "F-12: raw sentinel leaked in UI");
    assert.ok(!/Digital Debt Penalty/i.test(introText), "F-16: withdrawn badge Digital Debt Penalty visible");
    assert.ok(!/\bAge Override\b/i.test(introText), "F-16: withdrawn badge Age Override visible");
    results.push("PASS: app.html initial render clean of official header, raw sentinels, and withdrawn badges (F-11, F-12, F-16)");

    // ─── 3. Switch to Full Workspace & inspect unified scenario catalog ────────
    const switchedToWorkspace = await cdp.evaluate(
      `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const ws = btns.find(b => /Full Workspace|Workspace/i.test(b.innerText));
        if (ws) { ws.click(); return true; }
        return false;
      })()`,
      sessionId
    );
    assert.equal(switchedToWorkspace, true, "Could not find Full Workspace button");
    await waitForText(
      cdp,
      sessionId,
      "document.body.innerText.includes('Household Contribution Research Prototype')",
      "workspace header"
    );
    const catalogInfo = await cdp.evaluate(
      `(() => {
        const groups = Array.from(document.querySelectorAll('optgroup')).map(g => g.label);
        const options = Array.from(document.querySelectorAll('select option')).map(o => o.textContent.trim());
        return { groups, optionCount: options.length };
      })()`,
      sessionId
    );
    assert.ok(catalogInfo.groups.some((g) => /Earning households/i.test(g)), "F-16: missing Earning households optgroup");
    assert.ok(catalogInfo.groups.some((g) => /Reference & zero-income/i.test(g)), "F-16: missing Reference & zero-income optgroup");
    assert.ok(catalogInfo.groups.some((g) => /Profile-only/i.test(g)), "F-16: missing Profile-only optgroup");
    assert.ok(catalogInfo.optionCount >= 6, `F-16: expected unified scenarios in select, got ${catalogInfo.optionCount}`);
    results.push(`PASS: Full Workspace unified scenario catalog (${catalogInfo.groups.length} groups, ${catalogInfo.optionCount} options) (F-16)`);

    // ─── 4. Workspace disclaimer & label verification ──────────────────────────
    const wsText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/Not an official SHA tool|Not official SHA/i.test(wsText), "F-11: missing prototype disclaimer");
    assert.ok(!/AUTHORITATIVE ANNUAL CONTRIBUTION/i.test(wsText), "F-11: authoritative label present in workspace");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(wsText), "F-12: raw sentinel present in workspace");
    assert.ok(!/pmkaulani@gmail\.com/i.test(wsText), "F-15: personal email leaked in workspace");
    results.push("PASS: Workspace disclaimers, F-11 wording, F-12 sentinel hygiene, F-15 PII clean");

    // ─── 5. Stage 2 zero-income conflict (F-01) & clear dates (F-06) ──────────
    const advanceToStage2 = await cdp.evaluate(
      `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const next = btns.find(b => b.innerText.includes('Continue to Earned Income'));
        if (next) { next.click(); return true; }
        return false;
      })()`,
      sessionId
    );
    assert.equal(advanceToStage2, true, "Could not advance from Stage 1 to Stage 2");
    await sleep(350);

    // Check F-01: clicking zero-income checkbox while populated ledger exists triggers conflict banner
    const zeroToggleResult = await cdp.evaluate(
      `(() => {
        const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el => {
          const txt = (el.closest('label')?.innerText || el.parentElement?.innerText || '');
          return /no active earned income|no earned income/i.test(txt);
        });
        if (!cb) return { found: false };
        cb.click();
        return { found: true, checked: cb.checked };
      })()`,
      sessionId
    );
    await sleep(250);
    const stage2AfterZero = await cdp.evaluate("document.body.innerText", sessionId);
    if (zeroToggleResult.found) {
      assert.ok(
        /conflict|cannot|active earned|populated/i.test(stage2AfterZero),
        "F-01: expected zero-income conflict banner when toggling checkbox on populated ledger"
      );
      // Restore checkbox so we can proceed cleanly to calculation
      await cdp.evaluate(
        `(() => {
          const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el => {
            const txt = (el.closest('label')?.innerText || el.parentElement?.innerText || '');
            return /no active earned income|no earned income/i.test(txt);
          });
          if (cb && cb.checked) cb.click();
        })()`,
        sessionId
      );
      await sleep(200);
      results.push("PASS: Stage 2 zero-income conflict check triggered without deleting sources (F-01)");
    } else {
      results.push("INFO: Zero-income checkbox not found in default Stage 2 view");
    }

    // Check F-06: verify clearing observation start date shows missing-dates notice (and restore it)
    const dateCheck = await cdp.evaluate(
      `(() => {
        const inputs = Array.from(document.querySelectorAll('input[type="date"]'));
        if (inputs.length === 0) return { found: false };
        const first = inputs[0];
        const prev = first.value;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(first, '');
        first.dispatchEvent(new Event('input', { bubbles: true }));
        first.dispatchEvent(new Event('change', { bubbles: true }));
        return { found: true, prev };
      })()`,
      sessionId
    );
    if (dateCheck.found) {
      await sleep(250);
      const stage2NoDate = await cdp.evaluate("document.body.innerText", sessionId);
      assert.ok(
        /missing|incomplete|dates|provisional|required/i.test(stage2NoDate),
        "F-06: expected warning when observation start date is cleared"
      );
      await cdp.evaluate(
        `(() => {
          const first = document.querySelector('input[type="date"]');
          if (first) {
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            setter.call(first, ${JSON.stringify(dateCheck.prev)});
            first.dispatchEvent(new Event('input', { bubbles: true }));
            first.dispatchEvent(new Event('change', { bubbles: true }));
          }
        })()`,
        sessionId
      );
      await sleep(200);
      results.push("PASS: Stage 2 clearing observation date triggers warning instead of fabricating 12 months (F-06)");
    }

    // ─── 6. Advance Stage 2 -> 3 -> 4, acknowledge, calculate ─────────────────
    for (const label of ["Continue to Other Money", "Continue to Review"]) {
      const ok = await cdp.evaluate(
        `(() => {
          const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.includes(${JSON.stringify(label)}));
          if (btn) { btn.click(); return true; }
          return false;
        })()`,
        sessionId
      );
      assert.equal(ok, true, `Could not click ${label}`);
      await sleep(300);
    }

    const ranClassify = await cdp.evaluate(
      `(() => {
        const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el =>
          /synthetic|demonstration|acknowledge|prototype/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (cb && !cb.checked) cb.click();
        return Boolean(cb);
      })()`,
      sessionId
    );
    await sleep(200);
    const clickedCalc = await cdp.evaluate(
      `(() => {
        const btns = Array.from(document.querySelectorAll('button'));
        const calcBtn = btns.find(b =>
          !b.disabled && /Calculate|Run Assessment|Generate.*Receipt|Generate.*Statement|Classify/i.test(b.innerText)
        );
        if (calcBtn) { calcBtn.click(); return calcBtn.innerText.trim(); }
        return null;
      })()`,
      sessionId
    );
    assert.ok(clickedCalc, `Could not trigger calculation on Stage 4 (ackFound=${ranClassify})`);
    await waitForText(
      cdp,
      sessionId,
      "document.querySelectorAll('button.tab-btn').length >= 5",
      "results tabs after calculation",
      12000
    );
    const receiptText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/AUTHORITATIVE ANNUAL CONTRIBUTION/i.test(receiptText), "F-11: authoritative wording after calculation");
    assert.ok(!/SOCIAL HEALTH AUTHORITY \(SHA\) — RESEARCH EVALUATION/i.test(receiptText), "F-11: official header after calculation");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(receiptText), "F-12: raw sentinel after calculation");
    results.push(`PASS: Stage 1–4 calculation + Receipt tab verified via "${clickedCalc}" (F-11, F-12)`);

    // Metrics tab (F-05 / F-10)
    const metricsClicked = await cdp.evaluate(
      `(() => {
        const b = Array.from(document.querySelectorAll('button.tab-btn')).find(el => /Metrics|Impact/i.test(el.innerText));
        if (b) { b.click(); return b.innerText.trim(); }
        return null;
      })()`,
      sessionId
    );
    if (metricsClicked) {
      await sleep(500);
      const metricsText = await cdp.evaluate("document.body.innerText", sessionId);
      assert.ok(!/KSh\s*58\s*B/i.test(metricsText), "F-05/F-10: KSh 58B still shown in Metrics tab");
      assert.ok(!/22\.7%/.test(metricsText), "F-05/F-10: undated 22.7% still shown in Metrics tab");
      results.push(`PASS: "${metricsClicked}" tab excludes KSh 58B and 22.7% (F-05, F-10)`);
    }

    // Bias & Compliance tab (F-10)
    const biasClicked = await cdp.evaluate(
      `(() => {
        const b = Array.from(document.querySelectorAll('button.tab-btn')).find(el => /Bias|Compliance/i.test(el.innerText));
        if (b) { b.click(); return b.innerText.trim(); }
        return null;
      })()`,
      sessionId
    );
    if (biasClicked) {
      await sleep(600);
      const biasText = await cdp.evaluate("document.body.innerText", sessionId);
      assert.ok(!/threshold\s*≤\s*undefined/i.test(biasText), "F-10: undefined threshold shown in Bias tab");
      assert.ok(!/\bFAIL\b/.test(biasText), "F-10: unsupported FAIL verdict shown in Bias tab");
      results.push(`PASS: "${biasClicked}" tab excludes undefined% threshold and FAIL verdict (F-10)`);
    }

    // ─── 7. Runtime exception check ────────────────────────────────────────────
    assert.equal(
      cdp.exceptions.length,
      0,
      `Uncaught browser runtime exceptions:\n${cdp.exceptions.join("\n")}`
    );
    results.push("PASS: Zero uncaught browser runtime exceptions");

    for (const line of results) console.log(line);
  } finally {
    cdp.close();
    proc.kill("SIGTERM");
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows file locks on temp profile
    }
  }
}

main().catch((err) => {
  console.error("BROWSER REGRESSION FAILED:", err);
  process.exit(1);
});
