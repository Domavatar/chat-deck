import { expect, it } from 'vitest'
import { mantemAsDaEpoca } from './importacao'
import { descendentes, entreMarcas, juntarPath, lerInicios } from './sistema'

it('a árvore leva os netos em qualquer ordem da lista, e só eles', () => {
  expect(descendentes('  30 20\n    1 0\n   20 10\n   10 1\n  40 1\n', [10]).sort()).toEqual([10, 20, 30])
  expect(descendentes('1 0\n', [99])).toEqual([99])
})

it('lê do ps quando cada processo nasceu', () => {
  const inicios = lerInicios('    1 Mon Dec  7 09:00:00 2026    \n 4812 Wed Dec 30 17:17:05 2026\n')
  expect([...inicios]).toEqual([
    [1, new Date(2026, 11, 7, 9).getTime()],
    [4812, new Date(2026, 11, 30, 17, 17, 5).getTime()],
  ])
})

it('pid que nasceu depois da sessão é de outro programa', () => {
  const sessao = (pid: number, startedAt?: number) => ({ pid, sessionId: `s${pid}`, startedAt })
  const inicios = new Map([[1, 100_000], [2, 100_000], [3, 100_000]])
  expect(mantemAsDaEpoca(inicios, [sessao(1, 101_000), sessao(2, 50_000), sessao(3), sessao(4, 101_000)])).toEqual(new Set(['s1', 's3']))
})

it('acha o PATH no meio do que o shell escreve', () => {
  expect(entreMarcas('Bem-vinda!\n__CENTRAL_PATH__\n/opt/x:/usr/bin\n__CENTRAL_PATH__\ntchau')).toBe('/opt/x:/usr/bin')
  expect(entreMarcas('__CENTRAL_PATH__\n__CENTRAL_PATH__\n')).toBeNull()
  expect(entreMarcas('')).toBeNull()
})

it('junta o PATH na ordem da pessoa, sem repetir nem aceitar pasta relativa', () => {
  expect(juntarPath('/opt/node/bin:.:/usr/bin', '/usr/bin:/bin', '/Users/ana')).toBe('/opt/node/bin:/usr/bin:/bin:/Users/ana/.local/bin:/opt/homebrew/bin:/usr/local/bin')
  expect(juntarPath(null, undefined, '/Users/ana')).toBe('/Users/ana/.local/bin:/opt/homebrew/bin:/usr/local/bin')
})
