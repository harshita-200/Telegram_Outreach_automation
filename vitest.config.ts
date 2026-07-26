import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Each test file gets its own process so the in-memory SQLite instances
    // never bleed into one another.
    pool: 'forks',
    testTimeout: 20_000,
  },
});
