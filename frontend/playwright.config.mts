import { defineConfig } from '@playwright/test';

const port = 5177;
const baseURL = `http://127.0.0.1:${port}`;
const previewCommand = `npm run preview -- --port ${port} --strictPort`;
const executablePath = process.env.FINEX_CHROMIUM_PATH;

export default defineConfig({
  testDir: './e2e',
  outputDir: '../.runtime/react-browser-results',
  use: {
    baseURL,
    contextOptions: { reducedMotion: 'reduce' },
    browserName: 'chromium',
    launchOptions: { executablePath },
  },
  webServer: {
    command: process.env.FINEX_USE_PREBUILT_FRONTEND === '1'
      ? previewCommand
      : `npm run build && ${previewCommand}`,
    url: `${baseURL}/react-preview/`,
  },
});
