import { useState, type DragEvent, type ReactNode } from 'react'
import type { CardNaTela, Central } from '../nucleo/contratos'
import { ehAntigo, maisRecente } from '../nucleo/regras'
import type { Tentar } from './Dialogos'
import { Icone } from './Icone'
import { MenuDoChat, type PedidoDoChat } from './Menu'
import { comAtalho } from './sistema'
import { andamento, detalheDoAntigo, ESTADOS, estadoDe, textoEsperando } from './textos'

const ARRASTADO = 'application/x-card'

interface Props {
  titulo: string
  cards: CardNaTela[]
  /** Só em All: lá os chats de vários projetos se misturam. */
  projetoDe?: (card: CardNaTela) => string
  focado: string | null
  ligadosAoFoco: string[]
  central: Central
  tentar: Tentar
  aoFocar: (id: string | null) => void
  aoAbrir: (id: string, aoLado: boolean) => void
  aoCriar: () => void
  aoLimpar: () => void
  /** Entre os chats e os antigos: o preparo do projeto ou uma dica. */
  faixa: ReactNode
  pedir: (tipo: PedidoDoChat, id: string) => void
}

export function Chats({ titulo, cards, projetoDe, focado, ligadosAoFoco, central, tentar, aoFocar, aoAbrir, aoCriar, aoLimpar, faixa, pedir }: Props) {
  const [mostraAntigos, setMostraAntigos] = useState(false)
  const [sobre, setSobre] = useState<string | null>(null)
  const daVez = cards.filter((card) => !ehAntigo(card))
  const antigos = cards.filter(ehAntigo).sort(maisRecente)
  const { terminaram } = andamento(antigos)

  const arrastavel = (card: CardNaTela) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => e.dataTransfer.setData(ARRASTADO, card.id),
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(ARRASTADO)) return
      e.preventDefault()
      setSobre(card.id)
    },
    onDragLeave: () => setSobre(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setSobre(null)
      const outro = e.dataTransfer.getData(ARRASTADO)
      if (cards.some(({ id }) => id === outro) && outro !== card.id && !card.ligadoA.includes(outro)) void tentar(() => central.ligar(outro, card.id))
    },
  })

  return (
    <section className="chats" aria-label="Chats">
      <header>
        <h2 title={titulo}>{titulo}</h2>
        <button type="button" id="novo-chat" className="principal" onClick={aoCriar}>
          New chat
        </button>
      </header>
      <ul className="lista-de-chats">
        {daVez.map((card) => {
          const estado = estadoDe(card)
          const nota = [textoEsperando(card.mensagensEsperando), ligadosAoFoco.includes(card.id) && 'Linked to this'].filter(Boolean).join(' · ')
          const marca = nota && <span className="nota">{nota}</span>
          return (
            <li
              key={card.id}
              className={['chat', focado === card.id && 'focado', sobre === card.id && 'sobre'].filter(Boolean).join(' ')}
              data-estado={estado}
              {...arrastavel(card)}
              onFocus={() => aoFocar(card.id)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) aoFocar(null)
              }}
            >
              <button
                type="button"
                id={`abrir-${card.id}`}
                className="abrir"
                aria-current={focado === card.id || undefined}
                aria-label={card.nome}
                aria-describedby={`sobre-${card.id}`}
                title={card.pasta}
                onClick={(e) => aoAbrir(card.id, comAtalho(e))}
              >
                <span className="cabeca">
                  <span className="ponto" />
                  <span className="nome">{card.nome}</span>
                </span>
                <span id={`sobre-${card.id}`} className="resto">
                  <span className="estado">{ESTADOS[estado]}</span>
                  <span className="detalhe">
                    <span className="frase">{card.ultimaFrase}</span>
                    {!projetoDe && marca}
                  </span>
                  {projetoDe && (
                    <span className="detalhe pequeno">
                      <span className="frase">{projetoDe(card)}</span>
                      {marca}
                    </span>
                  )}
                </span>
              </button>
              <div className="acoes">
                <button type="button" aria-label={`Open ${card.nome} beside`} onClick={() => aoAbrir(card.id, true)}>
                  Open beside
                </button>
                <MenuDoChat card={card} central={central} tentar={tentar} pedir={pedir} />
              </div>
            </li>
          )
        })}
      </ul>
      {faixa}
      {antigos.length > 0 && (
        <section className="antigos" aria-label="Old chats">
          <div className="barra">
            <button type="button" className="abre-e-fecha" aria-expanded={mostraAntigos} onClick={() => setMostraAntigos(!mostraAntigos)}>
              <Icone desenho={mostraAntigos ? 'aberto' : 'mostrar'} />
              Old chats <small>{antigos.length}</small>
              {/* Sem isto, a bola do projeto apontaria para um chat que não se vê. */}
              {!mostraAntigos && terminaram > 0 && <small className="terminaram">{terminaram} finished</small>}
            </button>
            {mostraAntigos && (
              <button type="button" aria-label="Clean up old chats" onClick={aoLimpar}>
                Clean up...
              </button>
            )}
          </div>
          {mostraAntigos && (
            <ul>
              {antigos.map((card) => (
                <li key={card.id} className={sobre === card.id ? 'antigo sobre' : 'antigo'} {...arrastavel(card)}>
                  <button type="button" id={`abrir-${card.id}`} className="reabrir" aria-label={card.nome} aria-describedby={`sobre-${card.id}`} title="Open again" onClick={(e) => aoAbrir(card.id, comAtalho(e))}>
                    <span className="nome">
                      {card.nome}
                      {projetoDe && <small>{projetoDe(card)}</small>}
                    </span>
                    <small id={`sobre-${card.id}`}>{detalheDoAntigo(card)}</small>
                  </button>
                  <div className="acoes">
                    <button type="button" aria-label={`Open ${card.nome}`} onClick={() => aoAbrir(card.id, false)}>
                      Open
                    </button>
                    <button type="button" className="perigo" aria-label={`Delete ${card.nome}`} onClick={() => pedir('apagar', card.id)}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  )
}
