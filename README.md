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

## Requirements

- Node 24 or later
- [arduino-cli](https://arduino.github.io/arduino-cli/latest/installation/), for
  the serial monitor
- [uv](https://docs.astral.sh/uv/), to run esptool 5.3.1 through `uvx`

Without uv, flashbench uses the esptool that comes with the arduino-cli esp32
core. That one unpacks itself on every start and adds about 3 seconds per call.
Set `FLASHBENCH_ESPTOOL` to use another esptool.

## Use

```
npm install
npm start
```

Name the batch, press Enter, and plug in boards. Press `q` to quit.

```
node src/main.ts [options]

  --firmware <dir>  hello world images to write (default: the bundled ones)
  --logs <dir>      where the batch logs go (default: ~/flashbench-logs)
  --help            show this help
```

`--firmware` takes a folder with your own `hello-world-<chip>.bin` images; see
[firmware/README.md](firmware/README.md) for what they need to print.

If a native USB board (S3, C3, C6) is not found, hold BOOT while plugging it in.
Close the Arduino IDE serial monitor and other serial tools: they hold the port.

## Log

One CSV file per batch, named after the batch and the date:

```
time,batch,port,chip,mac,flash_mb,result,problems
```

`result` is `passed` or `failed`.

## How it finds boards

On macOS and Linux it reads the device names in `/dev` four times a second:
`usbserial` and friends are a USB serial chip such as a CH340, `usbmodem` and
`ttyACM` are the chip's own USB. A port that disappears counts as unplugged at
once, so a board swapped for another is tested too. A native USB port that
drops off during a run, or for 3 seconds after it while the board restarts, is
kept. On Windows it asks `arduino-cli board list`.

The serial monitor opens with DTR and RTS off on USB serial chip boards. With
them on, some boards (the ESPduino-32, for one) stay in reset.

## Layout

- `src/core`: the rules, with no process or terminal code. `boardRun.ts` tests
  one board, `tester.ts` watches the ports, `greeting.ts` reads hello world's
  answer, `ports.ts` holds the interfaces the adapters fill in.
- `src/adapters`: arduino-cli (ports and serial monitor), esptool, the image
  folder and the log file.
- `src/ui`: the screen, drawn with [tui](https://github.com/vercel-labs/tui).
- `src/main.ts`: options and wiring.
- `firmware/hello-world`: the sketch; `images/` holds its builds.

Serial goes through `arduino-cli monitor` rather than the `serialport` package,
so there are no native addons.

## Development

```
npm test               # app tests
npm run lint
npm run typecheck
npm run firmware:test  # firmware helpers, with the system C++ compiler
npm run firmware:build # rebuild images/ (arduino-cli, esp32 core 3.3.13)
npm run firmware:check # fails when images/ is older than the sketch
```

## License

MIT
