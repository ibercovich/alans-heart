// Desktop test of the signal-following logic in firmware/heart_controller/beat_core.h.
// Feeds simulated ADC samples (what the Pico would read from the jack) through
// BeatFollower and checks that strength, duration and rate come out as sent.
//
//   ./tests/run_tests.sh
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>

#include "../firmware/heart_controller/beat_core.h"

static const float FS = 8000.0f;
static const float COUNTS_PER_VOLT_AT_JACK = 0.91f * 4096.0f / 3.3f;  // same as the firmware
static int failures = 0;

static void check(bool ok, const char *what, double got, double lo, double hi) {
  std::printf("  %-52s %8.3f  (expected %.3f .. %.3f)  %s\n", what, got, lo, hi, ok ? "ok" : "FAIL");
  if (!ok) ++failures;
}
static void checkRange(const char *what, double got, double lo, double hi) {
  check(got >= lo && got <= hi, what, got, lo, hi);
}

// One ADC sample for a jack voltage, with mid-supply bias, a little noise and clipping.
static int adc(float volts) {
  float c = 2048.0f + volts * COUNTS_PER_VOLT_AT_JACK + ((std::rand() % 5) - 2);
  if (c < 0) c = 0;
  if (c > 4095) c = 4095;
  return (int)c;
}

struct Burst {
  float start, strength, durationMs;
};

// Same burst shape as tools/make_beats.py: raised-cosine edges, length at half height.
static std::vector<float> makeSignal(const std::vector<Burst> &bursts, float seconds, float carrierHz,
                                     float levelVolts, float rampMs = 15.0f) {
  std::vector<float> v((size_t)(seconds * FS), 0.0f);
  for (const Burst &b : bursts) {
    const int ramp = (int)(FS * rampMs / 1000.0f);
    const int n = (int)(FS * b.durationMs / 1000.0f) + ramp;
    const int i0 = (int)(b.start * FS);
    for (int i = 0; i < n && i0 + i < (int)v.size(); ++i) {
      float env = 1.0f;
      if (i < ramp) env = 0.5f - 0.5f * std::cos(M_PI * i / ramp);
      else if (i >= n - ramp) env = 0.5f - 0.5f * std::cos(M_PI * (n - i) / ramp);
      v[i0 + i] += levelVolts * b.strength * env * std::sin(2.0 * M_PI * carrierHz * i / FS);
    }
  }
  return v;
}

struct Trace {
  std::vector<float> t, pos;
};

static Trace run(BeatFollower &f, const std::vector<float> &volts) {
  Trace tr;
  for (size_t i = 0; i < volts.size(); ++i) {
    if (f.feed(adc(volts[i]))) {
      tr.t.push_back((float)i / FS);
      tr.pos.push_back(f.position());
    }
  }
  return tr;
}

static float peakIn(const Trace &tr, float t0, float t1) {
  float p = 0;
  for (size_t i = 0; i < tr.t.size(); ++i)
    if (tr.t[i] >= t0 && tr.t[i] < t1 && tr.pos[i] > p) p = tr.pos[i];
  return p;
}
// Time spent above `level` within a window, in milliseconds.
static float msAbove(const Trace &tr, float t0, float t1, float level) {
  int n = 0;
  for (size_t i = 0; i < tr.t.size(); ++i)
    if (tr.t[i] >= t0 && tr.t[i] < t1 && tr.pos[i] > level) ++n;
  return n * 2.5f;
}
static float firstAbove(const Trace &tr, float t0, float level) {
  for (size_t i = 0; i < tr.t.size(); ++i)
    if (tr.t[i] >= t0 && tr.pos[i] > level) return tr.t[i];
  return -1;
}

static BeatFollower makeFollower(float levelVolts = 1.0f) {
  BeatConfig c;
  c.sampleRateHz = FS;
  c.fullScaleCounts = levelVolts * COUNTS_PER_VOLT_AT_JACK;
  return BeatFollower(c);
}

