#!/usr/bin/env python3
"""Assemble alans-heart.html: one self-contained page.

Inlines tutorial/src (markup, styles, scripts), the fonts, the 3D data made by
make_assets.py, and the project's code so the page can offer it for download.

Run:  python3 tutorial/make_page.py        (standard library only)
"""
import base64
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "tutorial", "src")
ASSETS = os.path.join(ROOT, "tutorial", "assets")
OUT = os.path.join(ROOT, "alans-heart.html")

CODE = [
    "firmware/heart_controller/heart_controller.ino",
    "firmware/heart_controller/beat_core.h",
    "tools/make_beats.py",
    "cad/build_cad.py",
    "cad/requirements.txt",
    "tests/run_tests.sh",
    "tests/test_beat_core.cpp",
    "tests/test_wav.cpp",
    "tests/arduino_stub.h",
]

FONTS = [
    ("Bricolage Grotesque", 800, "bricolage-grotesque-latin-800-normal.woff2"),
    ("IBM Plex Sans", 400, "ibm-plex-sans-latin-400-normal.woff2"),
    ("IBM Plex Sans", 600, "ibm-plex-sans-latin-600-normal.woff2"),
    ("IBM Plex Mono", 400, "ibm-plex-mono-latin-400-normal.woff2"),
]

README = """Alan's Heart
============

A life-size silicone heart that swells with every beat, driven by an audio signal.
The build guide is the page this archive came from (alans-heart.html).

print/                    the four parts to 3D print, in millimetres
  mold_anterior.stl         front half of the mold
  mold_posterior.stl        back half, with the clamp for the core and the pour opening
  core.stl                  hollow core that forms the air chamber
  aortic_plug.stl           plug for the aorta with a hose barb for the tube
firmware/heart_controller/  Arduino sketch for a Raspberry Pi Pico (keep both files together)
signals/                  example heartbeat signals to play into the 3.5 mm jack
tools/make_beats.py       writes your own signals:  python3 make_beats.py --help
cad/build_cad.py          regenerates every printed part, for example at another size
tests/                    desktop tests of the firmware logic:  sh tests/run_tests.sh

Status: designed and checked on the computer only. Nothing has been printed, cast or
run on hardware yet.

The STL files here are simplified to about 129,000 triangles per mold half and stay
within 0.03 mm of the full-resolution files that cad/build_cad.py writes.

Licence: the heart geometry comes from BodyParts3D, (c) The Database Center for Life
Science, licensed under CC Attribution-Share Alike 2.1 Japan. The STL files are derived
from it and carry the same licence.
"""


def read(path, mode="r"):
    with open(path, mode, **({} if "b" in mode else {"encoding": "utf-8"})) as fh:
        return fh.read()


def b64(path):
    return base64.b64encode(read(path, "rb")).decode("ascii")


def script_json(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False).replace("<", "\\u003c")


def main():
    files = {"README.txt": README}
    for rel in CODE:
        files[rel] = read(os.path.join(ROOT, rel))
    fonts = "\n".join(
        f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:normal;font-display:swap;'
        f'src:url(data:font/woff2;base64,{b64(os.path.join(ASSETS, "fonts", name))}) format("woff2")}}'
        for fam, w, name in FONTS)
    parts = {
        "/*@FONTS*/": fonts,
        "/*@CSS*/": read(os.path.join(SRC, "styles.css")),
        "/*@VIEWER_JS*/": read(os.path.join(SRC, "viewer.js")),
        "/*@APP_JS*/": read(os.path.join(SRC, "app.js")),
        "/*@VIEWER_JSON*/": script_json(json.loads(read(os.path.join(ASSETS, "viewer.json")))),
        "/*@VIEWER_B64*/": b64(os.path.join(ASSETS, "viewer.bin")),
        "/*@PRINT_JSON*/": script_json(json.loads(read(os.path.join(ASSETS, "print.json")))),
        "/*@PRINT_B64*/": b64(os.path.join(ASSETS, "print.bin")),
        "/*@FILES_JSON*/": script_json(files),
    }
    page = read(os.path.join(SRC, "index.html"))
    for key, value in parts.items():
        assert page.count(key) == 1, key
        assert "</script" not in value.lower() or key in ("/*@CSS*/",), key
        page = page.replace(key, value)
    with open(OUT, "w", encoding="utf-8") as fh:
        fh.write(page)
    print(f"{OUT}: {len(page.encode('utf-8')) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
