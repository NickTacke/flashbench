#include <Arduino.h>
#include <esp_mac.h>

#include "src/greeting.h"

static const uint32_t kBaudRate = 115200;
static const uint32_t kLedOnMs = 2000;
static const uint32_t kLedOffMs = 1000;
// the full block again every so many blinks, for whoever opens the monitor later
static const uint32_t kBlinksPerGreeting = 5;
// opening a serial monitor resets most boards; this gives it time to start listening
static const uint32_t kFirstGreetingDelayMs = 1500;
static const uint8_t kRgbBrightness = 32;

// the s3, c3 and c6 dev boards have an rgb led, the classic esp32 a plain one
#ifdef RGB_BUILTIN
static const uint8_t kLedPin = RGB_BUILTIN;
static const bool kIsRgbLed = true;
#else
static const uint8_t kLedPin = 2;
static const bool kIsRgbLed = false;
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

static void printRow(const char* label, const char* value) {
  char line[96];
  if (formatRow(label, value, line, sizeof(line))) {
    printLine(line);
  }
}

static void setLed(bool isOn) {
  if (kIsRgbLed) {
    uint8_t level = isOn ? kRgbBrightness : 0;
    rgbLedWrite(kLedPin, level, level, level);
    return;
  }

  digitalWrite(kLedPin, isOn ? HIGH : LOW);
}

static void printBoardRows() {
  char value[48];

  printRow("Chip", ESP.getChipModel());

  formatCores(ESP.getChipCores(), ESP.getCpuFreqMHz(), value, sizeof(value));
  printRow("Cores", value);

  formatSize(ESP.getFlashChipSize(), value, sizeof(value));
  printRow("Flash", value);

  formatSize(ESP.getPsramSize(), value, sizeof(value));
  printRow("PSRAM", value);

  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_WIFI_STA);
  formatMac(mac, value, sizeof(value));
  printRow("MAC", value);

  formatUptime(millis(), value, sizeof(value));
  printRow("Uptime", value);
}

static void printGreeting() {
  printLine("");
  printLine(kRule);
  printLine("  Hello world");
  printLine("  Your board works.");
  printLine(kRule);
  printBoardRows();
  printLine(kThinRule);
  printLine("  Upload your own sketch with the Arduino IDE.");
  printLine(kRule);
  printLine("");
}

static void printHeartbeat() {
  char line[64];
  if (formatHeartbeat(blinkCount, millis(), isLedOn, line, sizeof(line))) {
    printLine(line);
  }
}

void setup() {
  Serial.begin(kBaudRate);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial0.begin(kBaudRate);
#endif

  if (!kIsRgbLed) {
    pinMode(kLedPin, OUTPUT);
  }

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
