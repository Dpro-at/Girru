"""Offline speech adapter transferred from the GenVR local MLX worker."""
import json
import os
import sys
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
import huggingface_hub
from huggingface_hub import snapshot_download
# DOWNLOADS-01: models App Store › Downloads keeps (repo -> folder); the host passes only complete, checked copies.
DOWNLOADED = json.loads(os.environ.get("GIRRU_MODEL_FOLDERS") or "{}")
S3_MODEL = ("mlx-community/S3TokenizerV2", "e0c9886f0e1c35ae85b1f27277416fb19fc72bec")  # Public model commit, not a credential. gitleaks:allow


def pinned(repo_id=None, *args, **kwargs):
    # The model loader asks for the tokenizer's latest revision, which offline mode cannot
    # resolve after a pinned install. Serve it the installed pinned commit instead.
    if repo_id in DOWNLOADED:
        return DOWNLOADED[repo_id]
    if repo_id == S3_MODEL[0]:
        kwargs["revision"] = S3_MODEL[1]
    return snapshot_download(repo_id, *args, **kwargs)


huggingface_hub.snapshot_download = pinned
import mlx.core as mx
import numpy as np
import soundfile as sf
from mlx_audio.tts.utils import load_model
request = json.loads(sys.stdin.readline())
folder = pinned("mlx-community/chatterbox-multilingual-v3", revision="03565773edd72e949572557597af8063bb49a18a", local_files_only=True)
model = load_model(folder)


# VOICE-DIALECTS-01: a dialect is a small low-rank correction (trained in Voice Lab) on the attention
# layers of the speech-token model. Our own code; the host passes only a checked file from the dialects folder.
DIALECT_TARGETS = ("q_proj", "k_proj", "v_proj", "o_proj")


def use_dialect(path):
    import math
    import mlx.nn as nn

    class Adapter(nn.Module):
        def __init__(self, base, rank, alpha):
            super().__init__()
            self.base = base
            out_dims, in_dims = base.weight.shape
            self.lora_a = mx.zeros((in_dims, rank))
            self.lora_b = mx.zeros((rank, out_dims))
            self.scale = alpha / rank

        def __call__(self, x):
            return self.base(x) + ((x @ self.lora_a.astype(x.dtype)) @ self.lora_b.astype(x.dtype)) * self.scale

    weights, meta = mx.load(path, return_metadata=True)
    rank, alpha = int(meta["rank"]), float(meta["alpha"])
    if not (1 <= rank <= 256) or not math.isfinite(alpha):
        raise RuntimeError("Unreadable dialect")
    t3 = model.t3
    for layer in t3.tfmr.model.layers:
        for name in DIALECT_TARGETS:
            setattr(layer.self_attn, name, Adapter(getattr(layer.self_attn, name), rank, alpha))
    t3.load_weights(list(weights.items()), strict=False)
    t3.eval()
    mx.eval(t3.parameters())


if request.get("adapter"):
    use_dialect(request["adapter"])
chunks = []
for result in model.generate(text=request["text"], ref_audio=request["reference"], lang_code=request["language"], exaggeration=0.1, max_tokens=800):
    mx.eval(result.audio)
    chunks.append(np.array(result.audio).reshape(-1))
if not chunks:
    raise RuntimeError("No speech generated")
samples = np.concatenate(chunks)
if len(samples) > model.sample_rate * 60:
    raise RuntimeError("Speech exceeds one minute")
sf.write(request["output"], samples, model.sample_rate, subtype="PCM_16")
