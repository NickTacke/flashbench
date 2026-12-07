import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { candidateKinds } from "../src/core/boardKinds.ts";
import { usbDeviceFor } from "../src/core/usbDevices.ts";

const ids = (kinds: { id: string }[]) => kinds.map((kind) => kind.id);

describe("usb devices", () => {
  test("a usb serial chip can hold an esp32 or any avr board", () => {
    for (const vendorId of [0x1a86, 0x10c4, 0x0403]) {
      assert.deepEqual(usbDeviceFor(vendorId, 0x7523), {
        connection: "usb-serial-chip",
        boardKinds: ["esp32", "uno", "nano-old", "mega"],
      });
    }
  });

  test("espressif usb is an esp32 on its own usb", () => {
    assert.deepEqual(usbDeviceFor(0x303a, 0x1001), {
      connection: "native-usb",
      boardKinds: ["esp32"],
    });
  });

  test("an arduino's usb id names the board", () => {
    assert.deepEqual(usbDeviceFor(0x2341, 0x0043)?.boardKinds, ["uno"]);
    assert.deepEqual(usbDeviceFor(0x2a03, 0x0043)?.boardKinds, ["uno"]);
    assert.deepEqual(usbDeviceFor(0x2341, 0x0042)?.boardKinds, ["mega"]);
    assert.equal(usbDeviceFor(0x2341, 0x0043)?.connection, "usb-serial-chip");
  });

  test("leaves other usb devices alone", () => {
    assert.equal(usbDeviceFor(0x05ac, 0x8104), null);
    // a leonardo needs a reset step flashbench doesn't do yet
    assert.equal(usbDeviceFor(0x2341, 0x8036), null);
  });
});

describe("candidate kinds", () => {
  const serialChip = ["esp32", "uno", "nano-old", "mega"] as const;

  test("tries the kinds in the table's order at the start of a batch", () => {
    assert.deepEqual(ids(candidateKinds(serialChip, null)), ["esp32", "uno", "nano-old", "mega"]);
  });

  test("tries the kind that passed last first", () => {
    assert.deepEqual(ids(candidateKinds(serialChip, "mega")), ["mega", "esp32", "uno", "nano-old"]);
  });

  test("skips a last passed kind the port can't hold", () => {
    assert.deepEqual(ids(candidateKinds(["esp32"], "uno")), ["esp32"]);
  });

  test("names the avrdude settings of each avr kind", () => {
    const [uno, nanoOld, mega] = candidateKinds(["uno", "nano-old", "mega"], null);

    assert.deepEqual(uno, {
      id: "uno",
      toolchain: "avrdude",
      chip: "ATmega328P",
      programmer: "arduino",
      part: "m328p",
      baudRate: 115200,
    });
    assert.equal(nanoOld?.toolchain === "avrdude" && nanoOld.baudRate, 57600);
    assert.equal(mega?.toolchain === "avrdude" && mega.programmer, "wiring");
  });
});
