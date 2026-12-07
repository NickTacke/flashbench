import type { BoardRun } from "./types.ts";

export const LOG_HEADER = "time,batch,port,chip,mac,flash_mb,result,problems";

function csvField(value: string): string {
  if (!/[",\n]/.test(value)) {
    return value;
  }

  return `"${value.replaceAll('"', '""')}"`;
}

export function logLine(run: BoardRun, batchName: string, finishedAt: Date): string {
  const flashBytes = run.chip?.flashBytes ?? null;
  const flashMegabytes = flashBytes === null ? "" : String(flashBytes / (1024 * 1024));
  const verdict = run.step === "passed" ? "passed" : "failed";

  const fields = [
    finishedAt.toISOString(),
    batchName,
    run.port.address,
    run.chip?.name ?? "",
    run.chip?.mac ?? "",
    flashMegabytes,
    verdict,
    run.problems.join(" "),
  ];

  return fields.map(csvField).join(",");
}

// "Batch 12, December!" becomes "batch-12-december"
export function logFileName(batchName: string, startedAt: Date): string {
  const date = startedAt.toISOString().slice(0, 10);
  const slug = batchName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  return slug === "" ? `${date}.csv` : `${date}-${slug}.csv`;
}
