import { defineConfig } from 'tsup';

export default defineConfig([
  // Core + framework sub-exports — ESM + CJS.
  // Built together with code splitting so that every entry shares a single
  // manager. Separate builds would each get their own overlay stack.
  {
    entry: {
      index: 'src/index.ts',
      'react/index': 'src/react/index.ts',
      'vue/index': 'src/vue/index.ts',
      'svelte/index': 'src/svelte/index.ts',
    },
    format: ['esm', 'cjs'],
    splitting: true,
    dts: true,
    clean: true,
    minify: true,
    sourcemap: true,
    target: 'es2020',
    external: ['react', 'vue'],
  },
  // UMD/IIFE for CDN — single global `BackDismiss`
  {
    entry: { 'back-dismiss.min': 'src/index.ts' },
    format: ['iife'],
    globalName: 'BackDismissLib',
    minify: true,
    sourcemap: true,
    target: 'es2020',
    platform: 'browser',
    outExtension() {
      return { js: '.js' };
    },
    footer: {
      // Expose BackDismiss directly on window for CDN usage
      js: 'if(typeof window!=="undefined"){window.BackDismiss=BackDismissLib.BackDismiss;}',
    },
  },
]);
