import { useCallback, useEffect, useState } from 'react'
import type { Abas, CardNaTela, Central, EstadoDaTela } from '../nucleo/contratos'
import { chamadosPrimeiro, mesmaPasta, nomeDaPasta } from '../nucleo/regras'
import { Chats } from './Chats'
import { Apagar, Atualizar, Configuracoes, Ligar, NovoChat, Renomear, type Tentar } from './Dialogos'
import { MenuDoChat, type PedidoDoChat } from './Menu'
import { Projetos, TODOS, type Projeto } from './Projetos'
import { Terminal } from './Terminal'
import { agrupar, andamento, MAXIMO_DE_TERMINAIS, precisam, quemAbrir, textoDoErro, textoImportados } from './textos'

type Aberto = { tipo: 'config' | 'atualizar' } | { tipo: 'novo'; pasta?: string } | { tipo: 'renomear-projeto' | 'apagar-projeto'; projeto: string } | { tipo: PedidoDoChat; id: string }

interface Terminais {
  abertos: string[]
  focado: string | null
  vez: number
}

const NENHUM: Terminais = { abertos: [], focado: null, vez: 0 }
// Ao voltar a um projeto, estes não reabrem junto com os outros; se não sobrar nenhum, quemAbrir escolhe um.
const FECHADOS = ['dormindo', 'pausado', 'falhou']

