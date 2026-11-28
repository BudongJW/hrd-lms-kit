"""Generate site images with a small local model on CPU.

Model: IDKiro/sdxs-512-0.9 (one-step SDXS, OpenRAIL++). About 2.7 GB on first run.
No GPU needed. Takes a few seconds to a minute per image depending on the CPU.

Usage:
  python tools/imagegen/generate.py --list
  python tools/imagegen/generate.py hero-blob role-admin --seed 7
  python tools/imagegen/generate.py role-admin --variants 4      # try 4 seeds, pick the best
  python tools/imagegen/generate.py --all --out public/assets/img

Set HF_HOME to choose where the model is cached (use an ASCII-only path on Windows).
Text inside generated images is not reliable, so logos and labels stay as SVG.
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
MODEL = "IDKiro/sdxs-512-0.9"


def load_prompts():
    with open(HERE / "prompts.json", encoding="utf-8") as f:
        return json.load(f)


def load_pipeline(dtype_name="bfloat16"):
    import torch
    from diffusers import StableDiffusionPipeline

    torch.set_num_threads(max(1, os.cpu_count() or 1))
    # bfloat16 halves memory (about 1.4 GB). Use float32 on machines with plenty of RAM
    dtype = torch.bfloat16 if dtype_name == "bfloat16" else torch.float32
    pipe = StableDiffusionPipeline.from_pretrained(
        MODEL,
        torch_dtype=dtype,
        low_cpu_mem_usage=True,
        use_safetensors=True,
        safety_checker=None,
        requires_safety_checker=False,
    )
    pipe.set_progress_bar_config(disable=True)
    return pipe


def generate(pipe, name, spec, seed, out_dir, suffix=""):
    import torch

    size = int(spec.get("size", 512))
    gen = torch.Generator(device="cpu").manual_seed(seed)
    t0 = time.time()
    image = pipe(
        spec["prompt"],
        negative_prompt=spec.get("negative"),
        num_inference_steps=1,
        guidance_scale=0.0,
        width=size,
        height=size,
        generator=gen,
    ).images[0]
    path = out_dir / f"{name}{suffix}.webp"
    image.save(path, "WEBP", quality=82, method=6)
    print(f"{path.relative_to(ROOT) if path.is_relative_to(ROOT) else path}  seed={seed}  {time.time() - t0:.1f}s")
    return path


def main():
    prompts = load_prompts()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("names", nargs="*", help="image names from prompts.json")
    ap.add_argument("--all", action="store_true", help="generate every image")
    ap.add_argument("--list", action="store_true", help="list image names and prompts")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--variants", type=int, default=1, help="number of seeds to try per image")
    ap.add_argument("--out", default=str(ROOT / "public" / "assets" / "img"))
    ap.add_argument("--dtype", choices=["bfloat16", "float32"], default="bfloat16")
    args = ap.parse_args()

    if args.list:
        for k, v in prompts.items():
            print(f"{k}: {v['prompt']}")
        return 0

    names = list(prompts) if args.all else args.names
    unknown = [n for n in names if n not in prompts]
    if not names or unknown:
        print("Pick names from --list" + (f" (unknown: {', '.join(unknown)})" if unknown else ""))
        return 1

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    print(f"Loading {MODEL} on CPU...")
    pipe = load_pipeline(args.dtype)
    for name in names:
        for k in range(args.variants):
            seed = args.seed + k
            suffix = f"-{seed}" if args.variants > 1 else ""
            generate(pipe, name, prompts[name], seed, out_dir, suffix)
    return 0


if __name__ == "__main__":
    sys.exit(main())
