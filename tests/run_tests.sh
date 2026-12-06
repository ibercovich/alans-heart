#!/bin/sh
# Desktop checks for the firmware. Needs only a C++ compiler and python3.
#   1. the signal-following logic, against simulated jack signals
#   2. the sketch itself compiles (against do-nothing Arduino stand-ins)
#   3. a WAV made by tools/make_beats.py drives the logic as intended
set -e
cd "$(dirname "$0")/.."
BUILD="${TMPDIR:-/tmp}/beating-heart-tests"
mkdir -p "$BUILD"

echo "== 1. signal-following logic"
c++ -std=c++17 -O2 -Wall -Wextra -o "$BUILD/test_beat_core" tests/test_beat_core.cpp
"$BUILD/test_beat_core"

echo
echo "== 2. sketch compiles against Arduino stand-ins"
mkdir -p "$BUILD/stub"
: > "$BUILD/stub/EEPROM.h"
: > "$BUILD/stub/Servo.h"
c++ -std=c++17 -Wall -Wextra -fsyntax-only -x c++ -include tests/arduino_stub.h \
    -I "$BUILD/stub" -I firmware/heart_controller firmware/heart_controller/heart_controller.ino
echo "  ok"

echo
echo "== 3. generated WAV file end to end"
python3 tools/make_beats.py --bpm 90 --strength 0.6 --duration 200 --seconds 8 -o "$BUILD/check.wav" >/dev/null
c++ -std=c++17 -O2 -Wall -Wextra -o "$BUILD/test_wav" tests/test_wav.cpp
"$BUILD/test_wav" "$BUILD/check.wav" 90 0.6 200
