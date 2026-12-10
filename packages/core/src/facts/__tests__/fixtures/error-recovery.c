#include <stdio.h>

/* Reproduces the GNU sed idiom that breaks tree-sitter-c: a #if/#else/#endif
 * whose branches contain an `if (...) {` with the closing brace AFTER the
 * #endif. The parser recovers most functions inside the resulting ERROR node,
 * but a naive extractor that skips ERROR nodes loses them entirely. */

static void
do_thing (int len)
{
  for (; len--; ) {
      char buf[4];
      buf[0] = 0;
#if defined FOO || defined BAR
      if (is_cond (*buf)) {
#else
      if (is_cond2 (*buf)) {
#endif
          thing ();
      }
      other ();
  }
  done ();
}

void after_error_region (void) {
  tail ();
}