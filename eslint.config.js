import js from '@eslint/js'
import ts from 'typescript-eslint'

const proibe = (...group) => ({ 'no-restricted-imports': ['error', { patterns: [{ group, message: 'O nucleo só tem regra pura: receba o dado pronto.' }] }] })

export default ts.config(
  { ignores: ['node_modules', 'out', 'dist', '.nodeterm', 'electron.vite.config.ts.*'] },
  js.configs.recommended,
  ts.configs.recommended,
  { files: ['src/nucleo/**'], ignores: ['**/*.test.ts'], rules: proibe('node:*', 'electron', 'node-pty', 'react', '../dados/*', '../claude/*', '../principal/*', '../janela/*') },
)