int main() {
  std::srand(7);

  std::printf("silence stays at rest\n");
  {
    BeatFollower f = makeFollower();
    Trace tr = run(f, std::vector<float>((size_t)(2 * FS), 0.0f));
    checkRange("max position with no signal", peakIn(tr, 0, 2), 0.0, 0.0);
  }

  std::printf("strength follows burst amplitude (220 Hz carrier)\n");
  for (float s : {0.25f, 0.5f, 0.75f, 1.0f}) {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, s, 300.0f}}, 1.5f, 220.0f, 1.0f));
    const float expect = (s - 0.05f) / 0.95f;  // the noise gate takes the bottom 5 %
    char label[64];
    std::snprintf(label, sizeof label, "peak position for strength %.2f", s);
    checkRange(label, peakIn(tr, 0.4f, 1.4f), expect - 0.04, expect + 0.04);
  }

  std::printf("duration follows burst length\n");
  for (float d : {100.0f, 250.0f, 500.0f}) {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, 0.8f, d}}, 2.0f, 220.0f, 1.0f));
    const float half = 0.5f * peakIn(tr, 0.4f, 1.9f);
    char label[64];
    std::snprintf(label, sizeof label, "ms above half height for a %.0f ms burst", d);
    // the release rate limit adds a short tail, so allow up to +75 ms
    checkRange(label, msAbove(tr, 0.4f, 1.9f, half), d - 15, d + 75);
  }

  std::printf("rate follows burst spacing\n");
  {
    std::vector<Burst> b;
    for (int k = 0; k < 10; ++k) b.push_back({0.3f + 0.5f * k, 0.7f, 180.0f});  // 120 bpm
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal(b, 5.5f, 220.0f, 1.0f));
    int beats = 0;
    bool up = false;
    float lowest = 1.0f;
    for (size_t i = 0; i < tr.pos.size(); ++i) {
      if (!up && tr.pos[i] > 0.35f) { up = true; ++beats; }
      if (up && tr.pos[i] < 0.05f) up = false;
      if (tr.t[i] > 0.6f && tr.t[i] < 5.0f && !up && tr.pos[i] < lowest) lowest = tr.pos[i];
    }
    checkRange("beats counted in 10 sent at 120 bpm", beats, 10, 10);
    checkRange("position returns to rest between beats", lowest, 0.0, 0.0);
  }

  std::printf("response is prompt\n");
  {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, 1.0f, 300.0f}}, 1.5f, 220.0f, 1.0f, 2.0f));
    checkRange("ms from burst start to 10 % stroke", (firstAbove(tr, 0.45f, 0.10f) - 0.5f) * 1000, 0, 25);
    checkRange("ms from burst start to 90 % stroke", (firstAbove(tr, 0.45f, 0.90f) - 0.5f) * 1000, 40, 110);
  }

  std::printf("carrier frequency does not matter (100 Hz .. 1 kHz)\n");
  for (float hz : {100.0f, 150.0f, 440.0f, 1000.0f}) {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, 0.8f, 400.0f}}, 1.5f, hz, 1.0f));
    float lo = 1.0f, hi = 0.0f;  // ripple on the plateau
    for (size_t i = 0; i < tr.t.size(); ++i)
      if (tr.t[i] > 0.65f && tr.t[i] < 0.85f) {
        if (tr.pos[i] < lo) lo = tr.pos[i];
        if (tr.pos[i] > hi) hi = tr.pos[i];
      }
    char label[64];
    std::snprintf(label, sizeof label, "plateau level at %.0f Hz", hz);
    checkRange(label, 0.5f * (lo + hi), 0.70, 0.83);
    std::snprintf(label, sizeof label, "plateau ripple at %.0f Hz", hz);
    checkRange(label, hi - lo, 0.0, 0.06);
  }

  std::printf("level setting rescales strength\n");
  {
    BeatFollower f = makeFollower(0.5f);  // 0.5 V peak means 100 %
    Trace tr = run(f, makeSignal({{0.5f, 1.0f, 300.0f}}, 1.5f, 220.0f, 0.5f));
    checkRange("peak at full scale with level 0.5 V", peakIn(tr, 0.4f, 1.4f), 0.95, 1.0);
  }

  std::printf("over-driven input saturates instead of misbehaving\n");
  {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, 1.0f, 300.0f}}, 1.5f, 220.0f, 3.0f));  // 3 V peak, clips the ADC
    checkRange("peak position when clipping", peakIn(tr, 0.4f, 1.4f), 1.0, 1.0);
    checkRange("position after the burst", peakIn(tr, 1.2f, 1.5f), 0.0, 0.0);
  }

  std::printf("a stuck tone is released\n");
  {
    BeatFollower f = makeFollower();
    Trace tr = run(f, makeSignal({{0.5f, 0.8f, 6000.0f}, {8.0f, 0.8f, 300.0f}}, 9.0f, 220.0f, 1.0f));
    checkRange("position 1 s into the tone", peakIn(tr, 1.4f, 1.6f), 0.7, 0.85);
    checkRange("position after 3 s of continuous tone", peakIn(tr, 4.0f, 6.4f), 0.0, 0.0);
    checkRange("next normal beat after silence", peakIn(tr, 7.9f, 8.9f), 0.7, 0.85);
  }

  std::printf("test and demo beats use the same motion shaping\n");
  {
    BeatFollower f = makeFollower();
    float peak = 0;
    for (int i = 0; i < (int)FS; ++i) {
      const float manual = (i > 2000 && i < 4000) ? 0.6f : 0.0f;
      if (f.feed(adc(0.0f), manual) && f.position() > peak) peak = f.position();
    }
    checkRange("peak of a 0.6 test beat", peak, 0.599, 0.601);
    checkRange("position after it ends", f.position(), 0.0, 0.0);
  }

  std::printf(failures ? "\n%d check(s) FAILED\n" : "\nall checks passed\n", failures);
  return failures ? 1 : 0;
}
