import { spawn } from "node:child_process";
import type { AvrKind } from "../core/boardKinds.ts";
import type { AvrFlasher } from "../core/ports.ts";
import { type ChipInfo, FlashError, type UsbPort } from "../core/types.ts";

// a bootloader answers about 1.2 s after avrdude opens the port; on a board of
// another kind avrdude gives up only after 6.4 s, and on macOS never while the
// board keeps sending, because it waits for a quiet line first
export const SYNC_DEADLINE_MS = 2_500;

// printed with -v once the bootloader has answered, and on a chip of another part
const SIGNATURE_LINES = /^Device signature = ([0-9A-F ]+?)(?: \(([^)]*)\))?\r?$/gm;
const HAS_SIGNATURE = /^Device signature = /m;
// with stderr not a terminal, a bar is its name, then a # for every 2 %
const PROGRESS_BARS = /(Writing|Reading) \| (#*)/g;
const BAR_STEPS = 50;
const NO_ANSWER =
  /not in sync|not responding|timeout|cannot communicate|cannot open port|out of sync/i;

// the command that starts avrdude, ready for its arguments, and the avrdude.conf
// it reads; with a null config avrdude finds its own
export type Avrdude = { command: readonly string[]; config: string | null };

type AvrdudeRun = { output: string; exitCode: number | null; isCutOff: boolean };

type RunOptions = {
  // stops avrdude when no bootloader has answered by then
  syncDeadlineMs?: number;
  onOutput?: (output: string) => void;
};

// the chip a probe found, or null when no bootloader answered
export function chipFromAvrdude(output: string, kind: AvrKind): ChipInfo | null {
  const signature = [...output.matchAll(SIGNATURE_LINES)].at(-1);
  if (signature === undefined) {
    return null;
  }

  if (/expected signature for/.test(output)) {
    const bytes = (signature[1] ?? "").replaceAll(" ", "");
    const name = signature[2]?.split(", ")[0] ?? bytes;

    return { name, family: null, mac: "", flashBytes: null };
  }

  return { name: kind.chip, family: kind.chip, mac: "", flashBytes: null };
}

// writing is the first half, reading it back to verify the second
export function avrdudeProgressIn(output: string): number | null {
  const bar = [...output.matchAll(PROGRESS_BARS)].at(-1);
  if (bar === undefined) {
    return null;
  }

  const phase = bar[1] === "Writing" ? 0 : 1;
  const steps = bar[2]?.length ?? 0;

  return (phase + steps / BAR_STEPS) / 2;
}

export function avrdudeErrorFrom(output: string): FlashError {
  const lines = output.trim().split(/\r?\n/);
  const firstError = lines.find((line) => line.startsWith("Error: "))?.slice("Error: ".length);
  const message = firstError ?? lines.at(-1) ?? "";

  if (/Resource busy|Access is denied/i.test(output)) {
    return new FlashError("port-busy", message);
  }

  if (NO_ANSWER.test(output)) {
    return new FlashError("no-connection", message);
  }

  return new FlashError("other", message);
}

export function createAvrdude(avrdude: Avrdude, syncDeadlineMs = SYNC_DEADLINE_MS): AvrFlasher {
  const cutOffError = (kind: AvrKind) =>
    new FlashError(
      "no-connection",
      `no bootloader answered at ${kind.baudRate} baud within ${syncDeadlineMs / 1000} s`,
    );

  return {
    async readChip(port, kind) {
      const run = await runAvrdude(avrdude, [...kindArgs(port, kind), "-n"], { syncDeadlineMs });
      const chip = chipFromAvrdude(run.output, kind);
      if (chip !== null) {
        return chip;
      }

      throw run.isCutOff ? cutOffError(kind) : avrdudeErrorFrom(run.output);
    },

    async writeImage(port, kind, imagePath, onProgress) {
      // -D skips the chip erase, as the arduino ide does: a bootloader erases each page it writes
      const args = [...kindArgs(port, kind), "-D", "-U", `flash:w:${imagePath}:i`];
      const onOutput = (output: string) => {
        const progress = avrdudeProgressIn(output);
        if (progress !== null) {
          onProgress(progress);
        }
      };

      onProgress(0);
      const run = await runAvrdude(avrdude, args, { syncDeadlineMs, onOutput });
      if (run.exitCode !== 0) {
        throw run.isCutOff ? cutOffError(kind) : avrdudeErrorFrom(run.output);
      }
    },
  };
}

// -v makes avrdude print the chip's signature
function kindArgs(port: UsbPort, kind: AvrKind): string[] {
  return [
    ...["-c", kind.programmer, "-p", kind.part],
    ...["-P", port.address, "-b", String(kind.baudRate), "-v"],
  ];
}

function runAvrdude(
  avrdude: Avrdude,
  args: string[],
  { syncDeadlineMs, onOutput }: RunOptions = {},
): Promise<AvrdudeRun> {
  const [program = "", ...leadingArgs] = avrdude.command;
  const configArgs = avrdude.config === null ? [] : ["-C", avrdude.config];
  const child = spawn(program, [...leadingArgs, ...configArgs, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let isCutOff = false;
  const stop = () => {
    isCutOff = true;
    child.kill();
  };
  const deadline = syncDeadlineMs === undefined ? undefined : setTimeout(stop, syncDeadlineMs);

  const collect = (chunk: Buffer) => {
    output += chunk.toString();
    if (HAS_SIGNATURE.test(output)) {
      clearTimeout(deadline);
    }
    onOutput?.(output);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);

  return new Promise((resolve, reject) => {
    child.on("error", (error) => {
      clearTimeout(deadline);
      reject(new FlashError("other", `start avrdude: ${error.message}`));
    });
    child.on("close", (exitCode) => {
      clearTimeout(deadline);
      resolve({ output, exitCode, isCutOff });
    });
  });
}

// a first run before the first board shows a broken install at once; returns
// the version, such as 8.3
export async function prepareAvrdude(avrdude: Avrdude): Promise<string> {
  const run = await runAvrdude(avrdude, ["--version"]);
  const version = /version (\S+)/i.exec(run.output)?.[1];
  if (run.exitCode !== 0 || version === undefined) {
    throw new Error(`start avrdude: ${run.output.trim()}`);
  }

  return version;
}
