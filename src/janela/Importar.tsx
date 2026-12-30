import { useEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import type { Central, ConversaAchada, ConversasAchadas } from '../nucleo/contratos'
import { mesmaPasta, nomeDaPasta } from '../nucleo/regras'
import { Dialogo, type Comum } from './Dialogos'
import { Icone } from './Icone'
import { quandoAbriu, quantosChats } from './textos'

/** Em partes, para o andamento aparecer sem uma leitura do disco por conversa. */
const POR_VEZ = 10

const titulo = ({ titulo, semTitulo }: ConversaAchada) => (semTitulo ? `“${titulo}”` : titulo)

function porPasta(conversas: ConversaAchada[]) {
  const grupos: { pasta: string; conversas: ConversaAchada[] }[] = []
  for (const conversa of [...conversas].sort((a, b) => b.ultimaAtividade - a.ultimaAtividade)) {
    const grupo = grupos.find(({ pasta }) => mesmaPasta(pasta, conversa.pasta))
    if (grupo) grupo.conversas.push(conversa)
    else grupos.push({ pasta: conversa.pasta, conversas: [conversa] })
  }
  return grupos
}

function Caixa({ parcial = false, ...resto }: { parcial?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const caixa = useRef<HTMLInputElement>(null)
  useEffect(() => {
    caixa.current!.indeterminate = parcial
  }, [parcial])
  return <input ref={caixa} type="checkbox" {...resto} />
}

type Fase = { nome: 'procurando' | 'lista' } | { nome: 'importando'; feitas: number; total: number } | { nome: 'pronto'; vieram: number; ficaram: number }

export function Importar({ central, aoImportar, aviso, tentar, aoFechar }: Comum & { central: Central; aoImportar: () => void }) {
  const [fase, setFase] = useState<Fase>({ nome: 'procurando' })
  const [{ conversas, semPasta }, setAchadas] = useState<ConversasAchadas>({ conversas: [], semPasta: 0 })
  const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set())
  const [busca, setBusca] = useState('')

  const procurar = async () => {
    setAchadas(await central.listarConversas())
    setFase({ nome: 'lista' })
  }
  useEffect(() => void tentar(procurar), [])

  const procurada = busca.trim().toLowerCase()
  const achadas = conversas.filter(({ titulo, pasta }) => `${titulo}\n${nomeDaPasta(pasta)}`.toLowerCase().includes(procurada))
  const escolhidas = conversas.filter(({ sessaoId, aberta }) => !aberta && marcadas.has(sessaoId)).map(({ sessaoId }) => sessaoId)

  /** A caixa que marca várias, entre as que podem vir. */
  function deVarias(grupo: ConversaAchada[]) {
    const livres = grupo.filter(({ aberta }) => !aberta)
    const quantas = livres.filter(({ sessaoId }) => marcadas.has(sessaoId)).length
    return {
      disabled: livres.length === 0,
      checked: quantas > 0 && quantas === livres.length,
      parcial: quantas > 0 && quantas < livres.length,
      onChange: () => marcar(livres, quantas < livres.length),
    }
  }
  function marcar(quais: ConversaAchada[], sim: boolean) {
    const novas = new Set(marcadas)
    for (const { sessaoId } of quais) {
      if (sim) novas.add(sessaoId)
      else novas.delete(sessaoId)
    }
    setMarcadas(novas)
  }

  async function importar() {
    const total = escolhidas.length
    let vieram = 0
    const deuCerto = await tentar(async () => {
      for (let feitas = 0; feitas < total; feitas += POR_VEZ) {
        setFase({ nome: 'importando', feitas, total })
        vieram += (await central.importarConversas(escolhidas.slice(feitas, feitas + POR_VEZ))).vieram
      }
    })
    if (vieram > 0) aoImportar()
    if (deuCerto) return setFase({ nome: 'pronto', vieram, ficaram: total - vieram })
    // As que já vieram saem da lista.
    await procurar().catch(() => setFase({ nome: 'lista' }))
  }

  return (
    <Dialogo titulo="Import chats" passo={fase.nome} aviso={aviso} aoFechar={aoFechar}>
      {fase.nome === 'procurando' && (
        <>
          {!aviso && <p role="status">Looking for conversations...</p>}
          <div className="botoes">
            <button type="button" onClick={aoFechar}>
              Cancel
            </button>
          </div>
        </>
      )}
      {fase.nome === 'lista' && conversas.length === 0 && (
        <>
          <p>No conversations to import.</p>
          <p className="fraco">Conversations you have with Claude Code outside Chat Deck will show here.</p>
          <DeFora quantas={semPasta} />
          <div className="botoes">
            <button type="button" onClick={aoFechar} data-foco>
              Close
            </button>
          </div>
        </>
      )}
      {fase.nome === 'lista' && conversas.length > 0 && (
        <>
          <p className="fraco">Claude Code conversations on this computer. Importing doesn’t move, copy or change them.</p>
          <input type="search" aria-label="Search conversations" placeholder="Search by project or title" value={busca} onChange={(e) => setBusca(e.target.value)} data-foco />
          <div className="linha">
            <label className="marcar todas">
              <Caixa {...deVarias(achadas)} />
              {procurada ? 'Select all found' : 'Select all'}
            </label>
            <span className="fraco" role="status">
              {procurada ? `${achadas.length} found` : conversas.length === 1 ? '1 conversation' : `${conversas.length} conversations`}
            </span>
          </div>
          <ul className="conversas">
            {porPasta(achadas).map(({ pasta, conversas: doProjeto }) => (
              <li key={pasta}>
                <label className="marcar projeto-achado">
                  <Caixa aria-label={`All of ${nomeDaPasta(pasta)}`} {...deVarias(doProjeto)} />
                  <strong>{nomeDaPasta(pasta)}</strong>
                  <small title={pasta}>{pasta}</small>
                  <small>
                    {doProjeto.filter(({ sessaoId }) => marcadas.has(sessaoId)).length} of {doProjeto.length}
                  </small>
                </label>
                {doProjeto.map((conversa) => (
                  <label key={conversa.sessaoId} className="marcar conversa" title={titulo(conversa)}>
                    <input type="checkbox" aria-label={titulo(conversa)} disabled={conversa.aberta} checked={marcadas.has(conversa.sessaoId)} onChange={(e) => marcar([conversa], e.target.checked)} />
                    <span className="nome">
                      {titulo(conversa)}
                      {conversa.aberta && <small>Open in another program. Close it there to import it.</small>}
                    </span>
                    <small>{quandoAbriu(conversa.ultimaAtividade)}</small>
                  </label>
                ))}
              </li>
            ))}
          </ul>
          <DeFora quantas={semPasta} />
          <div className="botoes">
            <strong role="status">{escolhidas.length === 0 ? 'None selected' : `${escolhidas.length} selected`}</strong>
            <button type="button" onClick={aoFechar}>
              Cancel
            </button>
            <button type="button" className={escolhidas.length > 0 ? 'principal' : undefined} disabled={escolhidas.length === 0} onClick={importar}>
              {escolhidas.length === 0 ? 'Import' : `Import ${quantosChats(escolhidas.length)}`}
            </button>
          </div>
        </>
      )}
      {fase.nome === 'importando' && (
        <>
          <p role="status">
            Importing {fase.feitas} of {fase.total}...
          </p>
          <progress aria-label="Importing chats" value={fase.feitas} max={fase.total} />
          <p className="fraco">Nothing is opened now.</p>
        </>
      )}
      {fase.nome === 'pronto' && (
        <>
          <p className="feito" role="status">
            <Icone desenho="feito" />
            <strong>{quantosChats(fase.vieram)} imported</strong>
          </p>
          {fase.vieram > 0 && <p>{fase.vieram === 1 ? 'It’s in Old chats, paused, inside its project. Click it to continue.' : 'They’re in Old chats, paused, inside their projects. Click one to continue it.'}</p>}
          {fase.ficaram > 0 && <p className="fraco">{fase.ficaram === 1 ? '1 stayed out: it was opened in another program.' : `${fase.ficaram} stayed out: they were opened in another program.`}</p>}
          <div className="botoes">
            <button type="button" className="principal" onClick={aoFechar} data-foco>
              Done
            </button>
          </div>
        </>
      )}
    </Dialogo>
  )
}

function DeFora({ quantas }: { quantas: number }) {
  if (quantas === 0) return null
  return <p className="fraco de-fora">{quantas === 1 ? '1 was left out: its folder wasn’t found.' : `${quantas} were left out: their folders weren’t found.`}</p>
}
