import type { BoardRun, Problem, Step } from "../core/types.ts";

const STEP_LABELS: Record<Step, string> = {
  identify: "reading chip",
  write: "writing",
  check: "asking board",
  passed: "passed",
  failed: "failed",
};

const PROBLEM_LABELS: Record<Problem, string> = {
  "port-busy": "Port in use. Close the Arduino IDE or any other serial monitor.",
  "no-connection": "No connection. Hold BOOT and plug the board in again.",
  "unknown-chip": "flashbench has no firmware for this chip yet.",
  "write-failed": "Writing failed. Try another cable.",
  "no-greeting": "The board did not answer after writing.",
  "chip-mismatch": "The board reports another chip than esptool found.",
};

export function stepLabel(step: Step): string {
  return STEP_LABELS[step];
}

export function problemLabel(problem: Problem): string {
  return PROBLEM_LABELS[problem];
}

export function outcomeLabel(run: BoardRun): string {
  if (run.step === "failed") {
    const firstProblem = run.problems[0];

    return firstProblem === undefined ? "failed" : `failed: ${problemLabel(firstProblem)}`;
  }

  return stepLabel(run.step);
}

export function shortPort(address: string): string {
  return address.replace(/^\/dev\/(cu|tty)\./, "");
}

export function clockTime(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}
