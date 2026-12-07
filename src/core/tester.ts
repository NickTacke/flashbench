import { candidateKinds } from "./boardKinds.ts";
import { isFinished, type RunDeps, testBoard } from "./boardRun.ts";
import type { PortLister } from "./ports.ts";
import { boardSocket, comparePorts, emptyWatch, type PortWatch } from "./portWatch.ts";
import type { BoardKindId, BoardRun } from "./types.ts";

// a swap by hand takes longer than this, so no board is missed
const POLL_PAUSE_MS = 250;
// a native usb board restarts after the write and its port comes back within this
const NATIVE_USB_RESTART_MS = 3_000;

export type TesterDeps = RunDeps & {
  ports: PortLister;
  onFinished: (run: BoardRun) => void;
  onChange: () => void;
};

export type TesterState = {
  // newest first
  runs: BoardRun[];
  pluggedAddresses: ReadonlySet<string>;
  pollError: string;
};

export type Tester = {
  state: () => TesterState;
  stop: () => void;
};

// the sockets whose board must not count as unplugged when its port is gone for
// a moment, nor as a new board when its port comes back; see boardSocket
export function heldSockets(runs: BoardRun[], now: Date): Set<string> {
  const held = new Set<string>();

  for (const run of runs) {
    if (!isFinished(run)) {
      held.add(boardSocket(run.port));
      continue;
    }

    const sinceFinishMs = now.getTime() - (run.finishedAt?.getTime() ?? 0);
    if (run.port.device.connection === "native-usb" && sinceFinishMs < NATIVE_USB_RESTART_MS) {
      held.add(boardSocket(run.port));
    }
  }

  return held;
}

// the kind of the board that passed last, which the next board most likely is too
export function lastPassedKind(runs: readonly BoardRun[]): BoardKindId | null {
  const finishedMs = (run: BoardRun) => run.finishedAt?.getTime() ?? 0;
  const passed = runs.filter((run) => run.step === "passed");
  const newest = passed.toSorted((first, second) => finishedMs(second) - finishedMs(first))[0];

  return newest?.kind ?? null;
}

// watches the usb ports and tests every board that is plugged in
export function startTester(deps: TesterDeps): Tester {
  let runs: BoardRun[] = [];
  let watch: PortWatch = emptyWatch();
  let pollError = "";
  let isStopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const showRun = (run: BoardRun) => {
    const isKnown = runs.some((existing) => existing.startedAt === run.startedAt);
    runs = isKnown
      ? runs.map((existing) => (existing.startedAt === run.startedAt ? run : existing))
      : [run, ...runs];
    deps.onChange();
  };

  const poll = async () => {
    try {
      const present = await deps.ports.listUsbPorts();
      const changes = comparePorts(watch, present, heldSockets(runs, deps.now()));
      watch = changes.watch;
      pollError = "";

      const lastPassed = lastPassedKind(runs);
      for (const port of changes.plugged) {
        const kinds = candidateKinds(port.device.boardKinds, lastPassed);
        void testBoard(port, kinds, deps, showRun).then(deps.onFinished);
      }
      if (changes.plugged.length > 0 || changes.unplugged.length > 0) {
        deps.onChange();
      }
    } catch (error) {
      pollError = error instanceof Error ? error.message : String(error);
      deps.onChange();
    }

    if (!isStopped) {
      timer = setTimeout(poll, POLL_PAUSE_MS);
    }
  };

  void poll();

  return {
    state: () => ({ runs, pluggedAddresses: new Set(watch.ports.keys()), pollError }),
    stop: () => {
      isStopped = true;
      clearTimeout(timer);
    },
  };
}
