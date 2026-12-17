# GitHub open-source computer-use agents — research for an OpenAI Skydive clone

Date: 2026-12-17 (Asia/Kolkata)
Target MVP assumed throughout: **one Linux VM, one Chromium browser viewport driven via Playwright/CDP, text instruction first (voice later), live view for the human, overlay annotations, and a decisions-API policy gate before consequential actions.**

## Method and verification

- `gh` CLI is installed (2.102.0) but **not authenticated** in this VM (`gh auth status`: not logged in), so `gh api` / `gh search` refuse to run.
- Equivalent unauthenticated GitHub REST API calls were used instead: `GET /repos/{owner}/{repo}` for stars/licence/archived/pushed-at, and `GET /search/repositories` for discovery (`computer-use agent`, `computer use agent GUI`, `browser agent vision`).
- **Stars and SPDX licence below are verified via that API on 2026-12-17** unless marked otherwise. Stars move daily; treat them as a snapshot, not a quality score.
- `NOASSERTION` / `null` licence = GitHub could not map the licence file to an SPDX id. That means **unverified / custom / source-available — read the repo's LICENSE before reusing code**. It does not mean "no licence" and it does not mean permissive.
- Approach descriptions come from repo descriptions plus web search of project docs/reviews (sources at the end). Where a secondary source conflicts with the API (notably OmniParser), both are flagged.
- Redirects observed during verification: `anthropics/anthropic-quickstarts` → `anthropics/claude-quickstarts`; `mediar-ai/screenpipe` → `screenpipe/screenpipe`; `THUDM/CogVLM` → `zai-org/CogVLM`; `QwenLM/Qwen2.5-VL` → `QwenLM/Qwen3-VL`; `OpenInterpreter/open-interpreter` → `openinterpreter/openinterpreter`; `All-Hands-AI/OpenHands` → `OpenHands/OpenHands`.

## What Skydive is, decomposed (so the clone scope is honest)

Per launch coverage (14 Dec 2026), Skydive in the ChatGPT macOS app: streams **live screen video + microphone audio tokens** into one specialised model, clicks/types/scrolls across Mac apps in near real time, can start acting before the sentence ends, draws **on-screen annotations** (circling buttons, teaching overlays), pauses for review before e.g. sending a message or permanently deleting files, and yields instantly to the user's own mouse.

No open-source project does that end to end, because the hard part is the streaming multimodal model, not the clicking. Every OSS system below is a **screenshot loop** (capture → model → action → capture, seconds per step) or a **DOM/accessibility-tree loop**. A credible clone therefore fakes the feel, not the mechanism:

1. **Live video to the human** (CDP screencast, ~10–25 fps JPEG) so it *looks* real-time.
2. **Keyframes + DOM/a11y snapshot to the model** only when something changed, so it is affordable.
3. **Element-index grounding first, pixel coordinates as fallback**, so clicks land.
4. **Overlay canvas** (agent cursor, highlight box, label) drawn client-side over the live view — annotations are a rendering problem, not a model problem.
5. **Policy gate** before consequential actions, plus instant human takeover / kill switch.

---

## 1. Reference screenshot-loop harnesses (start here)

