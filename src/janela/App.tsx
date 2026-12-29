import { useCallback, useEffect, useState, type DragEvent, type MouseEvent } from 'react'
import { MODOS_DE_PERMISSAO, type Abas, type CardNaTela, type Central, type EstadoDaTela, type Uso } from '../nucleo/contratos'
import { Apagar, Atualizar, Configuracoes, Ligar, NovoChat, Renomear, type Tentar } from './Dialogos'
import { mesmaPasta } from '../nucleo/regras'
import { Terminal } from './Terminal'
import { agrupar, andamento, chamadoDoTopo, ESTADOS, MAXIMO_DE_TERMINAIS, MODOS, nomeDaPasta, quandoRenova, quemAbrir, textoDoErro, textoEsperando } from './textos'

type Aberto = { tipo: 'config' | 'atualizar' } | { tipo: 'novo'; projeto?: string } | { tipo: 'aba' | 'apagar-projeto'; projeto: string } | { tipo: 'ligar' | 'renomear' | 'apagar'; id: string }

interface Terminais {
  abertos: string[]
  focado: string | null
  vez: number
}

const ARRASTADO = 'application/x-card'
const ABA_ARRASTADA = 'application/x-aba'
/** Com mais ligados que isto, a lista já começa recolhida. */
const LIGADOS_A_VISTA = 3
const NENHUM: Terminais = { abertos: [], focado: null, vez: 0 }
const TODOS = ''
// Ao voltar a uma aba, estes não reabrem junto com os outros; se não sobrar nenhum, quemAbrir escolhe um.
const FECHADOS = ['dormindo', 'pausado', 'falhou']