export function App({ central }: { central: Central }) {
  const [estado, setEstado] = useState<EstadoDaTela | null>(null)
  const [erro, setErro] = useState('')
  const [porProjeto, setPorProjeto] = useState<Record<string, Terminais>>({})
  // A janela é destruída ao ir para a bandeja; o que a pessoa escolheu precisa sobreviver a isso.
  const [escolhido, setEscolhido] = useState(() => localStorage.getItem('aba') ?? TODOS)
  const [encolhida, setEncolhida] = useState(() => localStorage.getItem('encolhida') === 'sim')
  const [chatEmFoco, setChatEmFoco] = useState<string | null>(null)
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

  useEffect(() => localStorage.setItem('encolhida', encolhida ? 'sim' : 'não'), [encolhida])
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'b') return
      // No terminal, Ctrl+B é do Claude Code: manda a tarefa para segundo plano.
      if ((e.target as Element).closest('.tela, dialog')) return
      e.preventDefault()
      setEncolhida((antes) => !antes)
    }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [])

  const cards = estado?.cards ?? []
  const porId = new Map(cards.map((card) => [card.id, card]))
  const posicao = (projeto: string) => estado?.abas?.[projeto]?.posicao ?? Number.MAX_SAFE_INTEGER
  const projetos = agrupar(cards)
    .map(([id, doProjeto]): Projeto => ({ id, cards: doProjeto, nome: estado?.abas?.[id]?.nome ?? id, fechado: estado?.abas?.[id]?.fechada ?? false }))
    .sort((a, b) => posicao(a.id) - posicao(b.id))
  const projetoDe = (card: CardNaTela) => projetos.find(({ id }) => id === nomeDaPasta(card.pasta))!
  const comAba = projetos.filter(({ fechado }) => !fechado)
  const atual = comAba.find(({ id }) => id === escolhido)
  const aba = atual?.id ?? TODOS
  const naLista = atual ? atual.cards : chamadosPrimeiro(comAba.flatMap((projeto) => projeto.cards))
  const terminais = porProjeto[aba] ?? NENHUM
  const setTerminais = (mudar: (atual: Terminais) => Terminais, em = aba) => setPorProjeto((todos) => ({ ...todos, [em]: mudar(todos[em] ?? NENHUM) }))
  // O projeto fechado sai de All junto com os terminais dele.
  const abertos = terminais.abertos.filter((id) => porId.has(id) && !projetoDe(porId.get(id)!).fechado)
  const focado = terminais.focado && abertos.includes(terminais.focado) ? terminais.focado : null
  const destaque = porId.get(chatEmFoco ?? focado ?? '')

  function escolher(projeto: string) {
    localStorage.setItem('aba', projeto)
    setEscolhido(projeto)
  }

  async function novoProjeto() {
    const pasta = await central.escolherPasta()
    if (!pasta) return
    const existente = cards.find((card) => mesmaPasta(card.pasta, pasta))
    if (!existente) return setDialogo({ tipo: 'novo', pasta })
    await reabrir(nomeDaPasta(existente.pasta))
  }

  async function reabrir(projeto: string) {
    if (projetos.find(({ id }) => id === projeto)?.fechado) await mudarAba(projeto, { fechada: false })
    trocarDeProjeto(projeto)
  }

  function pedir(novo: Aberto) {
    setErro('')
    setDialogo(novo)
  }

  const mudarAba = (projeto: string, mudanca: Abas[string]) =>
    central.configurar({ abas: { ...estado?.abas, [projeto]: { ...estado?.abas?.[projeto], ...mudanca } } })

  /** O projeto levado fica no lugar do outro, que anda para o lado. */
  async function moverProjeto(levada: string, lugar: string) {
    const ordem = projetos.map(({ id }) => id)
    const de = ordem.indexOf(levada)
    const para = ordem.indexOf(lugar)
    if (de < 0 || para < 0 || de === para) return
    ordem.splice(para, 0, ...ordem.splice(de, 1))
    const posicoes = ordem.map((projeto, posicao) => [projeto, { ...estado?.abas?.[projeto], posicao }])
    await central.configurar({ abas: { ...estado?.abas, ...Object.fromEntries(posicoes) } })
  }

  /** Sem isto, um projeto novo na mesma pasta herdaria o nome do apagado e nasceria fechado. */
  const esquecerAba = (projeto: string) => central.configurar({ abas: Object.fromEntries(Object.entries(estado?.abas ?? {}).filter(([outro]) => outro !== projeto)) })

  function trocarDeProjeto(projeto: string) {
    if (projeto === aba) return
    setTerminais(({ abertos: antes, focado, vez }) => {
      const lembrados = antes.filter((id) => !FECHADOS.includes(porId.get(id)?.atividade ?? 'dormindo'))
      const primeiro = lembrados.length || projeto === TODOS ? undefined : quemAbrir(projetos.find(({ id }) => id === projeto)?.cards ?? [])
      const abertos = primeiro ? [primeiro.id] : lembrados
      return { abertos, focado: focado && abertos.includes(focado) ? focado : (abertos.at(-1) ?? null), vez }
    }, projeto)
    escolher(projeto)
  }

  function abrir(id: string, aoLado: boolean) {
    const jaAberto = abertos.includes(id)
    if (!jaAberto && aoLado && abertos.length >= MAXIMO_DE_TERMINAIS) {
      setErro(`There are already ${MAXIMO_DE_TERMINAIS} terminals open. Close one before opening another beside them.`)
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
        Dismiss
      </button>
    </div>
  )
  const comum = { aviso, tentar, aoFechar: () => setDialogo(null) }
  const doDialogo = dialogo && 'id' in dialogo ? porId.get(dialogo.id) : undefined

  return (
    <div className="app">
      <Projetos
        abertos={comAba}
        antigos={projetos.filter(({ fechado }) => fechado)}
        atual={aba}
        encolhida={encolhida}
        uso={estado?.uso}
        atualizacao={estado?.atualizacao}
        aoEncolher={setEncolhida}
        aoEscolher={trocarDeProjeto}
        aoReabrir={(projeto) => tentar(() => reabrir(projeto))}
        aoFechar={(projeto) => {
          // Pela troca de projeto, para não reabrir em All um chat que a pessoa pausou.
          if (projeto === aba) trocarDeProjeto(TODOS)
          void tentar(() => mudarAba(projeto, { fechada: true }))
        }}
        aoMover={(levado, lugar) => tentar(() => moverProjeto(levado, lugar))}
        aoCriar={() => tentar(novoProjeto)}
        pedir={(tipo, projeto) => pedir({ tipo, projeto })}
        aoConfigurar={() => pedir({ tipo: 'config' })}
        aoAtualizar={() => pedir({ tipo: 'atualizar' })}
      />
      <p className="so-leitor" role="status">
        {precisam(andamento(cards).chamam)}
      </p>
      {cards.length > 0 && (
        <Chats
          cards={naLista}
          projetoDe={atual ? undefined : (card) => projetoDe(card).nome}
          focado={focado}
          ligadosAoFoco={destaque?.ligadoA ?? []}
          central={central}
          tentar={tentar}
          aoFocar={setChatEmFoco}
          aoAbrir={abrir}
          aoCriar={() => pedir({ tipo: 'novo' })}
          pedir={(tipo, id) => pedir({ tipo, id })}
        />
      )}
      <main>
        {!dialogo && aviso}
        {!estado && !erro && <p className="vazio">Loading...</p>}
        {estado && cards.length === 0 && <PrimeiroUso central={central} tentar={tentar} aoCriar={() => tentar(novoProjeto)} />}
        {cards.length > 0 && abertos.length === 0 && (
          <p className="vazio">Click a chat to open its terminal. Ctrl+click opens it beside, up to {MAXIMO_DE_TERMINAIS}.</p>
        )}
        {abertos.length > 0 && (
          <div className="terminais">
            {abertos.map((id) => {
              const card = porId.get(id)!
              return (
                <Terminal
                  key={id}
                  central={central}
                  card={card}
                  projeto={projetoDe(card).nome}
                  ligados={card.ligadoA.flatMap((outro) => porId.get(outro) ?? [])}
                  menu={<MenuDoChat card={card} central={central} tentar={tentar} pedir={(tipo, id) => pedir({ tipo, id })} />}
                  focado={focado === id}
                  vez={terminais.vez}
                  aoFocar={() => setTerminais((t) => (t.focado === id ? t : { ...t, focado: id }))}
                  aoFechar={() => fechar(id)}
                  aoLigar={() => pedir({ tipo: 'ligar', id })}
                  aoDesligar={(outro) => tentar(() => central.desligar(id, outro))}
                  aoSair={() => (document.getElementById(`abrir-${id}`) ?? document.getElementById('novo-chat'))?.focus()}
                  aoFalhar={falhar}
                />
              )
            })}
          </div>
        )}
      </main>
      {dialogo?.tipo === 'novo' && (
        <NovoChat
          {...comum}
          central={central}
          pastaInicial={dialogo.pasta ?? (porId.get(focado ?? '') ?? atual?.cards[0])?.pasta ?? ''}
          projetoNovo={dialogo.pasta !== undefined}
          aoCriar={(id, pasta) => {
            setDialogo(null)
            const destino = !atual && !dialogo.pasta ? TODOS : nomeDaPasta(pasta)
            if (destino !== aba) {
              escolher(destino)
              if (projetos.find(({ id }) => id === destino)?.fechado) void tentar(() => mudarAba(destino, { fechada: false }))
            }
            // O card novo pode ainda não ter chegado pelo aoMudar; o terminal aparece quando chegar.
            setTerminais(({ abertos: la, vez }) => ({ abertos: [...la.filter((a) => porId.has(a)).slice(0, MAXIMO_DE_TERMINAIS - 1), id], focado: id, vez: vez + 1 }), destino)
          }}
        />
      )}
      {dialogo?.tipo === 'config' && estado && <Configuracoes {...comum} estado={estado} central={central} />}
      {dialogo?.tipo === 'renomear-projeto' && (
        <Renomear {...comum} titulo="Rename project" atual={projetos.find(({ id }) => id === dialogo.projeto)?.nome ?? ''} aoSalvar={(nome) => mudarAba(dialogo.projeto, { nome })} />
      )}
      {doDialogo && dialogo?.tipo === 'renomear' && (
        <Renomear {...comum} titulo={`Renomear ${doDialogo.nome}`} atual={doDialogo.nome} aoSalvar={(nome) => central.mudarCard(doDialogo.id, { nome })} />
      )}
      {dialogo?.tipo === 'atualizar' && estado?.atualizacao && (
        <Atualizar {...comum} central={central} versao={estado.atualizacao} trabalhando={cards.filter((card) => card.atividade === 'trabalhando').length} />
      )}
      {doDialogo && dialogo?.tipo === 'apagar' && <Apagar {...comum} nome={doDialogo.nome} cards={[doDialogo]} central={central} />}
      {dialogo?.tipo === 'apagar-projeto' && (
        <Apagar
          {...comum}
          nome={`o projeto ${projetos.find(({ id }) => id === dialogo.projeto)?.nome ?? ''}`}
          cards={projetos.find(({ id }) => id === dialogo.projeto)?.cards ?? []}
          central={central}
          aoApagar={() => esquecerAba(dialogo.projeto)}
        />
      )}
      {doDialogo && dialogo?.tipo === 'ligar' && (
        <Ligar
          {...comum}
          card={doDialogo}
          central={central}
          outros={cards.filter((c) => c.id !== doDialogo.id && !doDialogo.ligadoA.includes(c.id) && mesmaPasta(c.pasta, doDialogo.pasta))}
        />
      )}
    </div>
  )
}

function PrimeiroUso({ central, tentar, aoCriar }: { central: Central; tentar: Tentar; aoCriar: () => void }) {
  const [importados, setImportados] = useState('')
  return (
    <div className="vazio">
      <h2>No chats yet</h2>
      <p>Each chat is a Claude Code conversation in a folder. Link two chats so they can talk to each other.</p>
      <div className="botoes">
        <button type="button" className="principal" onClick={aoCriar}>
          New project
        </button>
        <button type="button" onClick={() => tentar(async () => setImportados(textoImportados(await central.importarDoNodeterm())))}>
          Import from nodeterm
        </button>
      </div>
      <p role="status">{importados}</p>
    </div>
  )
}
