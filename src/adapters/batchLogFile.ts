import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { LOG_HEADER } from "../core/batchLog.ts";

export function appendLogLine(path: string, line: string) {
  mkdirSync(dirname(path), { recursive: true });

  if (!existsSync(path)) {
    appendFileSync(path, `${LOG_HEADER}\n`);
  }

  appendFileSync(path, `${line}\n`);
}
