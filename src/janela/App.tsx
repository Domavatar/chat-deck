import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Abas, CardNaTela, Central, EstadoDaTela } from '../nucleo/contratos'
import { chamadosPrimeiro, ehAntigo, maisRecente, mesmaPasta, nomeDaPasta, ultimaAbertura } from '../nucleo/regras'
import { Abertura } from './Abertura'
import { Chats } from './Chats'
import { Apagar, Atualizar, Configuracoes, Ligar, Limpar, NovoChat, NovoProjeto, Renomear, type Tentar } from './Dialogos'
import { PEDIDO_DE_PREPARO, PREPARO } from './ajudas'
import { Faixa, useDica } from './Faixa'
import { Importar } from './Importar'
import { MenuDoChat, type PedidoDoChat } from './Menu'
import { Projetos, TODOS, type Projeto } from './Projetos'
import { ATALHOS, comAtalho, MAC } from './sistema'
import { Terminal } from './Terminal'
import { agrupar, andamento, MAXIMO_DE_TERMINAIS, precisam, quandoAbriu, quantosChats, quemAbrir, textoDoErro } from './textos'

type Aberto = { tipo: 'config' | 'atualizar' | 'novo' | 'importar' | 'limpar-chats' | 'limpar-projetos' } | { tipo: 'novo-projeto' | 'primeiro-chat'; pasta: string } | { tipo: 'renomear-projeto' | 'apagar-projeto'; projeto: string } | { tipo: PedidoDoChat; id: string }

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

  const cor = estado && (estado.cor ?? 'blue')
  useLayoutEffect(() => {
    if (!cor) return
    document.documentElement.dataset.cor = cor
    localStorage.setItem('cor', cor)
  }, [cor])
  useEffect(() => localStorage.setItem('encolhida', encolhida ? 'sim' : 'não'), [encolhida])
  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (!comAtalho(e) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'b') return
      // No terminal, Ctrl+B é do Claude Code: manda a tarefa para segundo plano. Cmd+B não é de ninguém.
      if ((e.target as Element).closest(MAC ? 'dialog' : '.tela, dialog')) return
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

  const { dica, fecharDica } = useDica(estado?.cards, naLista, focado, estado?.ajudas?.dicas ? (estado.dicasVistas ?? []) : null)

  const preparador = atual?.cards.find(({ nome }) => nome === PREPARO)
  const preparando = preparador !== undefined && ['iniciando', 'trabalhando', 'precisa_de_voce'].includes(preparador.atividade)
  const semPreparo = !estado?.ajudas?.preparar || !atual || estado.abas?.[atual.id]?.semPreparo === true
  const aConferir = semPreparo ? undefined : atual.id
  const [preparo, setPreparo] = useState<{ projeto: string; regras: boolean; estado: boolean } | null>(null)
  const criandoPreparo = useRef(false)
  useEffect(() => {
    if (!aConferir || preparando) return
    let vale = true
    // Sem resposta não há faixa: é só uma ajuda, e não vale um aviso de erro.
    central.conferirPreparo(atual!.cards[0]!.id).then((achados) => vale && setPreparo({ projeto: aConferir, ...achados }), () => undefined)
    return () => {
      vale = false
    }
  }, [central, aConferir, preparando])

  function escolher(projeto: string) {
    localStorage.setItem('aba', projeto)
    setEscolhido(projeto)
  }

  async function novoProjeto() {
    const pasta = await central.escolherPasta()
    if (!pasta) return
    const existente = cards.find((card) => mesmaPasta(card.pasta, pasta))
    if (!existente) return setDialogo({ tipo: 'novo-projeto', pasta })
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

  async function apagarChats(ids: string[], comConversa: boolean) {
    const respostas = await Promise.allSettled(ids.map((id) => central.apagarCard(id, comConversa)))
    const falha = respostas.find((resposta) => resposta.status === 'rejected')
    if (falha) throw falha.reason
  }

  async function apagarProjetos(ids: string[], comConversa: boolean) {
    const respostas = await Promise.allSettled(ids.map((id) => apagarChats(projetos.find((projeto) => projeto.id === id)?.cards.map((card) => card.id) ?? [], comConversa)))
    const apagados = ids.filter((_, i) => respostas[i]!.status === 'fulfilled')
    // Sem isto, um projeto novo na mesma pasta herdaria o nome do apagado e nasceria fechado.
    if (apagados.length) await central.configurar({ abas: Object.fromEntries(Object.entries(estado?.abas ?? {}).filter(([projeto]) => !apagados.includes(projeto))) })
    const falha = respostas.find((resposta) => resposta.status === 'rejected')
    if (falha) throw falha.reason
  }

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

  /** Pulada ou terminada, a abertura não volta: quem a quiser liga de novo em Settings. */
  const encerrarAbertura = () => estado?.ajudas?.abertura && cards.length === 0 && tentar(() => central.configurar({ ajudas: { ...estado.ajudas!, abertura: false } }))

  function criou(id: string, pasta: string, destino: string) {
    setDialogo(null)
    void encerrarAbertura()
    if (destino !== aba) escolher(destino)
    const projeto = nomeDaPasta(pasta)
    if (estado?.abas?.[projeto]?.fechada) void tentar(() => mudarAba(projeto, { fechada: false }))
    // O chat novo pode ainda não ter chegado pelo aoMudar; o terminal aparece quando chegar.
    setTerminais(({ abertos: la, vez }) => ({ abertos: [...la.filter((a) => a !== id && porId.has(a)).slice(0, MAXIMO_DE_TERMINAIS - 1), id], focado: id, vez: vez + 1 }), destino)
  }

  async function preparar(id: string) {
    const projeto = projetos.find((outro) => outro.id === id)!
    if (estado?.abas?.[id]?.semPreparo) await mudarAba(id, { semPreparo: false })
    const existente = projeto.cards.find(({ nome }) => nome === PREPARO)
    const { pasta } = projeto.cards[0]!
    if (existente) {
      criou(existente.id, pasta, id)
      if (existente.atividade === 'dormindo') await central.acordar(existente.id)
    } else if (!criandoPreparo.current) {
      criandoPreparo.current = true
      try {
        criou(await central.criarCard({ nome: PREPARO, pasta, modelo: null, modoPermissao: 'default', sessaoId: null, primeiroPedido: PEDIDO_DE_PREPARO }), pasta, id)
      } finally {
        criandoPreparo.current = false
      }
    }
  }

  /** A faixa some com o botão que tinha o foco. */
  async function dispensar(pedido: () => Promise<unknown>) {
    const alvo = document.getElementById(`abrir-${focado}`) ?? document.getElementById('novo-chat')
    if (await tentar(pedido)) alvo?.focus()
  }

  function faixa() {
    if (dica) {
      const vista = async () => {
        fecharDica()
        await central.configurar({ dicasVistas: [...(estado?.dicasVistas ?? []), dica.dica] })
      }
      return (
        <Faixa icone="dica" titulo="Tip" botoes={<button type="button" onClick={() => dispensar(vista)}>Got it</button>}>
          {dica.texto}
        </Faixa>
      )
    }
    if (semPreparo) return null
    const achados = preparo?.projeto === atual.id ? preparo : null
    const temOsDois = achados?.regras && achados.estado
    const semMais = () => dispensar(() => mudarAba(atual.id, { semPreparo: true }))
    if (preparador && !preparando && temOsDois) {
      return (
        <Faixa icone="feito" titulo="Prepared" botoes={<button type="button" onClick={semMais}>Got it</button>}>
          New chats here follow the rules in CLAUDE.md and the notes in STATE.md.
        </Faixa>
      )
    }
    const abre = () => tentar(() => preparar(atual.id))
    if (preparador && !ehAntigo(preparador) && preparador.atividade !== 'falhou') {
      return (
        <Faixa icone="relogio" titulo="Preparing..." botoes={<button type="button" onClick={abre}>Open Preparation</button>}>
          Answer Claude’s questions in the Preparation chat.
        </Faixa>
      )
    }
    if (!achados || temOsDois) return null
    const jaTem = achados.regras ? 'CLAUDE.md' : achados.estado ? 'STATE.md' : ''
    return (
      <Faixa
        icone="documento"
        titulo={jaTem ? `Already has ${jaTem}` : 'Not prepared yet'}
        botoes={
          <>
            <button type="button" className="principal" onClick={abre}>
              Prepare this project
            </button>
            <button type="button" onClick={semMais}>
              Not now
            </button>
          </>
        }
      >
        {jaTem ? 'Claude can suggest additions. Your files only change if you say yes.' : 'Claude works better with written rules. It asks a few questions and writes them down for you.'}
      </Faixa>
    )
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
  const chatDoDialogo = dialogo && 'id' in dialogo ? porId.get(dialogo.id) : undefined
  const projetoDoDialogo = dialogo && 'projeto' in dialogo ? projetos.find(({ id }) => id === dialogo.projeto) : undefined
  // O chat novo nasce junto do que está em foco; só em All, e sem foco, a pessoa escolhe o projeto.
  const vizinho = porId.get(focado ?? '') ?? atual?.cards[0]
  const ondeCriar = (vizinho ? [vizinho] : (comAba.length ? comAba : projetos).map((projeto) => projeto.cards[0]!)).map((card) => ({ nome: projetoDe(card).nome, pasta: card.pasta }))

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
        aoPreparar={estado?.ajudas?.preparar ? (projeto) => tentar(() => preparar(projeto)) : undefined}
        pedir={(tipo, projeto) => pedir({ tipo, projeto })}
        aoLimpar={() => pedir({ tipo: 'limpar-projetos' })}
        aoConfigurar={() => pedir({ tipo: 'config' })}
        aoAtualizar={() => pedir({ tipo: 'atualizar' })}
      />
      <p className="so-leitor" role="status">
        {precisam(andamento(cards).chamam)}
      </p>
      {cards.length > 0 && (
        <Chats
          titulo={atual?.nome ?? 'All'}
          cards={naLista}
          projetoDe={atual ? undefined : (card) => projetoDe(card).nome}
          focado={focado}
          ligadosAoFoco={destaque?.ligadoA ?? []}
          central={central}
          tentar={tentar}
          aoFocar={setChatEmFoco}
          aoAbrir={abrir}
          aoCriar={() => pedir({ tipo: 'novo' })}
          aoLimpar={() => pedir({ tipo: 'limpar-chats' })}
          faixa={(estado?.ajudas?.preparar || estado?.ajudas?.dicas) && <div aria-live="polite">{faixa()}</div>}
          pedir={(tipo, id) => pedir({ tipo, id })}
        />
      )}
      <main>
        {!dialogo && aviso}
        {!estado && !erro && <p className="vazio">Loading...</p>}
        {estado && cards.length === 0 && !estado.ajudas?.abertura && <PrimeiroUso aoCriar={() => tentar(novoProjeto)} aoImportar={() => pedir({ tipo: 'importar' })} />}
        {estado?.ajudas?.abertura && cards.length === 0 && (
          <Abertura central={central} tentar={tentar} aoImportar={() => pedir({ tipo: 'importar' })} aoCriar={(pasta) => pedir({ tipo: 'primeiro-chat', pasta })} aoPular={encerrarAbertura} />
        )}
        {cards.length > 0 && abertos.length === 0 && (
          <p className="vazio">Click a chat to open its terminal. {ATALHOS.aoLado} opens it beside, up to {MAXIMO_DE_TERMINAIS}.</p>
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
      {dialogo?.tipo === 'novo' && <NovoChat {...comum} central={central} projetos={ondeCriar} comecos={estado?.ajudas?.comecos ?? false} aoCriar={(id, pasta) => criou(id, pasta, atual ? nomeDaPasta(pasta) : TODOS)} />}
      {dialogo?.tipo === 'primeiro-chat' && (
        <NovoChat
          {...comum}
          central={central}
          projetos={[{ nome: nomeDaPasta(dialogo.pasta), pasta: dialogo.pasta }]}
          comecos={estado?.ajudas?.comecos ?? false}
          aoCriar={(id, pasta) => criou(id, pasta, nomeDaPasta(pasta))}
        />
      )}
      {dialogo?.tipo === 'importar' && <Importar {...comum} central={central} aoImportar={encerrarAbertura} />}
      {dialogo?.tipo === 'novo-projeto' && <NovoProjeto {...comum} central={central} pastaInicial={dialogo.pasta} aoCriar={(id, pasta) => criou(id, pasta, nomeDaPasta(pasta))} />}
      {dialogo?.tipo === 'config' && estado && <Configuracoes {...comum} estado={estado} central={central} aoImportar={() => pedir({ tipo: 'importar' })} />}
      {dialogo?.tipo === 'atualizar' && estado?.atualizacao && <Atualizar {...comum} central={central} versao={estado.atualizacao} cards={cards} />}
      {projetoDoDialogo && dialogo?.tipo === 'renomear-projeto' && (
        <Renomear {...comum} titulo="Rename project" atual={projetoDoDialogo.nome} aoSalvar={(nome) => mudarAba(projetoDoDialogo.id, { nome })} />
      )}
      {projetoDoDialogo && dialogo?.tipo === 'apagar-projeto' && (
        <Apagar
          {...comum}
          titulo={`Delete the ${projetoDoDialogo.nome} project?`}
          cards={projetoDoDialogo.cards}
          aoApagar={(comConversa) => apagarProjetos([projetoDoDialogo.id], comConversa)}
        />
      )}
      {chatDoDialogo && dialogo?.tipo === 'renomear' && (
        <Renomear {...comum} titulo={`Rename ${chatDoDialogo.nome}`} atual={chatDoDialogo.nome} aoSalvar={(nome) => central.mudarCard(chatDoDialogo.id, { nome })} />
      )}
      {chatDoDialogo && dialogo?.tipo === 'apagar' && (
        <Apagar {...comum} titulo={`Delete ${chatDoDialogo.nome}?`} cards={[chatDoDialogo]} aoApagar={(comConversa) => apagarChats([chatDoDialogo.id], comConversa)} />
      )}
      {chatDoDialogo && dialogo?.tipo === 'ligar' && (
        <Ligar
          {...comum}
          card={chatDoDialogo}
          central={central}
          outros={cards.filter((c) => c.id !== chatDoDialogo.id && !chatDoDialogo.ligadoA.includes(c.id) && mesmaPasta(c.pasta, chatDoDialogo.pasta))}
        />
      )}
      {dialogo?.tipo === 'limpar-chats' && (
        <Limpar
          {...comum}
          oQue="chats"
          itens={naLista
            .filter(ehAntigo)
            .sort(maisRecente)
            .map((card) => ({ id: card.id, nome: card.nome, cards: [card], detalhe: [!atual && projetoDe(card).nome, quandoAbriu(card.abertoEm)].filter(Boolean).join(', ') }))}
          aoApagar={apagarChats}
        />
      )}
      {dialogo?.tipo === 'limpar-projetos' && (
        <Limpar
          {...comum}
          oQue="projects"
          itens={projetos
            .filter(({ fechado }) => fechado)
            .map((projeto) => ({ ...projeto, abertoEm: ultimaAbertura(projeto.cards) }))
            .sort(maisRecente)
            .map(({ id, nome, cards, abertoEm }) => ({ id, nome, cards, detalhe: [quantosChats(cards.length), quandoAbriu(abertoEm)].filter(Boolean).join(', ') }))}
          aoApagar={apagarProjetos}
        />
      )}
    </div>
  )
}

function PrimeiroUso({ aoCriar, aoImportar }: { aoCriar: () => void; aoImportar: () => void }) {
  return (
    <div className="vazio">
      <h2>No chats yet</h2>
      <p>Each chat is a Claude Code conversation in a folder. Link two chats so they can talk to each other.</p>
      <div className="botoes">
        <button type="button" className="principal" onClick={aoCriar}>
          New project
        </button>
        <button type="button" onClick={aoImportar}>
          Import chats
        </button>
      </div>
    </div>
  )
}
