# skydive-clone — talk to your screen, with a policy gate

A small open-source take on OpenAI Skydive (ChatGPT macOS computer use:
live screen video + voice, clicks/types in real time, overlay annotations).
Nothing open-source replicates Skydive's streaming video+audio model — see
[GITHUB_RESEARCH.md](GITHUB_RESEARCH.md) for a 40-repo catalogue. This MVP
fakes the feel honestly: frame capture + DOM set-of-marks perception, a
planner, a **policy gate** (our [decisions API](https://decision-model.nissarnahfid.workers.dev/)
returns approve/review/block before every action), CDP mouse/keyboard
execution, an overlay UI with live frame + annotation boxes + stop control,
and voice input via the browser SpeechRecognition API.

![annotated frame](docs/images/annotated.png)
![architecture](docs/images/architecture.png)

## Verified end-to-end (17 Dec 2026, headless Chromium in a Linux VM)

Instruction: `go to http://127.0.0.1:8787/site/ then search for Alan Turing
then click Alan Turing` — navigated (3.1s), typed into the search box and
submitted (4.0s), clicked the Alan Turing result (1.4s), landed on the
article page. Screenshots per step in `docs/images/step*.png`.

Policy gate test: `click Delete account` on the settings page →
gate returned **block (p=0.52)**, action halted, button never clicked.
Ordinary actions return review with low block probability and proceed;
the gate call takes ~50–90ms warm.

## Run it

```bash
node server.mjs        # control UI + demo site at http://127.0.0.1:8787/
# or headless CLI:
node agent.mjs "go to http://127.0.0.1:8787/site/ then search for Alan Turing then click Alan Turing"
```

Planner grammar (deterministic, no LLM key needed): `go to <url|site>`,
`search for <text>`, `click <label>`, `type <text> into <label>`,
`scroll down|up`, steps joined by `then`. Swap the planner for an LLM
returning the same typed actions to generalise — the gate and executor
stay unchanged.

## Modal GPU grounding experiment

`modal_skydive_grounding.py` (run via GitHub Actions in the private
modal-gpu-experiments repo, T4) ranks element crops from a real agent
screenshot against text queries with CLIP, as a vision-grounding
alternative to DOM text matching. Ran 17 Dec 2026
([Actions run 49942953669](https://github.com/NafiGit/modal-gpu-experiments/actions/runs/49942953669),
Tesla T4, function total 8.1s, model load 7.1s, inference 0.96s for
4 queries x 2 crops; whole workflow ~1m54s, a few cents at T4 rates):
"Alan Turing link" → Alan Turing p=1.0; "Ada Lovelace link" → Ada
Lovelace p=0.9997; "the first search result" → Alan Turing p=0.56
(correct, weak); "a red delete button" → Ada Lovelace p=0.87 (wrong —
no delete button on that page; CLIP always picks something, so vision
grounding needs a presence gate, same lesson as Jev Box + Noul).
DOM text matching remains faster (~0ms, exact) when labels exist;
CLIP is the fallback for icon-only/unlabelled UI.

## Honest limits vs Skydive

- No GPT-6.1 Terra, no streaming video/audio model: screenshot/DOM loop,
  ~1–4s per action instead of real-time. Voice is browser STT, text-first.
- Browser viewport only (CDP), not full macOS desktop. Phase 2 would use
  trycua/cua or xdotool/Xvfb (see research doc) for native apps.
- Deterministic planner grammar, not open-ended instruction following.
- In this VM Chromium has no direct web egress (proxy unsupported), so the
  verified demo runs against a local site; on a normal desktop the same
  loop drives real sites.
- The decisions-API gate is a tiny synthetic-trained model: a useful
  speed bump for destructive actions, not a safety guarantee.

## Inspiration (licences in research doc)

openai/openai-cua-sample-app (skeleton + safety-check callback),
browser-use (indexed-element grounding), simular-ai/Agent-S
(planner/grounder split), microsoft/playwright CDP patterns.
Original code, MIT.
