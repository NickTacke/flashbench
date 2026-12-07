import { BOARD_KINDS } from "../core/boardKinds.ts";
import type { BoardRun, Problem, Step } from "../core/types.ts";

const STEP_LABELS: Record<Step, string> = {
  identify: "reading chip",
  write: "writing",
  check: "asking board",
  passed: "passed",
  failed: "failed",
};

const PROBLEM_LABELS: Record<Exclude<Problem, "no-connection">, string> = {
  "port-busy": "Port in use. Close the Arduino IDE or any other serial monitor.",
  "unknown-chip": "flashbench has no firmware for this chip yet.",
  "write-failed": "Writing failed. Try another cable.",
  "chip-mismatch": "The board reports another chip than flashbench found.",
  "no-output": "The board sent nothing after writing.",
  "boot-loop": "The board restarts over and over.",
  crash: "The board crashed after writing.",
  brownout: "The board loses power while starting. Try another USB port or cable.",
  "download-mode": "The board stays in download mode. Check that BOOT is not stuck.",
  "other-output": "The board sent something other than hello world.",
};

export function stepLabel(step: Step): string {
  return STEP_LABELS[step];
}

export function problemLabel(problem: Problem, run: BoardRun): string {
  if (problem === "no-connection") {
    return noConnectionLabel(run);
  }

  return PROBLEM_LABELS[problem];
}

// advice for the kind found, else for every kind the port can hold
function noConnectionLabel(run: BoardRun): string {
  const kinds = run.kind === null ? run.port.device.boardKinds : [run.kind];
  const toolchains = new Set(kinds.map((kind) => BOARD_KINDS[kind].toolchain));

  if (!toolchains.has("avrdude")) {
    return "No connection. Hold BOOT and plug the board in again.";
  }

  if (!toolchains.has("esptool")) {
    return "No connection. Try another cable and plug the board in again.";
  }

  return "No connection. Try another cable, or hold BOOT on an ESP32 and plug it in again.";
}

export function outcomeLabel(run: BoardRun): string {
  if (run.step === "failed") {
    const firstProblem = run.problems[0];

    return firstProblem === undefined ? "failed" : `failed: ${problemLabel(firstProblem, run)}`;
  }

  return stepLabel(run.step);
}

export function shortPort(address: string): string {
  return address.replace(/^\/dev\/(cu|tty)\./, "");
}

// always 24 hours, so the time fits its column: bun formats as en-US whatever
// the system's language, which gave "11:41 AM"
export function clockTime(date: Date): string {
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
}
