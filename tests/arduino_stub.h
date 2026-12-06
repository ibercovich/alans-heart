// Minimal stand-ins for the Arduino API, only so the sketch can be syntax- and
// type-checked on a desktop compiler (tests/run_tests.sh). They do nothing.
#pragma once
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define LED_BUILTIN 25
#define A0 26

inline uint32_t micros() { return 0; }
inline uint32_t millis() { return 0; }
inline int analogRead(int) { return 2048; }
inline void analogReadResolution(int) {}
inline int digitalRead(int) { return HIGH; }
inline void digitalWrite(int, int) {}
inline void pinMode(int, int) {}

struct SerialStub {
  void begin(long) {}
  int available() { return 0; }
  int read() { return -1; }
  void print(const char *) {}
  void print(int) {}
  void print(float, int = 2) {}
  void println(const char *) {}
  void println(float, int = 2) {}
};
static SerialStub Serial;

struct Servo {
  void attach(int, int, int) {}
  void writeMicroseconds(int) {}
};

struct EEPROMStub {
  void begin(int) {}
  template <typename T> void get(int, T &) {}
  template <typename T> void put(int, const T &) {}
  bool commit() { return true; }
};
static EEPROMStub EEPROM;
