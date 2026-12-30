import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CORES, type CardNaTela, type Central, type EstadoDaTela } from '../nucleo/contratos'
import { ehAntigo, maisRecente } from '../nucleo/regras'
import { AJUDAS, todasAsAjudas } from './ajudas'
import { Icone } from './Icone'
import { quantosChats, textoImportados } from './textos'

/** Devolve verdadeiro se o pedido deu certo; o erro vira o aviso da tela. */
export type Tentar = (pedido: () => Promise<unknown>) => Promise<boolean>

function Dialogo({ titulo, aviso, aoFechar, children }: { titulo: string; aviso: ReactNode; aoFechar: () => void; children: ReactNode }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialogo.current!.showModal()
    // O autoFocus do React age com o diálogo ainda fechado, e o navegador focaria o primeiro campo.
    dialogo.current!.querySelector<HTMLElement>('[data-foco]')?.focus()
  }, [])
  return (
    <dialog ref={dialogo} aria-label={titulo} onClose={aoFechar}>
      <h2>{titulo}</h2>
      {aviso}
      {children}
    </dialog>
  )
}

interface Comum {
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
  aoCriar: (id: string, pasta: string) => void
}

const criarNaPasta = (central: Central, campos: FormData, pasta: string) =>
  central.criarCard({ nome: String(campos.get('nome')), pasta, modelo: null, modoPermissao: 'auto', sessaoId: null })

export function NovoChat({ central, projetos, aoCriar, aviso, tentar, aoFechar }: PropsDoNovoChat) {
  const varios = projetos.length > 1

  function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const campos = new FormData(evento.currentTarget)
    const pasta = varios ? String(campos.get('pasta')) : projetos[0]!.pasta
    void tentar(async () => aoCriar(await criarNaPasta(central, campos, pasta), pasta))
  }

  return (
    <Dialogo titulo="New chat" aviso={aviso} aoFechar={aoFechar}>
      <form onSubmit={criar}>
        <label>
          Name
          <input name="nome" required maxLength={80} placeholder="one or two words" data-foco />
        </label>
        {varios && (
          <label>
            Project
            <select name="pasta">
              {projetos.map(({ nome, pasta }) => (
                <option key={pasta} value={pasta}>
                  {nome}
                </option>
              ))}
            </select>
          </label>
        )}
        <p className="fraco">{varios ? 'With' : `In ${projetos[0]!.nome}, with`} the default model and automatic mode.</p>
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

export function NovoProjeto({ central, pastaInicial, aoCriar, aviso, tentar, aoFechar }: Comum & { central: Central; pastaInicial: string; aoCriar: PropsDoNovoChat['aoCriar'] }) {
  const [pasta, setPasta] = useState(pastaInicial)

  function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const campos = new FormData(evento.currentTarget)
    void tentar(async () => aoCriar(await criarNaPasta(central, campos, pasta), pasta))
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

export function Configuracoes({ estado, central, aviso, tentar, aoFechar }: Comum & { estado: EstadoDaTela; central: Central }) {
  const [importados, setImportados] = useState('')
  const ajudas = estado.ajudas ?? todasAsAjudas(false)
  const algumaLigada = Object.values(ajudas).includes(true)
  return (
    <Dialogo titulo="Settings" aviso={aviso} aoFechar={aoFechar}>
      <label className="marcar">
        <input type="checkbox" checked={estado.iniciaComWindows} onChange={(e) => tentar(() => central.configurar({ iniciaComWindows: e.target.checked }))} />
        Start with Windows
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
            {id === 'dicas' && ajudas.dicas && (
              <button type="button" className="pequeno" onClick={() => tentar(() => central.configurar({ dicasVistas: [] }))}>
                Show tips again
              </button>
            )}
          </li>
        ))}
      </ul>
      <h3>Bring chats from nodeterm</h3>
      <p>The same chat can’t be open in both: close it in nodeterm before using it here.</p>
      <div className="linha">
        <button type="button" onClick={() => tentar(async () => setImportados(textoImportados(await central.importarDoNodeterm())))}>
          Import from nodeterm
        </button>
        <p role="status">{importados}</p>
      </div>
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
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
