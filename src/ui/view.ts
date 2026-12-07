import {
  drawBox,
  drawMeter,
  type Frame,
  Input,
  inset,
  paint,
  type StyleInput,
  split,
  text,
  truncate,
} from "tui";
import type { TesterState } from "../core/tester.ts";
import type { BoardRun } from "../core/types.ts";
import { clockTime, outcomeLabel, problemLabel, shortPort } from "./copy.ts";

export const palette = {
  background: { bg: "#101214", fg: "#d0d4d8" },
  heading: { fg: "#f2f4f6", bold: true },
  muted: { fg: "#7d858d" },
  border: { fg: "#2e343a" },
  accent: { fg: "#6aa5d8" },
  passed: { fg: "#4cc38a", bold: true },
  failed: { fg: "#f06a6a", bold: true },
} satisfies Record<string, StyleInput>;

const EMPTY_RECT = { x: 0, y: 0, columns: 0, rows: 0 };

const COLUMN_WIDTHS = { time: 7, port: 16, chip: 16, mac: 19 };
// below this width the mac address column is left out
const WIDE_COLUMNS = 100;
const METER_WIDTH = 12;

export type Screen =
  | { kind: "batch-name"; draft: string; onDraft: (value: string) => void; onStart: () => void }
  | { kind: "testing"; batchName: string; logPath: string; state: TesterState };

function on(style: StyleInput): StyleInput {
  return { ...palette.background, ...style };
}

export function drawScreen(frame: Frame, screen: Screen) {
  paint(frame, frame.rect, palette.background);
  const page = inset(frame.rect, [1, 2]);

  if (screen.kind === "batch-name") {
    drawBatchName(frame, page, screen);
    return;
  }

  drawTesting(frame, page, screen);
}

function drawBatchName(
  frame: Frame,
  page: Frame["rect"],
  screen: Extract<Screen, { kind: "batch-name" }>,
) {
  const [title = EMPTY_RECT, hint = EMPTY_RECT, field = EMPTY_RECT] = split(
    page,
    "rows",
    [2, 2, 1],
  );

  text(frame, title.x, title.y, "flashbench", on(palette.heading));
  text(
    frame,
    hint.x,
    hint.y,
    "Name this batch, for example after the delivery or the product.",
    on(palette.muted),
  );
  text(frame, hint.x, hint.y + 1, "Press Enter to start.", on(palette.muted));

  Input.Root(
    frame,
    {
      id: "batch-name",
      label: "Batch",
      value: screen.draft,
      placeholder: "NodeMCU ESP32, December delivery",
      onValueChange: (value) => screen.onDraft(value),
      onSubmit: () => screen.onStart(),
    },
    (root) => Input.Field(root, field),
  );
}

function drawTesting(
  frame: Frame,
  page: Frame["rect"],
  screen: Extract<Screen, { kind: "testing" }>,
) {
  const [header = EMPTY_RECT, , body = EMPTY_RECT, , footer = EMPTY_RECT] = split(
    page,
    "rows",
    [1, 1, -1, 1, 1],
  );
  const { runs, pluggedAddresses } = screen.state;

  drawHeader(frame, header, screen.batchName, runs);

  const list = drawBox(frame.cells, body, {
    border: "rounded",
    style: frame.styles.style(on(palette.border)),
    title: " Boards ",
    titleStyle: frame.styles.style(on(palette.heading)),
  });
  drawRuns(frame, inset(list, [0, 1]), runs, pluggedAddresses);

  drawFooter(frame, footer, footerMessage(screen.state), screen.logPath);
}

type FooterMessage = { text: string; detail: string; style: StyleInput };

function drawFooter(frame: Frame, rect: Frame["rect"], message: FooterMessage, logPath: string) {
  const right = rect.x + rect.columns;
  let x = text(frame, rect.x, rect.y, truncate(message.text, rect.columns), on(message.style));

  const detailColumns = right - x - 2;
  if (message.detail !== "" && detailColumns > 0) {
    x = text(frame, x + 2, rect.y, truncate(message.detail, detailColumns), on(palette.muted));
  }

  const logNote = `log: ${logPath}`;
  if (right - x > logNote.length + 4) {
    text(frame, right - logNote.length, rect.y, logNote, on(palette.muted));
  }
}

