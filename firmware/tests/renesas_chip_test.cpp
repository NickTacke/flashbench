#include "../hello-world/src/renesas_chip.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void expectPartNumber(const char* stored, const char* expected) {
  uint8_t bytes[kPartNumberBytes];
  memcpy(bytes, stored, kPartNumberBytes);
  char buffer[40];

  assert(formatPartNumber(bytes, buffer, sizeof(buffer)));
  if (strcmp(buffer, expected) != 0) {
    fprintf(stderr, "expected [%s], got [%s]\n", expected, buffer);
    assert(false);
  }
}

// as read from an uno r4 minima
static void testDropsThePadding() {
  expectPartNumber("R7FA4M1AB3CFM   ", "R7FA4M1AB3CFM");
}

static void testKeepsAPartNumberThatFillsTheArea() {
  expectPartNumber("R7FA6M5BH3CFC123", "R7FA6M5BH3CFC123");
}

static void testPrintsErasedBytesInHex() {
  expectPartNumber("\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF\xFF",
                   "FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF");
}

static void testPrintsTextAfterThePaddingInHex() {
  expectPartNumber("R7FA4M1 B3CFM   ", "52374641344D3120423343464D202020");
}

static void testRefusesShortBuffer() {
  uint8_t bytes[kPartNumberBytes];
  memcpy(bytes, "R7FA4M1AB3CFM   ", kPartNumberBytes);
  char buffer[8];

  assert(!formatPartNumber(bytes, buffer, sizeof(buffer)));
  memset(bytes, 0xFF, sizeof(bytes));
  assert(!formatPartNumber(bytes, buffer, sizeof(buffer)));
}

int main() {
  testDropsThePadding();
  testKeepsAPartNumberThatFillsTheArea();
  testPrintsErasedBytesInHex();
  testPrintsTextAfterThePaddingInHex();
  testRefusesShortBuffer();
  printf("renesas_chip_test ok\n");
  return 0;
}
