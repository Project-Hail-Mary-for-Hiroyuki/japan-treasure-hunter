import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const testData = mkdtempSync(path.join(os.tmpdir(), 'jth-e2e-'));
import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: 'http://127.0.0.1:4317',
    channel: 'chrome',
    viewport: { width: 1440, height: 1100 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run start',
    env: {
      JTH_DATA_DIR: testData,
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_OPTIONS: '--require ./e2e/fixtures/ebay-preload.cjs',
    },
    url: 'http://127.0.0.1:4317',
    reuseExistingServer: false,
    timeout: 30000,
  },
});
