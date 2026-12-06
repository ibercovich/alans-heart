// beat_core.h - turns the audio on the 3.5 mm jack into a contraction command.
//
// Signal convention ("the envelope is the heartbeat"):
//   each beat is a burst of an audio tone, and the heart follows its loudness
//     strength  = how loud the burst is
//     duration  = how long the burst lasts
//     frequency = how often bursts arrive (the heart rate)
//
// Plain C++ with no Arduino dependencies, so the same code runs on the
// microcontroller and in the desktop tests (tests/test_beat_core.cpp).
#pragma once

#include <math.h>
#include <stdint.h>

struct BeatConfig {
  float sampleRateHz = 8000.0f;     // rate at which feed() is called
  float fullScaleCounts = 1130.0f;  // signal amplitude, in ADC counts, that means 100 % strength
  float gate = 0.05f;               // envelope below this fraction of full scale is silence
  float gamma = 1.0f;               // >1 softens weak beats, <1 exaggerates them
  float attackPerSec = 14.0f;       // fastest contraction, in full strokes per second
  float releasePerSec = 7.0f;       // fastest relaxation, in full strokes per second
  float maxHoldSec = 3.0f;          // a tone held longer than this is ignored until it stops
};

class BeatFollower {
 public:
  explicit BeatFollower(const BeatConfig &c = BeatConfig()) { configure(c); }

  void configure(const BeatConfig &c) {
    cfg_ = c;
    blockLen_ = (int)(cfg_.sampleRateHz * 0.0025f + 0.5f);  // 2.5 ms blocks
    if (blockLen_ < 1) blockLen_ = 1;
    dcAlpha_ = 1.0f / (1.0f * cfg_.sampleRateHz);            // 1 s time constant
    blockDt_ = (float)blockLen_ / cfg_.sampleRateHz;
  }

  // Feed one raw ADC sample. `externalTarget` (0..1) lets the firmware inject
  // test or demo beats through the same motion shaping.
  // Returns true when position() has just been updated (once per block).
  bool feed(int sample, float externalTarget = 0.0f) {
    const float x = (float)sample;
    if (!dcReady_) {
      dc_ = x;
      dcReady_ = true;
    }
    dc_ += (x - dc_) * dcAlpha_;  // the input idles at mid-supply; track that offset
    const float a = fabsf(x - dc_);
    if (a > blockMax_) blockMax_ = a;
    if (++blockCount_ < blockLen_) return false;

    // Envelope = largest excursion in the last 10 ms. A window of at least one
    // carrier period gives a flat envelope for any tone of 100 Hz or more.
    hist_[histIdx_] = blockMax_;
    histIdx_ = (histIdx_ + 1) % kHist;
    blockMax_ = 0.0f;
    blockCount_ = 0;
    float peak = 0.0f;
    for (int i = 0; i < kHist; ++i)
      if (hist_[i] > peak) peak = hist_[i];
    env_ = peak / cfg_.fullScaleCounts;

    float target = 0.0f;
    if (env_ > cfg_.gate) {
      target = (env_ - cfg_.gate) / (1.0f - cfg_.gate);
      if (target > 1.0f) target = 1.0f;
      if (cfg_.gamma != 1.0f) target = powf(target, cfg_.gamma);
    }

    // A continuous tone is not a heartbeat: let go rather than hold the heart
    // inflated, and wait for silence before following the signal again.
    if (target > 0.0f) {
      heldSec_ += blockDt_;
      if (heldSec_ > cfg_.maxHoldSec) blocked_ = true;
    } else {
      heldSec_ = 0.0f;
      blocked_ = false;
    }
    if (blocked_) target = 0.0f;

    if (externalTarget > target) target = externalTarget > 1.0f ? 1.0f : externalTarget;

    // Rate limits shape the motion: a quick squeeze and a slightly slower release.
    const float up = cfg_.attackPerSec * blockDt_;
    const float down = cfg_.releasePerSec * blockDt_;
    if (target > pos_)
      pos_ = (pos_ + up < target) ? pos_ + up : target;
    else
      pos_ = (pos_ - down > target) ? pos_ - down : target;
    return true;
  }

  float position() const { return pos_; }      // 0 = relaxed, 1 = full stroke
  float envelope() const { return env_; }      // signal level, 1 = full scale
  bool blocked() const { return blocked_; }    // true while a stuck tone is being ignored
  float blockSeconds() const { return blockDt_; }

 private:
  static const int kHist = 4;
  BeatConfig cfg_;
  int blockLen_ = 20;
  float blockDt_ = 0.0025f;
  float dcAlpha_ = 0.000125f;
  float dc_ = 0.0f;
  bool dcReady_ = false;
  float blockMax_ = 0.0f;
  int blockCount_ = 0;
  float hist_[kHist] = {0, 0, 0, 0};
  int histIdx_ = 0;
  float env_ = 0.0f;
  float pos_ = 0.0f;
  float heldSec_ = 0.0f;
  bool blocked_ = false;
};
