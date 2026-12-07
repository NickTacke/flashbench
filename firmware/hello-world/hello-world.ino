#include <Arduino.h>

#include "src/greeting.h"

#if defined(ARDUINO_ARCH_AVR)
#include <avr/boot.h>

#include "src/avr_chips.h"
#else
#include <esp_mac.h>
#endif

static const uint32_t kBaudRate = 115200;
static const uint32_t kLedOnMs = 2000;
static const uint32_t kLedOffMs = 1000;
// the full block again every so many blinks, for whoever opens the monitor later
static const uint32_t kBlinksPerGreeting = 5;
// opening a serial monitor resets most boards; this gives it time to start listening
static const uint32_t kFirstGreetingDelayMs = 1500;

// the s3, c3 and c6 dev boards have an rgb led; avr boards and the classic esp32 a plain one
#if defined(ARDUINO_ARCH_AVR)
static const uint8_t kLedPin = LED_BUILTIN;
#elif defined(RGB_BUILTIN)
#define HAS_RGB_LED 1
static const uint8_t kLedPin = RGB_BUILTIN;
static const uint8_t kRgbBrightness = 32;
#else
static const uint8_t kLedPin = 2;
#endif

static CommandReader usbCommand = {};
#if ARDUINO_USB_CDC_ON_BOOT
static CommandReader uartCommand = {};
#endif
static uint32_t blinkCount = 0;
static uint32_t lastChangeMs = 0;
static bool isLedOn = false;

// with usb cdc on boot, Serial is the usb port and Serial0 is the uart pins;
// each line goes to both so either cable works
static void printLine(const char* text) {
  Serial.println(text);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial0.println(text);
#endif
}

// the same for fixed text, which F() keeps in flash on avr
static void printLine(const __FlashStringHelper* text) {
  Serial.println(text);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial0.println(text);
#endif
}

static void printRow(PGM_P label, const char* value) {
  char line[96];
  if (formatRow(label, value, line, sizeof(line))) {
    printLine(line);
  }
}

static void setLed(bool isOn) {
#if HAS_RGB_LED
  uint8_t level = isOn ? kRgbBrightness : 0;
  rgbLedWrite(kLedPin, level, level, level);
#else
  digitalWrite(kLedPin, isOn ? HIGH : LOW);
#endif
}

#if defined(ARDUINO_ARCH_AVR)
// the chip on the board, which need not be the one the image was built for;
// interrupts stay off because each byte must be read within three cycles of asking
static void readSignature(uint8_t signature[3]) {
  noInterrupts();
  signature[0] = boot_signature_byte_get(0x0000);
  signature[1] = boot_signature_byte_get(0x0002);
  signature[2] = boot_signature_byte_get(0x0004);
  interrupts();
}

static void printChipRows() {
  char value[16];
  uint8_t signature[3];

  readSignature(signature);
  formatAvrChip(signature, value, sizeof(value));
  printRow(PSTR("Chip"), value);

  formatClock(F_CPU, value, sizeof(value));
  printRow(PSTR("Clock"), value);

  formatSize(FLASHEND + 1UL, value, sizeof(value));
  printRow(PSTR("Flash"), value);

  formatSize(RAMEND - RAMSTART + 1UL, value, sizeof(value));
  printRow(PSTR("RAM"), value);
}
#else
static void printChipRows() {
  char value[48];

  printRow(PSTR("Chip"), ESP.getChipModel());

  formatCores(ESP.getChipCores(), ESP.getCpuFreqMHz(), value, sizeof(value));
  printRow(PSTR("Cores"), value);

  formatSize(ESP.getFlashChipSize(), value, sizeof(value));
  printRow(PSTR("Flash"), value);

  formatSize(ESP.getPsramSize(), value, sizeof(value));
  printRow(PSTR("PSRAM"), value);

  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  formatMac(mac, value, sizeof(value));
  printRow(PSTR("MAC"), value);
}
#endif

static void printUptimeRow() {
  char value[16];

  formatUptime(millis(), value, sizeof(value));
  printRow(PSTR("Uptime"), value);
}

static void printRule() {
  printLine(F("=================================================="));
}

static void printGreeting() {
  printLine(F(""));
  printRule();
  printLine(F("  Hello world"));
  printLine(F("  Your board works."));
  printRule();
  printChipRows();
  printUptimeRow();
  printLine(F("--------------------------------------------------"));
  printLine(F("  Upload your own sketch with the Arduino IDE."));
  printRule();
  printLine(F(""));
}

static void printHeartbeat() {
  char line[64];
  if (formatHeartbeat(blinkCount, millis(), isLedOn, line, sizeof(line))) {
    printLine(line);
  }
}

// on the atmega32u4 Serial is the chip's own usb port; nothing waits for it to open
void setup() {
  Serial.begin(kBaudRate);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial0.begin(kBaudRate);
#endif

#if !HAS_RGB_LED
  pinMode(kLedPin, OUTPUT);
#endif

  delay(kFirstGreetingDelayMs);
  printGreeting();
}

// "info" prints the greeting again, so a tester need not wait for the next one
static void answerCommands() {
  bool isAsked = false;
  while (Serial.available() > 0) {
    isAsked = feedCommand(&usbCommand, static_cast<char>(Serial.read())) || isAsked;
  }
#if ARDUINO_USB_CDC_ON_BOOT
  while (Serial0.available() > 0) {
    isAsked = feedCommand(&uartCommand, static_cast<char>(Serial0.read())) || isAsked;
  }
#endif

  if (isAsked) {
    printGreeting();
  }
}

void loop() {
  answerCommands();

  uint32_t now = millis();
  uint32_t waitMs = isLedOn ? kLedOnMs : kLedOffMs;
  if (now - lastChangeMs < waitMs) {
    delay(10);
    return;
  }

  lastChangeMs = now;
  isLedOn = !isLedOn;
  setLed(isLedOn);

  if (isLedOn) {
    blinkCount++;
  }

  if (isLedOn && blinkCount % kBlinksPerGreeting == 0) {
    printGreeting();
    return;
  }

  printHeartbeat();
}
