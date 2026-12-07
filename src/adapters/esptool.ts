import { execFile, spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { chipFamilyFrom } from "../core/chips.ts";
import type { Esp32Flasher } from "../core/ports.ts";
import { type ChipInfo, FlashError, type UsbPort } from "../core/types.ts";

const execFileAsync = promisify(execFile);

// 921600 drops bytes on a ch340 under macOS; 115200 is the fallback for bad cables
const FAST_BAUD_RATE = 460800;
const SAFE_BAUD_RATE = 115200;

const BYTES_PER_MEGABYTE = 1024 * 1024;

export function parseChipInfo(output: string): ChipInfo | null {
  const name = /^Chip type:\s+(\S+)/m.exec(output)?.[1];
  if (name === undefined) {
    return null;
  }

  const mac = /^MAC:\s+(\S+)/m.exec(output)?.[1] ?? "";
  const flashMegabytes = Number(/^Detected flash size:\s+(\d+)MB/m.exec(output)?.[1] ?? 0);

  return {
    name,
    family: chipFamilyFrom(name),
    mac,
    flashBytes: flashMegabytes * BYTES_PER_MEGABYTE,
  };
}

export function progressIn(chunk: string): number | null {
  const percentages = [...chunk.matchAll(/(\d+(?:\.\d+)?)%/g)];
  const last = percentages.at(-1)?.[1];

  return last === undefined ? null : Number(last) / 100;
}

export function flashErrorFrom(output: string): FlashError {
  const fatal =
    /A fatal error occurred: (.+)/.exec(output)?.[1] ?? output.trim().split("\n").at(-1) ?? "";

  if (/port is busy|Resource busy/i.test(output)) {
    return new FlashError("port-busy", fatal);
  }

  if (/Failed to connect|No serial data received|Wrong boot mode/i.test(output)) {
    return new FlashError("no-connection", fatal);
  }

  return new FlashError("other", fatal);
}

// how to start esptool: a binary, or uvx with arguments in front
export type EsptoolCommand = {
  file: string;
  leadingArgs: string[];
};

// the version arduino-esp32 3.3.13 ships, run through uvx: the bundled binary unpacks
// itself on every start and takes 3 seconds before it does anything
const ESPTOOL_PACKAGE = "esptool==5.3.1";

export function createEsptool(command: EsptoolCommand): Esp32Flasher {
  return {
    async readChip(port) {
      const args = ["--port", port.address, "--baud", String(FAST_BAUD_RATE), "flash-id"];
      const output = await runToEnd(command, args);
      const chip = parseChipInfo(output);
      if (chip === null) {
        throw new FlashError("other", `no chip type in esptool output for ${port.address}`);
      }

      return chip;
    },

    async writeImage(port, imagePath, onProgress) {
      const attempts = [FAST_BAUD_RATE, SAFE_BAUD_RATE];

      await writeWithRetries(command, port, imagePath, attempts, onProgress);
    },
  };
}

async function writeWithRetries(
  command: EsptoolCommand,
  port: UsbPort,
  imagePath: string,
  baudRates: number[],
  onProgress: (fraction: number) => void,
) {
  let lastError: unknown = null;

  for (const baudRate of baudRates) {
    try {
      onProgress(0);
      await writeOnce(command, port, imagePath, baudRate, onProgress);
      return;
    } catch (error) {
      if (error instanceof FlashError && error.kind === "port-busy") {
        throw error;
      }
      lastError = error;
    }
  }

  throw lastError;
}

async function runToEnd(command: EsptoolCommand, args: string[]): Promise<string> {
  try {
    const { stdout, stderr } = await execFileAsync(command.file, [...command.leadingArgs, ...args]);

    return stdout + stderr;
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string };

    throw flashErrorFrom(`${failed.stdout ?? ""}${failed.stderr ?? ""}`);
  }
}

function writeOnce(
  command: EsptoolCommand,
  port: UsbPort,
  imagePath: string,
  baudRate: number,
  onProgress: (fraction: number) => void,
): Promise<void> {
  const args = [
    ...command.leadingArgs,
    ...["--port", port.address, "--baud", String(baudRate)],
    ...["write-flash", "0x0", imagePath],
  ];
  const esptool = spawn(command.file, args, { stdio: ["ignore", "pipe", "pipe"] });
  let output = "";

  const collect = (chunk: Buffer) => {
    const text = chunk.toString();
    output += text;

    const progress = progressIn(text);
    if (progress !== null) {
      onProgress(progress);
    }
  };
  esptool.stdout.on("data", collect);
  esptool.stderr.on("data", collect);

  return new Promise((resolve, reject) => {
    esptool.on("error", (error) =>
      reject(new FlashError("other", `start esptool: ${error.message}`)),
    );
    esptool.on("close", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(flashErrorFrom(output));
    });
  });
}

// uvx when it is installed, else the esptool that ships with the arduino-cli esp32 core
export function findEsptool(): EsptoolCommand | null {
  const fromEnvironment = process.env.FLASHBENCH_ESPTOOL;
  if (fromEnvironment) {
    return { file: fromEnvironment, leadingArgs: [] };
  }

  if (isOnPath("uvx")) {
    return { file: "uvx", leadingArgs: ["--from", ESPTOOL_PACKAGE, "esptool"] };
  }

  const bundled = findBundledEsptool();

  return bundled === null ? null : { file: bundled, leadingArgs: [] };
}

function isOnPath(name: string): boolean {
  const directories = (process.env.PATH ?? "").split(delimiter);

  return directories.some((directory) => existsSync(join(directory, name)));
}

function findBundledEsptool(): string | null {
  const dataDirectories = [join(homedir(), "Library/Arduino15"), join(homedir(), ".arduino15")];
  const binaryName = process.platform === "win32" ? "esptool.exe" : "esptool";

  for (const dataDirectory of dataDirectories) {
    const toolDirectory = join(dataDirectory, "packages/esp32/tools/esptool_py");
    const newest = newestVersionIn(toolDirectory);
    if (newest !== null) {
      return join(toolDirectory, newest, binaryName);
    }
  }

  return null;
}

function newestVersionIn(directory: string): string | null {
  try {
    const versions = readdirSync(directory).filter((name) => /^\d+\.\d+/.test(name));
    versions.sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

    return versions.at(-1) ?? null;
  } catch {
    return null;
  }
}
