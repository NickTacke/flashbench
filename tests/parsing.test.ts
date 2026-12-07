import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { avrdudeReleaseFor } from "../src/adapters/avrdudeDownload.ts";
import { dfuUtilReleaseFor } from "../src/adapters/dfuUtilDownload.ts";
import { flashErrorFrom, parseChipInfo, progressIn } from "../src/adapters/esptool.ts";
import {
  createSerialReader,
  monitorLines,
  printableText,
  usbPortsFromJson,
} from "../src/adapters/pyserial.ts";
import { uvReleaseFor } from "../src/adapters/uv.ts";
import { chipFamilyFrom } from "../src/core/chips.ts";
import type { UsbPort } from "../src/core/types.ts";

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8");

const serialChipPort: UsbPort = {
  address: "/dev/cu.usbserial-110",
  location: "1-1",
  serialNumber: null,
  device: { connection: "usb-serial-chip", boardKinds: ["esp32"] },
};

describe("pyserial port list", () => {
  test("keeps the ports of known usb ids, with the board kinds they can hold", () => {
    const line = JSON.stringify([
      { address: "/dev/cu.usbserial-110", vid: 0x1a86, pid: 0x7523, location: "1-1", serial: "" },
      { address: "/dev/cu.usbmodem1101", vid: 0x303a, pid: 0x1001 },
      { address: "/dev/cu.usbmodem14201", vid: 0x2341, pid: 0x0043 },
      { address: "/dev/cu.usbmodem3", vid: 0x05ac, pid: 0x8104 },
      { address: "COM6", vid: null, pid: null },
    ]);

    assert.deepEqual(usbPortsFromJson(line), [
      {
        address: "/dev/cu.usbserial-110",
        location: "1-1",
        serialNumber: null,
        device: { connection: "usb-serial-chip", boardKinds: ["esp32", "uno", "nano-old", "mega"] },
      },
      {
        address: "/dev/cu.usbmodem1101",
        location: null,
        serialNumber: null,
        device: { connection: "native-usb", boardKinds: ["esp32"] },
      },
      // a usbmodem name, but an uno's usb serial chip: its port stays when the board resets
      {
        address: "/dev/cu.usbmodem14201",
        location: null,
        serialNumber: null,
        device: { connection: "usb-serial-chip", boardKinds: ["uno"] },
      },
    ]);
  });

  test("names the socket a port sits in without its interface, and its serial number", () => {
    const serial = "3912071A5832343085C633334B57303E";
    const line = JSON.stringify([
      { address: "/dev/ttyACM0", vid: 0x303a, pid: 0x1001, location: "1-1.2:1.0", serial },
      { address: "COM7", vid: 0x303a, pid: 0x1001, location: "1-4:x.0", serial: null },
    ]);

    const [linux, windows] = usbPortsFromJson(line);

    assert.equal(linux?.location, "1-1.2");
    assert.equal(linux?.serialNumber, serial);
    assert.equal(windows?.location, "1-4");
    assert.equal(windows?.serialNumber, null);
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
    ["ATmega328P", "ATmega328P"],
    ["ATmega2560", "ATmega2560"],
    ["ATmega328PB", null],
    // hello world on an uno r4 prints the part number, dfu-util finds the family
    ["R7FA4M1AB3CFM", "RA4M1"],
    ["RA4M1", "RA4M1"],
    ["R7FA6M5BH3CFC", null],
    // hello world names a chip it doesn't know by its signature
    ["1E950F", null],
  ];

  for (const [name, family] of families) {
    test(`${name} is ${family}`, () => {
      assert.equal(chipFamilyFrom(name), family);
    });
  }
});

describe("serial monitor", () => {
  test("keeps DTR and RTS off on a usb serial chip, so the board is not held in reset", () => {
    assert.deepEqual(monitorLines(serialChipPort), { dtr: "0", rts: "0" });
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

    const reply = await reader.waitForLine(
      serialChipPort,
      (line) => line === "ready",
      "info",
      1_000,
    );

    assert.equal(reply.line, null);
    assert.equal(reply.heard.at(-1), "E (57) boot: error 300");
    assert.ok(!reply.heard.includes("E (57) boot: error 1"));
  });
});

const BUILT_PLATFORMS = [
  ["darwin", "arm64"],
  ["darwin", "x64"],
  ["linux", "x64"],
  ["linux", "arm64"],
  ["win32", "x64"],
];

describe("pinned downloads", () => {
  test("uv has a pinned download for every platform flashbench is built for", () => {
    for (const [platform = "", arch = ""] of BUILT_PLATFORMS) {
      assert.match(uvReleaseFor(platform, arch)?.sha256 ?? "", /^[0-9a-f]{64}$/);
    }
  });

  test("avrdude has a pinned download for every platform flashbench is built for", () => {
    for (const [platform = "", arch = ""] of BUILT_PLATFORMS) {
      const release = avrdudeReleaseFor(platform, arch);

      assert.match(release?.url ?? "", /^https:\/\/github\.com\//);
      const sha256 = release?.sha256 ?? "";
      assert.match(sha256, /^[0-9a-f]{64}$/, `avrdude for ${platform} ${arch}: ${sha256}`);
    }
  });

  test("dfu-util has a pinned download for every platform flashbench is built for", () => {
    for (const [platform = "", arch = ""] of BUILT_PLATFORMS) {
      const release = dfuUtilReleaseFor(platform, arch);

      assert.match(release?.url ?? "", /^https:\/\/github\.com\/arduino\/dfu-util\//);
      const sha256 = release?.sha256 ?? "";
      assert.match(sha256, /^[0-9a-f]{64}$/, `dfu-util for ${platform} ${arch}: ${sha256}`);
    }
  });
});