// the newest board's full problem while it is still plugged in, since the table cuts it off
function footerMessage(state: TesterState): FooterMessage {
  if (state.pollError !== "") {
    return {
      text: `Reading the ports failed: ${state.pollError}`,
      detail: "",
      style: palette.failed,
    };
  }

  const newest = state.runs[0];
  const problem = newest?.problems[0];
  if (
    newest?.step === "failed" &&
    problem !== undefined &&
    state.pluggedAddresses.has(newest.port.address)
  ) {
    return { text: problemLabel(problem, newest), detail: newest.detail, style: palette.failed };
  }

  return { text: "Plug in a board. Press q to quit.", detail: "", style: palette.muted };
}

function drawHeader(frame: Frame, rect: Frame["rect"], batchName: string, runs: BoardRun[]) {
  const passed = runs.filter((run) => run.step === "passed").length;
  const failed = runs.filter((run) => run.step === "failed").length;

  let x = text(frame, rect.x, rect.y, "flashbench", on(palette.heading));
  text(
    frame,
    x + 2,
    rect.y,
    truncate(batchName, Math.max(0, rect.columns - 40)),
    on(palette.muted),
  );

  const counts = `${passed} passed  ${failed} failed`;
  x = rect.x + rect.columns - counts.length;
  x = text(frame, x, rect.y, `${passed} passed`, on(palette.passed));
  text(frame, x + 2, rect.y, `${failed} failed`, on(failed > 0 ? palette.failed : palette.muted));
}

function drawRuns(
  frame: Frame,
  rect: Frame["rect"],
  runs: BoardRun[],
  pluggedAddresses: ReadonlySet<string>,
) {
  if (runs.length === 0) {
    text(frame, rect.x, rect.y, "No boards tested yet.", on(palette.muted));
    return;
  }

  const labels = ["Time", "Port", "Chip", "MAC", "Result"];
  drawRow(frame, rect, rect.y, labels, on(palette.muted));

  // a board swapped for another on the same port leaves its older rows behind
  const shownAddresses = new Set<string>();
  const visible = runs.slice(0, Math.max(0, rect.rows - 1));
  visible.forEach((run, index) => {
    const isNewestOnPort = !shownAddresses.has(run.port.address);
    shownAddresses.add(run.port.address);

    const isPlugged = isNewestOnPort && pluggedAddresses.has(run.port.address);
    drawRun(frame, rect, rect.y + 1 + index, run, isPlugged);
  });
}

function drawRun(frame: Frame, rect: Frame["rect"], y: number, run: BoardRun, isPlugged: boolean) {
  const isFinished = run.step === "passed" || run.step === "failed";
  const rowStyle = isFinished && !isPlugged ? palette.muted : palette.background;
  const cells = [
    clockTime(run.startedAt),
    shortPort(run.port.address),
    run.chip?.name ?? "",
    run.chip?.mac ?? "",
  ];
  const outcomeX = drawRow(frame, rect, y, cells, on(rowStyle));
  const outcomeColumns = rect.x + rect.columns - outcomeX;

  if (run.step === "write") {
    drawMeter(frame, { x: outcomeX, y, columns: METER_WIDTH, rows: 1 }, run.writeProgress, {
      style: on(palette.accent),
      track: on(palette.border),
    });
    const percent = `${Math.round(run.writeProgress * 100)}%`;
    const label = truncate(
      `${percent} ${outcomeLabel(run)}`,
      Math.max(0, outcomeColumns - METER_WIDTH - 1),
    );
    text(frame, outcomeX + METER_WIDTH + 1, y, label, on(palette.background));
    return;
  }

  text(
    frame,
    outcomeX,
    y,
    truncate(outcomeLabel(run), outcomeColumns),
    on(outcomeStyle(run, isPlugged)),
  );
}

function outcomeStyle(run: BoardRun, isPlugged: boolean): StyleInput {
  if (run.step === "passed") {
    return isPlugged ? palette.passed : palette.muted;
  }

  if (run.step === "failed") {
    return isPlugged ? palette.failed : palette.muted;
  }

  return palette.accent;
}

// draws the fixed columns and returns where the last, free column starts
function drawRow(
  frame: Frame,
  rect: Frame["rect"],
  y: number,
  cells: string[],
  style: StyleInput,
): number {
  const isWide = rect.columns >= WIDE_COLUMNS;
  const widths = [
    COLUMN_WIDTHS.time,
    COLUMN_WIDTHS.port,
    COLUMN_WIDTHS.chip,
    isWide ? COLUMN_WIDTHS.mac : 0,
  ];
  let x = rect.x;

  widths.forEach((width, index) => {
    if (width > 0) {
      text(frame, x, y, truncate(cells[index] ?? "", width - 1), style);
    }
    x += width;
  });

  const last = cells[widths.length];
  if (last !== undefined) {
    text(frame, x, y, truncate(last, rect.x + rect.columns - x), style);
  }

  return x;
}
