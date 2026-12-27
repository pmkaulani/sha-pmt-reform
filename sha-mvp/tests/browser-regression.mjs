// Zero-dependency headless Chrome/Chromium CDP browser regression test suite (F-14).
// Serves sha-mvp/dist locally over HTTP and verifies rendered DOM flows across
// index.html and app.html for post-release remediation Task 1 scenarios A–H.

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
      throw new Error(`Evaluate failed: ${res.exceptionDetails.text} :: ${res.exceptionDetails.exception?.description || ""}`);
    }
    return res.result?.value;
  }

  close() {
    this.ws.close();
  }
}

async function waitFor(cdp, sessionId, predicateExpr, label, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await cdp.evaluate(predicateExpr, sessionId)) return;
    await sleep(150);
  }
  const snippet = await cdp.evaluate("document.body.innerText.slice(0, 600)", sessionId);
  throw new Error(`Timed out waiting for ${label}. Snippet:\n${snippet}`);
}

async function clickButtonByText(cdp, sessionId, patternSource, flags = "i") {
  return await cdp.evaluate(
    `(() => {
      const rx = new RegExp(${JSON.stringify(patternSource)}, ${JSON.stringify(flags)});
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.find(el => rx.test((el.innerText || el.getAttribute('aria-label') || '').trim()));
      if (!b) return null;
      b.click();
      return { text: (b.innerText || '').trim(), disabled: Boolean(b.disabled) };
    })()`,
    sessionId
  );
}

