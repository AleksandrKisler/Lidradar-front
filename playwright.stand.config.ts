import { defineConfig, devices } from '@playwright/test'
import browserConfig from './playwright.config'

export default defineConfig({
  ...browserConfig,
  projects: [
    {
      // Реальный стенд: детерминированные проверки без повторов и без артефактов,
      // которые могли бы сохранить cookie сессии или содержимое переписок.
      name: 'stand',
      testMatch: /stand\/.*\.spec\.ts/,
      retries: 0,
      use: {
        ...devices['Desktop Chrome'],
        trace: 'off',
        video: 'off',
        screenshot: 'off',
      },
    },
  ],
})
