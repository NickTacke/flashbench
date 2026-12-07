import { spawn } from "node:child_process";
import type { DfuKind } from "../core/boardKinds.ts";
import type { DfuFlasher } from "../core/ports.ts";
import { type ChipInfo, FlashError, type UsbPort } from "../core/types.ts";
import { usbIdKey } from "../core/usbDevices.ts";

// the command that starts dfu-util, ready for its arguments
export type DfuUtil = readonly string[];

// a dfu interface as dfu-util -l lists it: a sketch that can restart into its
// bootloader ("Runtime"), or the bootloader itself ("DFU")
export type DfuInterface = {
  mode: "runtime" | "bootloader";
  vendorId: number;
  productId: number;
  serialNumber: string;
};

type DfuUtilRun = { output: string; exitCode: number | null };

// Found DFU: [2341:0369] ver=0100, devnum=2, cfg=1, intf=0, path="1-1", alt=0, name="…", serial="3912…"
const LISTED_INTERFACE =
  /^Found (Runtime|DFU): \[([0-9a-f]{4}):([0-9a-f]{4})\].*, serial="([^"]*)"/gm;
// one bar per chunk, each after a carriage return: "Download	[=====      ]  20%   7936 bytes"
const DOWNLOAD_BAR = /Download\s+\[[= ]*\]\s+(\d+)%/g;
const NO_DEVICE = /No DFU capable USB device available|Lost device after RESET/;

export function dfuInterfacesIn(output: string): DfuInterface[] {
  return [...output.matchAll(LISTED_INTERFACE)].map((match) => ({
    mode: match[1] === "Runtime" ? "runtime" : "bootloader",
    vendorId: Number.parseInt(match[2] ?? "", 16),
    productId: Number.parseInt(match[3] ?? "", 16),
    serialNumber: match[4] ?? "",
  }));
}

export function dfuProgressIn(output: string): number | null {
  const bar = [...output.matchAll(DOWNLOAD_BAR)].at(-1);

  return bar === undefined ? null : Number(bar[1]) / 100;
}

// libusb names why a device can't be opened, which says more than dfu-util's own words
export function dfuErrorFrom(output: string): FlashError {
  const lines = output.trim().split(/\r?\n/);
  const message = (lines.at(-1) ?? "").replace(/^dfu-util(\.exe)?: /, "");

  if (/LIBUSB_ERROR_NOT_SUPPORTED/.test(output)) {
    return new FlashError("no-connection", "no WinUSB driver for the board's DFU interface");
  }

  if (/LIBUSB_ERROR_ACCESS/.test(output)) {
    return new FlashError("no-connection", "no permission to open the board's USB device");
  }

  if (/LIBUSB_ERROR_BUSY/.test(output)) {
    return new FlashError("port-busy", "another program holds the board's USB device");
  }

  if (NO_DEVICE.test(output)) {
    return new FlashError("no-connection", message);
  }

  return new FlashError("other", message);
}

export function createDfuUtil(dfuUtil: DfuUtil): DfuFlasher {
  return {
    async readChip(port, kind) {
      const run = await runDfuUtil(dfuUtil, ["-l"]);
      const isListed = dfuInterfacesIn(run.output).some(
        (listed) => listed.mode === "runtime" && isOnPort(listed, port),
      );
      if (isListed) {
        return chipOf(kind);
      }

      throw notListedError(run.output, `no DFU interface answered on ${port.address}`);
    },

    async detach(port) {
      const run = await runDfuUtil(dfuUtil, ["-e", ...serialArgs(port)]);
      if (run.exitCode !== 0) {
        throw dfuErrorFrom(run.output);
      }
    },

    async isInBootloader(port, kind) {
      const run = await runDfuUtil(dfuUtil, ["-l"]);

      return dfuInterfacesIn(run.output).some(
        (listed) =>
          listed.mode === "bootloader" && isBootloaderOf(listed, kind) && isOnPort(listed, port),
      );
    },

    async writeImage(port, kind, imagePath, onProgress) {
      // -Q leaves the bootloader without a usb reset, as the arduino ide does
      const args = [
        ...["-d", usbIdKey(kind.bootloader.vendorId, kind.bootloader.productId)],
        ...serialArgs(port),
        ...["-a", String(kind.alt), "-D", imagePath, "-Q"],
      ];
      const onOutput = (output: string) => {
        const progress = dfuProgressIn(output);
        if (progress !== null) {
          onProgress(progress);
        }
      };

      onProgress(0);
      const run = await runDfuUtil(dfuUtil, args, onOutput);
      if (run.exitCode !== 0) {
        throw dfuErrorFrom(run.output);
      }
    },
  };
}

function chipOf(kind: DfuKind): ChipInfo {
  return { name: kind.chip, family: kind.chip, mac: "", flashBytes: null };
}

// a port without a serial number takes the only board there is
function isOnPort(listed: DfuInterface, port: UsbPort): boolean {
  return port.serialNumber === null || listed.serialNumber === port.serialNumber;
}

function isBootloaderOf(listed: DfuInterface, kind: DfuKind): boolean {
  return (
    listed.vendorId === kind.bootloader.vendorId && listed.productId === kind.bootloader.productId
  );
}

function serialArgs(port: UsbPort): string[] {
  return port.serialNumber === null ? [] : ["-S", port.serialNumber];
}

// dfu-util lists a device it can't open with a warning instead of a line
function notListedError(output: string, fallback: string): FlashError {
  const error = dfuErrorFrom(output);

  return error.kind === "other" ? new FlashError("no-connection", fallback) : error;
}

function runDfuUtil(
  dfuUtil: DfuUtil,
  args: string[],
  onOutput?: (output: string) => void,
): Promise<DfuUtilRun> {
  const [program = "", ...leadingArgs] = dfuUtil;
  const child = spawn(program, [...leadingArgs, ...args], { stdio: ["ignore", "pipe", "pipe"] });
  let output = "";

  const collect = (chunk: Buffer) => {
    output += chunk.toString();
    onOutput?.(output);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);

  return new Promise((resolve, reject) => {
    child.on("error", (error) =>
      reject(new FlashError("other", `start dfu-util: ${error.message}`)),
    );
    child.on("close", (exitCode) => resolve({ output, exitCode }));
  });
}

// a first run before the first board shows a broken install at once; returns
// the version, such as 0.11-arduino6
export async function prepareDfuUtil(dfuUtil: DfuUtil): Promise<string> {
  const run = await runDfuUtil(dfuUtil, ["-V"]);
  const version = /^dfu-util (\S+)/m.exec(run.output)?.[1];
  if (run.exitCode !== 0 || version === undefined) {
    throw new Error(`start dfu-util: ${run.output.trim()}`);
  }

  return version;
}
