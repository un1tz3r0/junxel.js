import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

const engineDir = fileURLToPath(new URL('./src/engine', import.meta.url));
// The geo submodule (vendor/geo) is a development-time reference, used only as a test
// oracle (docs/SPEC.md §3). It must never reach the dev server or a build. ESLint forbids
// importing it from src/; this plugin also fails the build if anything resolves to it.
const geoEntry = fileURLToPath(new URL('./vendor/geo/src/index.js', import.meta.url));
const inVitest = !!process.env.VITEST;
const isGeo = (id: string) =>
  /^@geo\/paths(\/|$)/.test(id) || /(^|[\\/])vendor[\\/]geo([\\/]|$)/.test(id);

const forbidGeo: Plugin = {
  name: 'junxel:forbid-geo',
  enforce: 'pre',
  resolveId(id, importer) {
    if (isGeo(id)) {
      this.error(
        `geo is a reference only and cannot be part of the build: "${id}" imported from ${importer ?? '?'}. Port the code into src/ (docs/SPEC.md §3).`,
      );
    }
    return null;
  },
};

export default defineConfig({
  // GitHub Pages serves the demo from /<repo>/; the Pages workflow sets JUNXEL_BASE.
  base: process.env.JUNXEL_BASE ?? '/',
  plugins: inVitest ? [] : [forbidGeo],
  resolve: {
    alias: [
      { find: /^junxel$/, replacement: `${engineDir}/index.ts` },
      { find: /^junxel\/(.*)$/, replacement: `${engineDir}/$1` },
      ...(inVitest ? [{ find: /^@geo\/paths$/, replacement: geoEntry }] : []),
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
