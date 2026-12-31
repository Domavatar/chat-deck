import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CORES, type CardNaTela, type Central, type EstadoDaTela, type NovoCard } from '../nucleo/contratos'
import { BONS_HABITOS } from '../nucleo/habitos'
import { ehAntigo, maisRecente } from '../nucleo/regras'
import { AJUDAS, COMECOS, EQUIPE, montarPedido, todasAsAjudas, type Comeco } from './ajudas'
import { Icone } from './Icone'
import { MAC } from './sistema'
import { quantosChats } from './textos'

/** Devolve verdadeiro se o pedido deu certo; o erro vira o aviso da tela. */
export type Tentar = (pedido: () => Promise<unknown>) => Promise<boolean>

export function Dialogo({ titulo, passo, aviso, aoFechar, children }: { titulo: string; passo?: string; aviso: ReactNode; aoFechar: () => void; children: ReactNode }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialogo.current!.showModal()
  }, [])
  // O autoFocus do React age com o diálogo ainda fechado, e o navegador focaria o primeiro campo.
  useEffect(() => dialogo.current!.querySelector<HTMLElement>('[data-foco]')?.focus(), [passo])
  return (
    <dialog ref={dialogo} aria-label={titulo} onClose={aoFechar}>
      <h2>{titulo}</h2>
      {aviso}
      {children}
    </dialog>
  )
}

export interface Comum {
  aviso: ReactNode
  tentar: Tentar
  aoFechar: () => void
}

const interrompidos = (cards: CardNaTela[]) => {
  const trabalhando = cards.filter((card) => card.atividade === 'trabalhando').length
  if (trabalhando === 0) return null
  return (
    <p>
      <strong>{trabalhando === 1 ? '1 chat is working and will be interrupted.' : `${trabalhando} chats are working and will be interrupted.`}</strong>
    </p>
  )
}

interface PropsDoNovoChat extends Comum {
  central: Central
  /** Um projeto só: o chat nasce nele. Vários: a pessoa escolhe. */
  projetos: { nome: string; pasta: string }[]
  /** Oferece os começos prontos; sem isto, o diálogo pede só o nome. */
  comecos: boolean
  aoCriar: (id: string, pasta: string) => void
}

const criarNaPasta = (central: Central, nome: string, pasta: string, pedido?: Pick<NovoCard, 'primeiroPedido' | 'podeCriarChats'>) =>
  central.criarCard({ nome, pasta, modelo: null, modoPermissao: 'auto', sessaoId: null, ...pedido })

