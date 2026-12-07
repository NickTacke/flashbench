import { chipFamilyFrom } from "./chips.ts";
import type { BoardReport, ChipInfo, Problem } from "./types.ts";

// the chip row hello world prints in its greeting, such as "  Chip    ESP32-S3";
// see firmware/README.md
const CHIP_ROW = /^\s*Chip\s+(\S+)\s*$/;

// the line the tester sends to have the greeting printed again
export const GREETING_REQUEST = "info";

export function isChipRow(line: string): boolean {
  return CHIP_ROW.test(line);
}

export function reportFrom(chipRow: string): BoardReport | null {
  const chip = CHIP_ROW.exec(chipRow)?.[1];

  return chip === undefined ? null : { chip };
}

export function problemsIn(report: BoardReport, chip: ChipInfo): Problem[] {
  if (chipFamilyFrom(report.chip) !== chip.family) {
    return ["chip-mismatch"];
  }

  return [];
}