| Repo | Stars (verified) | Licence (API) | Approach | Reusable for the MVP |
|---|---|---|---|---|
| [openai/openai-cua-sample-app](https://github.com/openai/openai-cua-sample-app) | 1,950 | MIT | Screenshot loop against OpenAI computer-use model via Responses API. Pluggable `Computer` interface: `LocalPlaywright` (browser), Docker Linux desktop, Browserbase, Scrapybara browser/Ubuntu. Model emits `computer_call` actions `click(x,y)`, `type`, `scroll`, `keypress`, `drag`; harness executes and returns a fresh screenshot. Includes `pending_safety_checks` → user-acknowledgement callback, URL blocklist, restricted DNS in Docker mode. | **Best skeleton.** Copy the `Computer` abstraction, the Playwright executor, and especially the safety-check callback shape — it maps directly onto a decisions-API gate. `simple_cua_loop.py` is the minimal loop to reimplement against any VLM. |
| [anthropics/claude-quickstarts](https://github.com/anthropics/claude-quickstarts) (`computer-use-demo/`) | 22,724 | MIT | Canonical Anthropic demo: Docker Ubuntu desktop, Xvfb `:1` 1024×768, mutter, `xdotool` input, `scrot`/`gnome-screenshot` capture, x11vnc + noVNC live view, Streamlit chat UI. Pure pixels: no DOM, no a11y tree. Coordinate scaling between screenshot size and display size handled in `ComputerTool`; ~2 s screenshot delay after actions in the reference code. | Borrow the container recipe (Xvfb + noVNC) for phase 2 full-desktop, the coordinate-scaling discipline, and the combined chat+live-view page layout. Too slow/heavy as the browser-MVP core. |
| [google-gemini/computer-use-preview](https://github.com/google-gemini/computer-use-preview) | 3,338 | Apache-2.0 | Google's preview harness for Gemini computer use (browser-oriented screenshot loop). Description empty in API; details unverified beyond existence/licence. | Reference for a third provider's action vocabulary if model-agnosticism matters. Verify contents before relying on it. |
| [openai/openai-cookbook](https://github.com/openai/openai-cookbook) | 78,388 | MIT | Examples/guides, including computer-use loops. | Snippets only; the sample app above is the real harness. |

Key lesson from all three: **the model never touches the machine; your driver does.** Screenshot in, structured action out, driver executes, new screenshot back. The driver owns scaling, sandboxing, timeouts, domain policy and the kill switch.

## 2. Browser agents: DOM/a11y + vision (the reliability layer)

These beat pure-pixel agents inside a browser because the model picks an **element index**, not a guessed pixel.

| Repo | Stars | Licence | Approach | Reusable for the MVP |
|---|---|---|---|---|
| [browser-use/browser-use](https://github.com/browser-use/browser-use) | 123,698 | MIT | Python. Originally Playwright, migrated to raw CDP. Each step fuses `DOMSnapshot.captureSnapshot` + full DOM (shadow-DOM piercing) + per-frame accessibility trees into an enhanced node tree; serializer assigns fresh integer indices to interactive elements; LLM sees indexed element list + (optionally) current screenshot only, emits typed actions (`click_element_by_index`, `input_text`, `scroll`, `go_to_url`, `done`). Per-step logs/screenshots, optional GIF. Companion UI: [browser-use/web-ui](https://github.com/browser-use/web-ui) (16,695★, MIT). | **Highest-value borrow.** Either use it as the engine, or copy the DOMSnapshot+a11y fusion design (MIT). Caveat: if you adopt the whole agent loop, inserting a per-action policy gate and live overlay means hooking its controller/step callbacks — check that seam before committing; owning a thinner loop may be simpler for Skydive-like UX. |
| [Skyvern-AI/skyvern](https://github.com/Skyvern-AI/skyvern) | 23,698 | **AGPL-3.0** | Vision + DOM element list → element-id actions via Playwright/Chromium; planner–agent–validator; SDK (`page.act/extract/validate`), one-sentence tasks, drag-and-drop workflow blocks; run recordings, screenshots, reasoning logs; code caching to replay without LLM. Newer 3.0 direction: model reads HTML with JS/screenshot tools. | Study the product shape (live run view, recordings, validator step, selector-first-then-LLM fallback). **Do not embed code in a closed product** — AGPL network clause. Ideas yes, code no (unless the clone is AGPL too). |
| [browserbase/stagehand](https://github.com/browserbase/stagehand) | 26,342 | MIT | TypeScript (also Python/Go). Primitives `act()` / `observe()` / `extract()` / `agent()`; a11y-tree based element resolution, deep locators through iframes/shadow DOM, CDP-direct in v3+, DOM / hybrid / provider-CUA modes. **Self-healing cache**: cache known-good selector per instruction, replay with no LLM call, re-infer only when the selector breaks. | Borrow `observe → cache → act` and self-healing: it is the main latency/cost trick available to a screenshot-loop clone. `observe()` output (candidate actions before committing) is also a natural input to a policy gate. |
| [nanobrowser/nanobrowser](https://github.com/nanobrowser/nanobrowser) | 14,585 | Apache-2.0 | Chrome-extension agent driving the user's real, logged-in browser; planner + navigator dual-agent over CDP/Puppeteer-style control, multi-tab aware. | Reference if a later phase targets the user's own browser instead of a VM. Extension surface is a different security model — not the MVP. |
| [magnitudedev/browser-agent](https://github.com/magnitudedev/browser-agent) | 4,164 | Apache-2.0 | Vision-first browser agent (per repo description). Found via GitHub search API. | Secondary reference for vision-first (vs DOM-first) trade-offs. |
| [lavague-ai/LaVague](https://github.com/lavague-ai/LaVague) | 6,404 | Apache-2.0 | Large Action Model framework for web agents. Last push 2025-01-21 per API — stale. | Historical reference only. |
| [OSU-NLP-Group/SeeAct](https://github.com/OSU-NLP-Group/SeeAct) | 853 | NOASSERTION (unverified) | ICML'24 generalist web agent; screenshot + HTML, GPT-4V-era grounding-then-action. | Research reference for the two-stage "propose element, then ground it" pattern. Licence must be checked before any reuse. |

## 3. Desktop / VM sandboxes and live view (phase 2, and the streaming trick)

| Repo | Stars | Licence | Approach | Reusable for the MVP |
|---|---|---|---|---|
| [trycua/cua](https://github.com/trycua/cua) | 36,054 | MIT | "Docker for computer-use agents": cross-OS sandboxes (Linux/macOS/Windows/Android), one SDK (`screenshot`, `mouse.click`, `keyboard.type`, `shell.run`), drivers, benchmarks (OSWorld/ScreenSpot), Lume macOS virtualisation, CuaBot (sandboxed Linux desktop streamed per-window via Xpra/WebSocket, H.265 streaming reported, separate human/agent cursors). Agent loop itself is still screenshot-based. Cloud offering changed Oct 2026 per their blog — verify current state before depending on hosted parts. | **Best phase-2 desktop layer** (MIT, actively pushed). For the browser MVP, steal two ideas: per-agent isolated desktop with its own cursor, and streaming windows to the human while the model sees keyframes. |
| [bytebot-ai/bytebot](https://github.com/bytebot-ai/bytebot) | 11,089 | Apache-2.0 | Self-hosted desktop agent: Ubuntu 22.04 + XFCE in Docker, `bytebotd` daemon (nut.js) executing actions, noVNC live view, NestJS agent service (Claude/GPT/Gemini), Next.js task UI with embedded VNC + manual takeover, REST computer-use API, Helm charts. **Archived** (API: archived=true, last push 2025-09-12; a Railway template notes archival Mar 2026 and uses a maintained fork). | Read-only reference for the exact UX you want (task UI + live desktop + takeover). Do not build on an archived base; fork risk is yours. |
| [e2b-dev/desktop](https://github.com/e2b-dev/desktop) | 1,588 | Apache-2.0 | E2B sandbox with graphical desktop for LLM computer use; stream/view + screenshot/action API. Parent: [e2b-dev/E2B](https://github.com/e2b-dev/E2B) (15,270★, Apache-2.0) secure agent sandboxes. | If you would rather rent the VM than run it: desktop sandbox + streaming already solved. Check self-hosting story/cost before committing. |
| [steel-dev/steel-browser](https://github.com/steel-dev/steel-browser) | 8,110 | Apache-2.0 | Open-source browser API/sandbox: REST sessions, Playwright/Puppeteer over CDP WebSocket, scrape/screenshot/PDF calls, session viewer with human takeover; hosted version adds WebRTC live view (WHEP, view-only token), recordings/replay. | Closest off-the-shelf match to "browser viewport + live view + takeover" if self-hosting one container is acceptable. Even if unused, copy the split: **view-only stream token for the human, CDP/input kept server-side**. |
| [vercel-labs/agent-desktop](https://github.com/vercel-labs/agent-desktop) | 29,141 | Apache-2.0 | Rust CLI + C library, macOS/Windows/Linux. **No screenshots/pixels**: reads OS accessibility tree, returns JSON snapshot with a ref per actionable element; `snapshot → click @ref → snapshot` loop lives in your agent; stale-ref errors force re-observation; headless ref actions don't steal pointer/focus (Linux needs graphical session + at-spi2). | The anti-Skydive that proves the point: a11y refs are faster and more reliable than pixels where available. For a browser MVP the equivalent is CDP a11y tree (browser-use). Useful later for native Linux apps in the VM. |
| [microsoft/UFO](https://github.com/microsoft/UFO) | 10,251 | MIT | Windows-focused desktop agent (UFO³), a11y/UIA + vision, multi-agent. | Reference only — wrong OS for a Linux VM. |
| [showlab/computer_use_ootb](https://github.com/showlab/computer_use_ootb) | 1,978 | Apache-2.0 | Out-of-the-box GUI agent for Windows/macOS (ShowUI family). | Reference only. |
| [suitedaces/computer-agent](https://github.com/suitedaces/computer-agent) | 719 | NOASSERTION (unverified) | Desktop app controlling terminal/browser/mouse/keyboard with AI. Found via search API. | Unverified; check licence and code quality before any reuse. |

### Streaming primitives (live view for the human)

| Repo | Stars | Licence | Notes |
|---|---|---|---|
| [microsoft/playwright](https://github.com/microsoft/playwright) | 102,684 | Apache-2.0 | Execution layer for the MVP. Use a CDP session (`context.newCDPSession(page)`) for `Page.startScreencast` (JPEG frames, ack-based backpressure, frames only on repaint), `DOMSnapshot`, `Accessibility.getFullAXTree`, `Input.dispatchMouseEvent/KeyEvent`. |
| [selkies-project/selkies](https://github.com/selkies-project/selkies) | 2,787 | MPL-2.0 | Low-latency WebRTC remote-desktop streaming for containers/K8s. Phase-2 full-desktop live view; overkill for one browser viewport. |
| [Xpra-org/xpra](https://github.com/Xpra-org/xpra) | 3,126 | GPL-2.0 | Persistent X11 remote apps, per-window streaming over WebSocket (what CuaBot uses). Copyleft — use as a separate service, don't embed. |
| [novnc/noVNC](https://github.com/novnc/noVNC) | 14,291 | NOASSERTION via API (unverified — check LICENSE; commonly MPL-2.0, not verified here) | Browser VNC client used by Anthropic demo and Bytebot. Fine as a phase-2 viewer; laggy compared with CDP screencast/WebRTC. |

**MVP streaming recipe (no extra infra):** Chromium in the VM → CDP `Page.startScreencast({format:'jpeg', quality:~60, maxWidth:1280})` → your server forwards frames over WebSocket → client paints to `<canvas>`/`<img>` and draws overlay (agent cursor, box, label) in a second absolutely-positioned canvas using normalized 0–1000 coordinates. Acknowledge each `screencastFrame` promptly or the stream stalls. Manual user clicks on the canvas map back through the same coordinate transform and **pause the agent** (takeover).

## 4. Grounding and native GUI models (where to click)

Two families: **grounding-only** (screenshot + referring expression → point/box) and **native agent models** (screenshot + task/history → thought + action). For a browser MVP with DOM access, neither is needed on day one; they matter for canvas/native surfaces and for cutting frontier-VLM cost.

| Repo | Stars | Licence | Approach | Reusable for the MVP |
|---|---|---|---|---|
| [bytedance/UI-TARS](https://github.com/bytedance/UI-TARS) | 11,713 | Apache-2.0 | Native GUI agent model (Qwen2-VL base; 1.5 is RL-trained). Screenshot → action with coordinates in normalized 0–1000 space, scaled by harness. **Repo archived** (API), last push 2026-01-27. Weights are the asset, not the repo. | The standard open grounding/agent model (Agent-S pairs a planner with UI-TARS-1.5-7B). Self-hosting 7B needs a GPU + vLLM; only worth it if coordinate-only surfaces dominate. Check weight licence separately from repo licence. |
| [bytedance/UI-TARS-desktop](https://github.com/bytedance/UI-TARS-desktop) | 39,604 | Apache-2.0 | Desktop agent stack/harness around UI-TARS and other models, MCP tools, native screenshot + synthetic input. **Archived** (API), last push 2026-10-09. | Read for harness design (action parsing, coordinate transform, operator loop). Archived = fork-and-own if used. |
| [simular-ai/Agent-S](https://github.com/simular-ai/Agent-S) | 13,222 | Apache-2.0 | Planner/grounder split: frontier planner emits `agent.click("the Save button…")` (one English sentence), separate grounding model (recommended UI-TARS-1.5-7B) sees only screenshot + that sentence and returns one point; executed via pyautogui. Screenshot loop; optional local code execution; reported 66% OSWorld alone / 72.6% best-of-N (project-reported). Warning in README: runs Python code to control your computer. | **Best architecture pattern to copy** if you add a grounding model: thin one-sentence contract, planner never sees coordinates, grounder never sees the task. That seam is also where a policy gate fits. Do not copy the `eval()`-pyautogui execution on a real desktop; in a VM with typed actions it is fine. |
| [microsoft/OmniParser](https://github.com/microsoft/OmniParser) | 25,684 | API: CC-BY-4.0; secondary sources say code MIT, detector weights AGPL-3.0, captioner weights MIT — **conflicting, unverified** | Pure-vision screen parser: fine-tuned YOLO interactable-region detection + OCR + Florence-2 icon captioning → numbered Set-of-Marks overlay + structured element list (box, type, description). LLM picks a number instead of guessing pixels. OmniTool drives a Windows VM with it. | Set-of-Marks is directly reusable for **overlay annotations** and for canvas pages with no DOM. Resolve the weight licences before shipping; AGPL detector weights would be a blocker for closed use. |
| [OS-Copilot/OS-Atlas](https://github.com/OS-Copilot/OS-Atlas) | 463 | Apache-2.0 | Foundation action/grounding model, Qwen2-VL/InternVL bases, 13.58M-element cross-platform corpus; reported ScreenSpot 82.4% (7B), ScreenSpot-Pro 18.9%. Normalized 0–1000 coords, vLLM-servable. | Alternative grounder to UI-TARS; same GPU caveat. |
| [njucckevin/SeeClick](https://github.com/njucckevin/SeeClick) | 496 | Apache-2.0 | 2024 grounding model (Qwen-VL, ~1M grounding samples), introduced ScreenSpot; reported 53.4% ScreenSpot. Normalized 0–1 coords. | Historical baseline; superseded. Use ScreenSpot as an eval, not this model. |
| [OSU-NLP-Group/UGround](https://github.com/OSU-NLP-Group/UGround) | 322 | MIT | Universal GUI grounding (Qwen2-VL based); reported 86.3% ScreenSpot average in secondary survey. | Candidate grounder with clean MIT repo licence; verify weight licence. |
| [showlab/ShowUI](https://github.com/showlab/ShowUI) | 1,939 | Apache-2.0 | End-to-end vision-language-action GUI model (CVPR 2025). | Research reference. |
| [xlang-ai/OpenCUA](https://github.com/xlang-ai/OpenCUA) | 886 | MIT | Open foundations for computer-use agents: data, models, eval (NeurIPS 2025 Spotlight). | Training/eval reference if you ever fine-tune. |
| [xlang-ai/aguvis](https://github.com/xlang-ai/aguvis) | 395 | `null` (unverified) | Unified pure-vision GUI agent (ICML 2025). | Reference only until licence verified. |
| [microsoft/Magma](https://github.com/microsoft/Magma) | 1,948 | MIT | Foundation model for multimodal agents (CVPR 2025), GUI + robotics. | Reference only. |
| [QwenLM/Qwen3-VL](https://github.com/QwenLM/Qwen3-VL) | 20,342 | Apache-2.0 | General VLM series with strong GUI grounding (0–1000 coords); `Qwen2.5-VL` repo redirects here. | Practical self-hosted planner/grounder candidate via vLLM if API cost/latency forces local inference. |
| [zai-org/CogVLM](https://github.com/zai-org/CogVLM) | 6,737 | Apache-2.0 | Older VLM; CogAgent GUI variant lineage. Last push 2024-05-29. | Superseded; skip. |

Coordinate conventions differ per model (0–1, 0–1000, absolute pixels). Normalise everything to **0–1000 relative to the viewport** at your driver boundary and convert once, in one place, accounting for deviceScaleFactor and screencast downscaling. Most "model can't click" bugs are transform bugs.

## 5. Capture, memory and voice (the other half of Skydive)

| Repo | Stars | Licence | Approach | Reusable for the MVP |
|---|---|---|---|---|
| [screenpipe/screenpipe](https://github.com/screenpipe/screenpipe) | 22,788 | NOASSERTION (custom/source-available per project pages — unverified) | Rust, local-first continuous capture: **event-driven** screenshots (app switch, click, scroll, typing pause, visual-change diff; idle fallback) paired with accessibility-tree text, OCR fallback (Tesseract on Linux), mic/system audio with local Whisper/Deepgram, SQLite + local REST API. Not an agent — a memory/context layer. | Steal the **event-driven keyframe idea**: send the model a frame when the page changes or an action completes, not on a fixed FPS. That is how a screenshot loop stays cheap while the human sees a live stream. Don't embed code until licence is read. |
| [pipecat-ai/pipecat](https://github.com/pipecat-ai/pipecat) | 17,859 | BSD-2-Clause | Realtime voice/multimodal agent framework (Daily): STT → LLM → TTS pipelines, interruption/barge-in handling. | Phase-2 voice: barge-in = cancel current plan and re-plan, which is the Skydive feel. |
| [livekit/agents](https://github.com/livekit/agents) | 15,612 | Apache-2.0 | Realtime voice AI agent framework on LiveKit/WebRTC. | Alternative voice layer, especially if live view also moves to WebRTC (one transport for screen + voice). |
| [openai/whisper](https://github.com/openai/whisper) | 114,922 | MIT | Speech recognition models/code. | Local STT option; hosted realtime STT will feel faster. |

Text-first is the right MVP call: voice adds STT latency, endpointing and interruption semantics that hide whether the core loop works. Design the instruction channel as a stream of timestamped text events now, so voice transcripts slot in later without rework.

## 6. Benchmarks and evaluation

| Repo | Stars | Licence | What it is | Use |
|---|---|---|---|---|
| [xlang-ai/OSWorld](https://github.com/xlang-ai/OSWorld) | 3,314 | Apache-2.0 | Real-OS VM benchmark: 369 Ubuntu tasks, screenshot and/or a11y-tree and/or Set-of-Marks observations, pyautogui action space (+WAIT/DONE/FAIL), execution-based per-task checkers on final VM state. Human ~72.36% in the original paper. | Too heavy for a browser MVP, but copy the **evaluation style**: 20–30 local browser tasks with programmatic success checks on final state (URL, DOM, downloaded file), never LLM-judged vibes. Full OSWorld matters at phase 2 (desktop). |
| [web-arena-x/webarena](https://github.com/web-arena-x/webarena) | 1,658 | Apache-2.0 | Realistic self-hosted web environments for agent eval. | Closest eval model for the browser MVP if you want standard tasks. |
| [ServiceNow/WorkArena](https://github.com/ServiceNow/WorkArena) | 284 | NOASSERTION (unverified) | Knowledge-work web tasks (ServiceNow). | Reference only. |

Adjacent, deliberately not catalogued in depth: [openinterpreter/openinterpreter](https://github.com/openinterpreter/openinterpreter) (69,086★, Apache-2.0, now a coding agent), [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) (95,696★, MIT, dev agent), [huggingface/smolagents](https://github.com/huggingface/smolagents) (30,853★, Apache-2.0, code agents incl. browser examples), [camel-ai/owl](https://github.com/camel-ai/owl) (20,202★, licence `null`/unverified, multi-agent). None solves live screen + grounding + overlay.

Discovery note: GitHub search also surfaced [reacher-z/Awesome-CUA](https://github.com/reacher-z/Awesome-CUA) (1,573★, NOASSERTION) — a source-backed catalogue of CUA papers/models/benchmarks, useful as a reading list. Licence unverified.

---

## Recommended MVP architecture (synthesis)

```
Human browser ──WS──► Server (Linux VM) ──Playwright/CDP──► Chromium (persistent context, fixed viewport e.g. 1280×800)
   ▲  live JPEG screencast + overlay events        │  ├─ Page.startScreencast → human live view
   │  text instruction / confirm / takeover        │  ├─ DOMSnapshot + AX tree → indexed elements
   └───────────────────────────────────────────────┘  └─ screenshot keyframe (on change / post-action)
                         │
              Agent loop (own code, ~thin)
                observe → plan (VLM: indexed elements + keyframe)
                        → proposed typed action {kind, element_index|point1000, text, rationale}
                        → DECISIONS-API POLICY GATE
                        → execute via Playwright/CDP Input
                        → verify (DOM/URL/screenshot diff) → repeat / done / ask human
```

Decisions that matter:

1. **Own the loop, borrow the parts.** Skeleton from `openai-cua-sample-app` (MIT); element extraction design from `browser-use` (MIT) or use browser-use behind your own step interface; `observe/cache/self-heal` from Stagehand (MIT). Owning the loop is what makes the policy gate, overlay events and takeover trivial instead of framework surgery.
2. **Grounding: element index first.** Model returns `click(index=12)`; driver clicks the element's box centre. Coordinate actions (`point:[x,y]` in 0–1000) only as fallback for canvas/maps/images. This is the single biggest reliability win available and it is free inside a browser.
3. **Two frame paths.** Screencast → human (continuous, lossy, low quality). Keyframe screenshot + DOM snapshot → model (only on step boundaries / visual change, screenpipe-style). Never send video to the model; you cannot afford it and current APIs would not use it as Skydive does.
4. **Overlay is client-side.** Server emits `{type:'highlight'|'cursor'|'label'|'annotate', box1000, text, ttl}`; client draws over the screencast canvas. Same channel powers teaching mode ("circle the button, don't click") — annotation without action should be a first-class action kind.
5. **Policy gate (decisions API) before execution, every action.** Suggested tiers:
   - *Allow + log:* navigate within allowlisted domains, scroll, hover, extract/read, click non-submitting navigation, type into non-sensitive fields.
   - *Pause + confirm in overlay:* submit/send/post, delete, purchase/payment, login/credential entry, file upload/download, leaving allowlisted domains, anything the model flags via safety checks, repeated failure (≥3 no-progress steps).
   - *Deny:* credential exfiltration, disabling security settings, non-allowlisted high-risk domains, actions sourced from page content rather than the user (prompt injection — page text is data, never instruction).
   Gate input: proposed action + element semantics (role, label, form context) + current URL + task instruction. Gate output: allow / confirm / deny + reason shown in overlay. Keep the gate deterministic-first (rules on action kind + element label/URL patterns); use a model only for the ambiguous middle.
6. **Human always wins.** Manual click/key on live view, Esc, or a Stop button pauses the agent immediately and invalidates the current plan; resume requires a fresh observation. Cap steps, wall-clock and model spend per task.
7. **Latency honesty.** Expect seconds per step. Mitigations that actually help: element-index actions (no grounder round-trip), selector cache replay for repeated flows (Stagehand pattern), smaller keyframes, streaming model output so the overlay can show intent early, and speculative DOM snapshot while the model thinks. None makes it Skydive; together they make it feel responsive.
8. **State and safety basics.** Persistent Chromium profile per user/task in the VM, downloads quarantined, dialogs/popups/new tabs handled as explicit events, full action log with before/after screenshots for replay and debugging (Skyvern/browser-use pattern).

Phase 2 order: voice (Pipecat or LiveKit, barge-in cancels plan) → full desktop (trycua/cua sandbox + Selkies/noVNC live view, xdotool/pyautogui execution, Agent-S planner/grounder split with UI-TARS/Qwen-VL if pixels are unavoidable) → WebRTC live view if JPEG-over-WS bandwidth/latency hurts.

## Licence shortlist

- **Safe to build on (permissive, verified):** openai-cua-sample-app (MIT), claude-quickstarts (MIT), browser-use (MIT), stagehand (MIT), trycua/cua (MIT), steel-browser (Apache-2.0), e2b desktop (Apache-2.0), agent-desktop (Apache-2.0), Agent-S (Apache-2.0), Playwright (Apache-2.0), Pipecat (BSD-2-Clause), LiveKit Agents (Apache-2.0).
- **Copyleft — ideas yes, embedding no (for a closed product):** Skyvern (AGPL-3.0), Xpra (GPL-2.0), Selkies (MPL-2.0, file-level), possibly OmniParser detector weights (conflicting reports).
- **Unverified — read LICENSE first:** screenpipe, SeeAct, WorkArena, noVNC (API NOASSERTION), Aguvis and OWL (API null), suitedaces/computer-agent, Awesome-CUA.
- **Archived — reference/fork-and-own only:** bytebot, UI-TARS, UI-TARS-desktop.
- Model **weights** licences are separate from repo licences (UI-TARS, OS-Atlas, UGround, Qwen-VL, OmniParser) — verify on the model card before shipping.

## Sources

GitHub API (stars/licence/archived, 2026-12-17) for every repo above; repo links inline. Web sources consulted:

- Skydive launch: https://www.channelnewsasia.com/business/openai-skydive-chatgpt-computer-ai-6718826 · https://www.computerworld.com/article/4261810/chatgpts-new-skydive-computer-control-agent-raises-cost-and-privacy-concerns.html · https://nalarise.com/en/blog/openai-skydive-control-your-mac-by-voice-how-fast-is-it-and-what-does-it-cost-in-privacy
- Cua: https://cua.ai/docs/cua-cli/quickstart · https://cua.ai/blog/bringing-computer-use-to-the-web
- Bytebot: https://docs.bytebot.ai/introduction · https://railway.com/deploy/bytebot-ai-desktop-agent (archival note)
- Anthropic demo architecture: https://github.com/atassis/kde-mcp/blob/HEAD/docs/research/anthropic-computer-use-reference.md
- OpenAI CUA sample: https://deepwiki.com/trycua/openai-cua-sample-app
- browser-use architecture: https://github.com/x32studio/argus/blob/HEAD/test/topics/open-source-agent-frameworks/records/works_md/browser-use.md
- Skyvern: https://www.quidproquo.cc/posts/ai/2026-11-19-skyvern-en/
- Stagehand: https://www.quidproquo.cc/posts/ai/2026-11-18-stagehand-v4-en/
- Agent-S: https://krons.fiu.wtf/pub/krons/agents/agent-s/ · https://www.aiagentslist.io/agents/agent-s
- Grounding models survey: https://amadeusyzh.github.io/Takuyy/blog/2026/3d-gui-agent-02-gui-agents-on-2d-screens/ · https://github.com/jagatsastry/mac-computer-use-automation-agent/blob/HEAD/docs/benchmarks/local-grounding-options.md
- OmniParser: https://learn.aathan.in/docs/omniparser · https://www.jocheojeda.com/2026/08/22/omniparser-how-agents-read-the-screen/ (weight-licence split)
- OSWorld: https://agent-atlas.blackarcindustrial.com/papers/osworld-benchmarking-multimodal-agents/
- Screenpipe: https://docs.screenpipe.com/architecture
- agent-desktop: https://github.com/vercel-labs/agent-desktop?utm_source=digest.avi.nyc&utm_medium=referral&utm_campaign=weekly_digest&utm_content=2026-10-25-2
- Steel live view: https://steel.dev/docs/observability/build-your-own-live-view
- CDP screencast: https://davidwhittington.github.io/chromium-cdp/ · https://browserbay.3adelabs.com/docs/guides/live-view/
