# flashbench

A terminal app for checking a stack of boards. Plug them in one after another.
For each board it:

1. reads the chip with esptool
2. writes a hello world sketch
3. asks the board for its details over serial

A board passes when hello world answers with the chip esptool found. Each board
gets a line in a CSV log for the batch. A board takes about 11 seconds on a
board with a CH340 serial chip.

It handles ESP32, ESP32-S3, ESP32-C3 and ESP32-C6 boards for now.

After a run the board keeps hello world: the LED blinks (2 s on, 1 s off) and the
serial port prints the chip, flash, MAC and uptime at 115200 baud.

## Install

macOS and Linux:

```
curl -fsSL https://raw.githubusercontent.com/NickTacke/flashbench/main/install.sh | sh
```

Windows (PowerShell):

```
irm https://raw.githubusercontent.com/NickTacke/flashbench/main/install.ps1 | iex
```

This puts one file on your computer: `~/.local/bin/flashbench`, or
`%LOCALAPPDATA%\Programs\flashbench\flashbench.exe` on Windows. You can also
download it from the [releases](https://github.com/NickTacke/flashbench/releases).
There are builds for macOS (Apple silicon and Intel), Linux (x64 and arm64, so a
Raspberry Pi works too) and Windows (x64).

Nothing else needs to be installed. On first start flashbench downloads
[uv](https://docs.astral.sh/uv/) 0.13.9, and uv installs Python 3.14.10,
esptool 5.3.1 and pyserial 3.5. Every Python package is pinned and checked
against its hash in
[`src/adapters/requirements.txt`](src/adapters/requirements.txt). That takes a
minute once; after that it starts at once, without internet. Run
`flashbench --prepare` to do it ahead of time, for a bench without internet.
Everything goes in one cache folder (`~/Library/Caches/flashbench`,
`~/.cache/flashbench` or `%LOCALAPPDATA%\flashbench`; set `FLASHBENCH_CACHE` to
use another).

On Linux your user needs to be in the `dialout` group (`uucp` on Arch) to use
serial ports; the installer says so when you are not. On Windows, a board with a
CH340 or CP210x chip needs its driver, which Windows Update usually installs
when you plug it in.

## Use

```
flashbench
```

Name the batch, press Enter, and plug in boards. Press `q` to quit.

```
flashbench [options]

  --firmware <dir>  hello world images to write (default: the built-in ones)
  --logs <dir>      where the batch logs go (default: ~/flashbench-logs)
  --prepare         download what flashbench needs, then exit
  --version         show the version
  --help            show this help
```

`--firmware` takes a folder with your own `hello-world-<chip>.bin` images; see
[firmware/README.md](firmware/README.md) for what they need to print. Set
`FLASHBENCH_ESPTOOL` to use another esptool.

If a native USB board (S3, C3, C6) is not found, hold BOOT while plugging it in.
Close the Arduino IDE serial monitor and other serial tools: they hold the port.

## Log

One CSV file per batch, named after the batch and the date:

```
time,batch,port,chip,mac,flash_mb,result,problems
```

`result` is `passed` or `failed`. `problems` says why a board failed:

| Problem         | What happened                                          |
| --------------- | ------------------------------------------------------ |
| `port-busy`     | another program has the port open                      |
| `no-connection` | esptool got no answer from the board                   |
| `unknown-chip`  | flashbench has no hello world for this chip            |
| `write-failed`  | writing hello world failed                             |
| `chip-mismatch` | hello world names another chip than esptool found      |
| `no-output`     | the board sent nothing after the write                 |
| `boot-loop`     | the board restarts over and over                       |
| `crash`         | the board crashed, for example with a Guru Meditation  |
| `brownout`      | the board's power dropped while it started             |
| `download-mode` | the board waits in download mode, as if BOOT is held   |
| `other-output`  | the board sent something, but not hello world's answer |

The last six come from what the board sent while flashbench waited for hello
world. The screen shows the newest problem at the bottom, followed by what the
board or esptool said, such as `load partition table error`.

## How it finds boards

On macOS and Linux it reads the device names in `/dev` four times a second:
`usbserial` and friends are a USB serial chip such as a CH340, `usbmodem` and
`ttyACM` are the chip's own USB. A port that disappears counts as unplugged at
once, so a board swapped for another is tested too. A native USB port that
drops off during a run, or for 3 seconds after it while the board restarts, is
kept. On Windows pyserial lists the COM ports and their USB vendor.

The serial port opens with DTR and RTS off on USB serial chip boards. With them
on, some boards (the ESPduino-32, for one) stay in reset.

## Layout

- `src/core`: the rules, with no process or terminal code. `boardRun.ts` tests
  one board, `tester.ts` watches the ports, `greeting.ts` reads hello world's
  answer, `bootOutput.ts` reads why a board did not answer, `ports.ts` holds
  the interfaces the adapters fill in.
- `src/adapters`: uv, the Python environment (`pythonEnvironment.ts`, from
  `requirements.txt`), esptool, serial through pyserial (`serial_helper.py`),
  the port list from `/dev`, the images and the log file.
- `src/ui`: the screen, drawn with [tui](https://github.com/vercel-labs/tui).
- `src/setup.ts`: gets the tools ready; `src/main.ts`: options and wiring.
- `firmware/hello-world`: the sketch; `images/` holds its builds, which go
  inside the flashbench file.

## Development

Needs [Bun](https://bun.sh) 1.4.5.

```
bun install
bun start              # run from source
bun run build          # dist/flashbench for this computer
bun test
bun run lint
bun run typecheck
bun run firmware:test  # firmware helpers, with the system C++ compiler
bun run firmware:build # rebuild images/ (needs arduino-cli; esp32 3.3.13, arduino:avr 1.8.8)
bun run firmware:check # fails when images/ is older than the sketch
bun run requirements:compile # pin src/adapters/requirements.in into requirements.txt
bun run requirements:check   # fails when requirements.txt doesn't match requirements.in
```

A tag `v<version>` builds every platform and publishes a release.

## License

MIT
