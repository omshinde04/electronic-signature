import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3010',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      command: 'node src/server.js',
      cwd: '../backend',
      url: 'http://127.0.0.1:4010/health',
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        ...process.env,
        NODE_ENV: 'development',
        PORT: '4010',
        QUEUE_PREFIX: 'arobix-e2e',
        FRONTEND_URL: 'http://127.0.0.1:3010',
        CORS_ORIGINS: 'http://127.0.0.1:3010',
        EMAIL_DRIVER: 'smtp',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '10260',
        SMTP_SECURE: 'false',
      },
    },
    {
      command: 'npx next dev -p 3010',
      cwd: '.',
      url: 'http://127.0.0.1:3010',
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: 'http://127.0.0.1:4010',
        NEXT_DIST_DIR: '.next-e2e',
      },
    },
  ],
});
