import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const reuseExternalServer = process.env.FRONTEND_E2E_EXTERNAL === '1';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    ...devices['Desktop Chrome'],
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev',
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    url: 'http://127.0.0.1:5173',
    timeout: 180_000,
    reuseExistingServer: reuseExternalServer,
  },
});
