import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { usbPortsFrom, usbPortsIn } from "../src/adapters/arduinoCli.ts";
import { flashErrorFrom, parseChipInfo, progressIn } from "../src/adapters/esptool.ts";
import { chipFamilyFrom } from "../src/core/chips.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

describe("arduino-cli board list", () => {
  test("keeps usb serial ports and drops bluetooth and the debug console", () => {
    const ports = usbPortsFrom(fixture("board-list.json"));

    assert.deepEqual(ports, [{ address: "/dev/cu.usbserial-110", connection: "usb-serial-chip" }]);
  });

  test("drops a usb port with a vendor it does not know", () => {
    const json = JSON.stringify({
      detected_ports: [
        {
          port: {
            address: "/dev/cu.usbmodem1",
            protocol: "serial",
            properties: { vid: "0x05ac", pid: "0x1" },
          },
        },
      ],
    });

    assert.deepEqual(usbPortsFrom(json), []);
  });
});

describe("usb serial devices", () => {
  test("keeps usb serial ports from /dev and tells a serial chip from native usb", () => {
    const names = [
      "cu.usbserial-110",
      "tty.usbserial-110",
      "cu.usbmodem1101",
      "cu.Bluetooth-Incoming-Port",
      "cu.debug-console",
      "ttyUSB0",
    ];

    assert.deepEqual(usbPortsIn(names), [
      { address: "/dev/cu.usbserial-110", connection: "usb-serial-chip" },
      { address: "/dev/cu.usbmodem1101", connection: "native-usb" },
      { address: "/dev/ttyUSB0", connection: "usb-serial-chip" },
    ]);
  });
});

describe("esptool output", () => {
  test("reads chip, mac and flash size", () => {
    assert.deepEqual(parseChipInfo(fixture("esptool-flash-id.txt")), {
      name: "ESP32-D0WD-V3",
      family: "ESP32",
      mac: "aa:bb:cc:dd:ee:ff",
      flashBytes: 4 * 1024 * 1024,
    });
  });

  test("returns null without a chip type", () => {
    assert.equal(parseChipInfo("Connecting......\n"), null);
  });

  test("takes the last percentage of a progress chunk", () => {
    const chunk =
      "Writing at 0x00008026 [  ]   2.7% 16384/613363 bytes... \rWriting at 0x0001c1f0 [>  ]   5.3% 32768";

    assert.equal(progressIn(chunk), 0.053);
    assert.equal(progressIn("Compressed 980560 bytes"), null);
  });

  test("tells a busy port from a board that does not answer", () => {
    const busy =
      "A fatal error occurred: Could not open /dev/cu.usbserial-110, the port is busy or doesn't exist.";
    const silent = "A fatal error occurred: Failed to connect to ESP32: No serial data received.";
    const other = "A fatal error occurred: Unable to verify flash chip connection";

    assert.equal(flashErrorFrom(busy).kind, "port-busy");
    assert.equal(flashErrorFrom(silent).kind, "no-connection");
    const otherError = flashErrorFrom(other);
    assert.equal(otherError.kind, "other");
    assert.equal(otherError.message, "Unable to verify flash chip connection");
  });
});

describe("chip family", () => {
  const families: [string, ReturnType<typeof chipFamilyFrom>][] = [
    ["ESP32-D0WD-V3", "ESP32"],
    ["ESP32-PICO-D4", "ESP32"],
    ["ESP32-S3", "ESP32-S3"],
    ["ESP32-S3 (QFN56)", "ESP32-S3"],
    ["ESP32-C3", "ESP32-C3"],
    ["ESP32-C6", "ESP32-C6"],
    ["ESP32-S2", null],
    ["ESP8266EX", null],
  ];

  for (const [name, family] of families) {
    test(`${name} is ${family}`, () => {
      assert.equal(chipFamilyFrom(name), family);
    });
  }
});
