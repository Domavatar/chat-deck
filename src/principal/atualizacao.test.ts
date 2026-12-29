import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { estaInteiro, procurarAtualizacao } from './atualizacao'

let pasta: string
beforeEach(() => void (pasta = mkdtempSync(join(tmpdir(), 'central-atualizacao-'))))
afterEach(() => rmSync(pasta, { recursive: true, force: true }))

function publica(versao: string, nome = 'Central-Setup.exe') {
  writeFileSync(join(pasta, 'Central-Setup.exe'), 'instalador')
  const sha512 = createHash('sha512').update('instalador').digest('base64')
  writeFileSync(join(pasta, 'latest.yml'), `version: ${versao}\nfiles:\n  - url: x.exe\n    sha512: outro\npath: ${nome}\nsha512: ${sha512}\n`)
}

it('só oferece versão mais nova, comparando número e não texto', async () => {
  expect(await procurarAtualizacao(pasta, '0.1.0')).toBeNull()
  publica('0.10.0')
  expect((await procurarAtualizacao(pasta, '0.9.3'))?.versao).toBe('0.10.0')
  expect(await procurarAtualizacao(pasta, '0.10.0')).toBeNull()
  expect(await procurarAtualizacao(pasta, '1.0.0')).toBeNull()
})

it('recusa caminho fora da pasta e arquivo que não confere', async () => {
  publica('9.0.0', '..\\outro.exe')
  expect(await procurarAtualizacao(pasta, '0.1.0')).toBeNull()
  publica('9.0.0')
  const achada = (await procurarAtualizacao(pasta, '0.1.0'))!
  expect(await estaInteiro(achada)).toBe(true)
  writeFileSync(achada.arquivo, 'cortado')
  expect(await estaInteiro(achada)).toBe(false)
})
