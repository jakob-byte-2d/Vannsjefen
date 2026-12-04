#include <stdio.h>
#include <string.h>

/* WASI har ikke mkstemp. SWMM bruker den bare til å lage et unikt filnavn. */
static unsigned tempCounter = 0;

int mkstemp(char *name)
{
    size_t n = strlen(name);
    char digits[7];
    if (n < 6) return -1;
    snprintf(digits, sizeof digits, "%06u", tempCounter++ % 1000000u);
    memcpy(name + n - 6, digits, 6);
    return -1;
}
