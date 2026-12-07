"""Serial access for flashbench, through pyserial.

check            exit at once, which shows that python and pyserial work
ports            print the USB serial ports with their USB vendor and product id,
                 location and serial number, as a JSON line whenever they change
monitor PORT DTR RTS
                 open PORT at 115200 baud with DTR and RTS on (1) or off (0),
                 pass stdin on to the board and print what the board sends
"""

import json
import sys
import threading
import time

import serial
from serial.tools import list_ports

BAUD_RATE = 115200
POLL_SECONDS = 0.25


def usb_ports():
    return sorted(
        (
            {
                "address": port.device,
                "vid": port.vid,
                "pid": port.pid,
                "location": port.location,
                "serial": port.serial_number,
            }
            for port in list_ports.comports()
            if port.vid is not None
        ),
        key=lambda port: port["address"],
    )


def watch_ports():
    last = None
    while True:
        current = usb_ports()
        if current != last:
            print(json.dumps(current), flush=True)
            last = current
        time.sleep(POLL_SECONDS)


def forward_stdin(connection):
    for line in sys.stdin.buffer:
        connection.write(line)


def monitor(address, dtr, rts):
    connection = serial.Serial()
    connection.port = address
    connection.baudrate = BAUD_RATE
    connection.timeout = POLL_SECONDS
    # set before open, so a board wired to them is not reset on open
    connection.dtr = dtr == "1"
    connection.rts = rts == "1"
    try:
        connection.open()
    except serial.SerialException as error:
        print(f"open {address}: {error}", file=sys.stderr, flush=True)
        sys.exit(2)

    threading.Thread(target=forward_stdin, args=(connection,), daemon=True).start()
    try:
        while True:
            line = connection.readline()
            if line:
                sys.stdout.buffer.write(line)
                sys.stdout.buffer.flush()
    except serial.SerialException as error:
        print(f"read {address}: {error}", file=sys.stderr, flush=True)
        sys.exit(3)


def main():
    command = sys.argv[1:2]
    if command == ["check"]:
        return
    if command == ["ports"]:
        watch_ports()
    elif command == ["monitor"] and len(sys.argv) == 5:
        monitor(*sys.argv[2:5])
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
