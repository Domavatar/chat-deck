import { useCallback, useEffect, useState, type DragEvent, type MouseEvent } from 'react'
import type { CardNaTela, Central, EstadoDaTela } from '../nucleo/contratos'
import { Apagar, Configuracoes, Ligar, NovoChat, Renomear, type Tentar } from './Dialogos'
import { Terminal } from './Terminal'
import { agrupar, chamadoDoTopo, ESTADOS, MAXIMO_DE_TERMINAIS, nomeDaPasta, textoDoErro, textoEsperando } from './textos'

type Aberto = { tipo: 'novo' | 'config' } | { tipo: 'ligar' | 'renomear' | 'apagar'; id: string }

interface Terminais {
  abertos: string[]
  focado: string | null
  vez: number
}

const ARRASTADO = 'application/x-card'
const NENHUM: Terminais = { abertos: [], focado: null, vez: 0 }
const TODOS = ''
// Trocar de aba não acorda nem retoma ninguém: isso só acontece com um clique no card.
const FECHADOS = ['dormindo', 'pausado', 'falhou']

export function App({ central }: { central: Central }) {
  const [estado, setEstado] = useState<EstadoDaTela | null>(null)
  const [erro, setErro] = useState('')
  const [porAba, setPorAba] = useState<Record<string, Terminais>>({})
  // A janela é destruída ao ir para a bandeja; a aba escolhida precisa sobreviver a isso.
  const [escolhida, setEscolhida] = useState(() => localStorage.getItem('aba') ?? TODOS)
  const [cardEmFoco, setCardEmFoco] = useState<string | null>(null)
  const [dialogo, setDialogo] = useState<Aberto | null>(null)

  const falhar = useCallback((e: unknown) => setErro(textoDoErro(e)), [])
  const tentar: Tentar = async (pedido) => {
    setErro('')
    try {
      await pedido()
      return true
    } catch (e) {
      falhar(e)
      return false
    }
  }

  useEffect(() => {
    const parar = central.aoMudar(setEstado)
    // Uma mudança que chegou antes da resposta é mais nova que ela.
    central.estado().then((inicial) => setEstado((atual) => atual ?? inicial), falhar)
    return parar
  }, [central, falhar])

  const cards = estado?.cards ?? []
  const porId = new Map(cards.map((card) => [card.id, card]))
  const projetos = agrupar(cards)
  const aba = projetos.length > 1 && projetos.some(([projeto]) => projeto === escolhida) ? escolhida : TODOS
  const naAba = aba === TODOS ? projetos : projetos.filter(([projeto]) => projeto === aba)
  const terminais = porAba[aba] ?? NENHUM
  const setTerminais = (mudar: (atual: Terminais) => Terminais, em = aba) => setPorAba((todas) => ({ ...todas, [em]: mudar(todas[em] ?? NENHUM) }))
  const abertos = terminais.abertos.filter((id) => porId.has(id))
  const destaque = porId.get(cardEmFoco ?? terminais.focado ?? '')

  function escolher(projeto: string) {
    localStorage.setItem('aba', projeto)
    setEscolhida(projeto)
  }

  function trocarDeAba(projeto: string) {
    if (projeto === aba) return
    setTerminais(({ abertos: antes, focado, vez }) => {
      const abertos = antes.filter((id) => !FECHADOS.includes(porId.get(id)?.atividade ?? 'dormindo'))
      return { abertos, focado: focado && abertos.includes(focado) ? focado : (abertos.at(-1) ?? null), vez }
    }, projeto)
    escolher(projeto)
  }

  function abrir(id: string, aoLado: boolean) {
    const jaAberto = abertos.includes(id)
    if (!jaAberto && aoLado && abertos.length >= MAXIMO_DE_TERMINAIS) {
      setErro(`Já há ${MAXIMO_DE_TERMINAIS} terminais abertos. Feche um antes de abrir outro ao lado.`)
      return
    }
    if (porId.get(id)?.atividade === 'dormindo') void tentar(() => central.acordar(id))
    setTerminais(({ focado, vez }) => {
      const trocado = !aoLado && focado && abertos.includes(focado) ? focado : null
      const novos = jaAberto ? abertos : trocado ? abertos.map((a) => (a === trocado ? id : a)) : [...abertos, id]
      return { abertos: novos, focado: id, vez: vez + 1 }
    })
  }

  function fechar(id: string) {
    const resto = abertos.filter((a) => a !== id)
    setTerminais(({ focado, vez }) => ({ abertos: resto, focado: focado === id ? (resto.at(-1) ?? null) : focado, vez }))
  }

  const aviso = erro && (
    <div className="aviso" role="alert">
      <span>{erro}</span>
      <button type="button" onClick={() => setErro('')}>
        Dispensar
      </button>
    </div>
  )
  const comum = { aviso, tentar, aoFechar: () => setDialogo(null) }
  const doDialogo = dialogo && 'id' in dialogo ? porId.get(dialogo.id) : undefined

  return (
    <div className="app">
      {projetos.length > 1 && (
        <div className="abas" role="group" aria-label="Projetos">
          {[[TODOS, cards] as const, ...projetos].map(([projeto, doProjeto]) => {
            const chamado = chamadoDoTopo(doProjeto)
            const nome = projeto || 'Todos'
            return (
              <button
                key={projeto}
                type="button"
                aria-pressed={projeto === aba}
                aria-label={chamado ? `${nome}, ${chamado}` : nome}
                title={chamado || undefined}
                onClick={() => trocarDeAba(projeto)}
              >
                {nome}
                {projeto && chamado && <span className="marca">{parseInt(chamado)}</span>}
              </button>
            )
          })}
        </div>
      )}
      <nav aria-label="Chats">
        <div className="topo">
          <button type="button" className="principal" onClick={() => setDialogo({ tipo: 'novo' })}>
            Novo chat
          </button>
          <button type="button" onClick={() => setDialogo({ tipo: 'config' })}>
            Configurações
          </button>
          <p className="chamado" role="status">
            {chamadoDoTopo(cards)}
          </p>
        </div>
        {naAba.map(([projeto, doProjeto]) => (
          <section key={projeto} aria-label={projeto}>
            {aba === TODOS && <h2>{projeto}</h2>}
            <ul>
              {doProjeto.map((card) => (
                <Cartao
                  key={card.id}
                  card={card}
                  porId={porId}
                  central={central}
                  tentar={tentar}
                  focado={terminais.focado === card.id}
                  ligadoAoFoco={destaque?.ligadoA.includes(card.id) ?? false}
                  aoFocar={() => setCardEmFoco(card.id)}
                  aoSairDoFoco={() => setCardEmFoco(null)}
                  aoAbrir={(aoLado) => abrir(card.id, aoLado)}
                  pedir={(tipo) => {
                    setErro('')
                    setDialogo({ tipo, id: card.id })
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
      </nav>
      <main>
        {!dialogo && aviso}
        {!estado && !erro && <p className="vazio">Carregando...</p>}
        {estado && cards.length === 0 && (
          <div className="vazio">
            <h1>Nenhum chat ainda</h1>
            <p>Cada card é um chat do Claude Code numa pasta. Ligue dois cards para eles conversarem entre si.</p>
            <p>
              Comece em <strong>Novo chat</strong>, ou traga os que você já tem em <strong>Configurações</strong>, Importar do nodeterm.
            </p>
          </div>
        )}
        {cards.length > 0 && abertos.length === 0 && (
          <p className="vazio">Clique num card para abrir o terminal. Ctrl+clique abre ao lado, até {MAXIMO_DE_TERMINAIS}.</p>
        )}
        {abertos.length > 0 && (
          <div className="terminais">
            {abertos.map((id) => (
              <Terminal
                key={id}
                central={central}
                id={id}
                nome={porId.get(id)!.nome}
                focado={terminais.focado === id}
                vez={terminais.vez}
                aoFocar={() => setTerminais((t) => (t.focado === id ? t : { ...t, focado: id }))}
                aoFechar={() => fechar(id)}
                aoSair={() => document.getElementById(`abrir-${id}`)?.focus()}
                aoFalhar={falhar}
              />
            ))}
          </div>
        )}
      </main>
      {dialogo?.tipo === 'novo' && (
        <NovoChat
          {...comum}
          central={central}
          pastaInicial={aba === TODOS ? '' : naAba[0]![1][0]!.pasta}
          aoCriar={(id, pasta) => {
            setDialogo(null)
            const destino = aba === TODOS ? TODOS : nomeDaPasta(pasta)
            if (destino !== aba) escolher(destino)
            // O card novo pode ainda não ter chegado pelo aoMudar; o terminal aparece quando chegar.
            setTerminais(({ abertos: la, vez }) => ({ abertos: [...la.filter((a) => porId.has(a)).slice(0, MAXIMO_DE_TERMINAIS - 1), id], focado: id, vez: vez + 1 }), destino)
          }}
        />
      )}
      {dialogo?.tipo === 'config' && estado && <Configuracoes {...comum} estado={estado} central={central} />}
      {doDialogo && dialogo?.tipo === 'renomear' && <Renomear {...comum} card={doDialogo} central={central} />}
      {doDialogo && dialogo?.tipo === 'apagar' && <Apagar {...comum} card={doDialogo} central={central} />}
      {doDialogo && dialogo?.tipo === 'ligar' && (
        <Ligar {...comum} card={doDialogo} central={central} outros={cards.filter((c) => c.id !== doDialogo.id && !doDialogo.ligadoA.includes(c.id))} />
      )}
    </div>
  )
}

interface PropsDoCartao {
  card: CardNaTela
  porId: Map<string, CardNaTela>
  central: Central
  tentar: Tentar
  focado: boolean
  ligadoAoFoco: boolean
  aoFocar: () => void
  aoSairDoFoco: () => void
  aoAbrir: (aoLado: boolean) => void
  pedir: (tipo: 'ligar' | 'renomear' | 'apagar') => void
}

function Cartao({ card, porId, central, tentar, focado, ligadoAoFoco, aoFocar, aoSairDoFoco, aoAbrir, pedir }: PropsDoCartao) {
  const [sobre, setSobre] = useState(false)

  function soltar(evento: DragEvent) {
    evento.preventDefault()
    setSobre(false)
    const outro = evento.dataTransfer.getData(ARRASTADO)
    if (porId.has(outro) && outro !== card.id && !card.ligadoA.includes(outro)) void tentar(() => central.ligar(outro, card.id))
  }

  function doMenu(acao: () => unknown) {
    return (evento: MouseEvent) => {
      const menu = evento.currentTarget.closest('details')!
      menu.open = false
      menu.querySelector('summary')!.focus()
      acao()
    }
  }

  const classes = ['card', focado && 'focado', ligadoAoFoco && 'ligado', sobre && 'sobre'].filter(Boolean).join(' ')
  return (
    <li
      className={classes}
      data-atividade={card.atividade}
      draggable
      onDragStart={(e) => e.dataTransfer.setData(ARRASTADO, card.id)}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(ARRASTADO)) return
        e.preventDefault()
        setSobre(true)
      }}
      onDragLeave={() => setSobre(false)}
      onDrop={soltar}
      onFocus={aoFocar}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) aoSairDoFoco()
      }}
    >
      <div className="cabeca">
        <button
          type="button"
          id={`abrir-${card.id}`}
          className="nome"
          aria-current={focado || undefined}
          title={card.pasta}
          onClick={(e) => aoAbrir(e.ctrlKey)}
        >
          {card.nome}
        </button>
        <span className="estado">{ESTADOS[card.atividade]}</span>
      </div>
      {card.ultimaFrase && <p className="frase">{card.ultimaFrase}</p>}
      {card.mensagensEsperando > 0 && <p className="esperando">{textoEsperando(card.mensagensEsperando)}</p>}
      {card.ligadoA.length > 0 && (
        <ul className="ligados" aria-label={`Ligados a ${card.nome}`}>
          {card.ligadoA.map((id) => {
            const outro = porId.get(id)
            return (
              outro && (
                <li key={id}>
                  {outro.nome}
                  <button type="button" aria-label={`Desligar ${card.nome} de ${outro.nome}`} onClick={() => tentar(() => central.desligar(card.id, id))}>
                    ×
                  </button>
                </li>
              )
            )
          })}
        </ul>
      )}
      <div className="acoes">
        <button type="button" onClick={() => pedir('ligar')}>
          Ligar a...
        </button>
        <button type="button" onClick={() => aoAbrir(true)}>
          Abrir ao lado
        </button>
        <details
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.currentTarget.open = false
            e.currentTarget.querySelector('summary')!.focus()
          }}
        >
          <summary>Mais</summary>
          <div className="menu">
            <button type="button" onClick={doMenu(() => pedir('renomear'))}>
              Renomear
            </button>
            {card.atividade !== 'dormindo' && card.atividade !== 'pausado' && (
              <button type="button" onClick={doMenu(() => tentar(() => central.dormir(card.id)))}>
                Dormir
              </button>
            )}
            {(card.atividade === 'dormindo' || card.atividade === 'falhou') && (
              <button type="button" onClick={doMenu(() => tentar(() => central.acordar(card.id)))}>
                Acordar
              </button>
            )}
            <button type="button" onClick={doMenu(() => tentar(() => central.mudarCard(card.id, { pausado: !card.pausado })))}>
              {card.pausado ? 'Retomar' : 'Pausar'}
            </button>
            <button
              type="button"
              aria-pressed={card.sempreAcordado}
              onClick={doMenu(() => tentar(() => central.mudarCard(card.id, { sempreAcordado: !card.sempreAcordado })))}
            >
              Sempre acordado
            </button>
            <button type="button" className="perigo" onClick={doMenu(() => pedir('apagar'))}>
              Apagar
            </button>
          </div>
        </details>
      </div>
    </li>
  )
}
