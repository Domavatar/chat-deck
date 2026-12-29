import { defineConfig } from 'vitest/config'

// Com um processo por núcleo, os testes que leem disco esperam a vez além do prazo.
export default defineConfig({ test: { include: ['src/**/*.test.{ts,tsx}'], maxWorkers: 6 } })
