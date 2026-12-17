"""Modal T4 experiment: CLIP vision grounding for skydive-clone.

Fetches a real agent screenshot + element list from the public
skydive-clone repo, crops each element, and ranks crops against text
queries with openai/clip-vit-base-patch32. Compares vision grounding
with the DOM text matcher used in the MVP. Bounded: one T4 function,
timeout 600s, expected a few minutes including model download.
Run via GitHub Actions in modal-gpu-experiments (secrets there).
"""
import json
import time
import urllib.request

import modal

app = modal.App("skydive-grounding")
image = modal.Image.debian_slim().pip_install(
    "torch", "transformers", "pillow", "requests")

BASE = "https://raw.githubusercontent.com/NafiGit/skydive-clone/main/docs/images"
QUERIES = ["Alan Turing link", "Ada Lovelace link",
           "the first search result", "a red delete button"]


@app.function(image=image, gpu="T4", timeout=600)
def ground() -> dict:
    import io
    import torch
    from PIL import Image
    from transformers import CLIPModel, CLIPProcessor

    t0 = time.time()
    shot = Image.open(io.BytesIO(urllib.request.urlopen(
        f"{BASE}/results.png", timeout=30).read())).convert("RGB")
    elements = json.loads(urllib.request.urlopen(
        f"{BASE}/elements.json", timeout=30).read())
    crops, labels = [], []
    for e in elements:
        pad = 30
        box = (max(0, e["x"] - e["w"] // 2 - pad), max(0, e["y"] - e["h"] // 2 - pad),
               e["x"] + e["w"] // 2 + pad, e["y"] + e["h"] // 2 + pad)
        crops.append(shot.crop(box)); labels.append(e["label"])

    name = "openai/clip-vit-base-patch32"
    model = CLIPModel.from_pretrained(name).cuda().eval()
    proc = CLIPProcessor.from_pretrained(name)
    load_s = time.time() - t0

    t1 = time.time()
    inputs = proc(text=QUERIES, images=crops, return_tensors="pt",
                  padding=True).to("cuda")
    with torch.no_grad():
        logits = model(**inputs).logits_per_text  # queries x crops
    probs = logits.softmax(dim=1).cpu().tolist()
    infer_s = time.time() - t1

    results = []
    for q, row in zip(QUERIES, probs):
        ranked = sorted(zip(labels, row), key=lambda z: -z[1])
        results.append({"query": q,
                        "ranking": [{"label": l, "prob": round(p, 4)}
                                    for l, p in ranked]})
    out = {"gpu": torch.cuda.get_device_name(0), "elements": labels,
           "queries": results, "load_seconds": round(load_s, 1),
           "infer_seconds": round(infer_s, 3),
           "total_seconds": round(time.time() - t0, 1)}
    print(json.dumps(out, indent=2))
    return out


@app.local_entrypoint()
def main():
    print(json.dumps(ground.remote(), indent=2))
