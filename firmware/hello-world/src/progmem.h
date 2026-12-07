#pragma once

// avr copies every string literal into its small ram unless it is marked to stay in
// flash, and then reads it with the _P functions. The esp32 and renesas cores define
// these as the plain ones; on the host they are defined here the same way, for the tests
#if defined(__AVR__) || defined(ARDUINO_ARCH_RENESAS)
#include <avr/pgmspace.h>
#elif defined(ARDUINO)
#include <pgmspace.h>
#else
#include <stdio.h>
#include <string.h>
#define PROGMEM
#define PGM_P const char*
#define PSTR(text) (text)
#define snprintf_P snprintf
#define strncpy_P strncpy
#define strcmp_P strcmp
#define memcpy_P memcpy
#endif
