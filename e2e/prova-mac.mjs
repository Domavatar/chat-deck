// Prova da 0.8: o app empacotado, num Mac descartável, com o Claude de mentira no lugar do de verdade.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { env, execPath, exit } from 'node:process'
import { setTimeout as espera } from 'node:timers/promises'
import { chromium } from '@playwright/test'

if (!env.GITHUB_ACTIONS) throw new Error('Só numa máquina descartável: troca o claude da pessoa.')
const raiz = mkdtempSync(join(tmpdir(), 'prova-'))
const local = join(homedir(), '.local', 'bin')
mkdirSync(local, { recursive: true })
// Só o shell de login conhece esta pasta: se o chat abre, o app leu o PATH dele.
const soDoShell = join(raiz, 'bin')
mkdirSync(soDoShell)
symlinkSync(execPath, join(soDoShell, 'node-da-pessoa'))
for (const arquivo of ['.zprofile', '.bash_profile']) appendFileSync(join(homedir(), arquivo), `\nexport PATH="${soDoShell}:$PATH"\necho oi\n`)
// Um filho no mesmo grupo e um neto em outro, como os comandos que o Claude roda.
writeFileSync(
  join(local, 'claude'),
  `#!/bin/sh
if [ "$1" != "-p" ] && [ "$1" != "auth" ]; then
  sleep 98765 &
  node-da-pessoa -e "require('child_process').spawn('sleep',['98766'],{detached:true,stdio:'ignore'});setInterval(()=>{},1000)" &
fi
exec node-da-pessoa "${resolve('e2e/claude-de-mentira.mjs')}" "$@"
`,
)
chmodSync(join(local, 'claude'), 0o755)

const vivos = () => execFileSync('/bin/ps', ['-axo', 'command=']).toString().split('\n').filter((linha) => /9876[56]|claude-de-mentira/.test(linha)).length
const ate = async (nome, condicao, prazo = 40_000) => {
  for (const fim = Date.now() + prazo; Date.now() < fim; await espera(250)) {
    if (await condicao()) return console.log(`ok    ${nome}`)
  }
  throw new Error(`falhou: ${nome}`)
}

const app = spawn('dist/mac-arm64/Chat Deck.app/Contents/MacOS/Chat Deck', [`--user-data-dir=${raiz}/dados`, '--remote-debugging-port=9333', '--use-mock-keychain'], {
  stdio: 'inherit',
  // O PATH que o Finder dá.
  env: { ...env, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', CENTRAL_TESTE: raiz, CLAUDE_CONFIG_DIR: join(raiz, 'claude') },
})
let falhou = false
try {
  let navegador
  await ate('o app empacotado abre', async () => (navegador = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null)) !== null)
  let tela
  await ate('a janela aparece', async () => (tela = navegador.contexts()[0]?.pages()[0]) !== undefined)
  const estado = () => tela.evaluate(() => window.central.estado())
  const card = async (id) => (await estado()).cards.find((c) => c.id === id)
  const cria = (nome) => tela.evaluate(([n, pasta]) => window.central.criarCard({ nome: n, pasta, modelo: null, modoPermissao: 'default', sessaoId: null }), [nome, raiz])
  const parado = async (id) => (await card(id)).atividade === 'parado'

  const a = await cria('Alfa')
  try {
    await ate('o terminal abre e o aviso de início chega pelo curl', () => parado(a))
  } finally {
    console.log(JSON.stringify(await card(a)))
  }
  await tela.evaluate((id) => window.central.escrever(id, 'oi\r'), a)
  await ate('o chat responde', async () => (await card(a)).ultimaFrase === 'ouvi: oi')
  await ate('os quatro processos do chat estão vivos', () => vivos() >= 4)
  await tela.evaluate((id) => window.central.dormir(id), a)
  await ate('dormir encerra a árvore inteira', () => vivos() === 0)

  const b = await cria('Beta')
  await ate('outro chat abre', () => parado(b))
  await tela.screenshot({ path: 'prova.png' }).catch(() => undefined)
  // A máquina pode negar estes pedidos entre programas; por isso só informam.
  const tenta = (nome, faz, condicao) => Promise.resolve().then(faz).then(() => ate(nome, condicao, 20_000)).catch((erro) => console.log(`info  ${nome}: ${erro.message.split('\n')[0]}`))
  const janelas = () => navegador.contexts()[0].pages().length
  await tela.close()
  await ate('fechar a janela mantém o chat', () => janelas() === 0 && vivos() >= 4)
  await tenta('abrir de novo pelo sistema reabre a janela', () => execFileSync('/usr/bin/open', [resolve('dist/mac-arm64/Chat Deck.app')]), () => janelas() === 1)
  await tenta('sair pelo sistema encerra os chats e o app', () => execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to tell (first process whose unix id is ${app.pid}) to keystroke "q" using command down`]), () => vivos() === 0 && app.exitCode !== null)
} catch (erro) {
  falhou = true
  console.log(erro.message)
} finally {
  app.kill('SIGKILL')
}
exit(falhou ? 1 : 0)
