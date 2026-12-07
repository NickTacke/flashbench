#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "progmem.h"

inline bool fitted(int written, size_t size) {
  return written >= 0 && static_cast<size_t>(written) < size;
}

// "  Flash   4 MB", the label padded to 8 so the values line up
inline bool formatRow(PGM_P label, const char* value, char* buffer, size_t size) {
  // on avr %s reads ram only, so the label comes out of flash first
  char labelText[16];
  strncpy_P(labelText, label, sizeof(labelText) - 1);
  labelText[sizeof(labelText) - 1] = '\0';

  int written = snprintf_P(buffer, size, PSTR("  %-8s%s"), labelText, value);

  return fitted(written, size);
}

// h:mm:ss, hours keep counting past 24
inline bool formatUptime(uint32_t milliseconds, char* buffer, size_t size) {
  uint32_t seconds = milliseconds / 1000;
  int written = snprintf_P(buffer, size, PSTR("%lu:%02lu:%02lu"), static_cast<unsigned long>(seconds / 3600),
                           static_cast<unsigned long>(seconds / 60 % 60), static_cast<unsigned long>(seconds % 60));

  return fitted(written, size);
}

inline bool formatMac(const uint8_t mac[6], char* buffer, size_t size) {
  int written = snprintf_P(buffer, size, PSTR("%02X:%02X:%02X:%02X:%02X:%02X"), mac[0], mac[1], mac[2], mac[3],
                           mac[4], mac[5]);

  return fitted(written, size);
}

// whole megabytes; kilobytes below one megabyte, with a tenth when not whole (the
// 2.5 KB ram of an atmega32u4); "none" for none
inline bool formatSize(uint32_t bytes, char* buffer, size_t size) {
  unsigned long kilobytes = bytes / 1024;
  int written = 0;
  if (bytes == 0) {
    written = snprintf_P(buffer, size, PSTR("none"));
  } else if (bytes >= 1024UL * 1024UL) {
    written = snprintf_P(buffer, size, PSTR("%lu MB"), static_cast<unsigned long>(bytes / (1024UL * 1024UL)));
  } else if (bytes % 1024 == 0) {
    written = snprintf_P(buffer, size, PSTR("%lu KB"), kilobytes);
  } else {
    unsigned long tenths = bytes % 1024 * 10 / 1024;
    written = snprintf_P(buffer, size, PSTR("%lu.%lu KB"), kilobytes, tenths);
  }

  return fitted(written, size);
}

inline bool formatCores(int cores, uint32_t megahertz, char* buffer, size_t size) {
  int written = snprintf_P(buffer, size, PSTR("%d x %lu MHz"), cores, static_cast<unsigned long>(megahertz));

  return fitted(written, size);
}

// whole megahertz, "16 MHz"
inline bool formatClock(uint32_t hertz, char* buffer, size_t size) {
  int written = snprintf_P(buffer, size, PSTR("%lu MHz"), static_cast<unsigned long>(hertz / 1000000UL));

  return fitted(written, size);
}

// "  #12   0:00:36   LED on"
inline bool formatHeartbeat(uint32_t count, uint32_t uptimeMs, bool isLedOn, char* buffer, size_t size) {
  char uptime[16];
  if (!formatUptime(uptimeMs, uptime, sizeof(uptime))) {
    return false;
  }

  char number[16];
  snprintf_P(number, sizeof(number), PSTR("#%lu"), static_cast<unsigned long>(count));
  int written =
      snprintf_P(buffer, size, isLedOn ? PSTR("  %-6s%-10sLED on") : PSTR("  %-6s%-10sLED off"), number, uptime);

  return fitted(written, size);
}

// collects serial input into lines; a line "info" asks for the greeting again
struct CommandReader {
  char line[16];
  size_t length;
  bool isOverflowing;
};

inline void resetCommand(CommandReader* reader) {
  reader->length = 0;
  reader->isOverflowing = false;
}

// returns true when a full line "info" came in, ignoring case, spaces and \r
inline bool feedCommand(CommandReader* reader, char received) {
  if (received != '\n') {
    bool isSkipped = received == '\r' || received == ' ';
    if (isSkipped || reader->isOverflowing) {
      return false;
    }
    if (reader->length + 1 >= sizeof(reader->line)) {
      reader->isOverflowing = true;
      return false;
    }

    char lower = received >= 'A' && received <= 'Z' ? received - 'A' + 'a' : received;
    reader->line[reader->length++] = lower;
    return false;
  }

  reader->line[reader->length] = '\0';
  bool isInfo = !reader->isOverflowing && strcmp_P(reader->line, PSTR("info")) == 0;
  resetCommand(reader);

  return isInfo;
}
