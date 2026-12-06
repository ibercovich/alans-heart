// Beating heart controller
//
// Board:   Raspberry Pi Pico or Pico 2, Arduino IDE with the "Raspberry Pi
//          Pico/RP2040/RP2350" core by Earle F. Philhower III.
// Wiring:  see README.md ("Electronics").
//
// The 3.5 mm jack carries ordinary audio. Each heartbeat is a burst of tone;
// the servo pushes air into the heart in proportion to the loudness of the
// burst, for as long as the burst lasts. See beat_core.h for the rules.
//
// Open the Serial Monitor (115200 baud, newline line ending) and type "help"
// to calibrate without re-flashing.

#include <EEPROM.h>
#include <Servo.h>

#include "beat_core.h"

// ---- pins ------------------------------------------------------------------
const int PIN_AUDIO = A0;  // GP26 / ADC0, from the jack through the bias network
const int PIN_SERVO = 16;  // GP16, servo signal wire
const int PIN_DEMO = 14;   // GP14, connect to GND to run the built-in demo beat

// ---- fixed electrical facts ---------------------------------------------------
const float ADC_COUNTS_PER_VOLT = 4096.0f / 3.3f;
const float INPUT_ATTENUATION = 0.91f;  // jack voltage -> ADC pin (5 k source into 50 k bias)
const uint32_t SAMPLE_PERIOD_US = 125;  // 8 kHz
const int SERVO_MIN_US = 500;
const int SERVO_MAX_US = 2500;

// ---- settings kept in flash -----------------------------------------------------
struct Settings {
  uint32_t magic;
  int restUs;        // servo pulse with the heart relaxed
  int fullUs;        // servo pulse at 100 % strength (may be below restUs)
  float levelVolts;  // peak voltage at the jack that means 100 % strength
  float gate;
  float gamma;
  float attackPerSec;
  float releasePerSec;
};
const uint32_t SETTINGS_MAGIC = 0x48425431;  // "HBT1"

Settings settings;
BeatFollower follower;
Servo servo;

uint32_t nextSampleUs = 0;
bool demoOn = false;
bool monitorOn = false;
bool ledOn = false;
float manualStrength = 0.0f;  // test / demo beat in progress
uint32_t manualEndMs = 0;
uint32_t nextDemoMs = 0;
uint32_t nextMonitorMs = 0;
char line[48];
uint8_t lineLen = 0;

void loadDefaults() {
  settings.magic = SETTINGS_MAGIC;
  settings.restUs = 1500;
  settings.fullUs = 1700;  // deliberately small: widen it during calibration
  settings.levelVolts = 1.0f;
  settings.gate = 0.05f;
  settings.gamma = 1.0f;
  settings.attackPerSec = 14.0f;
  settings.releasePerSec = 7.0f;
}

void applySettings() {
  BeatConfig c;
  c.sampleRateHz = 1000000.0f / SAMPLE_PERIOD_US;
  c.fullScaleCounts = settings.levelVolts * INPUT_ATTENUATION * ADC_COUNTS_PER_VOLT;
  c.gate = settings.gate;
  c.gamma = settings.gamma;
  c.attackPerSec = settings.attackPerSec;
  c.releasePerSec = settings.releasePerSec;
  follower.configure(c);
}

void showSettings() {
  Serial.print("rest ");
  Serial.print(settings.restUs);
  Serial.print(" us, full ");
  Serial.print(settings.fullUs);
  Serial.print(" us, level ");
  Serial.print(settings.levelVolts, 2);
  Serial.print(" V, gate ");
  Serial.print(settings.gate, 2);
  Serial.print(", gamma ");
  Serial.print(settings.gamma, 2);
  Serial.print(", attack ");
  Serial.print(settings.attackPerSec, 1);
  Serial.print(" /s, release ");
  Serial.print(settings.releasePerSec, 1);
  Serial.print(" /s, demo ");
  Serial.println(demoOn ? "on" : "off");
}

void showHelp() {
  Serial.println("rest <us>      servo pulse with the heart relaxed (500-2500)");
  Serial.println("full <us>      servo pulse at 100 % strength");
  Serial.println("level <volts>  peak signal voltage that means 100 % strength");
  Serial.println("gate <0-0.5>   signal below this fraction is treated as silence");
  Serial.println("gamma <x>      1 = linear; above 1 softens weak beats");
  Serial.println("attack <x>     fastest squeeze, full strokes per second");
  Serial.println("release <x>    fastest relaxation, full strokes per second");
  Serial.println("beat <0-1> <ms> one test beat, e.g. beat 0.8 250");
  Serial.println("demo <0|1>     built-in 60 bpm beat");
  Serial.println("monitor <0|1>  stream signal level and position (Serial Plotter)");
  Serial.println("show | save | defaults | help");
}

