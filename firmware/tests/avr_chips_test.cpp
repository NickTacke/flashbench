#include "../hello-world/src/avr_chips.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void expectChip(uint8_t family, uint8_t device, const char* expected) {
  const uint8_t signature[3] = {0x1E, family, device};
  char buffer[16];

  assert(formatAvrChip(signature, buffer, sizeof(buffer)));
  if (strcmp(buffer, expected) != 0) {
    fprintf(stderr, "expected [%s], got [%s]\n", expected, buffer);
    assert(false);
  }
}

static void testNamesTheImageChips() {
  expectChip(0x95, 0x0F, "ATmega328P");
  expectChip(0x98, 0x01, "ATmega2560");
  expectChip(0x95, 0x87, "ATmega32U4");
}

static void testNamesCloseRelatives() {
  expectChip(0x95, 0x14, "ATmega328");
  expectChip(0x95, 0x16, "ATmega328PB");
}

static void testPrintsUnknownSignatureInHex() {
  expectChip(0x94, 0x0B, "1E940B");
}

static void testRefusesShortBuffer() {
  const uint8_t signature[3] = {0x1E, 0x95, 0x0F};
  char buffer[8];

  assert(!formatAvrChip(signature, buffer, sizeof(buffer)));
}

int main() {
  testNamesTheImageChips();
  testNamesCloseRelatives();
  testPrintsUnknownSignatureInHex();
  testRefusesShortBuffer();
  printf("avr_chips_test ok\n");
  return 0;
}
