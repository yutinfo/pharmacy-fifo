#define _GNU_SOURCE
#include <dlfcn.h>
#include <fcntl.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

static volatile long *offset;
static int (*real)(clockid_t, struct timespec *);

__attribute__((constructor)) static void init(void) {
  char *name = getenv("CLOCK_FILE");
  int f = name ? open(name, O_RDONLY) : -1;
  real = dlsym(RTLD_NEXT, "clock_gettime");
  if (f < 0) return;
  void *p = mmap(0, sizeof(long), PROT_READ, MAP_SHARED, f, 0);
  if (p != MAP_FAILED) offset = p;
  close(f);
}

int clock_gettime(clockid_t c, struct timespec *t) {
  int r = real ? real(c, t) : syscall(SYS_clock_gettime, c, t);
  if (!r && offset && (c == CLOCK_REALTIME || c == CLOCK_REALTIME_COARSE)) t->tv_sec += *offset;
  return r;
}

time_t time(time_t *out) {
  struct timespec t;
  clock_gettime(CLOCK_REALTIME, &t);
  if (out) *out = t.tv_sec;
  return t.tv_sec;
}

int gettimeofday(struct timeval *v, void *zone) {
  struct timespec t;
  (void)zone;
  if (clock_gettime(CLOCK_REALTIME, &t)) return -1;
  v->tv_sec = t.tv_sec;
  v->tv_usec = t.tv_nsec / 1000;
  return 0;
}
