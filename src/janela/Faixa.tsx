import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CardNaTela, Dica } from '../nucleo/contratos'
import { DICA_DE_PARAR, dicasDoMomento, type DicaNaTela } from './ajudas'
import { Icone } from './Icone'

const DEMORA_MS = 2 * 60_000

interface PropsDaFaixa {
  icone: 'documento' | 'relogio' | 'feito' | 'dica'
  titulo: string
  children: ReactNode
  botoes: ReactNode
}

export function Faixa({ icone, titulo, children, botoes }: PropsDaFaixa) {
  return (
    <section className={`faixa ${icone}`} aria-label="Guidance">
      <h3>
        <Icone desenho={icone} />
        {titulo}
      </h3>
      <p>{children}</p>
      <div>{botoes}</div>
    </section>
  )
}

/**
 * Uma dica por vez, no momento em que ela serve; a que chega com outra na tela espera a próxima ocasião.
 * `vistas` nulo: dicas desligadas. Só conta quem está em `naLista`, para a dica não apontar para um chat que não se vê.
 */
export function useDica(cards: CardNaTela[] | undefined, naLista: CardNaTela[], focado: string | null, vistas: Dica[] | null) {
  const [dica, setDica] = useState<DicaNaTela | null>(null)
  const antes = useRef<Map<string, CardNaTela> | null>(null)

  // Só um estado novo do app é um momento: trocar de projeto ou de foco não repete o que já passou.
  useEffect(() => {
    if (!cards) return
    const nova = vistas && dicasDoMomento(antes.current, naLista, focado).find((outra) => !vistas.includes(outra.dica))
    antes.current = new Map(cards.map((card) => [card.id, card]))
    if (nova) setDica((atual) => atual ?? nova)
  }, [cards])

  const demora = vistas !== null && !vistas.includes('parar') && naLista.some((card) => card.id === focado && card.atividade === 'trabalhando')
  useEffect(() => {
    if (!demora) return
    const relogio = setTimeout(() => setDica((atual) => atual ?? DICA_DE_PARAR), DEMORA_MS)
    return () => clearTimeout(relogio)
  }, [demora, focado])

  return { dica: vistas && dica, fecharDica: () => setDica(null) }
}
