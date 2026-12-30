import { expect, it } from 'vitest'
import { mesmaPasta, nomeDaPasta } from './regras'

it('no Windows valem as duas barras, sem distinguir maiúsculas', () => {
  expect(mesmaPasta('C:\\Loja\\Site\\', 'c:/loja//site')).toBe(true)
  expect(mesmaPasta('C:\\loja', 'C:\\loja2')).toBe(false)
  expect(nomeDaPasta('C:\\loja/site\\')).toBe('site')
})

it('no Mac só a barra comum separa, e maiúsculas e a forma do acento não distinguem', () => {
  expect(mesmaPasta('/Users/ana/Loja/', '/users/ana//loja')).toBe(true)
  expect(mesmaPasta('/Users/ana/Área', '/Users/ana/A\u0301rea')).toBe(true)
  expect(mesmaPasta('/Users/ana/a\\b', '/Users/ana/a/b')).toBe(false)
  expect([mesmaPasta('/', '//'), mesmaPasta('/', '/Users')]).toEqual([true, false])
  expect(nomeDaPasta('/Users/ana/a\\b/')).toBe('a\\b')
})