int clampInt(int v, int lo, int hi) { return v < lo ? lo : (v > hi ? hi : v); }
float clampFloat(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

void handleLine(char *text) {
  char *cmd = strtok(text, " \t");
  if (!cmd) return;
  char *a1 = strtok(NULL, " \t");
  char *a2 = strtok(NULL, " \t");
  const float v1 = a1 ? atof(a1) : 0.0f;
  const float v2 = a2 ? atof(a2) : 0.0f;

  if (!strcmp(cmd, "help")) {
    showHelp();
    return;
  } else if (!strcmp(cmd, "show")) {
    // falls through to showSettings()
  } else if (!strcmp(cmd, "save")) {
    EEPROM.put(0, settings);
    EEPROM.commit();
    Serial.println("saved");
    return;
  } else if (!strcmp(cmd, "defaults")) {
    loadDefaults();
  } else if (!strcmp(cmd, "beat")) {
    manualStrength = clampFloat(a1 ? v1 : 0.6f, 0.0f, 1.0f);
    manualEndMs = millis() + (uint32_t)clampFloat(a2 ? v2 : 250.0f, 20.0f, 2000.0f);
    return;
  } else if (!a1) {
    Serial.println("needs a value; type help");
    return;
  } else if (!strcmp(cmd, "rest")) {
    settings.restUs = clampInt((int)v1, SERVO_MIN_US, SERVO_MAX_US);
  } else if (!strcmp(cmd, "full")) {
    settings.fullUs = clampInt((int)v1, SERVO_MIN_US, SERVO_MAX_US);
  } else if (!strcmp(cmd, "level")) {
    settings.levelVolts = clampFloat(v1, 0.05f, 1.6f);
  } else if (!strcmp(cmd, "gate")) {
    settings.gate = clampFloat(v1, 0.0f, 0.5f);
  } else if (!strcmp(cmd, "gamma")) {
    settings.gamma = clampFloat(v1, 0.3f, 3.0f);
  } else if (!strcmp(cmd, "attack")) {
    settings.attackPerSec = clampFloat(v1, 1.0f, 50.0f);
  } else if (!strcmp(cmd, "release")) {
    settings.releasePerSec = clampFloat(v1, 1.0f, 50.0f);
  } else if (!strcmp(cmd, "demo")) {
    demoOn = v1 != 0.0f;
  } else if (!strcmp(cmd, "monitor")) {
    monitorOn = v1 != 0.0f;
    return;
  } else {
    Serial.println("unknown command; type help");
    return;
  }
  applySettings();
  showSettings();
}

void pollSerial() {
  while (Serial.available() > 0) {
    const char ch = (char)Serial.read();
    if (ch == '\n' || ch == '\r') {
      line[lineLen] = '\0';
      if (lineLen > 0) handleLine(line);
      lineLen = 0;
    } else if (lineLen < sizeof(line) - 1) {
      line[lineLen++] = ch;
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_BUILTIN, OUTPUT);
  pinMode(PIN_DEMO, INPUT_PULLUP);
  analogReadResolution(12);

  EEPROM.begin(256);
  EEPROM.get(0, settings);
  if (settings.magic != SETTINGS_MAGIC) loadDefaults();
  applySettings();

  servo.attach(PIN_SERVO, SERVO_MIN_US, SERVO_MAX_US);
  servo.writeMicroseconds(settings.restUs);
  nextSampleUs = micros() + SAMPLE_PERIOD_US;
}

void loop() {
  const uint32_t nowUs = micros();
  if ((int32_t)(nowUs - nextSampleUs) >= 0) {
    nextSampleUs += SAMPLE_PERIOD_US;
    if ((int32_t)(nowUs - nextSampleUs) > 5000) nextSampleUs = nowUs + SAMPLE_PERIOD_US;  // resync after a stall

    const uint32_t nowMs = millis();
    if ((demoOn || digitalRead(PIN_DEMO) == LOW) && (int32_t)(nowMs - nextDemoMs) >= 0) {
      nextDemoMs = nowMs + 1000;  // 60 bpm
      manualStrength = 0.7f;
      manualEndMs = nowMs + 280;
    }
    const float manual = ((int32_t)(manualEndMs - nowMs) > 0) ? manualStrength : 0.0f;

    if (follower.feed(analogRead(PIN_AUDIO), manual)) {
      const float p = follower.position();
      servo.writeMicroseconds(settings.restUs + (int)lroundf(p * (float)(settings.fullUs - settings.restUs)));
      const bool beating = p > 0.05f;
      if (beating != ledOn) {  // only on change: the LED is slow to write on a Pico W
        ledOn = beating;
        digitalWrite(LED_BUILTIN, ledOn ? HIGH : LOW);
      }

      if (monitorOn && (int32_t)(nowMs - nextMonitorMs) >= 0) {
        nextMonitorMs = nowMs + 20;
        Serial.print("level:");
        Serial.print(follower.envelope(), 3);
        Serial.print(" position:");
        Serial.println(p, 3);
      }
    }
  }
  pollSerial();
}
