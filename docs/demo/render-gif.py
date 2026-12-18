#!/usr/bin/env python3
"""Renders docs/demo/cleat-demo.cast to docs/demo/cleat-demo.gif.

A small stand-in for asciinema's agg, so the GIF can be rebuilt without
downloading a binary. Needs Python 3 and Pillow, and the DejaVu Sans Mono
font (pass another monospace .ttf as the first argument if it is elsewhere).
Handles only what make-cast.mjs writes: plain text, CR LF, and the green
prompt colour code.

    node docs/demo/make-cast.mjs
    python3 docs/demo/render-gif.py
"""
import json
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
FONT = sys.argv[1] if len(sys.argv) > 1 else "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
BG, FG, GREEN = (39, 40, 34), (248, 248, 242), (166, 226, 46)
SIZE, PAD = 14, 8
END_HOLD_MS = 3000

lines = (HERE / "cleat-demo.cast").read_text(encoding="utf-8").splitlines()
header = json.loads(lines[0])
cols, rows = header["width"], header["height"]
events = [json.loads(l) for l in lines[1:]]

font = ImageFont.truetype(FONT, SIZE)
cell_w = font.getlength("M")
cell_h = SIZE + 5
width, height = int(cols * cell_w + 2 * PAD), int(rows * cell_h + 2 * PAD)

screen = [[]]  # each line: list of (text, colour)
PROMPT = "\x1b[1;32m$\x1b[0m "


def feed(text):
    if text == PROMPT:
        screen[-1].append(("$ ", GREEN))
        return
    for part in re.split(r"(\r\n)", text):
        if part == "\r\n":
            screen.append([])
        elif part:
            screen[-1].append((part, FG))


def frame(cursor):
    img = Image.new("RGB", (width, height), BG)
    draw = ImageDraw.Draw(img)
    visible = screen[-rows:]
    for r, line in enumerate(visible):
        x = PAD
        y = PAD + r * cell_h
        for text, colour in line:
            draw.text((x, y), text, font=font, fill=colour)
            x += font.getlength(text)
        if cursor and r == len(visible) - 1:
            draw.rectangle([x + 1, y + 1, x + cell_w - 1, y + cell_h - 2], fill=FG)
    return img


frames, durations = [], []
for i, (t, _, text) in enumerate(events):
    feed(text)
    nxt = events[i + 1][0] if i + 1 < len(events) else t
    ms = int(round((nxt - t) * 1000)) or END_HOLD_MS
    if i + 1 == len(events):
        ms = END_HOLD_MS
    frames.append(frame(cursor=True).quantize(colors=8))
    durations.append(max(ms, 20))

out = HERE / "cleat-demo.gif"
frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
print(f"Wrote {out.name}: {len(frames)} frames, {width}x{height}.")
