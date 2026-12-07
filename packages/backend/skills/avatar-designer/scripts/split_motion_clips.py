#!/usr/bin/env python3
"""Cut whole-figure motion clips at reviewed timing marks, retaining the background."""
import argparse
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("source", type=Path)
parser.add_argument("output", type=Path)
parser.add_argument("segments", nargs="+", help="name:start:end, with times in seconds")
parser.add_argument("--crop", help="Registered source crop as width:height:x:y")
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
for segment in args.segments:
    name, start_text, end_text = segment.split(":")
    start, end = float(start_text), float(end_text)
    if not re.fullmatch(r"[a-z][a-z0-9_]*", name) or not 0 <= start < end:
        parser.error(f"Invalid segment: {segment}")
    filters = ([f"crop={args.crop}"] if args.crop else []) + [
        "fps=12", "scale=640:1280:flags=lanczos", "setsar=1"
    ]
    destination = args.output / f"{name}_clip.webp"
    if destination.exists():
        parser.error(f"Output already exists: {destination}")
    with TemporaryDirectory(prefix="avatar-motion-") as work:
        frames = Path(work)
        subprocess.run([
            "ffmpeg", "-v", "error", "-ss", str(start), "-i", str(args.source),
            "-t", str(end - start), "-an", "-vf", ",".join(filters),
            str(frames / "%05d.png")
        ], check=True)
        command = ["img2webp", "-loop", "1", "-lossy", "-q", "80"]
        for index, frame in enumerate(sorted(frames.glob("*.png"))):
            delay = round((index + 1) * 1000 / 12) - round(index * 1000 / 12)
            command += ["-d", str(delay), str(frame)]
        if len(command) == 6:
            raise SystemExit(f"No decoded frames for {name}.")
        subprocess.run([*command, "-o", str(destination)], check=True)
    if destination.stat().st_size >= 2_500_000:
        raise SystemExit(f"{destination}: exceeds 2.5 MB. Review compression before import.")