export function NovoChat({ central, projetos, comecos, aoCriar, aviso, tentar, aoFechar }: PropsDoNovoChat) {
  const [passo, setPasso] = useState<'nome' | 'perguntas' | 'pedido'>('nome')
  const [nome, setNome] = useState('')
  const [pasta, setPasta] = useState(projetos[0]!.pasta)
  const [comeco, setComeco] = useState<Comeco | null>(null)
  const [respostas, setRespostas] = useState<Record<string, string[]>>({})
  const [podeCriarChats, setPodeCriarChats] = useState(false)
  // Enquanto as respostas não mudam, vale o que a pessoa escreveu por cima do texto montado.
  const [pedido, setPedido] = useState({ montado: '', texto: '' })
  const varios = projetos.length > 1
  const dadas = (comeco && respostas[comeco.nome]) ?? []

  function avancar(evento: FormEvent) {
    evento.preventDefault()
    if (!comeco) return void tentar(async () => aoCriar(await criarNaPasta(central, nome, pasta), pasta))
    if (passo === 'nome') return setPasso('perguntas')
    if (passo === 'perguntas') {
      const montado = montarPedido(comeco, dadas, podeCriarChats)
      if (montado !== pedido.montado) setPedido({ montado, texto: montado })
      return setPasso('pedido')
    }
    const comPedido = { primeiroPedido: pedido.texto, ...(comeco === EQUIPE && { podeCriarChats }) }
    void tentar(async () => aoCriar(await criarNaPasta(central, nome, pasta, comPedido), pasta))
  }

  const titulo = passo === 'pedido' ? 'Check your request' : passo === 'perguntas' ? comeco!.nome : 'New chat'
  return (
    <Dialogo titulo={titulo} passo={passo} aviso={aviso} aoFechar={aoFechar}>
      <form onSubmit={avancar}>
        {passo === 'nome' && (
          <>
            <label>
              Name
              <input name="nome" value={nome} onChange={(e) => setNome(e.target.value)} required maxLength={80} placeholder="one or two words" data-foco />
            </label>
            {varios && (
              <label>
                Project
                <select name="pasta" value={pasta} onChange={(e) => setPasta(e.target.value)}>
                  {projetos.map(({ nome, pasta }) => (
                    <option key={pasta} value={pasta}>
                      {nome}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {comecos && (
              <fieldset className="comecos">
                <legend>Start with</legend>
                <div>
                  {[null, ...COMECOS].map((opcao) => (
                    <label key={opcao?.nome ?? 'Blank chat'} className="marcar">
                      <input type="radio" name="comeco" checked={comeco === opcao} onChange={() => setComeco(opcao)} />
                      <strong>{opcao?.nome ?? 'Blank chat'}</strong>
                      <span className="fraco">{opcao?.dica ?? 'you write the first message'}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="fraco">{varios ? 'With' : `In ${projetos[0]!.nome}, with`} the default model and automatic mode.</p>
          </>
        )}
        {passo === 'perguntas' &&
          comeco!.perguntas.map(({ pergunta }, i) => (
            <label key={pergunta}>
              <span>
                {pergunta}
                {i > 0 && <span className="fraco"> (optional)</span>}
              </span>
              <input
                value={dadas[i] ?? ''}
                onChange={(e) => setRespostas({ ...respostas, [comeco!.nome]: comeco!.perguntas.map((_, j) => (j === i ? e.target.value : (dadas[j] ?? ''))) })}
                required={i === 0}
                pattern=".*\S.*"
                maxLength={200}
                data-foco={i === 0 || undefined}
              />
            </label>
          ))}
        {passo === 'perguntas' && comeco === EQUIPE && (
          <div className="permissao">
            <label className="marcar">
              <input type="checkbox" checked={podeCriarChats} onChange={(e) => setPodeCriarChats(e.target.checked)} />
              <strong>Can create, link and close chats</strong>
            </label>
            <p className="fraco">Lets this chat open up to 8 others in this project. Each one uses your Claude plan.</p>
            <p>Off: Claude writes the plan, and you open the chats yourself.</p>
          </div>
        )}
        {passo === 'pedido' && (
          <>
            <p className="fraco">This is what Claude will receive. Change anything you like.</p>
            <label>
              Request
              <textarea value={pedido.texto} onChange={(e) => setPedido({ ...pedido, texto: e.target.value })} required maxLength={4000} data-foco />
            </label>
          </>
        )}
        <div className="botoes">
          {passo !== 'nome' && (
            <button type="button" className="voltar" onClick={() => setPasso(passo === 'pedido' ? 'perguntas' : 'nome')}>
              Back
            </button>
          )}
          <button type="button" onClick={aoFechar}>
            Cancel
          </button>
          <button className="principal">{passo === 'pedido' ? 'Create and send' : comeco ? 'Next' : 'Create'}</button>
        </div>
      </form>
    </Dialogo>
  )
}

export function NovoProjeto({ central, pastaInicial, aoCriar, aviso, tentar, aoFechar }: Comum & { central: Central; pastaInicial: string; aoCriar: PropsDoNovoChat['aoCriar'] }) {
  const [pasta, setPasta] = useState(pastaInicial)

  function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const nome = String(new FormData(evento.currentTarget).get('nome'))
    void tentar(async () => aoCriar(await criarNaPasta(central, nome, pasta), pasta))
  }

  return (
    <Dialogo titulo="New project" aviso={aviso} aoFechar={aoFechar}>
      <form onSubmit={criar}>
        <label>
          Folder
          <span className="linha">
            <input value={pasta} onChange={(e) => setPasta(e.target.value)} required minLength={3} maxLength={260} />
            <button
              type="button"
              onClick={() =>
                tentar(async () => {
                  const escolhida = await central.escolherPasta()
                  if (escolhida) setPasta(escolhida)
                })
              }
            >
              Choose folder
            </button>
          </span>
        </label>
        <label>
          First chat name
          <input name="nome" required maxLength={80} placeholder="one or two words" data-foco />
        </label>
        <p className="fraco">With the default model and automatic mode.</p>
        <div className="botoes">
          <button type="button" onClick={aoFechar}>
            Cancel
          </button>
          <button className="principal">Create</button>
        </div>
      </form>
    </Dialogo>
  )
}

interface PropsDoRenomear extends Comum {
  titulo: string
  atual: string
  aoSalvar: (nome: string) => Promise<unknown>
}

export function Renomear({ titulo, atual, aoSalvar, aviso, tentar, aoFechar }: PropsDoRenomear) {
  return (
    <Dialogo titulo={titulo} aviso={aviso} aoFechar={aoFechar}>
      <form
        onSubmit={async (evento) => {
          evento.preventDefault()
          const nome = String(new FormData(evento.currentTarget).get('nome'))
          if (await tentar(() => aoSalvar(nome))) aoFechar()
        }}
      >
        <label>
          New name
          <input name="nome" defaultValue={atual} required maxLength={80} data-foco />
        </label>
        <div className="botoes">
          <button type="button" onClick={aoFechar}>
            Cancel
          </button>
          <button className="principal">Rename</button>
        </div>
      </form>
    </Dialogo>
  )
}

/** O fim de todo diálogo que apaga. A conversa do Claude só vai junto se a pessoa marcar, a cada vez. */
function Confirmar({ varias, explica = '', quantos, aoApagar, tentar, aoFechar }: Pick<Comum, 'tentar' | 'aoFechar'> & { varias: boolean; explica?: string; quantos?: number; aoApagar: (comConversa: boolean) => Promise<unknown> }) {
  const [comConversa, setComConversa] = useState(false)
  const [apagando, setApagando] = useState(false)

  async function apagar() {
    setApagando(true)
    const apagou = await tentar(() => aoApagar(comConversa))
    setApagando(false)
    if (apagou) aoFechar()
  }

  return (
    <>
      <label className="marcar">
        <input type="checkbox" checked={comConversa} disabled={apagando} onChange={(e) => setComConversa(e.target.checked)} />
        {varias ? 'Also delete the Claude conversations' : 'Also delete the Claude conversation'}
      </label>
      <p>
        {explica}
        {comConversa ? 'This can’t be undone.' : varias ? 'If unchecked, the conversations stay in Claude’s files.' : 'If unchecked, the conversation stays in Claude’s files.'}
      </p>
      <div className="botoes">
        <button type="button" onClick={aoFechar} data-foco>
          Cancel
        </button>
        <button type="button" className="perigo" disabled={apagando || quantos === 0} onClick={apagar}>
          {apagando ? 'Deleting...' : ['Delete', quantos, comConversa && 'permanently'].filter(Boolean).join(' ')}
        </button>
      </div>
    </>
  )
}

interface PropsDoApagar extends Comum {
  titulo: string
  cards: CardNaTela[]
  aoApagar: (comConversa: boolean) => Promise<unknown>
}

export function Apagar({ titulo, cards, aoApagar, aviso, tentar, aoFechar }: PropsDoApagar) {
  const varios = cards.length > 1
  const antigos = cards.filter(ehAntigo).length
  const inclui = antigos === 0 ? '' : `, including ${antigos === 1 ? '1 old one' : `${antigos} old ones`},`
  return (
    <Dialogo titulo={titulo} aviso={aviso} aoFechar={aoFechar}>
      <p>
        {varios ? `All ${cards.length} chats${inclui} and their links are removed from here.` : 'The chat and its links are removed from here.'} Files in the project folder don’t change.
      </p>
      {interrompidos(cards)}
      <Confirmar varias={varios} aoApagar={aoApagar} tentar={tentar} aoFechar={aoFechar} />
    </Dialogo>
  )
}

interface PropsDaLimpeza extends Comum {
  oQue: 'chats' | 'projects'
  itens: { id: string; nome: string; detalhe: string; cards: CardNaTela[] }[]
  aoApagar: (ids: string[], comConversa: boolean) => Promise<unknown>
}

export function Limpar({ oQue, itens, aoApagar, aviso, tentar, aoFechar }: PropsDaLimpeza) {
  const [marcados, setMarcados] = useState<string[]>([])
  // Um chat marcado pode acordar com o diálogo aberto: aí ele deixou de ser antigo, e não é apagado.
  const escolhidos = itens.filter(({ id }) => marcados.includes(id))
  const chats = escolhidos.flatMap(({ cards }) => cards)
  const deProjetos = oQue === 'projects'
  const resumo = `${quantosChats(chats.length)} in ${escolhidos.length === 1 ? 'this project' : `these ${escolhidos.length} projects`} will be removed from here. `

  return (
    <Dialogo titulo={`Clean up old ${oQue}`} aviso={aviso} aoFechar={aoFechar}>
      <p className="fraco">Most recent first. Check the ones you no longer need.{deProjetos && ' Files in the folders don’t change.'}</p>
      <label className="marcar">
        <input type="checkbox" checked={itens.length > 0 && escolhidos.length === itens.length} onChange={(e) => setMarcados(e.target.checked ? itens.map(({ id }) => id) : [])} />
        Select all
      </label>
      <ul className="limpeza">
        {itens.map(({ id, nome, detalhe }) => (
          <li key={id}>
            <label className="marcar">
              <input type="checkbox" checked={marcados.includes(id)} onChange={(e) => setMarcados(e.target.checked ? [...marcados, id] : marcados.filter((outro) => outro !== id))} />
              <span className="nome">{nome}</span>
              <small>{detalhe}</small>
            </label>
          </li>
        ))}
      </ul>
      {interrompidos(chats)}
      <Confirmar
        varias
        explica={deProjetos && escolhidos.length > 0 ? resumo : ''}
        quantos={escolhidos.length}
        aoApagar={(comConversa) =>
          aoApagar(
            escolhidos.map(({ id }) => id),
            comConversa,
          )
        }
        tentar={tentar}
        aoFechar={aoFechar}
      />
    </Dialogo>
  )
}

export function Ligar({ card, outros, central, aviso, tentar, aoFechar }: Comum & { card: CardNaTela; outros: CardNaTela[]; central: Central }) {
  const antigos = outros.filter(ehAntigo).sort(maisRecente)
  const escolhas = (cards: CardNaTela[]) => (
    <ul className="escolhas">
      {cards.map((outro) => (
        <li key={outro.id}>
          <button
            type="button"
            onClick={async () => {
              if (await tentar(() => central.ligar(card.id, outro.id))) aoFechar()
            }}
          >
            {outro.nome}
          </button>
        </li>
      ))}
    </ul>
  )
  return (
    <Dialogo titulo={`Link ${card.nome} to...`} aviso={aviso} aoFechar={aoFechar}>
      {outros.length === 0 && <p>There is no other chat in this folder to link.</p>}
      {outros.length > antigos.length && escolhas(outros.filter((outro) => !ehAntigo(outro)))}
      {antigos.length > 0 && (
        <>
          <p className="fraco">Old chats</p>
          {escolhas(antigos)}
        </>
      )}
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
          Cancel
        </button>
      </div>
    </Dialogo>
  )
}

export function Configuracoes({ estado, central, aoImportar, aviso, tentar, aoFechar }: Comum & { estado: EstadoDaTela; central: Central; aoImportar: () => void }) {
  const ajudas = estado.ajudas ?? todasAsAjudas(false)
  const [lendo, setLendo] = useState(false)
  const algumaLigada = Object.values(ajudas).includes(true)
  return (
    <>
      <Dialogo titulo="Settings" aviso={aviso} aoFechar={aoFechar}>
        <label className="marcar">
          <input type="checkbox" checked={estado.iniciaComWindows} onChange={(e) => tentar(() => central.configurar({ iniciaComWindows: e.target.checked }))} />
          {MAC ? 'Start at login' : 'Start with Windows'}
        </label>
        <form
          onSubmit={(evento) => {
            evento.preventDefault()
            const minutosParaDormir = Number(new FormData(evento.currentTarget).get('minutos'))
            void tentar(() => central.configurar({ minutosParaDormir }))
          }}
        >
          <label>
            Idle minutes before sleep
            <span className="linha">
              <input name="minutos" type="number" min={5} max={1440} required defaultValue={estado.minutosParaDormir} />
              <button>Save</button>
            </span>
          </label>
        </form>
        <fieldset>
          <legend>Appearance</legend>
          <div className="cores">
            {CORES.map((cor) => (
              <label key={cor}>
                <input type="radio" name="cor" checked={cor === (estado.cor ?? 'blue')} onChange={() => tentar(() => central.configurar({ cor }))} />
                <span className="amostra" data-cor={cor}>
                  <span>{cor === (estado.cor ?? 'blue') && <Icone desenho="feito" />}</span>
                </span>
                {cor[0]!.toUpperCase() + cor.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="titulo-com-botao">
          <h3>Guidance</h3>
          <button type="button" className="pequeno" onClick={() => tentar(() => central.configurar({ ajudas: todasAsAjudas(!algumaLigada) }))}>
            {algumaLigada ? 'Turn all off' : 'Turn all on'}
          </button>
        </div>
        <ul className="ajudas">
          {AJUDAS.map(({ id, nome, semEla }) => (
            <li key={id}>
              <label className="marcar">
                <input
                  type="checkbox"
                  role="switch"
                  aria-label={nome}
                  aria-describedby={`ajuda-${id}`}
                  checked={ajudas[id]}
                  onChange={(e) => tentar(() => central.configurar({ ajudas: { ...ajudas, [id]: e.target.checked } }))}
                />
                <span>
                  <strong>{nome}</strong>
                  <span id={`ajuda-${id}`}>{semEla}</span>
                </span>
              </label>
              {id === 'habitos' && (
                <button type="button" className="pequeno" onClick={() => setLendo(true)}>
                  See text
                </button>
              )}
              {id === 'dicas' && ajudas.dicas && (
                <button type="button" className="pequeno" onClick={() => tentar(() => central.configurar({ dicasVistas: [] }))}>
                  Show tips again
                </button>
              )}
            </li>
          ))}
        </ul>
        <h3>Bring chats you already have</h3>
        <p>From Claude Code in the terminal, in an editor or in nodeterm.</p>
        <button type="button" className="sozinho" onClick={aoImportar}>
          Import chats...
        </button>
        <div className="botoes">
          <button type="button" onClick={aoFechar}>
            Close
          </button>
        </div>
      </Dialogo>
      {/* Ao lado, e não dentro: o React levaria o fechar deste também a Settings. */}
      {lendo && <Habitos aoFechar={() => setLendo(false)} />}
    </>
  )
}

function Habitos({ aoFechar }: { aoFechar: () => void }) {
  return (
    <Dialogo titulo="Good habits" aviso={null} aoFechar={aoFechar}>
      <p className="fraco">Sent to every chat you open while Good habits is on:</p>
      <ul className="habitos">
        {BONS_HABITOS.map((frase) => (
          <li key={frase}>{frase}</li>
        ))}
      </ul>
      <p>They guide Claude, but don’t block anything. What Claude can do without asking is set by the permission mode, in the chat’s More menu.</p>
      <div className="botoes">
        {/* Pelo próprio diálogo, que devolve o foco ao botão que o abriu. */}
        <button type="button" onClick={(e) => e.currentTarget.closest('dialog')!.close()}>
          Close
        </button>
      </div>
    </Dialogo>
  )
}

export function Atualizar({ versao, cards, central, aviso, tentar, aoFechar }: Comum & { versao: string; cards: CardNaTela[]; central: Central }) {
  return (
    <Dialogo titulo={`Update to version ${versao}`} aviso={aviso} aoFechar={aoFechar}>
      <p>The app closes, installs and reopens. Chats come back on their own, except paused ones.</p>
      {interrompidos(cards)}
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
          Later
        </button>
        <button type="button" className="principal" onClick={() => tentar(async () => central.atualizar?.())}>
          Update now
        </button>
      </div>
    </Dialogo>
  )
}
