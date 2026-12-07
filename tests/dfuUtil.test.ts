import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDfuUtil,
  dfuErrorFrom,
  dfuInterfacesIn,
  dfuProgressIn,
  prepareDfuUtil,
} from "../src/adapters/dfuUtil.ts";
import type { DfuKind } from "../src/core/boardKinds.ts";
import { FlashError, type UsbPort } from "../src/core/types.ts";

// captured from an Uno R4 Minima with dfu-util built from the sources of
// 0.11-arduino6 (upstream f9a537c and Arduino's two patches), which prints its
// version as 0.11-local; dfu-util-list-no-driver.txt follows the warning in
// dfu-util's source, as Windows has no driver to capture it with here
const fixturePath = (name: string) => join(import.meta.dirname, "fixtures", name);
const fixture = (name: string) => readFileSync(fixturePath(name), "utf8");

const SERIAL = "3912071A5832343085C633334B57303E";
const port: UsbPort = {
  address: "/dev/cu.usbmodem1101",
  location: "1-1",
  serialNumber: SERIAL,
  device: { connection: "native-usb", boardKinds: ["esp32"] },
};
const unoR4: DfuKind = {
  id: "uno-r4",
  toolchain: "dfu-util",
  chip: "RA4M1",
  bootloader: { vendorId: 0x2341, productId: 0x0369 },
  alt: 0,
};

describe("dfu-util output", () => {
  test("lists a sketch that can restart into its bootloader", () => {
    assert.deepEqual(dfuInterfacesIn(fixture("dfu-util-list-runtime.txt")), [
      { mode: "runtime", vendorId: 0x2341, productId: 0x0069, serialNumber: SERIAL },
    ]);
  });

  test("lists each alt setting of a bootloader", () => {
    const listed = dfuInterfacesIn(fixture("dfu-util-list-bootloader.txt"));

    assert.equal(listed.length, 2);
    for (const bootloader of listed) {
      assert.deepEqual(bootloader, {
        mode: "bootloader",
        vendorId: 0x2341,
        productId: 0x0369,
        serialNumber: SERIAL,
      });
    }
  });

  test("reads how far the download got", () => {
    const download = fixture("dfu-util-download.txt");
    const firstBarEnd = download.indexOf("bytes") + "bytes".length;
    const halfway = download.slice(0, download.indexOf("52%") + "52%".length);

    assert.equal(dfuProgressIn(download.slice(0, download.indexOf("Download"))), null);
    assert.equal(dfuProgressIn(download.slice(0, firstBarEnd)), 0);
    assert.equal(dfuProgressIn(halfway), 0.52);
    assert.equal(dfuProgressIn(download), 1);
  });

  test("tells a missing board from a missing driver, a missing permission and a busy device", () => {
    const missing = dfuErrorFrom(fixture("dfu-util-no-device.txt"));
    const noDriver = dfuErrorFrom(fixture("dfu-util-list-no-driver.txt"));
    const noAccess = dfuErrorFrom(
      "dfu-util: Cannot open DFU device 2341:0069 found on devnum 7 (LIBUSB_ERROR_ACCESS)",
    );
    const busy = dfuErrorFrom("dfu-util: Cannot claim interface 0: LIBUSB_ERROR_BUSY");
    const other = dfuErrorFrom("dfu-util: Error during download get_status");

    assert.equal(missing.kind, "no-connection");
    assert.equal(missing.message, "No DFU capable USB device available");
    assert.equal(noDriver.kind, "no-connection");
    assert.match(noDriver.message, /WinUSB/);
    assert.equal(noAccess.kind, "no-connection");
    assert.match(noAccess.message, /permission/);
    assert.equal(busy.kind, "port-busy");
    assert.equal(other.kind, "other");
    assert.equal(other.message, "Error during download get_status");
  });
});

// stands in for dfu-util: answers each call with the fixture and exit code given
// for its option, printed in slices, and keeps the arguments of every call
const FAKE_DFU_UTIL = `
const fs = require("node:fs");
const [configPath, ...args] = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
fs.appendFileSync(config.callsPath, JSON.stringify(args) + "\\n");
const answer = config.answers[args.find((arg) => arg in config.answers) ?? ""];
const text = answer === undefined ? "" : fs.readFileSync(answer.output, "utf8");
for (let index = 0; index < 10; index++) {
  process.stdout.write(text.slice((index * text.length) / 10, ((index + 1) * text.length) / 10));
  await Bun.sleep(2);
}
process.exit(answer?.exitCode ?? 1);
`;

