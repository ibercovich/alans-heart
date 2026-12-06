#!/usr/bin/env python3
"""Make heartbeat control signals (WAV files) for the beating heart.

Each beat is a burst of tone. The heart follows the loudness of the burst:
    strength  = burst amplitude (0..1 of full scale)
    duration  = burst length in milliseconds
    frequency = beats per minute

Play the file from any phone, laptop or audio player into the 3.5 mm jack.
Playback volume scales the strength, so set the volume once with the
calibration file and leave it there.

Examples
    make_beats.py --bpm 60 --strength 0.7 --duration 280 --seconds 60 -o resting.wav
    make_beats.py --bpm 130 --strength 1.0 --duration 180 --seconds 30 -o racing.wav
    make_beats.py --lubdub --bpm 72 -o lubdub.wav
    make_beats.py --pattern beats.csv -o custom.wav     # rows: time_s,strength,duration_ms
    make_beats.py --calibration -o calibration.wav      # steady full-scale bursts

Uses only the Python standard library.
"""
import argparse
import csv
import math
import struct
import wave

RATE = 44100


def burst(samples, start_s, strength, duration_ms, carrier_hz, ramp_ms):
    """Add one tone burst with smooth edges; duration is measured at half height."""
    ramp = max(1, int(RATE * ramp_ms / 1000))
    n = max(2 * ramp, int(RATE * duration_ms / 1000) + ramp)
    i0 = int(RATE * start_s)
    for i in range(n):
        j = i0 + i
        if j >= len(samples):
            break
        if i < ramp:
            env = 0.5 - 0.5 * math.cos(math.pi * i / ramp)
        elif i >= n - ramp:
            env = 0.5 - 0.5 * math.cos(math.pi * (n - i) / ramp)
        else:
            env = 1.0
        samples[j] += strength * env * math.sin(2 * math.pi * carrier_hz * i / RATE)


def build(beats, seconds, carrier_hz, ramp_ms):
    samples = [0.0] * int(RATE * seconds)
    for t, strength, duration_ms in beats:
        burst(samples, t, max(0.0, min(1.0, strength)), duration_ms, carrier_hz, ramp_ms)
    return samples


def write_wav(path, samples, peak):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(b"".join(
            struct.pack("<h", int(max(-1.0, min(1.0, s)) * peak * 32767)) for s in samples))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("-o", "--out", default="heartbeat.wav")
    ap.add_argument("--bpm", type=float, default=60.0, help="heart rate, beats per minute")
    ap.add_argument("--strength", type=float, default=0.7, help="0..1")
    ap.add_argument("--duration", type=float, default=280.0, help="length of each beat in ms")
    ap.add_argument("--seconds", type=float, default=30.0, help="length of the file")
    ap.add_argument("--carrier", type=float, default=220.0, help="tone frequency in Hz (100-500 recommended)")
    ap.add_argument("--ramp", type=float, default=15.0, help="fade in/out of each burst in ms")
    ap.add_argument("--peak", type=float, default=0.9, help="file level that represents strength 1.0")
    ap.add_argument("--lubdub", action="store_true",
                    help="two bursts per beat: a strong long one, then a weaker short one")
    ap.add_argument("--pattern", help="CSV file with rows time_s,strength,duration_ms")
    ap.add_argument("--calibration", action="store_true",
                    help="full-scale 300 ms bursts once a second, for setting the playback volume")
    args = ap.parse_args()

    if args.calibration:
        beats = [(t + 0.2, 1.0, 300.0) for t in range(int(args.seconds))]
    elif args.pattern:
        with open(args.pattern, newline="") as f:
            beats = [(float(r[0]), float(r[1]), float(r[2])) for r in csv.reader(f)
                     if r and not r[0].lstrip().startswith("#")]
        args.seconds = max(args.seconds, max(t + d / 1000 for t, _, d in beats) + 0.5)
    else:
        period = 60.0 / args.bpm
        beats = []
        t = 0.2
        while t + args.duration / 1000 < args.seconds:
            if args.lubdub:
                beats.append((t, args.strength, args.duration * 0.55))
                beats.append((t + min(0.32, period * 0.4), args.strength * 0.6, args.duration * 0.35))
            else:
                beats.append((t, args.strength, args.duration))
            t += period

    write_wav(args.out, build(beats, args.seconds, args.carrier, args.ramp), args.peak)
    print(f"{args.out}: {len(beats)} bursts, {args.seconds:.1f} s, carrier {args.carrier:.0f} Hz")


if __name__ == "__main__":
    main()
