import { z } from 'zod'
import { RecusaDoCanal } from '../claude/canal'
import { configSchema, idSchema, mudancaDeCardSchema, novoCardSchema } from '../nucleo/contratos'
import type { CentralDeChats } from './central'

const tamanho = z.number().int().min(1).max(1000)

/** Todo pedido da janela passa por aqui: nome conhecido, dados no formato, erro sem detalhe interno. */
export function criarPedidos(central: CentralDeChats, escolherPasta: () => Promise<string | null>, aoConfigurar: () => void, atualizar: () => Promise<void>) {
  const um = <E extends z.ZodType>(esquema: E, faz: (dados: z.output<E>) => unknown) => ({ esquema, faz: faz as (dados: unknown) => unknown })
  const pedidos = {
    estado: um(z.tuple([]), () => central.estado()),
    criarCard: um(z.tuple([novoCardSchema]), ([novo]) => central.criarCard(novo)),
    mudarCard: um(z.tuple([idSchema, mudancaDeCardSchema]), ([id, mudanca]) => central.mudarCard(id, mudanca)),
    apagarCard: um(z.tuple([idSchema, z.boolean()]), ([id, comConversa]) => central.apagarCard(id, comConversa)),
    ligar: um(z.tuple([idSchema, idSchema]), ([a, b]) => central.ligar(a, b)),
    desligar: um(z.tuple([idSchema, idSchema]), ([a, b]) => central.desligar(a, b)),
    acordar: um(z.tuple([idSchema]), ([id]) => central.acordar(id)),
    dormir: um(z.tuple([idSchema]), ([id]) => central.dormir(id)),
    abrirTerminal: um(z.tuple([idSchema, tamanho, tamanho]), ([id, colunas, linhas]) => central.abrirTerminal(id, colunas, linhas)),
    fecharTerminal: um(z.tuple([idSchema]), ([id]) => central.fecharTerminal(id)),
    escrever: um(z.tuple([idSchema, z.string().max(5_000_000)]), ([id, dados]) => central.escrever(id, dados)),
    redimensionar: um(z.tuple([idSchema, tamanho, tamanho]), ([id, colunas, linhas]) => central.redimensionar(id, colunas, linhas)),
    escolherPasta: um(z.tuple([]), escolherPasta),
    configurar: um(z.tuple([configSchema]), ([config]) => {
      central.configurar(config)
      aoConfigurar()
    }),
    importarDoNodeterm: um(z.tuple([]), () => central.importarDoNodeterm()),
    atualizar: um(z.tuple([]), atualizar),
  }

  return async (nome: unknown, dados: unknown): Promise<unknown> => {
    if (typeof nome !== 'string' || !Object.hasOwn(pedidos, nome)) throw new Error('Pedido desconhecido.')
    const { esquema, faz } = pedidos[nome as keyof typeof pedidos]
    const lidos = esquema.safeParse(dados)
    if (!lidos.success) throw new Error('Dados inválidos.')
    try {
      return await faz(lidos.data)
    } catch (erro) {
      throw new Error(erro instanceof RecusaDoCanal ? erro.message : 'Algo deu errado. Tente de novo.', { cause: erro })
    }
  }
}
