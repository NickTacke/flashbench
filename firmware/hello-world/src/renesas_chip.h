#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#include "greeting.h"
#include "progmem.h"

// a renesas ra chip keeps its part number in its flash information area: 16
// ascii bytes, padded with spaces, such as "R7FA4M1AB3CFM   "
static const size_t kPartNumberBytes = 16;

inline bool isPartNumberCharacter(uint8_t byte) {
  return (byte >= '0' && byte <= '9') || (byte >= 'A' && byte <= 'Z');
}

inline bool formatBytesInHex(const uint8_t* bytes, size_t count, char* buffer, size_t size) {
  for (size_t index = 0; index < count; index++) {
    size_t left = size - index * 2;
    if (!fitted(snprintf_P(buffer + index * 2, left, PSTR("%02X"), bytes[index]), left)) {
      return false;
    }
  }

  return true;
}

// the part number without its padding, or the bytes in hex when they hold no part number
inline bool formatPartNumber(const uint8_t bytes[kPartNumberBytes], char* buffer, size_t size) {
  size_t length = 0;
  while (length < kPartNumberBytes && isPartNumberCharacter(bytes[length])) {
    length++;
  }

  bool isPadded = true;
  for (size_t index = length; index < kPartNumberBytes; index++) {
    isPadded = isPadded && bytes[index] == ' ';
  }

  if (length == 0 || !isPadded) {
    return formatBytesInHex(bytes, kPartNumberBytes, buffer, size);
  }

  const char* text = reinterpret_cast<const char*>(bytes);

  return fitted(snprintf_P(buffer, size, PSTR("%.*s"), static_cast<int>(length), text), size);
}
