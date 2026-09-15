import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/server/test/**/*.test.ts', 'apps/client/test/**/*.test.ts'],
    exclude: ['tests/e2e/**']
  }
});
