import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  avrdudeErrorFrom,
  avrdudeProgressIn,
  chipFromAvrdude,
  createAvrdude,
} from "../src/adapters/avrdude.ts";
import { BOARD_KINDS } from "../src/core/boardKinds.ts";
import { FlashError, type UsbPort } from "../src/core/types.ts";

// captured from avrdude 8.3 with flashbench's arguments; the board was a
// pseudo terminal playing a bootloader, which can't set DTR, hence the ioctl lines
const fixturePath = (name: string) => join(import.meta.dirname, "fixtures", name);
const fixture = (name: string) => readFileSync(fixturePath(name), "utf8");

const port: UsbPort = {
  address: "/dev/cu.usbserial-110",
  location: "1-1",
  serialNumber: null,
  device: { connection: "usb-serial-chip", boardKinds: ["uno"] },
};
const uno = BOARD_KINDS.uno;
const mega = BOARD_KINDS.mega;

describe("avrdude output", () => {
  test("names the chip a probe found", () => {
    const atmega328p = { name: "ATmega328P", family: "ATmega328P", mac: "", flashBytes: null };

    assert.deepEqual(chipFromAvrdude(fixture("avrdude-probe-uno.txt"), uno), atmega328p);
    assert.equal(chipFromAvrdude(fixture("avrdude-probe-mega.txt"), mega)?.family, "ATmega2560");
  });

  test("names another chip than the kind's, without an image for it", () => {
    const chip = chipFromAvrdude(fixture("avrdude-probe-other-chip.txt"), uno);

    assert.deepEqual(chip, { name: "ATmega328PB", family: null, mac: "", flashBytes: null });
  });

  test("finds no chip when no bootloader answered", () => {
    assert.equal(chipFromAvrdude(fixture("avrdude-no-answer.txt"), uno), null);
  });

  test("reads the write as the first half and the verify as the second", () => {
    const write = fixture("avrdude-write-uno.txt");
    const halfWritten = write.slice(0, write.indexOf("Writing | ") + "Writing | ".length + 25);

    assert.equal(avrdudeProgressIn(write.slice(0, write.indexOf("Writing | "))), null);
    assert.equal(avrdudeProgressIn(halfWritten), 0.25);
    assert.equal(avrdudeProgressIn(write), 1);
  });

  test("tells a busy port from a board that does not answer", () => {
    const busy = avrdudeErrorFrom(fixture("avrdude-port-busy.txt"));
    const silent = avrdudeErrorFrom(fixture("avrdude-no-answer.txt"));
    const unverified = avrdudeErrorFrom(fixture("avrdude-verify-error.txt"));

    assert.equal(busy.kind, "port-busy");
    assert.equal(silent.kind, "no-connection");
    assert.equal(silent.message, "programmer is not responding");
    assert.equal(unverified.kind, "other");
    assert.equal(unverified.message, "flash verification mismatch");
  });
});

// stands in for avrdude: prints a captured output in slices, exits with a code
// and keeps its arguments; "hang" prints the start and never answers
const FAKE_AVRDUDE = `
const [output, exitCode, argsPath, ...args] = process.argv.slice(2);
require("node:fs").writeFileSync(argsPath, JSON.stringify(args));
if (output === "hang") {
  process.stderr.write("Using port            : /dev/cu.usbserial-110\\n");
  setInterval(() => {}, 1000);
} else {
  const text = require("node:fs").readFileSync(output, "utf8");
  for (let index = 0; index < 10; index++) {
    process.stderr.write(text.slice((index * text.length) / 10, ((index + 1) * text.length) / 10));
    await Bun.sleep(5);
  }
  process.exit(Number(exitCode));
}
`;

function fakeAvrdude(output: string, exitCode: number, syncDeadlineMs?: number) {
  const directory = mkdtempSync(join(tmpdir(), "flashbench-"));
  const script = join(directory, "avrdude.ts");
  const argsPath = join(directory, "args.json");
  writeFileSync(script, FAKE_AVRDUDE);

  const command = [process.execPath, script, output, String(exitCode), argsPath];
  const flasher = createAvrdude({ command, config: "/cache/avrdude.conf" }, syncDeadlineMs);
  const receivedArgs = () => JSON.parse(readFileSync(argsPath, "utf8")) as string[];

  return { flasher, receivedArgs };
}

describe("avrdude", () => {
  test("probes with the kind's programmer, part and baud rate, without writing", async () => {
    const { flasher, receivedArgs } = fakeAvrdude(fixturePath("avrdude-probe-uno.txt"), 0);

    const chip = await flasher.readChip(port, uno);

    assert.equal(chip.name, "ATmega328P");
    assert.deepEqual(receivedArgs(), [
      ...["-C", "/cache/avrdude.conf", "-c", "arduino", "-p", "m328p"],
      ...["-P", "/dev/cu.usbserial-110", "-b", "115200", "-v", "-n"],
    ]);
  });

  test("gives up on a board that does not answer by the deadline", async () => {
    const { flasher } = fakeAvrdude("hang", 0, 200);
    const startedAt = Date.now();

    await assert.rejects(
      flasher.readChip(port, BOARD_KINDS["nano-old"]),
      (error) => error instanceof FlashError && error.kind === "no-connection",
    );
    assert.ok(Date.now() - startedAt < 2_000);
  });

  test("passes on a busy port", async () => {
    const { flasher } = fakeAvrdude(fixturePath("avrdude-port-busy.txt"), 1);

    await assert.rejects(
      flasher.readChip(port, uno),
      (error) => error instanceof FlashError && error.kind === "port-busy",
    );
  });

  test("writes the image and reports how far it got", async () => {
    const { flasher, receivedArgs } = fakeAvrdude(fixturePath("avrdude-write-uno.txt"), 0);
    const fractions: number[] = [];

    await flasher.writeImage(port, uno, "/cache/hello-world-atmega328p.hex", (fraction) =>
      fractions.push(fraction),
    );

    assert.deepEqual(receivedArgs().slice(-3), [
      "-D",
      "-U",
      "flash:w:/cache/hello-world-atmega328p.hex:i",
    ]);
    assert.equal(fractions[0], 0);
    assert.equal(fractions.at(-1), 1);
    assert.ok(fractions.some((fraction) => fraction > 0 && fraction < 1));
  });

  test("fails a write that does not verify", async () => {
    const { flasher } = fakeAvrdude(fixturePath("avrdude-verify-error.txt"), 1);

    await assert.rejects(
      flasher.writeImage(port, uno, "/cache/hello-world-atmega328p.hex", () => {}),
      (error) => error instanceof FlashError && error.kind === "other",
    );
  });
});
