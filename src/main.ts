import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { matchesShortcut, runApp } from "tui";
import { createPortLister, createSerialReader } from "./adapters/arduinoCli.ts";
import { appendLogLine } from "./adapters/batchLogFile.ts";
import { createEsptool, findEsptool } from "./adapters/esptool.ts";
import { createImageStore, missingImages } from "./adapters/images.ts";
import { logFileName, logLine } from "./core/batchLog.ts";
import { startTester, type Tester } from "./core/tester.ts";
import { drawScreen, type Screen } from "./ui/view.ts";

const BUNDLED_IMAGES = join(import.meta.dirname, "../images");
const DEFAULT_LOG_DIRECTORY = join(homedir(), "flashbench-logs");

const USAGE = `Usage: node src/main.ts [options]

  --firmware <dir>  hello world images to write (default: the bundled ones)
  --logs <dir>      where the batch logs go (default: ~/flashbench-logs)
  --help            show this help`;

function failSetup(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        firmware: { type: "string", default: BUNDLED_IMAGES },
        logs: { type: "string", default: DEFAULT_LOG_DIRECTORY },
        help: { type: "boolean", default: false },
      },
    });

    return values;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return failSetup(`${message}\n\n${USAGE}`);
  }
}

const options = readOptions();
if (options.help) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}

const esptool = findEsptool();
if (esptool === null) {
  failSetup(
    "esptool not found. Install uv (https://docs.astral.sh/uv/) or the arduino-cli esp32 core.",
  );
}

const images = createImageStore(resolve(options.firmware));
const missing = missingImages(images);
if (missing.length > 0) {
  failSetup(`Firmware images missing:\n${missing.join("\n")}`);
}

const logDirectory = resolve(options.logs);
const portLister = createPortLister();
const serialReader = createSerialReader();
const flasher = createEsptool(esptool);

let draft = "";
let tester: Tester | null = null;
let batchName = "";
let logPath = "";

const app = runApp({
  view: (frame) => drawScreen(frame, currentScreen()),
  keys: (key) => {
    if (tester !== null && matchesShortcut(key, "q")) {
      tester.stop();
      app.exit(0);
      return true;
    }

    return false;
  },
});

function currentScreen(): Screen {
  if (tester === null) {
    return { kind: "batch-name", draft, onDraft: setDraft, onStart: startBatch };
  }

  return { kind: "testing", batchName, logPath, state: tester.state() };
}

function setDraft(value: string) {
  draft = value;
}

function startBatch() {
  const startedAt = new Date();
  batchName = draft.trim();
  logPath = join(logDirectory, logFileName(batchName, startedAt));

  tester = startTester({
    ports: portLister,
    serial: serialReader,
    flasher,
    images,
    now: () => new Date(),
    onChange: () => app.redraw(),
    onFinished: (run) => appendLogLine(logPath, logLine(run, batchName, new Date())),
  });
  app.redraw();
}

await app.done();
