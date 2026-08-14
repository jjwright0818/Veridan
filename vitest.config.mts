import { defineConfig } from 'vitest/config';

// Minimal smoke-test config — pure-function unit tests only (see
// AUDIT.md). No jsdom/browser environment, no live Supabase/OpenAI: the
// suite this backs deliberately never imports a route handler or DB
// client, so plain Node is enough. resolve.tsconfigPaths resolves the
// app's own "@/*" import alias the same way Next.js does, without
// duplicating it here by hand.
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
});
