import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@core': path.resolve(import.meta.dirname, './src/core'),
      '@domain': path.resolve(import.meta.dirname, './src/domain'),
      '@data': path.resolve(import.meta.dirname, './src/data'),
      '@presentation': path.resolve(import.meta.dirname, './src/presentation'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
