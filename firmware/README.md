# Firmware

`hello-world` is the sketch flashbench writes to every board. `build.sh` builds
it for each chip into `images/` with its own arduino-cli setup (in
`~/.cache/flashbench-arduino`, or `FLASHBENCH_CLI_HOME`), so an Arduino IDE
install is left alone. `images/build-info.json` records the cores, the board
options and a hash of the sources; `bun run firmware:check` compares that hash.

## Images

One image per chip:

| File                         | Chip       | Boards                  |
| ---------------------------- | ---------- | ----------------------- |
| `hello-world-esp32.bin`      | ESP32      |                         |
| `hello-world-esp32s3.bin`    | ESP32-S3   |                         |
| `hello-world-esp32c3.bin`    | ESP32-C3   |                         |
| `hello-world-esp32c6.bin`    | ESP32-C6   |                         |
| `hello-world-atmega328p.hex` | ATmega328P | Uno, Nano, Pro Mini 5 V |
| `hello-world-atmega2560.hex` | ATmega2560 | Mega 2560               |
| `hello-world-atmega32u4.hex` | ATmega32U4 | Leonardo, Pro Micro 5 V |
| `hello-world-ra4m1.bin`      | RA4M1      | Uno R4 Minima           |

An ESP32 image is a merged image, written at offset 0. The core pads it to the
full flash size; `build.sh` cuts it after the app, which makes writing several
times faster.

An AVR image is the sketch alone in Intel HEX, written through the board's
bootloader, which stays on the board. The RA4M1 image is the sketch alone as a
plain binary, which dfu-util writes through the Uno R4's bootloader.

## What a sketch must do

To pass a board, flashbench sends `info` and a newline at 115200 baud every
second and waits up to 8 seconds for a line like this:

```
  Chip      ESP32-S3
```

That is: the word `Chip`, then the chip model as one word. flashbench compares
the model's family with the chip it read before writing. Your own images (`--firmware`) only
need to answer `info` with that line; the rest of the output is free.

The S3, C3 and C6 builds print on the chip's own USB (`CDCOnBoot=cdc`) and on
UART0, so the greeting shows up on either port.

## On AVR boards

The greeting has the same frame, heartbeat and `info` command. Its rows are
Chip, Clock, Flash, RAM and Uptime:

```
  Chip    ATmega328P
  Clock   16 MHz
  Flash   32 KB
  RAM     2 KB
  Uptime  0:00:01
```

The chip comes from the signature bytes in the chip itself, so a board with
another chip than the image was built for shows it. A chip the sketch has no
name for shows its signature in hex, such as `1E940B`. Clock, Flash and RAM are
what the image was built for.

The ATmega32U4 prints on its own USB port and never waits for it to open, so
the LED blinks without a computer too. A Pro Micro has no LED on pin 13.

The fixed text stays in flash (`F()`, `PSTR`), as an ATmega328P has 2 KB of
RAM. `src/progmem.h` makes those marks do nothing on the ESP32, the Uno R4 and
the host.

## On the Uno R4 Minima

The rows are the same as on an AVR board:

```
  Chip    R7FA4M1AB3CFM
  Clock   48 MHz
  Flash   256 KB
  RAM     32 KB
  Uptime  0:00:01
```

The chip is the part number Renesas wrote into the chip's flash information
area, so a board with another chip shows it. When those bytes hold no part
number, the row shows them in hex. Clock, Flash and RAM are what the image was
built for.

`Serial` is the chip's own USB port. Like on the ATmega32U4, nothing waits for it
to open; the R4 sends only while a computer has the port open.

## Tests

`src/greeting.h` holds the formatting and the command reader, `src/avr_chips.h`
the names of the AVR chips, `src/renesas_chip.h` the part number of a Renesas
chip. `tests/run.sh` compiles the tests in `tests/` with the system compiler and
runs them.
