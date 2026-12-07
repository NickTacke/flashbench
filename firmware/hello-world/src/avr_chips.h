#pragma once
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "greeting.h"
#include "progmem.h"

// the three signature bytes every avr chip carries, named the way avrdude names them
struct AvrChip {
  uint8_t signature[3];
  char name[12];
};

// the chips the uno, mega and leonardo images run on
static const AvrChip kAvrChips[] PROGMEM = {
    {{0x1E, 0x95, 0x0F}, "ATmega328P"}, {{0x1E, 0x95, 0x16}, "ATmega328PB"}, {{0x1E, 0x95, 0x14}, "ATmega328"},
    {{0x1E, 0x98, 0x01}, "ATmega2560"}, {{0x1E, 0x95, 0x87}, "ATmega32U4"},
};

// the chip's name, or its signature in hex ("1E9999") for a chip not in the list
inline bool formatAvrChip(const uint8_t signature[3], char* buffer, size_t size) {
  for (size_t index = 0; index < sizeof(kAvrChips) / sizeof(kAvrChips[0]); index++) {
    AvrChip chip;
    memcpy_P(&chip, &kAvrChips[index], sizeof(chip));
    if (memcmp(chip.signature, signature, sizeof(chip.signature)) == 0) {
      return fitted(snprintf_P(buffer, size, PSTR("%s"), chip.name), size);
    }
  }

  int written = snprintf_P(buffer, size, PSTR("%02X%02X%02X"), signature[0], signature[1], signature[2]);

  return fitted(written, size);
}
