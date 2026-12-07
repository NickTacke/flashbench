import type { BootProblem } from "./types.ts";

export type Diagnosis = { problem: BootProblem; detail: string };

type Rule = {
  problem: BootProblem;
  // the detail for this problem, or null when the lines don't show it
  detailIn: (lines: readonly string[]) => string | null;
};

// the boot rom prints this on every start, with the reason for the reset
const RESET_LINE = /^rst:0x[0-9a-f]+ \((?<reason>[^)]+)\)/;
// what the bootloader or the boot rom says went wrong, such as
// "E (57) boot: load partition table error!" or "invalid header: 0xffffffff"
const BOOT_ERRORS = [/^E \(\d+\) [^:]+: (?<message>.+?)!*$/, /^(?<message>invalid header: \S+)/];

function lastMatch(lines: readonly string[], pattern: RegExp): RegExpExecArray | null {
  const line = lines.findLast((candidate) => pattern.test(candidate));

  return line === undefined ? null : pattern.exec(line);
}

function matchedText(pattern: RegExp): Rule["detailIn"] {
  return (lines) => lastMatch(lines, pattern)?.[0] ?? null;
}

function bootErrorIn(line: string): string | undefined {
  const messages = BOOT_ERRORS.map((pattern) => pattern.exec(line)?.groups?.message);

  return messages.find((message) => message !== undefined);
}

function bootLoopDetail(lines: readonly string[]): string | null {
  const resetCount = lines.filter((line) => RESET_LINE.test(line)).length;
  if (resetCount < 2) {
    return null;
  }

  const lastBootError = lines.map(bootErrorIn).findLast((message) => message !== undefined);

  return lastBootError ?? lastMatch(lines, RESET_LINE)?.groups?.reason ?? "";
}

// most specific first: a brownout or a crash restarts the board too, so it also
// looks like a boot loop
const RULES: readonly Rule[] = [
  { problem: "brownout", detailIn: matchedText(/Brownout detector was triggered|BROWN_?OUT\w*/) },
  { problem: "crash", detailIn: matchedText(/Guru Meditation Error: .*?\([^)]*\)/) },
  { problem: "crash", detailIn: matchedText(/abort\(\) was called/) },
  { problem: "crash", detailIn: matchedText(/assert failed: .*/) },
  { problem: "crash", detailIn: matchedText(/A stack overflow in task \S+/) },
  { problem: "download-mode", detailIn: matchedText(/waiting for download/) },
  { problem: "boot-loop", detailIn: bootLoopDetail },
  { problem: "other-output", detailIn: (lines) => lines.at(-1) ?? null },
];

// why hello world did not answer, read from the last lines the board sent
export function diagnoseBootOutput(heard: readonly string[]): Diagnosis {
  for (const rule of RULES) {
    const detail = rule.detailIn(heard);
    if (detail !== null) {
      return { problem: rule.problem, detail: detail.replace(/\s+/g, " ") };
    }
  }

  return { problem: "no-output", detail: "" };
}
