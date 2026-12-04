import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const engineDir = fileURLToPath(new URL('./src/engine', import.meta.url));

export default defineConfig({
  // GitHub Pages serves the demo from /<repo>/; the Pages workflow sets JUNXEL_BASE.
  base: process.env.JUNXEL_BASE ?? '/',
  resolve: {
    alias: [
      { find: /^junxel$/, replacement: `${engineDir}/index.ts` },
      { find: /^junxel\/(.*)$/, replacement: `${engineDir}/$1` },
    ],
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
  test: {
    // tests/sim is empty until M5.
    passWithNoTests: true,
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node' },
      },
      {
        extends: true,
        test: { name: 'sim', include: ['tests/sim/**/*.test.ts'], environment: 'node' },
      },
    ],
  },
});
