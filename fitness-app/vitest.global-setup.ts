// The one time zone every test runs in, whatever the machine is set to.
//
// Dates in this app are local calendar days, and the bugs worth catching are
// the ones where a UTC date is used instead. In UTC the two are always the
// same day, so on a UTC machine (the pull request checks run on one) such a bug
// cannot fail a test. Los Angeles is 7 or 8 hours behind UTC and has daylight
// saving, so both kinds of edge exist there.
const TEST_TIME_ZONE = 'America/Los_Angeles';

// Vitest calls this once, in its own process, before it starts any worker.
// Node re-reads TZ when it is assigned. Worker threads share this process's
// environment and child processes copy it when they start, so the zone reaches
// tests under either pool (--pool=threads or the default forks).
//
// Setting `test.env.TZ` in vitest.config.ts instead is not enough: under
// --pool=threads the tests still ran in the machine's zone.
export default function setup(): void {
  process.env.TZ = TEST_TIME_ZONE;
}
