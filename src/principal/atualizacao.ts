import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export interface Atualizacao {
  versao: string
  arquivo: string
  sha512: string
}

function maisNova(a: string, b: string): boolean {
  const [x, y] = [a, b].map((versao) => versao.split('.').map(Number)) as [number[], number[]]
  const i = x.findIndex((parte, n) => parte !== y[n])
  return i >= 0 && x[i]! > y[i]!
}

/** Lê o `latest.yml` que o electron-builder grava ao lado do instalador. */
export async function procurarAtualizacao(pasta: string, atual: string): Promise<Atualizacao | null> {
  const texto = await readFile(join(pasta, 'latest.yml'), 'utf8').catch(() => '')
  const versao = /^version: (\d+\.\d+\.\d+)\r?$/m.exec(texto)?.[1]
  // Só um nome de arquivo: um caminho aqui apontaria para fora da pasta.
  const nome = /^path: ([\w.-]+\.exe)\r?$/m.exec(texto)?.[1]
  const sha512 = /^sha512: ([\w+/=]+)\r?$/m.exec(texto)?.[1]
  return versao && nome && sha512 && maisNova(versao, atual) ? { versao, arquivo: join(pasta, nome), sha512 } : null
}

export async function estaInteiro({ arquivo, sha512 }: Atualizacao): Promise<boolean> {
  const conteudo = await readFile(arquivo).catch(() => null)
  return conteudo !== null && createHash('sha512').update(conteudo).digest('base64') === sha512
}
