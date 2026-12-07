import { describe, test } from "bun:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { diagnoseBootOutput } from "../src/core/bootOutput.ts";

// the lines as the serial reader passes them on: trimmed, without empty ones
function linesOf(output: string): string[] {
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

// the first three of the 112 boot cycles a defect board sent in 5 seconds
const bootLoop = linesOf(
  readFileSync(join(import.meta.dirname, "fixtures", "boot-loop.txt"), "utf8"),
);

const ROM_BOOT = `ets Jul 29 2019 12:21:46

rst:0xc (SW_CPU_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
configsip: 0, SPIWP:0xee
clk_drv:0x00,q_drv:0x00,d_drv:0x00,cs0_drv:0x00,hd_drv:0x00,wp_drv:0x00
mode:DIO, clock div:1
load:0x3fff0030,len:4916
load:0x40078000,len:16436
load:0x40080400,len:4
entry 0x400805b8`;

describe("diagnoseBootOutput", () => {
  test("names a boot loop after the bootloader's last error", () => {
    assert.deepEqual(diagnoseBootOutput(bootLoop), {
      problem: "boot-loop",
      detail: "load partition table error",
    });
  });

  test("names a boot loop the boot rom reports itself", () => {
    const lines = linesOf(`rst:0x10 (RTCWDT_RTC_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
invalid header: 0xffffffff
invalid header: 0xffffffff
ets Jul 29 2019 12:21:46
rst:0x10 (RTCWDT_RTC_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)
invalid header: 0xffffffff`);

    assert.deepEqual(diagnoseBootOutput(lines), {
      problem: "boot-loop",
      detail: "invalid header: 0xffffffff",
    });
  });

  test("falls back to the reset reason for a loop without an error line", () => {
    const lines = linesOf(`${ROM_BOOT}\n${ROM_BOOT}`);

    assert.deepEqual(diagnoseBootOutput(lines), { problem: "boot-loop", detail: "SW_CPU_RESET" });
  });

  test("names a crash before the boot loop it causes", () => {
    const crash = `Guru Meditation Error: Core  1 panic'ed (LoadProhibited). Exception was unhandled.

Core  1 register dump:
PC      : 0x400d1a2c  PS      : 0x00060830  A0      : 0x800d2b7c  A1      : 0x3ffb2270
Backtrace: 0x400d1a29:0x3ffb2270 0x400d2b79:0x3ffb2290 0x4008a5b6:0x3ffb22b0

ELF file SHA256: 6b1a2c3d4e5f6a7b

Rebooting...`;
    const lines = linesOf(`${ROM_BOOT}\n${crash}\n${ROM_BOOT}`);

    assert.deepEqual(diagnoseBootOutput(lines), {
      problem: "crash",
      detail: "Guru Meditation Error: Core 1 panic'ed (LoadProhibited)",
    });
  });

  test("names an abort as a crash", () => {
    const lines = linesOf(`abort() was called at PC 0x400d2f5b on core 1

Backtrace: 0x40083a91:0x3ffb1f30 0x4008b7d9:0x3ffb1f50

Rebooting...`);

    assert.deepEqual(diagnoseBootOutput(lines), { problem: "crash", detail: "abort() was called" });
  });

  test("names a brownout, which also restarts the board", () => {
    const lines = linesOf(`${ROM_BOOT}\n\nBrownout detector was triggered\n\n${ROM_BOOT}`);

    assert.deepEqual(diagnoseBootOutput(lines), {
      problem: "brownout",
      detail: "Brownout detector was triggered",
    });
  });

  test("names a board that waits in download mode", () => {
    const lines = linesOf(`ets Jul 29 2019 12:21:46

rst:0x1 (POWERON_RESET),boot:0x3 (DOWNLOAD_BOOT(UART0/UART1/SDIO_REI_REO_V2))
waiting for download`);

    assert.deepEqual(diagnoseBootOutput(lines), {
      problem: "download-mode",
      detail: "waiting for download",
    });
  });

  test("names other output after its last line", () => {
    const lines = linesOf(`${ROM_BOOT}\nTemperature: 21.5 C\nTemperature: 21.6 C`);

    assert.deepEqual(diagnoseBootOutput(lines), {
      problem: "other-output",
      detail: "Temperature: 21.6 C",
    });
  });

  test("names a board that sent nothing", () => {
    assert.deepEqual(diagnoseBootOutput([]), { problem: "no-output", detail: "" });
  });
});
