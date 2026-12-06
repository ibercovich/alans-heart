// Plays a WAV made by tools/make_beats.py through the firmware logic, as if a
// phone at the calibrated volume were plugged into the jack.
//   test_wav file.wav <bpm> <strength> <duration_ms>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

#include "../firmware/heart_controller/beat_core.h"

int main(int argc, char **argv) {
  if (argc < 5) return 2;
  const double bpm = std::atof(argv[2]), strength = std::atof(argv[3]), durMs = std::atof(argv[4]);

  FILE *fp = std::fopen(argv[1], "rb");
  if (!fp) { std::perror(argv[1]); return 2; }
  std::vector<unsigned char> raw;
  unsigned char buf[65536];
  size_t n;
  while ((n = std::fread(buf, 1, sizeof buf, fp)) > 0) raw.insert(raw.end(), buf, buf + n);
  std::fclose(fp);

  // minimal RIFF parsing: 16-bit mono PCM
  uint32_t rate = 0;
  size_t dataAt = 0, dataLen = 0;
  for (size_t p = 12; p + 8 <= raw.size();) {
    uint32_t len;
    std::memcpy(&len, &raw[p + 4], 4);
    if (!std::memcmp(&raw[p], "fmt ", 4)) std::memcpy(&rate, &raw[p + 12], 4);
    if (!std::memcmp(&raw[p], "data", 4)) { dataAt = p + 8; dataLen = len; break; }
    p += 8 + len + (len & 1);
  }
  if (!rate || !dataAt) { std::fprintf(stderr, "not a PCM WAV\n"); return 2; }
  const size_t frames = dataLen / 2;

  // The file peaks at 0.9 of digital full scale for strength 1.0 (make_beats.py --peak).
  // Calibration sets the volume so that this equals 1.0 V peak at the jack.
  const float voltsPerUnit = 1.0f / 0.9f;
  const float fs = 8000.0f, countsPerVolt = 0.91f * 4096.0f / 3.3f;
  BeatConfig c;
  c.sampleRateHz = fs;
  c.fullScaleCounts = 1.0f * countsPerVolt;
  BeatFollower f(c);

  int beats = 0;
  bool up = false;
  float peak = 0, firstUp = -1, lastUp = -1;
  int aboveHalf = 0;
  const float half = 0.5f * (float)((strength - 0.05) / 0.95);
  const size_t total = (size_t)((double)frames / rate * fs);
  for (size_t i = 0; i < total; ++i) {
    const double srcPos = (double)i * rate / fs;  // nearest-lower sample with linear interpolation
    const size_t k = (size_t)srcPos;
    if (k + 1 >= frames) break;
    int16_t s0, s1;
    std::memcpy(&s0, &raw[dataAt + 2 * k], 2);
    std::memcpy(&s1, &raw[dataAt + 2 * (k + 1)], 2);
    const float unit = (float)((s0 + (s1 - s0) * (srcPos - k)) / 32768.0);
    float counts = 2048.0f + unit * voltsPerUnit * countsPerVolt;
    counts = counts < 0 ? 0 : (counts > 4095 ? 4095 : counts);
    if (!f.feed((int)counts)) continue;
    const float t = (float)i / fs, p = f.position();
    if (p > peak) peak = p;
    if (p > half) ++aboveHalf;
    if (!up && p > half) { up = true; ++beats; if (firstUp < 0) firstUp = t; lastUp = t; }
    if (up && p < 0.02f) up = false;
  }

  const double measuredBpm = beats > 1 ? 60.0 * (beats - 1) / (lastUp - firstUp) : 0;
  const double expectPeak = (strength - 0.05) / 0.95;
  const double meanMs = beats ? aboveHalf * 2.5 / beats : 0;
  int bad = 0;
  auto check = [&](const char *what, double got, double lo, double hi) {
    const bool ok = got >= lo && got <= hi;
    std::printf("  %-34s %8.2f  (expected %.2f .. %.2f)  %s\n", what, got, lo, hi, ok ? "ok" : "FAIL");
    if (!ok) ++bad;
  };
  check("heart rate, beats per minute", measuredBpm, bpm - 1, bpm + 1);
  check("peak stroke", peak, expectPeak - 0.04, expectPeak + 0.04);
  check("beat length at half height, ms", meanMs, durMs - 15, durMs + 75);
  std::printf(bad ? "\n%d check(s) FAILED\n" : "\nall checks passed\n", bad);
  return bad ? 1 : 0;
}
