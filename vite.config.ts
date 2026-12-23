import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  test: { testTimeout: 60000 },
  build: { chunkSizeWarningLimit: 1000 },
});
