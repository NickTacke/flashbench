#!/usr/bin/env bash
# Runs the host tests of the firmware headers with the system compiler.
set -euo pipefail
cd "$(dirname "$0")"
build=$(mktemp -d)
trap 'rm -rf "$build"' EXIT
cxx=${CXX:-c++}
flags=(-std=c++11 -Wall -Wextra -Werror -pedantic -fsanitize=undefined)
for test in greeting_test avr_chips_test renesas_chip_test; do
  "$cxx" "${flags[@]}" "$test.cpp" -o "$build/$test"
  "$build/$test"
done