export function App({ central }: { central: Central }) {
  const [estado, setEstado] = useState<EstadoDaTela | null>(null)
  const [erro, setErro] = useState('')
  const [porAba, setPorAba] = useState<Record<string, Terminais>>({})
  // A janela é destruída ao ir para a bandeja; a aba escolhida precisa sobreviver a isso.
  const [escolhida, setEscolhida] = useState(() => localStorage.getItem('aba') ?? TODOS)
  const [recolhidos, setRecolhidos] = useState<string[]>(() => JSON.parse(localStorage.getItem('recolhidos') ?? '[]'))
  const [cardEmFoco, setCardEmFoco] = useState<string | null>(null)
  const [dialogo, setDialogo] = useState<Aberto | null>(null)
  const [abaSobre, setAbaSobre] = useState<string | null>(null)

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
  const posicao = (projeto: string) => estado?.abas?.[projeto]?.posicao ?? Number.MAX_SAFE_INTEGER
  const projetos = agrupar(cards).sort(([a], [b]) => posicao(a) - posicao(b))
  const nomeDaAba = (projeto: string) => estado?.abas?.[projeto]?.nome ?? projeto
  const estaFechada = (projeto: string) => estado?.abas?.[projeto]?.fechada ?? false
  const comAba = projetos.filter(([projeto]) => !estaFechada(projeto))
  const aba = projetos.length > 1 && comAba.some(([projeto]) => projeto === escolhida) ? escolhida : TODOS
  const naAba = aba === TODOS ? projetos : projetos.filter(([projeto]) => projeto === aba)
  const estaRecolhido = (projeto: string) => recolhidos.includes(projeto)
  const todosRecolhidos = projetos.every(([projeto]) => estaRecolhido(projeto))
  const terminais = porAba[aba] ?? NENHUM
  const setTerminais = (mudar: (atual: Terminais) => Terminais, em = aba) => setPorAba((todas) => ({ ...todas, [em]: mudar(todas[em] ?? NENHUM) }))
  const abertos = terminais.abertos.filter((id) => porId.has(id))
  const destaque = porId.get(cardEmFoco ?? terminais.focado ?? '')

  function escolher(projeto: string) {
    localStorage.setItem('aba', projeto)
    setEscolhida(projeto)
  }

  function recolher(projetos: string[]) {
    localStorage.setItem('recolhidos', JSON.stringify(projetos))
    setRecolhidos(projetos)
  }

  async function novoProjeto() {
    const pasta = await central.escolherPasta()
    if (!pasta) return
    const existente = cards.find((card) => mesmaPasta(card.pasta, pasta))
    if (!existente) return setDialogo({ tipo: 'novo', projeto: pasta })
    const projeto = nomeDaPasta(existente.pasta)
    if (estaFechada(projeto)) await mudarAba(projeto, { fechada: false })
    trocarDeAba(projeto)
  }

  const mudarAba = (projeto: string, mudanca: Abas[string]) =>
    central.configurar({ abas: { ...estado?.abas, [projeto]: { ...estado?.abas?.[projeto], ...mudanca } } })

  /** A aba levada fica no lugar da outra, que anda para o lado. */
  async function moverAba(levada: string, lugar: string) {
    const ordem = projetos.map(([projeto]) => projeto)
    const de = ordem.indexOf(levada)
    const para = ordem.indexOf(lugar)
    if (de < 0 || para < 0 || de === para) return
    ordem.splice(para, 0, ...ordem.splice(de, 1))
    const posicoes = ordem.map((projeto, posicao) => [projeto, { ...estado?.abas?.[projeto], posicao }])
    await central.configurar({ abas: { ...estado?.abas, ...Object.fromEntries(posicoes) } })
  }

  /** Sem isto, um projeto novo na mesma pasta herdaria o nome e a aba fechada do apagado. */
  const esquecerAba = (projeto: string) => central.configurar({ abas: Object.fromEntries(Object.entries(estado?.abas ?? {}).filter(([outro]) => outro !== projeto)) })

  function trocarDeAba(projeto: string) {
    if (projeto === aba) return
    setTerminais(({ abertos: antes, focado, vez }) => {
      const lembrados = antes.filter((id) => !FECHADOS.includes(porId.get(id)?.atividade ?? 'dormindo'))
      const primeiro = lembrados.length || projeto === TODOS ? undefined : quemAbrir(cards.filter((card) => nomeDaPasta(card.pasta) === projeto))
      const abertos = primeiro ? [primeiro.id] : lembrados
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
          {[[TODOS, cards] as const, ...comAba].map(([projeto, doProjeto]) => {
            const chamado = chamadoDoTopo(doProjeto)
            // Todos é só a biblioteca: quem mostra atividade é a aba de cada projeto.
            const { rodando, terminou } = andamento(projeto === TODOS ? [] : doProjeto)
            const resumo = [chamado, rodando, terminou].filter(Boolean).join(', ')
            const nome = projeto === TODOS ? 'Todos' : nomeDaAba(projeto)
            const ativa = projeto === aba
            return (
              <div
                key={projeto}
                className={['aba', ativa && 'ativa', abaSobre === projeto && 'sobre'].filter(Boolean).join(' ')}
                draggable={projeto !== TODOS}
                onDragStart={(e) => e.dataTransfer.setData(ABA_ARRASTADA, projeto)}
                onDragOver={(e) => {
                  if (projeto === TODOS || !e.dataTransfer.types.includes(ABA_ARRASTADA)) return
                  e.preventDefault()
                  setAbaSobre(projeto)
                }}
                onDragLeave={() => setAbaSobre(null)}
                onDrop={(e) => {
                  e.preventDefault()
                  setAbaSobre(null)
                  void tentar(() => moverAba(e.dataTransfer.getData(ABA_ARRASTADA), projeto))
                }}
                onKeyDown={(e) => {
                  const lado = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
                  if (!lado || !e.ctrlKey || !e.shiftKey || projeto === TODOS) return
                  e.preventDefault()
                  const vizinha = comAba[comAba.findIndex(([outro]) => outro === projeto) + lado]
                  if (vizinha) void tentar(() => moverAba(projeto, vizinha[0]))
                }}
              >
                <button
                  type="button"
                  className="nome-da-aba"
                  aria-pressed={ativa}
                  aria-label={resumo ? `${nome}, ${resumo}` : nome}
                  title={[resumo, projeto !== TODOS && 'Arraste para mudar a ordem, ou use Ctrl+Shift+seta'].filter(Boolean).join('. ') || undefined}
                  onClick={() => trocarDeAba(projeto)}
                >
                  {nome}
                  {rodando && <span className="bola rodando" />}
                  {terminou && <span className="bola terminou" />}
                  {projeto !== TODOS && chamado && <span className="marca">{parseInt(chamado)}</span>}
                </button>
                {projeto !== TODOS && ativa && (
                  <button
                    type="button"
                    aria-label={`Renomear a aba ${nome}`}
                    title="Renomear a aba"
                    onClick={() => {
                      setErro('')
                      setDialogo({ tipo: 'aba', projeto })
                    }}
                  >
                    ✎
                  </button>
                )}
                {projeto !== TODOS && (
                  <button
                    type="button"
                    aria-label={`Fechar a aba ${nome}`}
                    title="Fechar a aba. Os chats continuam em Todos."
                    onClick={() => {
                      // Pela troca de aba, para não reabrir em Todos um chat que a pessoa pausou.
                      if (projeto === aba) trocarDeAba(TODOS)
                      void tentar(() => mudarAba(projeto, { fechada: true }))
                    }}
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })}
          <button type="button" className="nova-aba" aria-label="Novo projeto" title="Novo projeto: escolha a pasta" onClick={() => tentar(novoProjeto)}>
            +
          </button>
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
        {estado?.atualizacao && (
          <button
            type="button"
            className="principal atualizar"
            onClick={() => {
              setErro('')
              setDialogo({ tipo: 'atualizar' })
            }}
          >
            Atualizar para a versão {estado.atualizacao}
          </button>
        )}
        {estado?.uso && <MedidorDeUso uso={estado.uso} />}
        {aba === TODOS && projetos.length > 1 && (
          <button type="button" className="recolher" onClick={() => recolher(todosRecolhidos ? [] : projetos.map(([projeto]) => projeto))}>
            {todosRecolhidos ? 'Expandir todos os projetos' : 'Recolher todos os projetos'}
          </button>
        )}
        {naAba.map(([projeto, doProjeto]) => (
          <section key={projeto} aria-label={nomeDaAba(projeto)}>
            {aba === TODOS && (
              <h2>
                <button
                  type="button"
                  className="projeto"
                  aria-label={`${estaRecolhido(projeto) ? 'Expandir' : 'Recolher'} ${nomeDaAba(projeto)}`}
                  aria-expanded={!estaRecolhido(projeto)}
                  onClick={() => recolher(estaRecolhido(projeto) ? recolhidos.filter((p) => p !== projeto) : [...recolhidos, projeto])}
                >
                  {estaRecolhido(projeto) ? '▸' : '▾'} {nomeDaAba(projeto)}
                  {estaRecolhido(projeto) && <Resumo cards={doProjeto} />}
                </button>
                {projetos.length > 1 && estaFechada(projeto) && (
                  <button type="button" aria-label={`Abrir a aba ${nomeDaAba(projeto)}`} onClick={() => tentar(() => mudarAba(projeto, { fechada: false }))}>
                    Abrir aba
                  </button>
                )}
                <button
                  type="button"
                  aria-label={`Apagar o projeto ${nomeDaAba(projeto)}`}
                  title="Apagar todos os chats deste projeto"
                  onClick={() => {
                    setErro('')
                    setDialogo({ tipo: 'apagar-projeto', projeto })
                  }}
                >
                  Apagar
                </button>
              </h2>
            )}
            <ul hidden={aba === TODOS && estaRecolhido(projeto)}>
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
          pastaInicial={dialogo.projeto ?? (aba === TODOS ? '' : naAba[0]![1][0]!.pasta)}
          projetoNovo={dialogo.projeto !== undefined}
          aoCriar={(id, pasta) => {
            setDialogo(null)
            const destino = aba === TODOS && !dialogo.projeto ? TODOS : nomeDaPasta(pasta)
            if (destino !== aba) {
              escolher(destino)
              if (estaFechada(destino)) void tentar(() => mudarAba(destino, { fechada: false }))
            }
            // O card novo pode ainda não ter chegado pelo aoMudar; o terminal aparece quando chegar.
            setTerminais(({ abertos: la, vez }) => ({ abertos: [...la.filter((a) => porId.has(a)).slice(0, MAXIMO_DE_TERMINAIS - 1), id], focado: id, vez: vez + 1 }), destino)
          }}
        />
      )}
      {dialogo?.tipo === 'config' && estado && <Configuracoes {...comum} estado={estado} central={central} />}
      {dialogo?.tipo === 'aba' && (
        <Renomear {...comum} titulo="Renomear a aba" atual={nomeDaAba(dialogo.projeto)} aoSalvar={(nome) => mudarAba(dialogo.projeto, { nome })} />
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
          nome={`o projeto ${nomeDaAba(dialogo.projeto)}`}
          cards={projetos.find(([projeto]) => projeto === dialogo.projeto)?.[1] ?? []}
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

/** O que não pode sumir quando o projeto está recolhido. */
function Resumo({ cards }: { cards: CardNaTela[] }) {
  const chamado = chamadoDoTopo(cards)
  return (
    <>
      {' '}
      ({cards.length})
      {chamado && (
        <span className="marca" title={chamado}>
          {parseInt(chamado)}
        </span>
      )}
    </>
  )
}

function MedidorDeUso({ uso }: { uso: Uso }) {
  const janelas = [
    ['Sessão de 5 h', uso.sessao],
    ['Semana', uso.semana],
  ] as const
  return (
    <section className="uso" aria-label="Uso do Claude" title={`Lido às ${new Date(uso.lidoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}>
      {janelas.map(([nome, { porcento, renovaEm }]) => (
        <div key={nome}>
          <p>
            {nome}: <strong>{porcento}%</strong> <small>{quandoRenova(renovaEm)}</small>
          </p>
          <meter aria-label={nome} min={0} max={100} low={70} high={90} optimum={0} value={porcento} />
        </div>
      ))}
    </section>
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
  const [menuAberto, setMenuAberto] = useState(false)
  // Trocar de aba desmonta o card, e fechar a janela apaga tudo: a escolha fica fora do React.
  const chaveDosLigados = `ligados-${card.id}`
  const [escolha, setEscolha] = useState(() => localStorage.getItem(chaveDosLigados))
  const varios = card.ligadoA.length > 1
  const mostraLigados = !varios || (escolha ? escolha === 'mostra' : card.ligadoA.length <= LIGADOS_A_VISTA)

  function alternarLigados() {
    const nova = mostraLigados ? 'recolhe' : 'mostra'
    localStorage.setItem(chaveDosLigados, nova)
    setEscolha(nova)
  }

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
        <span className="estado">
          {card.terminou && <span className="bola terminou" role="img" aria-label="Terminou" title="Terminou e você ainda não abriu" />}
          {ESTADOS[card.atividade]}
        </span>
      </div>
      {card.ultimaFrase && <p className="frase">{card.ultimaFrase}</p>}
      {card.mensagensEsperando > 0 && <p className="esperando">{textoEsperando(card.mensagensEsperando)}</p>}
      {varios && (
        <button type="button" className="recolher" aria-expanded={mostraLigados} onClick={alternarLigados}>
          {mostraLigados ? '▾' : '▸'} Ligado a {card.ligadoA.length} chats
        </button>
      )}
      {card.ligadoA.length > 0 && mostraLigados && (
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
          onToggle={(e) => setMenuAberto(e.currentTarget.open)}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.currentTarget.open = false
            e.currentTarget.querySelector('summary')!.focus()
          }}
        >
          <summary>{menuAberto ? 'Menos' : 'Mais'}</summary>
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
            <button
              type="button"
              aria-pressed={card.podeCriarChats === true}
              title="O Claude deste chat pode abrir chats nesta pasta, se ligar aos que já existem nela e fechar os ligados que terminaram."
              onClick={doMenu(() => tentar(() => central.mudarCard(card.id, { podeCriarChats: !card.podeCriarChats })))}
            >
              Pode criar, ligar e fechar chats
            </button>
            <select
              aria-label={`Modo de permissão de ${card.nome}`}
              title="Vale na próxima vez que o chat abrir. Para mudar agora, use Shift+Tab no terminal."
              value={card.modoPermissao}
              onChange={(e) => tentar(() => central.mudarCard(card.id, { modoPermissao: e.target.value as CardNaTela['modoPermissao'] }))}
            >
              {MODOS_DE_PERMISSAO.map((modo) => (
                <option key={modo} value={modo}>
                  {MODOS[modo]}
                </option>
              ))}
            </select>
            <button type="button" className="perigo" onClick={doMenu(() => pedir('apagar'))}>
              Apagar
            </button>
          </div>
        </details>
      </div>
    </li>
  )
}
