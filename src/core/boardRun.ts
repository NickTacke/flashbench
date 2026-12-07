import type { BoardKind } from "./boardKinds.ts";
import { diagnoseBootOutput } from "./bootOutput.ts";
import { GREETING_REQUEST, isChipRow, problemsIn, reportFrom } from "./greeting.ts";
import { HANDOVER_TIMEOUTS, type HandoverTimeouts, writeInDfuBootloader } from "./handover.ts";
import type { Flashers, ImageStore, PortLister, SerialReader } from "./ports.ts";
import { type BoardRun, type ChipInfo, FlashError, type Problem, type UsbPort } from "./types.ts";

// boot takes well under a second; the rest is room for a native usb port to come back
const GREETING_TIMEOUT_MS = 8_000;

export type RunDeps = {
  flashers: Flashers;
  serial: SerialReader;
  ports: PortLister;
  images: ImageStore;
  now: () => Date;
  // how long a board may take to reach its bootloader and to come back from it
  handoverTimeouts?: HandoverTimeouts;
};

type Update = (changes: Partial<BoardRun>) => void;

export function newRun(port: UsbPort, startedAt: Date): BoardRun {
  return {
    port,
    startedAt,
    finishedAt: null,
    step: "identify",
    kind: null,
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

// identifies the board as the first of kinds that answers, writes hello world
// and checks that it answers; onChange gets every new state
export async function testBoard(
  port: UsbPort,
  kinds: readonly BoardKind[],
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
    await identifyAndWrite(port, kinds, deps, update);
    if (!isFinished(run)) {
      await checkGreeting(run, deps, update);
    }
  } catch (error) {
    update(failure(problemFor(error, run), error));
  }

  return run;
}

async function identifyAndWrite(
  port: UsbPort,
  kinds: readonly BoardKind[],
  deps: RunDeps,
  update: Update,
) {
  const { kind, chip } = await identify(port, kinds, deps.flashers);
  if (chip.family === null) {
    update({ kind: kind.id, chip, ...failure("unknown-chip", chip.name) });
    return;
  }

  update({ kind: kind.id, chip, step: "write", writeProgress: 0 });

  const image = deps.images.helloWorldPath(chip.family);
  const onProgress = (fraction: number) => update({ writeProgress: fraction });
  const portAfterWrite = await writeImage(port, kind, image, deps, onProgress);
  if (portAfterWrite === null) {
    update(failure("no-output", "its serial port did not come back after the write"));
    return;
  }

  update({ port: portAfterWrite });
}

// a kind that gets no answer moves on to the next; a busy port or a kind that
// answered strangely ends the search
async function identify(
  port: UsbPort,
  kinds: readonly BoardKind[],
  flashers: Flashers,
): Promise<{ kind: BoardKind; chip: ChipInfo }> {
  let firstNoAnswer: FlashError | null = null;

  for (const kind of kinds) {
    const answer = await probe(port, kind, flashers);
    if (answer instanceof FlashError) {
      firstNoAnswer ??= answer;
      continue;
    }

    return { kind, chip: answer };
  }

  // the first kind is the likeliest, so its reason says most
  throw firstNoAnswer ?? new FlashError("no-connection", `no board kind to try on ${port.address}`);
}

// the chip, or the error when no board of this kind answered
async function probe(
  port: UsbPort,
  kind: BoardKind,
  flashers: Flashers,
): Promise<ChipInfo | FlashError> {
  try {
    return await readChip(port, kind, flashers);
  } catch (error) {
    if (error instanceof FlashError && error.kind === "no-connection") {
      return error;
    }

    throw error;
  }
}

function readChip(port: UsbPort, kind: BoardKind, flashers: Flashers): Promise<ChipInfo> {
  if (kind.toolchain === "esptool") {
    return flashers.esptool.readChip(port);
  }

  if (kind.toolchain === "avrdude") {
    return flashers.avrdude.readChip(port, kind);
  }

  return flashers.dfuUtil.readChip(port, kind);
}

// the port the board answers on after the write: the same one, unless the board
// takes its sketch in a bootloader of its own; null when its port did not come back
async function writeImage(
  port: UsbPort,
  kind: BoardKind,
  imagePath: string,
  deps: RunDeps,
  onProgress: (fraction: number) => void,
): Promise<UsbPort | null> {
  if (kind.toolchain === "esptool") {
    await deps.flashers.esptool.writeImage(port, imagePath, onProgress);
    return port;
  }

  if (kind.toolchain === "avrdude") {
    await deps.flashers.avrdude.writeImage(port, kind, imagePath, onProgress);
    return port;
  }

  const handoverDeps = {
    dfuUtil: deps.flashers.dfuUtil,
    ports: deps.ports,
    timeouts: deps.handoverTimeouts ?? HANDOVER_TIMEOUTS,
  };

  return writeInDfuBootloader(port, kind, imagePath, handoverDeps, onProgress);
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
