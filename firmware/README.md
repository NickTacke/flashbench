# Firmware

`hello-world` is the sketch flashbench writes to every board. `build.sh` builds
it for each chip into `images/` with its own arduino-cli setup (in
`~/.cache/flashbench-arduino`, or `FLASHBENCH_CLI_HOME`), so an Arduino IDE
install is left alone. `images/build-info.json` records the core, the board
options and a hash of the sources; `npm run firmware:check` compares that hash.

## Images

One merged image per chip, written at offset 0:

| File                      | Chip     |
| ------------------------- | -------- |
| `hello-world-esp32.bin`   | ESP32    |
| `hello-world-esp32s3.bin` | ESP32-S3 |
| `hello-world-esp32c3.bin` | ESP32-C3 |
| `hello-world-esp32c6.bin` | ESP32-C6 |

The core pads a merged image to the full flash size. `build.sh` cuts it after
the app, which makes writing several times faster.

## What a sketch must do

To pass a board, flashbench sends `info` and a newline at 115200 baud every
second and waits up to 8 seconds for a line like this:

```
  Chip      ESP32-S3
```

That is: the word `Chip`, then the chip model as one word. flashbench compares
the model's family with what esptool found. Your own images (`--firmware`) only
need to answer `info` with that line; the rest of the output is free.

The S3, C3 and C6 builds print on the chip's own USB (`CDCOnBoot=cdc`) and on
UART0, so the greeting shows up on either port.

## Tests

`src/greeting.h` holds the formatting and the command reader. `tests/run.sh`
compiles `tests/greeting_test.cpp` with the system compiler and runs it.
