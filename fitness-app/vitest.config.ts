import { defineConfig } from 'vitest/config';

// Tests have their own config so that a test run does not load the PWA plugin
// in vite.config.ts.
export default defineConfig({
  test: {
    // Tests sit next to the code they test. They run in Vitest's default "node"
    // environment, which has no DOM, localStorage or IndexedDB.
    include: ['src/**/*.test.ts'],

    // Pins the time zone for the whole run; vitest.global-setup.ts says why.
    // The first test in src/utils/dateHelpers.test.ts fails if the zone is not
    // in force.
    globalSetup: ['./vitest.global-setup.ts'],
  },
});
