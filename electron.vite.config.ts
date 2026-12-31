import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { rollupOptions: { input: 'src/principal/index.ts' } } },
  preload: { build: { rollupOptions: { input: 'src/preload/index.ts', output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: {
    root: 'src/janela',
    // As licenças do React e do xterm pedem que o texto delas acompanhe o app.
    build: { rollupOptions: { input: 'src/janela/index.html' }, license: { fileName: 'licencas.md' } },
    plugins: [react()],
  },
})