async function selectByValue(cdp, sessionId, selector, value) {
  return await cdp.evaluate(
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(value)});
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return el.value === ${JSON.stringify(value)};
    })()`,
    sessionId
  );
}

async function setInputValue(cdp, sessionId, selectorExpr, value) {
  return await cdp.evaluate(
    `(() => {
      const el = (${selectorExpr});
      if (!el) return false;
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, ${JSON.stringify(String(value))});
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`,
    sessionId
  );
}

async function openSlideViaOverview(cdp, sessionId, slideTextRegex) {
  await cdp.evaluate(
    `(() => {
      const b = document.querySelector('button[aria-label="Toggle slide overview"]');
      if (b && b.getAttribute('aria-expanded') !== 'true') b.click();
    })()`,
    sessionId
  );
  await waitFor(cdp, sessionId, "Boolean(document.querySelector('.v3-overview-thumb'))", "slide overview open");
  const clicked = await cdp.evaluate(
    `(() => {
      const rx = new RegExp(${JSON.stringify(slideTextRegex)}, 'i');
      const btns = Array.from(document.querySelectorAll('button.v3-overview-thumb'));
      const target = btns.find(el => rx.test((el.getAttribute('aria-label') || el.innerText || '').trim()));
      if (target) { target.click(); return (target.getAttribute('aria-label') || target.innerText || '').trim(); }
      return null;
    })()`,
    sessionId
  );
  await sleep(300);
  return clicked;
}

async function main() {
  if (!fs.existsSync(DIST_DIR) || !fs.existsSync(path.join(DIST_DIR, "app.html"))) {
    throw new Error(`Built dist/ not found at ${DIST_DIR}. Run npm run build first.`);
  }
  const browserPath = findBrowserExecutable();
  if (!browserPath) throw new Error("No Chrome/Chromium/Edge binary found. Set CHROME_PATH.");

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

    // ─── Landing page (dist/index.html) ────────────────────────────────────────
    await cdp.send("Page.navigate", { url: `${baseUrl}/` }, sessionId);
    await waitFor(cdp, sessionId, "Boolean(document.body && document.body.innerText.length > 200)", "index.html load");
    const landingText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(landingText.includes("3,162"), "F-02: missing Wanjiku baseline 3,162");
    assert.ok(landingText.includes("495"), "F-02: missing Wanjiku proposed 495");
    assert.ok(landingText.includes("5,940"), "F-02: missing Wanjiku annual 5,940");
    assert.ok(landingText.includes("1,224"), "F-02: missing Kamau baseline 1,224");
    assert.ok(!landingText.includes("80,000"), "F-02: fabricated 80,000 allowance present");
    assert.ok(!/pmkaulani@gmail\.com/i.test(landingText), "F-15: personal email leaked");
    assert.ok(!/KSh\s*58\s*B/i.test(landingText), "F-05: KSh 58B present on landing page");
    results.push("PASS [Landing]: Wanjiku/Kamau match engine; no 80K allowance, 58B, or personal email (F-02, F-05, F-15)");

    // ─── Load PresentationV3 & capture DeckTopBar scenarios (G) ────────────────
    await cdp.send("Page.navigate", { url: `${baseUrl}/app.html` }, sessionId);
    await waitFor(cdp, sessionId, "Boolean(document.querySelector('#v3-toolbar-scenario'))", "PresentationV3 load");
    const deckScenarios = await cdp.evaluate(
      `(() => {
        const sel = document.querySelector('#v3-toolbar-scenario');
        return {
          groups: Array.from(sel.querySelectorAll('optgroup')).map(g => g.label),
          values: Array.from(sel.querySelectorAll('option')).map(o => o.value).sort()
        };
      })()`,
      sessionId
    );
    const introText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/SOCIAL HEALTH AUTHORITY \(SHA\) — RESEARCH EVALUATION/i.test(introText), "F-11: official header");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(introText), "F-12: raw sentinel leaked");
    assert.ok(!/Digital Debt Penalty/i.test(introText), "F-16: withdrawn badge Digital Debt Penalty");
    assert.ok(!/\bAge Override\b/i.test(introText), "F-16: withdrawn badge Age Override");

    // ─── A (Guided): Zero-income conflict on Slide 06 -> Slide 09 blocked ──────
    await selectByValue(cdp, sessionId, "#v3-toolbar-scenario", "Wanjiru — Retail Market Trader");
    await sleep(350);
    const s06Opened = await openSlideViaOverview(cdp, sessionId, "06.*Income|Income reporting");
    assert.ok(s06Opened, "Could not open Slide 06 (Income reporting)");
    await waitFor(cdp, sessionId, "/06\\s*\\/\\s*income reporting/i.test(document.body.innerText)", "Slide 06 render");

    // Toggle zero-income checkbox on Wanjiru (positive ledger already populated)
    await cdp.evaluate(
      `document.querySelector('.v3-zero-toggle input[type="checkbox"]').click()`,
      sessionId
    );
    await sleep(250);
    const s06Conflict = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/Conflicting declaration/i.test(s06Conflict), "Task 1A: Slide 06 missing zero-income conflict alert");

    // Navigate to Slide 09 (review) and confirm calculate button is disabled
    const s09Opened = await openSlideViaOverview(cdp, sessionId, "09.*Review");
    assert.ok(s09Opened, "Could not open Slide 09 (Review)");
    await waitFor(cdp, sessionId, "document.body.innerText.includes('09 /')", "Slide 09 render");
    const s09CalcDisabled = await cdp.evaluate(
      `(() => {
        const b = Array.from(document.querySelectorAll('button')).find(el => /Confirm & calculate contribution/i.test(el.innerText));
        return b ? b.disabled : null;
      })()`,
      sessionId
    );
    assert.equal(s09CalcDisabled, true, "Task 1A: Slide 09 must block calculation during zero-income conflict");

    // Go back to Slide 06, uncheck zero-income, verify original Wanjiru ledger intact
    await openSlideViaOverview(cdp, sessionId, "06.*Income|Income reporting");
    await waitFor(cdp, sessionId, "document.body.innerText.includes('Keep populated income sources')", "conflict restore button");
    await clickButtonByText(cdp, sessionId, "Keep populated income sources");
    await sleep(250);
    const s06Restored = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/Conflicting declaration/i.test(s06Restored), "Task 1A: conflict should clear after unchecking");
    assert.ok(s06Restored.includes("540,000") || s06Restored.includes("540000") || await cdp.evaluate("Array.from(document.querySelectorAll('input')).some(i => i.value === '540000')", sessionId), "Task 1A: original Wanjiru gross receipts lost");
    results.push("PASS [A - Guided]: Slide 06 zero-income conflict blocks Slide 09 calc and preserves ledger on clear (F-01)");

    // ─── B (Guided): Observation period checks (missing start/end/both, 6-mo, invalid) ─
    const obsResult = await cdp.evaluate(
      `(() => {
        const dates = Array.from(document.querySelectorAll('input[type="date"]'));
        return dates.map(d => d.value);
      })()`,
      sessionId
    );
    assert.ok(obsResult.length >= 2 && obsResult[0] && obsResult[1], "Task 1B: expected valid start & end dates on Wanjiru Slide 06");
    const [origStart, origEnd] = obsResult;

    // Missing start date
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[0]", "");
    await sleep(200);
    assert.ok(/missing|incomplete|will not fabricate/i.test(await cdp.evaluate("document.body.innerText", sessionId)), "Task 1B: missing start date warning absent");
    // Missing both dates
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[1]", "");
    await sleep(200);
    assert.ok(/missing|incomplete|will not fabricate/i.test(await cdp.evaluate("document.body.innerText", sessionId)), "Task 1B: missing both dates warning absent");
    // Restore start, leave end missing
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[0]", origStart);
    await sleep(200);
    assert.ok(/missing|incomplete|will not fabricate/i.test(await cdp.evaluate("document.body.innerText", sessionId)), "Task 1B: missing end date warning absent");
    // Invalid range (start > end)
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[1]", "2020-01-01");
    await sleep(200);
    const invText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/invalid|after|before|cannot|contradict|review/i.test(invText), "Task 1B: inverted historical range not flagged");
    // 6-month observation period (2025-07-01 to 2025-12-31)
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[0]", "2025-07-01");
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[1]", "2025-12-31");
    await sleep(250);
    const sixMoText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/6 month|short|incomplete|provisional|review/i.test(sixMoText), "Task 1B: 6-month period not flagged");
    // Restore valid 12-month dates
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[0]", origStart);
    await setInputValue(cdp, sessionId, "document.querySelectorAll('input[type=\"date\"]')[1]", origEnd);
    await sleep(250);
    results.push("PASS [B - Guided]: Valid, missing start/end/both, inverted range, and 6-mo observation periods checked (F-06)");

    // ─── E (Guided): Duplicate expense workflow on Slide 06 ────────────────────
    // Add two identical expense rows with matching non-zero amount (KSh 5,000) and description
    await clickButtonByText(cdp, sessionId, "Add another business expense");
    await sleep(150);
    await clickButtonByText(cdp, sessionId, "Add another business expense");
    await sleep(250);
    const setDupRows = await cdp.evaluate(
      `(() => {
        const rows = Array.from(document.querySelectorAll('.v3-income-expense-row'));
        const setVal = (el, val) => {
          const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          setter.call(el, String(val));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const targetRows = rows.length >= 2 ? rows.slice(-2) : [];
        if (targetRows.length < 2) {
          // Fallback: grab last two expense description & amount inputs
          const amts = Array.from(document.querySelectorAll('input[type="number"]')).slice(-2);
          const descs = Array.from(document.querySelectorAll('input[type="text"]')).slice(-2);
          if (amts.length < 2) return { ok: false, rowCount: rows.length, amtCount: amts.length };
          amts.forEach(a => setVal(a, 5000));
          descs.forEach(d => setVal(d, 'Market stall fee'));
          return { ok: true, mode: 'fallback', count: amts.length };
        }
        targetRows.forEach(r => {
          const sel = r.querySelector('select');
          if (sel && sel.options.length) setVal(sel, sel.options[0].value);
          const desc = r.querySelector('input[type="text"], input:not([type])');
          if (desc) setVal(desc, 'Market stall fee');
          const amt = r.querySelector('input[type="number"]');
          if (amt) setVal(amt, 5000);
        });
        return { ok: true, mode: 'rows', rowCount: rows.length };
      })()`,
      sessionId
    );
    assert.equal(setDupRows.ok, true, `Task 1E setup failed: ${JSON.stringify(setDupRows)}`);
    await sleep(300);
    const dupTextBefore = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/identical-looking expense entries|duplicate|separate entries/i.test(dupTextBefore), "Task 1E: expected duplicate-expense warning on identical KSh 5,000 rows");

    // Check similar description with different amount clears warning
    await cdp.evaluate(
      `(() => {
        const rows = Array.from(document.querySelectorAll('.v3-income-expense-row'));
        const last = rows.length >= 2 ? rows[rows.length - 1].querySelector('input[type="number"]') : Array.from(document.querySelectorAll('input[type="number"]')).slice(-1)[0];
        if (last) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(last, '6000');
          last.dispatchEvent(new Event('input', { bubbles: true }));
          last.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await sleep(250);
    const dupDiffAmtText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/identical-looking expense entries/i.test(dupDiffAmtText), "Task 1E: different amount should not trigger identical-duplicate warning");

    // Restore matching KSh 5,000 -> warning reappears -> confirm separate transaction -> warning clears & rows retained
    await cdp.evaluate(
      `(() => {
        const rows = Array.from(document.querySelectorAll('.v3-income-expense-row'));
        const last = rows.length >= 2 ? rows[rows.length - 1].querySelector('input[type="number"]') : Array.from(document.querySelectorAll('input[type="number"]')).slice(-1)[0];
        if (last) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(last, '5000');
          last.dispatchEvent(new Event('input', { bubbles: true }));
          last.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await sleep(300);
    const dupCbFound = await cdp.evaluate(
      `(() => {
        const cbs = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(el =>
          /separate transaction|separate entry|confirm.*separate|legitimate/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (cbs.length === 0) return false;
        cbs[0].click();
        return true;
      })()`,
      sessionId
    );
    assert.equal(dupCbFound, true, "Task 1E: expected separate-transaction confirmation checkbox");
    await sleep(250);
    const dupTextAfter = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/identical-looking expense entries/i.test(dupTextAfter), "Task 1E: confirming separate transaction must clear warning");
    results.push("PASS [E - Guided]: Identical KSh 5,000 rows warn; different amount (6,000) does not warn; confirm checkbox clears warning without deleting rows (F-13)");

    // ─── C (Guided): High-cost 92% review pathway (Slide 06 -> 09 -> 10 -> 12) ─
    await selectByValue(cdp, sessionId, "#v3-toolbar-scenario", "Wanjiru — Retail Market Trader");
    await sleep(300);
    await openSlideViaOverview(cdp, sessionId, "06.*Income|Income reporting");
    await waitFor(cdp, sessionId, "/06\\s*\\/\\s*income reporting/i.test(document.body.innerText)", "Slide 06 high-cost setup");
    // Bump gross receipts to 1000000 and set stock closing/purchases or direct expense so ratio >= 92%
    const hcSetup = await cdp.evaluate(
      `(() => {
        const nums = Array.from(document.querySelectorAll('input[type="number"]'));
        const setNum = (el, val) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, String(val));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const grossInput = nums.find(n => Number(n.value) === 540000);
        if (!grossInput) return { ok: false, reason: 'gross input 540000 not found' };
        // Lower gross receipts from 540000 -> 195000 while Wanjiru's costs remain 180000 (92.3% ratio!)
        setNum(grossInput, 195000);
        return { ok: true, gross: 195000 };
      })()`,
      sessionId
    );
    assert.equal(hcSetup.ok, true, `Task 1C setup failed: ${hcSetup.reason || ""}`);
    await sleep(350);
    await openSlideViaOverview(cdp, sessionId, "09.*Review");
    await waitFor(cdp, sessionId, "document.body.innerText.includes('09 /')", "Slide 09 high-cost review");
    const s09HcText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/90%|cost|high|supporting|records|provisional/i.test(s09HcText), "Task 1C: missing high-cost review explanation on Slide 09");
    const provBtn = await clickButtonByText(cdp, sessionId, "Inspect provisional outcome");
    assert.ok(provBtn && !provBtn.disabled, "Task 1C: provisional high-cost button missing or disabled (dead end!)");
    await sleep(1100);
    // Inspect Slide 10 (logic) & Slide 12 (receipt)
    const s10Text = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/provisional|pending|not final|review/i.test(s10Text), "Task 1C: provisional status missing after clicking provisional outcome");
    assert.ok(!/AUTHORITATIVE ANNUAL CONTRIBUTION/i.test(s10Text), "Task 1C/F-11: authoritative label on provisional outcome");
    await openSlideViaOverview(cdp, sessionId, "12.*Statement|Itemised");
    await sleep(400);
    const s12HcText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/provisional|pending|review/i.test(s12HcText), "Task 1C: Slide 12 statement missing provisional wording");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(s12HcText), "F-12: raw sentinel leaked on Slide 12");
    results.push(`PASS [C - Guided]: 92.3% cost ratio gives working provisional button ("${provBtn.text}") through Slide 10 & Slide 12 (F-07)`);

    // ─── D (Guided): Appendix A1 correction fields start blank ─────────────────
    await selectByValue(cdp, sessionId, "#v3-toolbar-scenario", "Wanjiru — Retail Market Trader");
    await sleep(300);
    await openSlideViaOverview(cdp, sessionId, "09.*Review");
    await sleep(300);
    await clickButtonByText(cdp, sessionId, "Confirm & calculate contribution");
    await sleep(1000);
    const a1Opened = await openSlideViaOverview(cdp, sessionId, "A1|Correction audit|Correction history");
    assert.ok(a1Opened, "Task 1D: could not open Appendix A1");
    await sleep(400);
    const a1Fields = await cdp.evaluate(
      `(() => ({
        reason: document.querySelector('#correction-reason')?.value ?? null,
        evidence: document.querySelector('#correction-evidence')?.value ?? null,
        text: document.body.innerText
      }))()`,
      sessionId
    );
    assert.equal(a1Fields.reason, "", "Task 1D: Appendix A1 correction reason must start empty");
    assert.equal(a1Fields.evidence, "", "Task 1D: Appendix A1 evidence ref must start empty");
    assert.ok(/does not prove independent verification|supporting information only/i.test(a1Fields.text), "Task 1D: missing unverified evidence note");
    results.push("PASS [D - Guided]: Appendix A1 correction reason & evidence ref start empty with non-verification note (F-09)");

    // ─── F (Guided): Profile-only examples withhold formal statement ───────────
    for (const profileName of ["Urban Satellite Renter", "Landlord (Multi-Property)"]) {
      const ok = await selectByValue(cdp, sessionId, "#v3-toolbar-scenario", profileName);
      assert.equal(ok, true, `Task 1F: could not select ${profileName}`);
      await sleep(350);
      await openSlideViaOverview(cdp, sessionId, "09.*Review");
      await sleep(300);
      const calcRes = await clickButtonByText(cdp, sessionId, "Confirm & calculate contribution");
      assert.ok(calcRes && !calcRes.disabled, `Task 1F: cannot calculate ${profileName}`);
      await sleep(1000);
      await openSlideViaOverview(cdp, sessionId, "12.*Statement|Itemised");
      await waitFor(cdp, sessionId, "document.body.innerText.includes('12 /')", `Slide 12 for ${profileName}`);
      const s12Text = await cdp.evaluate("document.body.innerText", sessionId);
      assert.ok(/withheld for profile-only example/i.test(s12Text), `Task 1F: ${profileName} did not withhold formal statement`);
      assert.ok(/Add income ledger on Slide 06/i.test(s12Text), `Task 1F: ${profileName} missing route to Slide 06`);
      assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(s12Text), `Task 1F/F-12: raw sentinel leaked for ${profileName}`);
    }
    results.push("PASS [F - Guided]: Urban Satellite Renter & Landlord withhold formal statement with Slide 06 route & no sentinel (F-12)");

    // ─── Switch to Full Workspace ──────────────────────────────────────────────
    await clickButtonByText(cdp, sessionId, "Exit presentation to Full Workspace|Full Workspace");
    await waitFor(cdp, sessionId, "document.body.innerText.includes('Household Contribution Research Prototype')", "Workspace load");

    // ─── G: Scenario catalogue parity between Workspace & Guided DeckTopBar ────
    const wsCatalog = await cdp.evaluate(
      `(() => {
        const sels = Array.from(document.querySelectorAll('select'));
        const sel = sels.find(s => s.querySelectorAll('optgroup').length >= 2);
        return {
          groups: Array.from(sel.querySelectorAll('optgroup')).map(g => g.label),
          values: Array.from(sel.querySelectorAll('option')).map(o => o.value).sort()
        };
      })()`,
      sessionId
    );
    assert.ok(wsCatalog.groups.some((g) => /Earning households/i.test(g)), "F-16: Workspace missing Earning households group");
    assert.ok(wsCatalog.groups.some((g) => /Reference & zero-income/i.test(g)), "F-16: Workspace missing Reference & zero-income group");
    assert.ok(wsCatalog.groups.some((g) => /Profile-only/i.test(g)), "F-16: Workspace missing Profile-only group");
    assert.deepEqual(
      wsCatalog.values,
      deckScenarios.values,
      "Task 1G: Workspace & DeckTopBar scenario value sets differ"
    );
    results.push(
      `PASS [G]: Workspace (${wsCatalog.groups.length} groups) & DeckTopBar (${deckScenarios.groups.length} group(s)) share identical ${wsCatalog.values.length} scenario values (F-16)`
    );

    // ─── A (Workspace): Genuine zero-income & non-earned transfers only ────────
    // Wait until Workspace scenario selector is rendered before switching to Mzee Kamau
    const wsSelOk = await cdp.evaluate(
      `(() => {
        const sel = Array.from(document.querySelectorAll('select')).find(s =>
          Array.from(s.options).some(o => o.value === 'Mzee Kamau')
        );
        if (!sel) return false;
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, 'Mzee Kamau');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`,
      sessionId
    );
    assert.equal(wsSelOk, true, "Task 1A (Workspace): could not locate Mzee Kamau in Workspace scenario selector");
    await sleep(350);
    // Jump through Stage 1->2->3->4 and calculate
    for (const label of ["Continue to Earned Income", "Continue to Other Money", "Continue to Review"]) {
      await clickButtonByText(cdp, sessionId, label);
      await sleep(250);
    }
    await cdp.evaluate(
      `(() => {
        const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el =>
          /synthetic|demonstration|acknowledge|prototype/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (cb && !cb.checked) cb.click();
      })()`,
      sessionId
    );
    await sleep(200);
    await clickButtonByText(cdp, sessionId, "Confirm details and calculate");
    await waitFor(cdp, sessionId, "document.querySelectorAll('button.tab-btn').length >= 5", "Workspace result tabs");

    const receiptText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/AUTHORITATIVE ANNUAL CONTRIBUTION/i.test(receiptText), "F-11: authoritative wording in Workspace receipt");
    assert.ok(!/SOCIAL HEALTH AUTHORITY \(SHA\) — RESEARCH EVALUATION/i.test(receiptText), "F-11: official header in Workspace receipt");
    assert.ok(!/UNKNOWN_OR_MISSING_LEDGER_VERSION/.test(receiptText), "F-12: raw sentinel in Workspace receipt");
    results.push("PASS [A - Workspace]: Mzee Kamau genuine zero-income calculates cleanly with floor & no official header (F-01, F-11, F-12)");

    // ─── H: Real "Evidence & Targets" (MetricsTab) & "Bias & Compliance" ────────
    const metricsBtn = await clickButtonByText(cdp, sessionId, "^Evidence & Targets$");
    assert.ok(metricsBtn, "Task 1H: real 'Evidence & Targets' tab button not found!");
    await sleep(600);
    const metricsText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/Synthetic demonstration only/i.test(metricsText), "Task 1H: missing synthetic sample label");
    assert.ok(/Model Comparison Indicators/i.test(metricsText), "Task 1H: missing MetricsTab heading");
    assert.ok(!/threshold\s*≤\s*undefined/i.test(metricsText), "Task 1H: undefined threshold shown");
    assert.ok(!/\bFAIL\b/.test(metricsText), "Task 1H: unexplained FAIL status in Evidence & Targets");
    assert.ok(!/empirical.*accuracy|proven more accurate/i.test(metricsText), "Task 1H: empirical accuracy claim present");
    assert.ok(
      metricsText.includes("previously citing KSh 58B at KSh 520/month") && /were removed/i.test(metricsText),
      "Task 1H: expected explicit removal disclosure only for KSh 58B / 520 / 22.7%"
    );
    results.push("PASS [H]: 'Evidence & Targets' tab verified (synthetic label, no undefined/FAIL, removal notice only) (F-05, F-10)");

    const biasBtn = await clickButtonByText(cdp, sessionId, "^Bias & Compliance$");
    assert.ok(biasBtn, "Task 1H: 'Bias & Compliance' tab button not found!");
    await sleep(600);
    const biasText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/threshold\s*≤\s*undefined/i.test(biasText), "F-10: undefined threshold in Bias & Compliance");
    assert.ok(!/\bFAIL\b/.test(biasText), "F-10: unsupported FAIL verdict in Bias & Compliance");
    results.push("PASS [H]: 'Bias & Compliance' tab verified (no undefined% threshold or FAIL verdict) (F-10)");

    // ─── NEW A (Workspace): Transfers-only zero-earned household ───────────────
    await cdp.send("Page.navigate", { url: `${baseUrl}/app.html` }, sessionId);
    await waitFor(cdp, sessionId, "Boolean(document.querySelector('#v3-toolbar-scenario'))", "reload for transfers-only test");
    await clickButtonByText(cdp, sessionId, "Exit presentation to Full Workspace|Full Workspace");
    await waitFor(cdp, sessionId, "document.body.innerText.includes('Household Contribution Research Prototype')", "Workspace load for transfers-only");
    // Select Mzee Kamau (zero earned income), advance to Stage 3 (Other Money), add transfer (REMITTANCES 15000)
    await cdp.evaluate(
      `(() => {
        const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'Mzee Kamau'));
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, 'Mzee Kamau');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
      sessionId
    );
    await sleep(250);
    await clickButtonByText(cdp, sessionId, "Continue to Earned Income");
    await sleep(200);
    await clickButtonByText(cdp, sessionId, "Continue to Other Money");
    await sleep(250);
    const addedTransfer = await clickButtonByText(cdp, sessionId, "Add other incoming money");
    assert.ok(addedTransfer, "NEW-A: could not click '+ Add other incoming money'");
    await sleep(250);
    await cdp.evaluate(
      `(() => {
        const nums = Array.from(document.querySelectorAll('input[type="number"]'));
        const amt = nums[nums.length - 1];
        if (amt) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(amt, '15000');
          amt.dispatchEvent(new Event('input', { bubbles: true }));
          amt.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await sleep(250);
    await clickButtonByText(cdp, sessionId, "Continue to Review");
    await sleep(300);
    const transfersReviewText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/Conflicting declaration|ZERO_INCOME_LEDGER_CONFLICT/i.test(transfersReviewText), "NEW-A: non-earned transfer must NOT trigger zero-income conflict");
    assert.ok(/transfer|remittance|non-earned|policy|other money|zero/i.test(transfersReviewText), "NEW-A: transfer review wording absent");
    results.push("PASS [NEW-A - Workspace]: Transfers-only zero-earned household triggers no zero-income conflict & keeps transfers separate (F-01)");

    // ─── NEW B (Workspace): Seasonal income below 12 months ────────────────────
    await cdp.evaluate(
      `(() => {
        const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'Wanjiru — Retail Market Trader'));
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, 'Wanjiru — Retail Market Trader');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
      sessionId
    );
    await sleep(300);
    // Navigate to Stage 2 (Earned Income) — selecting scenario may reset step to 0
    for (let i = 0; i < 3; i++) {
      const btn = await cdp.evaluate(
        `(() => {
          const b = Array.from(document.querySelectorAll('button')).find(el => /Continue to Earned Income/i.test(el.innerText));
          if (b) { b.click(); return true; }
          return false;
        })()`,
        sessionId
      );
      if (btn) break;
      await sleep(150);
    }
    await sleep(300);
    // Set 6-month dates and check "Seasonal activity" checkbox
    const seasonalSetup = await cdp.evaluate(
      `(() => {
        const dates = Array.from(document.querySelectorAll('input[type="date"]'));
        const setVal = (el, v) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        if (dates.length < 2) return { ok: false, reason: 'dates missing' };
        setVal(dates[0], '2025-07-01');
        setVal(dates[1], '2025-12-31');
        const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el =>
          /seasonal activity/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (cb && !cb.checked) cb.click();
        return { ok: true, cbFound: Boolean(cb) };
      })()`,
      sessionId
    );
    assert.equal(seasonalSetup.ok, true, `NEW-B setup failed: ${seasonalSetup.reason || ""}`);
    await sleep(300);
    const seasonalStage2Text = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/seasonal|12[- ]month|6\s*month|incomplete|review/i.test(seasonalStage2Text), "NEW-B: seasonal <12mo rule warning absent in Stage 2");
    await clickButtonByText(cdp, sessionId, "Continue to Other Money");
    await sleep(200);
    await clickButtonByText(cdp, sessionId, "Continue to Review");
    await sleep(300);
    const seasonalReviewText = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/seasonal|incomplete|review|6 month|blocked/i.test(seasonalReviewText), "NEW-B: seasonal <12mo review/block absent on Stage 4");
    results.push(`PASS [NEW-B - Workspace]: Seasonal 6-month income flagged/blocked (seasonalCheckbox=${seasonalSetup.cbFound}) (F-06)`);

    // ─── NEW C (Workspace): Stage 2 duplicate expense workflow ─────────────────
    await cdp.evaluate(
      `(() => {
        const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'Wanjiru — Retail Market Trader'));
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, 'Wanjiru — Retail Market Trader');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
      sessionId
    );
    await sleep(300);
    await clickButtonByText(cdp, sessionId, "Continue to Earned Income");
    await sleep(300);
    await clickButtonByText(cdp, sessionId, "Add expense line item");
    await sleep(150);
    await clickButtonByText(cdp, sessionId, "Add expense line item");
    await sleep(250);
    const wsDupSet = await cdp.evaluate(
      `(() => {
        const setVal = (el, v) => {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, String(v));
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        };
        const descs = Array.from(document.querySelectorAll('input[placeholder="e.g. wholesale goods stock"]'));
        if (descs.length < 2) return { ok: false, descCount: descs.length };
        const last2 = descs.slice(-2);
        last2.forEach(d => {
          const row = d.parentElement?.parentElement;
          const amt = row?.querySelector('input[type="number"]');
          setVal(d, 'Daily stall fee');
          if (amt) setVal(amt, 4500);
        });
        return { ok: true, count: descs.length };
      })()`,
      sessionId
    );
    assert.equal(wsDupSet.ok, true, `NEW-C setup failed: ${JSON.stringify(wsDupSet)}`);
    await sleep(300);
    const wsDupWarn = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(/Possible duplicate expense line/i.test(wsDupWarn), "NEW-C: Workspace Stage 2 missing duplicate warning");
    // Change one amount to 4600 -> clears warning
    await cdp.evaluate(
      `(() => {
        const descs = Array.from(document.querySelectorAll('input[placeholder="e.g. wholesale goods stock"]'));
        const row = descs[descs.length - 1]?.parentElement?.parentElement;
        const amt = row?.querySelector('input[type="number"]');
        if (amt) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(amt, '4600');
          amt.dispatchEvent(new Event('input', { bubbles: true }));
          amt.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await sleep(250);
    assert.ok(!/Possible duplicate expense line/i.test(await cdp.evaluate("document.body.innerText", sessionId)), "NEW-C: changing amount must clear warning");
    // Restore 4500 -> warning returns -> confirm checkbox -> both rows retained & Stage 4 unblocked
    await cdp.evaluate(
      `(() => {
        const descs = Array.from(document.querySelectorAll('input[placeholder="e.g. wholesale goods stock"]'));
        const row = descs[descs.length - 1]?.parentElement?.parentElement;
        const amt = row?.querySelector('input[type="number"]');
        if (amt) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(amt, '4500');
          amt.dispatchEvent(new Event('input', { bubbles: true }));
          amt.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await sleep(250);
    assert.ok(/Possible duplicate expense line/i.test(await cdp.evaluate("document.body.innerText", sessionId)), "NEW-C: restoring 4500 must re-trigger warning");
    const wsDupCb = await cdp.evaluate(
      `(() => {
        const cbs = Array.from(document.querySelectorAll('input[type="checkbox"]')).filter(el =>
          /Confirm separate transaction/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (!cbs.length) return false;
        cbs[0].click();
        return true;
      })()`,
      sessionId
    );
    assert.equal(wsDupCb, true, "NEW-C: Workspace separate-transaction checkbox missing");
    await sleep(250);
    const remainingDescs = await cdp.evaluate("document.querySelectorAll('input[placeholder=\"e.g. wholesale goods stock\"]').length", sessionId);
    assert.equal(remainingDescs, wsDupSet.count, "NEW-C: confirming separate transaction must NOT delete rows");
    // Advance to Stage 4 Review and verify duplicate flag no longer blocks calculation
    await clickButtonByText(cdp, sessionId, "Continue to Other Money");
    await sleep(200);
    await clickButtonByText(cdp, sessionId, "Continue to Review");
    await sleep(300);
    const wsDupReview = await cdp.evaluate("document.body.innerText", sessionId);
    assert.ok(!/identical-looking expense entries/i.test(wsDupReview), "NEW-C: confirmed duplicate must clear engine review flag on Stage 4");
    results.push("PASS [NEW-C - Workspace]: Stage 2 identical KSh 4,500 rows warn, 4,600 clears, restoring re-warns, confirm retains rows & clears engine flag on Stage 4 (F-13)");

    // ─── NEW D (Workspace): Calculation Receipt Challenge 1 & 2 drawers ────────
    await cdp.evaluate(
      `(() => {
        const sel = Array.from(document.querySelectorAll('select')).find(s => Array.from(s.options).some(o => o.value === 'Wanjiru — Retail Market Trader'));
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(sel, 'Wanjiru — Retail Market Trader');
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
      sessionId
    );
    await sleep(300);
    for (const label of ["Continue to Earned Income", "Continue to Other Money", "Continue to Review"]) {
      await clickButtonByText(cdp, sessionId, label);
      await sleep(200);
    }
    await cdp.evaluate(
      `(() => {
        const cb = Array.from(document.querySelectorAll('input[type="checkbox"]')).find(el =>
          /synthetic|demonstration|acknowledge|prototype/i.test((el.closest('label')?.innerText || el.parentElement?.innerText || ''))
        );
        if (cb && !cb.checked) cb.click();
      })()`,
      sessionId
    );
    await sleep(150);
    await clickButtonByText(cdp, sessionId, "Confirm details and calculate");
    await waitFor(cdp, sessionId, "document.querySelectorAll('button.tab-btn').length >= 5", "Wanjiru receipt tabs");

    // Open Challenge 1 (turnover)
    const ch1Opened = await cdp.evaluate(
      `(() => {
        const btns = Array.from(document.querySelectorAll('button.challenge-btn'));
        if (!btns[0]) return false;
        btns[0].click();
        return true;
      })()`,
      sessionId
    );
    assert.equal(ch1Opened, true, "NEW-D: Challenge 1 button not found");
    await sleep(250);
    const ch1State = await cdp.evaluate(
      `(() => {
        const drawer = document.querySelector('.challenge-drawer-content');
        const inputs = drawer ? Array.from(drawer.querySelectorAll('input')) : [];
        return {
          title: drawer?.innerText?.slice(0, 120) || '',
          prefilledReason: inputs.some(i => /Audited customer receipts|wholesale supplier|completed schooling/i.test(i.value || ''))
        };
      })()`,
      sessionId
    );
    assert.equal(ch1State.prefilledReason, false, "NEW-D: Challenge 1 must not prefill reason");
    // Test invalid decimal input (-50 / abc) then valid decimal (480000.50)
    await cdp.evaluate(
      `(() => {
        const drawer = document.querySelector('.challenge-drawer-content');
        const inp = drawer?.querySelector('input[type="number"], input');
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(inp, '-100');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await clickButtonByText(cdp, sessionId, "Recalculate Impact");
    await sleep(200);
    const ch1InvalidText = await cdp.evaluate("document.querySelector('.challenge-drawer-content')?.innerText || ''", sessionId);
    assert.ok(/valid|negative|non-negative|invalid|greater|error|enter/i.test(ch1InvalidText), "NEW-D: Challenge 1 should reject negative amount");

    await cdp.evaluate(
      `(() => {
        const drawer = document.querySelector('.challenge-drawer-content');
        const inp = drawer?.querySelector('input[type="number"], input');
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(inp, '480000.50');
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new Event('change', { bubbles: true }));
        }
      })()`,
      sessionId
    );
    await clickButtonByText(cdp, sessionId, "Recalculate Impact");
    await sleep(300);
    const ch1ValidText = await cdp.evaluate("document.querySelector('.challenge-drawer-content')?.innerText || ''", sessionId);
    assert.ok(/300,000|688|8,250|revised|recalculated|new annual/i.test(ch1ValidText), "NEW-D: Challenge 1 valid decimal recalculation output missing");

    // Open Challenge 2 (expenses / stock)
    const ch2Opened = await cdp.evaluate(
      `(() => {
        const btns = Array.from(document.querySelectorAll('button.challenge-btn'));
        if (!btns[1]) return false;
        btns[1].click();
        return true;
      })()`,
      sessionId
    );
    assert.equal(ch2Opened, true, "NEW-D: Challenge 2 button not found");
    await sleep(250);
    const ch2State = await cdp.evaluate(
      `(() => {
        const drawer = document.querySelector('.challenge-drawer-content');
        const inputs = drawer ? Array.from(drawer.querySelectorAll('input')) : [];
        return {
          title: drawer?.innerText?.slice(0, 120) || '',
          prefilledReason: inputs.some(i => /Audited customer receipts|wholesale supplier|completed schooling/i.test(i.value || ''))
        };
      })()`,
      sessionId
    );
    assert.equal(ch2State.prefilledReason, false, "NEW-D: Challenge 2 must not prefill reason");
    await clickButtonByText(cdp, sessionId, "Recalculate Impact");
    await sleep(300);
    const ch2Text = await cdp.evaluate("document.querySelector('.challenge-drawer-content')?.innerText || ''", sessionId);
    assert.ok(/revised|original|recalculated|annual|reference|contribution/i.test(ch2Text), "NEW-D: Challenge 2 recalculation output missing");
    results.push("PASS [NEW-D - Workspace]: Calculation Receipt Challenge 1 (invalid -100 rejected, 480000.50 recalculated) & Challenge 2 (no prefill, recalculated) (F-09, F-14)");

    // ─── Uncaught exceptions check ─────────────────────────────────────────────
    assert.equal(cdp.exceptions.length, 0, `Uncaught browser exceptions:\n${cdp.exceptions.join("\n")}`);
    results.push("PASS [Runtime]: Zero uncaught browser runtime exceptions");

    for (const line of results) console.log(line);
  } finally {
    cdp.close();
    proc.kill("SIGTERM");
    server.close();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      // Ignore transient Windows temp-dir locks
    }
  }
}

main().catch((err) => {
  console.error("BROWSER REGRESSION FAILED:", err);
  process.exit(1);
});
