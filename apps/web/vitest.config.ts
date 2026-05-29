import { defineConfig } from 'vitest/config';

// Minimal vitest config for the web app. The components ship under
// the React 17+ automatic JSX runtime — no `import React from
// 'react'` at the top of every file. esbuild's default in vitest is
// the classic transform, which fails with "React is not defined" the
// moment a test renders any JSX. Setting `jsx: 'automatic'` mirrors
// what Next.js does in production.
export default defineConfig({
  esbuild: {
    jsx: 'automatic',
  },
});
