#include <stdlib.h>

#define SWAP(a, b) do { \
    int tmp_ = (a);     \
    (a) = (b);          \
    (b) = tmp_;         \
} while (0)

#ifdef LEGACY_PLATFORM
int legacy_init(void)
{
    return 1;
}

int legacy_run(int n)
{
    SWAP(n, 0);
    return n;
}
#else
int fallback_init(void)
{
    return 0;
}
#endif

#define COMBINED(a) (a##MAX)

int main(void)
{
    return 0;
}