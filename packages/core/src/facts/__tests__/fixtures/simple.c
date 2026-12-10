#include <stdio.h>

#define MAX 10

/* A multi-line helper with a comment inside.  */
static int
helper(int n)
{
    /* doubled for coverage */
    return n + MAX;
}

int main(void)
{
    /* comment in main */
    return helper(1);
}