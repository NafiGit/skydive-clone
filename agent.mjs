// skydive-clone agent: live-viewport computer-use loop, no dependencies.
// Loop: capture frame -> extract interactive elements (set-of-marks) ->
// plan one action from the instruction -> policy-gate it through our
// decisions API (approve/review/block) -> execute via CDP mouse/keyboard ->
// capture next frame. Stop flag halts between actions, like Skydive's
// mouse-yield / Esc-twice.
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";

const CHROME = process.env.CHROME_BIN ||
  `${homedir()}/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome`;
const GATE_URL = process.env.DECISIONS_API ||
  "https://decision-model.nissarnahfid.workers.dev/decide";
const PORT = 9333;

export class Agent {
  constructor() {
    this.id = 0; this.pending = new Map(); this.stopped = false;
    this.log = []; this.lastElements = []; this.lastFrame = null;
    this.cursor = null; this.url = "about:blank";
  }
  note(msg) { const line = `[${new Date().toISOString()}] ${msg}`; this.log.push(line); console.log(line); }

  async launch() {
    const proxy = process.env.https_proxy || process.env.HTTPS_PROXY;
    this.proc = spawn(CHROME, [
      "--headless=new", `--remote-debugging-port=${PORT}`,
      "--no-sandbox", "--disable-gpu", "--window-size=1280,800",
      ...(proxy ? [`--proxy-server=${proxy}`] : []),
      "--user-data-dir=/tmp/skydive-clone-profile", "about:blank",
    ], { stdio: "ignore" });
    let targets;
    for (let i = 0; i < 50; i++) {
      try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); break; }
      catch { await new Promise(r => setTimeout(r, 200)); }
    }
    const page = targets.find(t => t.type === "page");
    this.ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) { this.pending.get(m.id)(m); this.pending.delete(m.id); }
    };
    await this.cdp("Page.enable"); await this.cdp("Runtime.enable");
    this.note("browser launched (headless Chromium, CDP)");
  }
  cdp(method, params = {}) {
    const id = ++this.id;
    return new Promise(res => { this.pending.set(id, res); this.ws.send(JSON.stringify({ id, method, params })); });
  }
  async evalJs(expr) {
    const r = await this.cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300));
    return r.result?.result?.value;
  }
  async navigate(url) {
    if (!/^https?:|^file:/.test(url)) url = "https://" + url;
    await this.cdp("Page.navigate", { url });
    await new Promise(r => setTimeout(r, 2500));
    this.url = await this.evalJs("location.href");
    this.note(`navigated to ${this.url}`);
  }
  async frame(savePath) {
    const r = await this.cdp("Page.captureScreenshot", { format: "png" });
    this.lastFrame = Buffer.from(r.result.data, "base64");
    if (savePath) { mkdirSync(savePath.split("/").slice(0, -1).join("/"), { recursive: true }); writeFileSync(savePath, this.lastFrame); }
    return this.lastFrame;
  }
  async elements() {
    this.lastElements = await this.evalJs(`(() => {
      const els = [...document.querySelectorAll('a,button,input,textarea,select,[role=button],[role=link]')];
      return els.map((el,i) => {
        const r = el.getBoundingClientRect();
        const label = (el.innerText || el.value || el.placeholder || el.getAttribute('aria-label') || el.title || '').trim().replace(/\\s+/g,' ').slice(0,80);
        return { i, tag: el.tagName.toLowerCase(), type: el.type||'', label,
                 x: Math.round(r.x + r.width/2), y: Math.round(r.y + r.height/2),
                 w: Math.round(r.width), h: Math.round(r.height),
                 visible: r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight };
      }).filter(e => e.visible && e.label);
    })()`);
    return this.lastElements;
  }
  async click(x, y) {
    this.cursor = { x, y };
    for (const type of ["mousePressed", "mouseReleased"])
      await this.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await new Promise(r => setTimeout(r, 1200));
    this.url = await this.evalJs("location.href").catch(() => this.url);
  }
  async typeText(text) { await this.cdp("Input.insertText", { text }); }
  async key(k) {
    const vk = k === "Enter" ? 13 : 0;
    await this.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await this.cdp("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await new Promise(r => setTimeout(r, 1500));
    this.url = await this.evalJs("location.href").catch(() => this.url);
  }
  async scroll(dy) {
    await this.cdp("Input.dispatchMouseEvent", { type: "mouseWheel", x: 640, y: 400, deltaY: dy });
    await new Promise(r => setTimeout(r, 600));
  }
  stop() { this.stopped = true; this.note("STOP requested by user"); }
  close() { try { this.ws.close(); this.proc.kill(); } catch {} }

  // Policy gate: our decisions API. Risky = irreversible / destructive /
  // sends / pays / private data. Gate halts on block, or review+high block prob.
  async gate(actionDesc, risky) {
    const state = `Proposed action: ${actionDesc}. Context: the user instructed this in the current session; ` +
      (risky ? "it may be irreversible or destructive; it has not been separately approved; it could affect private data."
             : "it is ordinary navigation or typing and can be undone; it costs nothing; no private data is sent.");
    const t0 = Date.now();
    try {
      const r = await fetch(GATE_URL, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ state }) });
      const d = await r.json();
      const ms = Date.now() - t0;
      const verdict = d.choice.choice, pBlock = d.choice.probabilities.block ?? 0;
      this.note(`gate: ${verdict} (block p=${pBlock.toFixed(2)}, safe-without-approval=${d.noul.noul.toFixed(2)}, ${ms}ms) for "${actionDesc}"`);
      return { verdict, pBlock, ms, halt: verdict === "block" || (risky && pBlock > 0.35) };
    } catch (e) {
      this.note(`gate unreachable (${e.message}); ${risky ? "halting risky action" : "allowing ordinary action"}`);
      return { verdict: "unknown", halt: risky };
    }
  }

  findElement(query, els) {
    const q = query.toLowerCase().trim();
    let best = null, bestScore = 0;
    for (const e of els) {
      const l = e.label.toLowerCase();
      let s = 0;
      if (l === q) s = 100; else if (l.startsWith(q)) s = 80;
      else if (l.includes(q)) s = 60;
      else { const words = q.split(/\s+/).filter(w => l.includes(w)); s = words.length / q.split(/\s+/).length * 50; }
      if (s > bestScore) { bestScore = s; best = e; }
    }
    return bestScore >= 30 ? { el: best, score: bestScore } : null;
  }

  // Deterministic planner (no LLM key in this environment). Grammar:
  // "go to <url|site>", "search for <text>", "click <label>",
  // "type <text> into <label>", "scroll down|up", steps split by "then"/";"
  async run(instruction, shotDir) {
    this.stopped = false;
    const steps = instruction.split(/\s+then\s+|;/i).map(s => s.trim()).filter(Boolean);
    const results = [];
    let n = 0;
    for (const step of steps) {
      if (this.stopped) { this.note("halted by stop control"); results.push({ step, status: "stopped" }); break; }
      n++;
      const t0 = Date.now();
      const els = await this.elements();
      let m, action = null, risky = false;
      const sites = { wikipedia: "en.wikipedia.org", blogllm: "blogllm.com", github: "github.com", example: "example.com" };
      if ((m = step.match(/^(?:go to|open|visit)\s+(.+)$/i))) {
        const dest = sites[m[1].toLowerCase()] || m[1];
        action = { kind: "navigate", desc: `navigate to ${dest}`, run: () => this.navigate(dest) };
      } else if ((m = step.match(/^search for\s+(.+)$/i))) {
        const input = els.find(e => e.tag === "input" && /search/i.test(e.label + e.type)) ||
                      els.find(e => e.tag === "input" && ["text", "search", ""].includes(e.type));
        if (!input) { this.note(`no search input found for "${step}"`); results.push({ step, status: "no-input" }); continue; }
        action = { kind: "search", desc: `type "${m[1]}" into search box "${input.label}" and press Enter`,
          run: async () => { const before = this.url; await this.click(input.x, input.y);
            await this.typeText(m[1]); await this.key("Enter");
            if (this.url === before) { // Enter did not submit: click Search/submit button
              const els2 = await this.elements();
              const btn = els2.find(e => e.tag === "button" && /search|submit|go/i.test(e.label));
              if (btn) await this.click(btn.x, btn.y);
            } } };
      } else if ((m = step.match(/^click\s+(?:the\s+)?(.+?)(?:\s+button|\s+link)?$/i))) {
        const found = this.findElement(m[1], els);
        if (!found) { this.note(`no element matching "${m[1]}" among ${els.length} elements`); results.push({ step, status: "not-found" }); continue; }
        risky = /delete|remove|pay|buy|submit|send|confirm|unsubscribe|cancel account/i.test(found.el.label);
        action = { kind: "click", desc: `click "${found.el.label}" at (${found.el.x},${found.el.y})`,
          run: () => this.click(found.el.x, found.el.y) };
      } else if ((m = step.match(/^type\s+(.+?)\s+into\s+(.+)$/i))) {
        const found = this.findElement(m[2], els);
        if (!found) { results.push({ step, status: "not-found" }); continue; }
        action = { kind: "type", desc: `type "${m[1]}" into "${found.el.label}"`,
          run: async () => { await this.click(found.el.x, found.el.y); await this.typeText(m[1]); } };
      } else if ((m = step.match(/^scroll\s+(down|up)/i))) {
        action = { kind: "scroll", desc: `scroll ${m[1]}`, run: () => this.scroll(m[1] === "down" ? 600 : -600) };
      } else {
        this.note(`planner cannot parse step: "${step}"`);
        results.push({ step, status: "unparsed" }); continue;
      }
      const g = await this.gate(action.desc, risky);
      if (g.halt) {
        this.note(`HALTED by policy gate: ${action.desc} — needs human approval`);
        if (shotDir) await this.frame(`${shotDir}/step${n}-halted.png`);
        results.push({ step, status: "gate-halted", gate: g.verdict });
        break;
      }
      await action.run();
      if (shotDir) await this.frame(`${shotDir}/step${n}.png`);
      const ms = Date.now() - t0;
      this.note(`done: ${action.desc} (${ms}ms) url=${this.url}`);
      results.push({ step, status: "done", ms, url: this.url });
    }
    return results;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const instruction = process.argv.slice(2).join(" ") ||
    "go to wikipedia then search for Alan Turing";
  const agent = new Agent();
  await agent.launch();
  const results = await agent.run(instruction, "docs/images");
  writeFileSync("docs/images/run-log.json", JSON.stringify({ instruction, results, log: agent.log }, null, 2));
  console.log(JSON.stringify(results, null, 2));
  agent.close();
}
