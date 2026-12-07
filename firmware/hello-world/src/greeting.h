#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// the labels are padded to this width so the values line up
static const int kLabelWidth = 8;

static const char* const kRule = "==================================================";
static const char* const kThinRule = "--------------------------------------------------";

inline bool fitted(int written, size_t size) {
  return written >= 0 && static_cast<size_t>(written) < size;
}

// "  Flash   4 MB"
inline bool formatRow(const char* label, const char* value, char* buffer, size_t size) {
  int written = snprintf(buffer, size, "  %-*s%s", kLabelWidth, label, value);

  return fitted(written, size);
}

// h:mm:ss, hours keep counting past 24
inline bool formatUptime(uint32_t milliseconds, char* buffer, size_t size) {
  uint32_t seconds = milliseconds / 1000;
  int written = snprintf(buffer, size, "%lu:%02lu:%02lu", static_cast<unsigned long>(seconds / 3600),
                         static_cast<unsigned long>(seconds / 60 % 60), static_cast<unsigned long>(seconds % 60));

  return fitted(written, size);
}

inline bool formatMac(const uint8_t mac[6], char* buffer, size_t size) {
  int written = snprintf(buffer, size, "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);

  return fitted(written, size);
}

// whole megabytes, kilobytes below one megabyte, "none" for none
inline bool formatSize(uint32_t bytes, char* buffer, size_t size) {
  int written = 0;
  if (bytes == 0) {
    written = snprintf(buffer, size, "none");
  } else if (bytes < 1024UL * 1024UL) {
    written = snprintf(buffer, size, "%lu KB", static_cast<unsigned long>(bytes / 1024));
  } else {
    written = snprintf(buffer, size, "%lu MB", static_cast<unsigned long>(bytes / (1024UL * 1024UL)));
  }

  return fitted(written, size);
}

inline bool formatCores(int cores, uint32_t megahertz, char* buffer, size_t size) {
  int written = snprintf(buffer, size, "%d x %lu MHz", cores, static_cast<unsigned long>(megahertz));

  return fitted(written, size);
}

// "  #12   0:00:36   LED on"
inline bool formatHeartbeat(uint32_t count, uint32_t uptimeMs, bool isLedOn, char* buffer, size_t size) {
  char uptime[16];
  if (!formatUptime(uptimeMs, uptime, sizeof(uptime))) {
    return false;
  }

  char number[16];
  snprintf(number, sizeof(number), "#%lu", static_cast<unsigned long>(count));
  int written = snprintf(buffer, size, "  %-6s%-10sLED %s", number, uptime, isLedOn ? "on" : "off");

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
  bool isInfo = !reader->isOverflowing && strcmp(reader->line, "info") == 0;
  resetCommand(reader);

  return isInfo;
}
