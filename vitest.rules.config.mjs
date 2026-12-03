// Separate vitest config for emulator-backed security-rules tests.
// `npm run test:rules` — requires the Firestore emulator:
//   npx firebase emulators:start --only firestore
// Skips automatically when the emulator is not reachable.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/rules/**/*.test.js'],
    // Long timeouts: the emulator can be slow to warm up.
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
