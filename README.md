# flashbench

A terminal app for checking a stack of boards. Plug them in one after another.
For each board it:

1. finds out which board it is and reads its chip, with esptool, avrdude or
   dfu-util
2. writes a hello world sketch
3. asks the board for its details over serial

A board passes when hello world answers with the chip flashbench found. Each
board gets a line in a CSV log for the batch. An ESP32 board with a CH340 serial
chip takes about 11 seconds, an Uno R4 Minima about 5.

It handles these boards:

- ESP32, ESP32-S3, ESP32-C3 and ESP32-C6 boards
- Arduino Uno and Nano (ATmega328P), with the new or the old bootloader
- Arduino Pro Mini 5 V, through a USB serial adapter
- Arduino Mega 2560
- Arduino Uno R4 Minima (RA4M1)

The Leonardo and the Pro Micro (ATmega32U4) are not handled yet.

After a run the board keeps hello world: the LED blinks (2 s on, 1 s off) and the
serial port prints the chip and its details at 115200 baud.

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
[`src/adapters/requirements.txt`](src/adapters/requirements.txt). It also
downloads [avrdude](https://github.com/avrdudes/avrdude) 8.3, checked against
its hash in [`src/adapters/avrdudeDownload.ts`](src/adapters/avrdudeDownload.ts).
avrdude has no build for Apple silicon, so on those Macs it comes from this
repo's `avrdude-v8.3` release, built from source by
`.github/workflows/avrdude.yml` on the `build/avrdude-arm64` branch. For the
Uno R4 it downloads Arduino's [dfu-util](https://github.com/arduino/dfu-util)
0.11-arduino6, checked against its hash in
[`src/adapters/dfuUtilDownload.ts`](src/adapters/dfuUtilDownload.ts).

That takes a minute once; after that it starts at once, without internet. Run
`flashbench --prepare` to do it ahead of time, for a bench without internet. It
ends with the versions it got ready, such as
`flashbench is ready: esptool 5.3.1, avrdude 8.3, dfu-util 0.11-arduino6`.
Everything goes in one cache folder (`~/Library/Caches/flashbench`,
`~/.cache/flashbench` or `%LOCALAPPDATA%\flashbench`; set `FLASHBENCH_CACHE` to
use another).

On Linux your user needs to be in the `dialout` group (`uucp` on Arch) to use
serial ports; the installer says so when you are not. On Windows, a board with a
CH340 or CP210x chip needs its driver, which Windows Update usually installs
when you plug it in.

The Uno R4 takes its sketch over USB DFU, not over its serial port, and that
needs one more step:

- On Windows, dfu-util needs the WinUSB driver for the board, which Windows
  does not install by itself. Add the "Arduino UNO R4 Boards" in the Arduino
  IDE's boards manager once: that installs it. Without it flashbench says
  `no WinUSB driver for the board's DFU interface`.
- On Linux, dfu-util needs access to the board's USB device. Add the rule the
  Arduino IDE uses, then plug the board in again:

  ```
  echo 'SUBSYSTEMS=="usb", ATTRS{idVendor}=="2341", MODE:="0666"' | sudo tee /etc/udev/rules.d/60-arduino-renesas.rules
  sudo udevadm control --reload-rules && sudo udevadm trigger
  ```

  Without it flashbench says `no permission to open the board's USB device`.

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

`--firmware` takes a folder with your own images, one for every chip:
`hello-world-<chip>.bin` for the ESP32 chips and the RA4M1, and
`hello-world-<chip>.hex` for the AVR chips. See
[firmware/README.md](firmware/README.md) for the names and what they need to
print. Set `FLASHBENCH_ESPTOOL`, `FLASHBENCH_AVRDUDE` or `FLASHBENCH_DFU_UTIL` to
use another esptool, avrdude or dfu-util.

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
| `no-connection` | no board kind answered on the port                     |
| `unknown-chip`  | flashbench has no hello world for this chip            |
| `write-failed`  | writing hello world failed                             |
| `chip-mismatch` | hello world names another chip than flashbench found   |
| `no-output`     | the board sent nothing after the write                 |
| `boot-loop`     | the board restarts over and over                       |
| `crash`         | the board crashed, for example with a Guru Meditation  |
| `brownout`      | the board's power dropped while it started             |
| `download-mode` | the board waits in download mode, as if BOOT is held   |
| `other-output`  | the board sent something, but not hello world's answer |

The last six come from what the board sent while flashbench waited for hello
world. The screen shows the newest problem at the bottom, followed by what the
board, esptool, avrdude or dfu-util said, such as `load partition table error`.

## How it finds boards

pyserial lists the serial ports and their USB ids four times a second, on every
system. The USB id says which boards a port can hold:

| USB vendor               | Boards                                       |
| ------------------------ | -------------------------------------------- |
| Arduino (`2341`, `2a03`) | the Uno, Uno R4 or Mega its product id names |
| CH340, CP210x, FTDI      | an ESP32, Uno, Nano, Pro Mini or Mega        |
| Espressif (`303a`)       | an ESP32-S3, C3 or C6 on its own USB         |

Other ports are left alone. A port that disappears counts as unplugged at once,
so a board swapped for another is tested too. A native USB port that drops off
during a run, or for 3 seconds after it while the board restarts, is kept. A
port that shows up in its USB socket in that time belongs to the same board,
even at another address.

The Uno R4's sketch has a DFU interface next to its serial port. flashbench
asks it to restart into its bootloader, which has no serial port, waits until
dfu-util lists the bootloader with the board's serial number, writes hello
world, and waits for the serial port to come back in the same USB socket. That
takes about 3 seconds.

On a port that can hold several boards, flashbench tries them in turn until one
answers: esptool for an ESP32, then avrdude for the Uno's bootloader (115200
baud), the old Nano and Pro Mini bootloader (57600 baud) and the Mega's (115200
baud). The board that passed last in the batch goes first, so in a batch of one
kind every board after the first answers at the first try. esptool takes
several seconds to give up on a board that is no ESP32. avrdude is stopped when
no bootloader answered within 2.5 seconds; a bootloader answers in about 1.2.

The serial port opens with DTR and RTS off on USB serial chip boards. With them
on, some boards (the ESPduino-32, for one) stay in reset.

## Layout

- `src/core`: the rules, with no process or terminal code. `boardRun.ts` tests
  one board, `tester.ts` watches the ports, `boardKinds.ts` holds the boards
  flashbench knows and how to reach each one's bootloader, `usbDevices.ts`
  which boards a USB id can hold, `greeting.ts` reads hello world's answer,
  `bootOutput.ts` reads why a board did not answer, `handover.ts` writes a
  board through a bootloader that has no serial port, `ports.ts` holds the
  interfaces the adapters fill in.
- `src/adapters`: uv, the Python environment (`pythonEnvironment.ts`, from
  `requirements.txt`), esptool, avrdude (`avrdude.ts`, downloaded by
  `avrdudeDownload.ts`), dfu-util (`dfuUtil.ts`, downloaded by
  `dfuUtilDownload.ts`), the port list and serial through pyserial
  (`serial_helper.py`), the images and the log file.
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
bun run firmware:build # rebuild images/ (needs arduino-cli; esp32 3.3.13, arduino:avr 1.8.8,
                       # arduino:renesas_uno 1.6.0)
bun run firmware:check # fails when images/ is older than the sketch
bun run requirements:compile # pin src/adapters/requirements.in into requirements.txt
bun run requirements:check   # fails when requirements.txt doesn't match requirements.in
```

A tag `v<version>` builds every platform and publishes a release.

## License

MIT
