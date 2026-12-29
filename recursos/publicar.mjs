// Entrega o instalador recém-gerado ao app desta máquina, que avisa e atualiza no clique.
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { env } from 'node:process'

const pasta = join(env.APPDATA, 'central-de-chats', 'atualizacao')
const descricao = readFileSync('dist/latest.yml', 'utf8')
const versao = /^version: (.+)$/m.exec(descricao)[1].trim()
rmSync(pasta, { recursive: true, force: true })
mkdirSync(pasta, { recursive: true })
copyFileSync(`dist/Central de chats Setup ${versao}.exe`, join(pasta, /^path: (.+)$/m.exec(descricao)[1].trim()))
// Por último: é este arquivo que faz o app avisar.
copyFileSync('dist/latest.yml', join(pasta, 'latest.yml'))
