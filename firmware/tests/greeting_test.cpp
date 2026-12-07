#include "../hello-world/src/greeting.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static void expectEqual(const char* actual, const char* expected) {
  if (strcmp(actual, expected) != 0) {
    fprintf(stderr, "expected [%s], got [%s]\n", expected, actual);
    assert(false);
  }
}

static void testPadsLabels() {
  char buffer[64];

  assert(formatRow("Flash", "4 MB", buffer, sizeof(buffer)));
  expectEqual(buffer, "  Flash   4 MB");
  assert(formatRow("Uptime", "0:00:01", buffer, sizeof(buffer)));
  expectEqual(buffer, "  Uptime  0:00:01");
}

static void testFormatsUptime() {
  char buffer[16];

  assert(formatUptime(0, buffer, sizeof(buffer)));
  expectEqual(buffer, "0:00:00");
  assert(formatUptime(83999, buffer, sizeof(buffer)));
  expectEqual(buffer, "0:01:23");
  assert(formatUptime(90000000UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "25:00:00");
}

static void testFormatsMac() {
  char buffer[24];
  const uint8_t mac[6] = {0x40, 0x22, 0xd8, 0x73, 0x51, 0x88};

  assert(formatMac(mac, buffer, sizeof(buffer)));
  expectEqual(buffer, "40:22:D8:73:51:88");
}

static void testFormatsSizes() {
  char buffer[16];

  assert(formatSize(0, buffer, sizeof(buffer)));
  expectEqual(buffer, "none");
  assert(formatSize(512UL * 1024UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "512 KB");
  assert(formatSize(4UL * 1024UL * 1024UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "4 MB");
  assert(formatSize(4608UL * 1024UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "4 MB");
}

static void testFormatsAvrSizes() {
  char buffer[16];

  assert(formatSize(2048, buffer, sizeof(buffer)));
  expectEqual(buffer, "2 KB");
  assert(formatSize(2560, buffer, sizeof(buffer)));
  expectEqual(buffer, "2.5 KB");
  assert(formatSize(256UL * 1024UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "256 KB");
}

static void testFormatsCores() {
  char buffer[24];

  assert(formatCores(2, 240, buffer, sizeof(buffer)));
  expectEqual(buffer, "2 x 240 MHz");
}

static void testFormatsClock() {
  char buffer[16];

  assert(formatClock(16000000UL, buffer, sizeof(buffer)));
  expectEqual(buffer, "16 MHz");
}

static void testFormatsHeartbeat() {
  char buffer[64];

  assert(formatHeartbeat(12, 36000, true, buffer, sizeof(buffer)));
  expectEqual(buffer, "  #12   0:00:36   LED on");
  assert(formatHeartbeat(12, 38000, false, buffer, sizeof(buffer)));
  expectEqual(buffer, "  #12   0:00:38   LED off");
}

static void testRefusesShortBuffer() {
  char buffer[8];

  assert(!formatRow("Flash", "4 MB", buffer, sizeof(buffer)));
}

static bool feedText(CommandReader* reader, const char* text) {
  bool isInfo = false;
  for (const char* character = text; *character != '\0'; ++character) {
    isInfo = feedCommand(reader, *character) || isInfo;
  }
  return isInfo;
}

static void testAnswersInfo() {
  CommandReader reader = {};

  assert(feedText(&reader, "info\n"));
  assert(feedText(&reader, " INFO\r\n"));
  assert(!feedText(&reader, "infos\n"));
  assert(!feedText(&reader, "info"));
  assert(feedText(&reader, "\n"));
}

static void testIgnoresLongLines() {
  CommandReader reader = {};

  assert(!feedText(&reader, "info-but-much-longer-than-the-buffer\n"));
  assert(feedText(&reader, "info\n"));
}

int main() {
  testPadsLabels();
  testFormatsUptime();
  testFormatsMac();
  testFormatsSizes();
  testFormatsAvrSizes();
  testFormatsCores();
  testFormatsClock();
  testFormatsHeartbeat();
  testRefusesShortBuffer();
  testAnswersInfo();
  testIgnoresLongLines();
  printf("greeting_test ok\n");
  return 0;
}