type Answers = Record<string, { output: string; exitCode: number }>;

function fakeDfuUtil(answers: Answers) {
  const directory = mkdtempSync(join(tmpdir(), "flashbench-"));
  const script = join(directory, "dfu-util.ts");
  const configPath = join(directory, "config.json");
  const callsPath = join(directory, "calls.jsonl");
  const withPaths = Object.fromEntries(
    Object.entries(answers).map(([option, answer]) => [
      option,
      { ...answer, output: fixturePath(answer.output) },
    ]),
  );
  writeFileSync(script, FAKE_DFU_UTIL);
  writeFileSync(callsPath, "");
  writeFileSync(configPath, JSON.stringify({ callsPath, answers: withPaths }));

  const command = [process.execPath, script, configPath];
  const calls = () =>
    readFileSync(callsPath, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as string[]);

  return { flasher: createDfuUtil(command), command, calls };
}

const answer = (output: string, exitCode = 0) => ({ output, exitCode });

describe("dfu-util", () => {
  test("finds the board's sketch by its serial number, without restarting it", async () => {
    const { flasher, calls } = fakeDfuUtil({ "-l": answer("dfu-util-list-runtime.txt") });

    const chip = await flasher.readChip(port, unoR4);

    assert.deepEqual(chip, { name: "RA4M1", family: "RA4M1", mac: "", flashBytes: null });
    assert.deepEqual(calls(), [["-l"]]);
  });

  test("gets no answer from a board with another serial number", async () => {
    const { flasher } = fakeDfuUtil({ "-l": answer("dfu-util-list-runtime.txt") });
    const otherBoard = { ...port, serialNumber: "0000" };

    await assert.rejects(
      flasher.readChip(otherBoard, unoR4),
      (error) => error instanceof FlashError && error.kind === "no-connection",
    );
  });

  test("names a missing driver when dfu-util can't open the board", async () => {
    const { flasher } = fakeDfuUtil({ "-l": answer("dfu-util-list-no-driver.txt") });

    await assert.rejects(
      flasher.readChip(port, unoR4),
      (error) =>
        error instanceof FlashError &&
        error.kind === "no-connection" &&
        /WinUSB/.test(error.message),
    );
  });

  test("asks the board's sketch to restart into its bootloader", async () => {
    const { flasher, calls } = fakeDfuUtil({ "-e": answer("dfu-util-detach.txt") });

    await flasher.detach(port);

    assert.deepEqual(calls(), [["-e", "-S", SERIAL]]);
  });

  test("sees the board's bootloader only once it is there", async () => {
    const inSketch = fakeDfuUtil({ "-l": answer("dfu-util-list-runtime.txt") }).flasher;
    const inBootloader = fakeDfuUtil({ "-l": answer("dfu-util-list-bootloader.txt") }).flasher;

    assert.equal(await inSketch.isInBootloader(port, unoR4), false);
    assert.equal(await inBootloader.isInBootloader(port, unoR4), true);
    assert.equal(
      await inBootloader.isInBootloader({ ...port, serialNumber: "0000" }, unoR4),
      false,
    );
  });

  test("writes the image to the bootloader and reports how far it got", async () => {
    const { flasher, calls } = fakeDfuUtil({ "-D": answer("dfu-util-download.txt") });
    const fractions: number[] = [];

    await flasher.writeImage(port, unoR4, "/cache/hello-world-ra4m1.bin", (fraction) =>
      fractions.push(fraction),
    );

    assert.deepEqual(calls(), [
      ["-d", "2341:0369", "-S", SERIAL, "-a", "0", "-D", "/cache/hello-world-ra4m1.bin", "-Q"],
    ]);
    assert.equal(fractions[0], 0);
    assert.equal(fractions.at(-1), 1);
    assert.ok(fractions.some((fraction) => fraction > 0 && fraction < 1));
  });

  test("fails a write when the bootloader is gone", async () => {
    const { flasher } = fakeDfuUtil({ "-D": answer("dfu-util-no-device.txt", 74) });

    await assert.rejects(
      flasher.writeImage(port, unoR4, "/cache/hello-world-ra4m1.bin", () => {}),
      (error) => error instanceof FlashError && error.kind === "no-connection",
    );
  });

  test("reads its version", async () => {
    const { command } = fakeDfuUtil({ "-V": answer("dfu-util-version.txt") });

    assert.equal(await prepareDfuUtil(command), "0.11-local");
  });
});
