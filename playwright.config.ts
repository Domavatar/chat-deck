import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'e2e', timeout: 120_000, workers: 2, fullyParallel: true, forbidOnly: true })
