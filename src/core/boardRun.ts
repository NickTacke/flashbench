import { diagnoseBootOutput } from "./bootOutput.ts";
import { GREETING_REQUEST, isChipRow, problemsIn, reportFrom } from "./greeting.ts";
import type { Esp32Flasher, ImageStore, SerialReader } from "./ports.ts";
import { type BoardRun, FlashError, type Problem, type UsbPort } from "./types.ts";

// boot takes well under a second; the rest is room for a native usb port to come back
const GREETING_TIMEOUT_MS = 8_000;

export type RunDeps = {
  flasher: Esp32Flasher;
  serial: SerialReader;
  images: ImageStore;
  now: () => Date;
};

type Update = (changes: Partial<BoardRun>) => void;

export function newRun(port: UsbPort, startedAt: Date): BoardRun {
  return {
    port,
    startedAt,
    finishedAt: null,
    step: "identify",
    writeProgress: 0,
    chip: null,
    report: null,
    problems: [],
    detail: "",
  };
}

export function isFinished(run: BoardRun): boolean {
  return run.step === "passed" || run.step === "failed";
}

// identifies the board, writes hello world and checks that it answers;
// onChange gets every new state
export async function testBoard(
  port: UsbPort,
  deps: RunDeps,
  onChange: (run: BoardRun) => void,
): Promise<BoardRun> {
  let run = newRun(port, deps.now());
  const update: Update = (changes) => {
    const next = { ...run, ...changes };
    run = isFinished(next) && next.finishedAt === null ? { ...next, finishedAt: deps.now() } : next;
    onChange(run);
  };

  onChange(run);

  try {
    await identifyAndWrite(port, deps, update);
    if (!isFinished(run)) {
      await checkGreeting(run, deps, update);
    }
  } catch (error) {
    update(failure(problemFor(error, run), error));
  }

  return run;
}

async function identifyAndWrite(port: UsbPort, deps: RunDeps, update: Update) {
  const chip = await deps.flasher.readChip(port);
  if (chip.family === null) {
    update({ chip, ...failure("unknown-chip", chip.name) });
    return;
  }

  update({ chip, step: "write", writeProgress: 0 });

  const image = deps.images.helloWorldPath(chip.family);
  await deps.flasher.writeImage(port, image, (fraction) => update({ writeProgress: fraction }));
}

async function checkGreeting(run: BoardRun, deps: RunDeps, update: Update) {
  update({ step: "check", writeProgress: 1 });

  const reply = await deps.serial.waitForLine(
    run.port,
    isChipRow,
    GREETING_REQUEST,
    GREETING_TIMEOUT_MS,
  );
  const report = reply.line === null ? null : reportFrom(reply.line);
  if (report === null || run.chip === null) {
    const diagnosis = diagnoseBootOutput(reply.heard);
    update(failure(diagnosis.problem, diagnosis.detail));
    return;
  }

  const problems = problemsIn(report, run.chip);
  if (problems.length > 0) {
    update({ report, step: "failed", problems, detail: reply.line ?? "" });
    return;
  }

  update({ report, step: "passed" });
}

function problemFor(error: unknown, run: BoardRun): Problem {
  if (error instanceof FlashError && error.kind === "port-busy") {
    return "port-busy";
  }

  if (error instanceof FlashError && error.kind === "no-connection") {
    return "no-connection";
  }

  return run.step === "identify" ? "no-connection" : "write-failed";
}

function failure(problem: Problem, cause: unknown): Partial<BoardRun> {
  const detail = cause instanceof Error ? cause.message : String(cause);

  return { step: "failed", problems: [problem], detail };
}
