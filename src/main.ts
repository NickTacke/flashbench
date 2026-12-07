import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { matchesShortcut, runApp } from "tui";
import packageJson from "../package.json" with { type: "json" };
import { appendLogLine } from "./adapters/batchLogFile.ts";
import { logFileName, logLine } from "./core/batchLog.ts";
import { startTester, type Tester } from "./core/tester.ts";
import { prepareTools, type Tools } from "./setup.ts";
import { drawScreen, type Screen } from "./ui/view.ts";

const DEFAULT_LOG_DIRECTORY = join(homedir(), "flashbench-logs");

const USAGE = `Usage: flashbench [options]

  --firmware <dir>  hello world images to write (default: the built-in ones)
  --logs <dir>      where the batch logs go (default: ~/flashbench-logs)
  --prepare         download what flashbench needs, then exit
  --version         show the version
  --help            show this help`;

function failSetup(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function readOptions() {
  try {
    const { values } = parseArgs({
      options: {
        firmware: { type: "string" },
        logs: { type: "string", default: DEFAULT_LOG_DIRECTORY },
        prepare: { type: "boolean", default: false },
        version: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    });

    return values;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return failSetup(`${message}\n\n${USAGE}`);
  }
}

async function readyTools(firmwareDirectory: string | undefined): Promise<Tools> {
  try {
    return await prepareTools(firmwareDirectory, (text) => process.stderr.write(`${text}…\n`));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return failSetup(`flashbench can't start: ${message}`);
  }
}

const options = readOptions();
if (options.help) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}

if (options.version) {
  process.stdout.write(`flashbench ${packageJson.version}\n`);
  process.exit(0);
}

const tools = await readyTools(options.firmware);
if (options.prepare) {
  process.stdout.write(`flashbench is ready: ${tools.versions}\n`);
  process.exit(0);
}

const logDirectory = resolve(options.logs);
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
    ports: tools.ports,
    serial: tools.serial,
    flashers: tools.flashers,
    images: tools.images,
    now: () => new Date(),
    onChange: () => app.redraw(),
    onFinished: (run) => appendLogLine(logPath, logLine(run, batchName, new Date())),
  });
  app.redraw();
}

await app.done();
