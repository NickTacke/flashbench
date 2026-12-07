import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { usbPortsIn } from "../src/adapters/devPorts.ts";
import { flashErrorFrom, parseChipInfo, progressIn } from "../src/adapters/esptool.ts";
import {
  createSerialReader,
  monitorLines,
  printableText,
  usbPortsFromJson,
} from "../src/adapters/pyserial.ts";
import { uvReleaseFor } from "../src/adapters/uv.ts";
import { chipFamilyFrom } from "../src/core/chips.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

describe("pyserial port list", () => {
  test("keeps known usb serial chips and espressif usb, drops other vendors", () => {
    const line = JSON.stringify([
      { address: "COM3", vid: 0x1a86 },
      { address: "COM4", vid: 0x303a },
      { address: "COM5", vid: 0x05ac },
      { address: "COM6", vid: null },
    ]);

    assert.deepEqual(usbPortsFromJson(line), [
      { address: "COM3", connection: "usb-serial-chip" },
      { address: "COM4", connection: "native-usb" },
    ]);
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

describe("serial monitor", () => {
  test("keeps DTR and RTS off on a usb serial chip, so the board is not held in reset", () => {
    const port = { address: "/dev/cu.usbserial-110", connection: "usb-serial-chip" } as const;

    assert.deepEqual(monitorLines(port), { dtr: "0", rts: "0" });
  });

  test("passes on a line without colour codes and control characters", () => {
    const colored = "\u001b[0;31mE (57) boot: load partition table error!\u001b[0m\r";

    assert.equal(printableText(colored), "E (57) boot: load partition table error!");
    assert.equal(printableText("\u0006ets Jul 29 2019\t12:21:46"), "ets Jul 29 2019 12:21:46");
  });

  test("keeps the newest lines a board sent when none of them matches", async () => {
    // stands in for serial_helper.py, with a board that sends 300 error lines and then waits
    const script = `for (let i = 1; i <= 300; i++) console.log("\\u001b[0;31mE (57) boot: error " + i + "\\u001b[0m");
setInterval(() => {}, 1000);`;
    const reader = createSerialReader([process.execPath, "-e", script]);
    const port = { address: "/dev/cu.usbserial-110", connection: "usb-serial-chip" } as const;

    const reply = await reader.waitForLine(port, (line) => line === "ready", "info", 1_000);

    assert.equal(reply.line, null);
    assert.equal(reply.heard.at(-1), "E (57) boot: error 300");
    assert.ok(!reply.heard.includes("E (57) boot: error 1"));
  });
});

describe("uv download", () => {
  test("has a pinned download for every platform flashbench is built for", () => {
    const platforms = [
      ["darwin", "arm64"],
      ["darwin", "x64"],
      ["linux", "x64"],
      ["linux", "arm64"],
      ["win32", "x64"],
    ];

    for (const [platform = "", arch = ""] of platforms) {
      assert.match(uvReleaseFor(platform, arch)?.sha256 ?? "", /^[0-9a-f]{64}$/);
    }
  });
});
