import { useState, type DragEvent, type KeyboardEvent } from 'react'
import type { CardNaTela, Uso } from '../nucleo/contratos'
import { maisRecente, ultimaAbertura } from '../nucleo/regras'
import { Icone } from './Icone'
import { Item, Menu } from './Menu'
import { ATALHOS, comAtalho } from './sistema'
import { andamento, nomeComAndamento, quandoAbriu, quandoRenova, siglas } from './textos'

export interface Projeto {
  /** O nome da pasta; o que a pessoa vê é `nome`. */
  id: string
  nome: string
  cards: CardNaTela[]
  fechado: boolean
}

export const TODOS = ''
const ARRASTADO = 'application/x-aba'

interface Props {
  abertos: Projeto[]
  antigos: Projeto[]
  atual: string
  encolhida: boolean
  uso: Uso | null | undefined
  atualizacao: string | null | undefined
  aoEncolher: (encolhida: boolean) => void
  aoEscolher: (projeto: string) => void
  aoReabrir: (projeto: string) => void
  aoFechar: (projeto: string) => void
  aoMover: (levado: string, lugar: string) => void
  aoCriar: () => void
  /** Sem isto, a ajuda está desligada e o item sai do menu. */
  aoPreparar?: (projeto: string) => void
  pedir: (tipo: 'renomear-projeto' | 'apagar-projeto', projeto: string) => void
  aoLimpar: () => void
  aoConfigurar: () => void
  aoAtualizar: () => void
}

export function Projetos(p: Props) {
  const { abertos, antigos, atual, encolhida, uso, atualizacao, aoEncolher, aoEscolher, aoReabrir, aoFechar, aoMover, aoCriar, aoPreparar, pedir, aoLimpar, aoConfigurar, aoAtualizar } = p
  const [mostraAntigos, setMostraAntigos] = useState(false)
  const [sobre, setSobre] = useState<string | null>(null)
  const curtos = siglas(abertos.map(({ nome }) => nome))
  const textoDoEncolher = `${encolhida ? 'Show project names' : 'Collapse projects'} (${ATALHOS.encolher})`
  // All não mostra bola: quem mostra atividade é cada projeto.
  const deTodos = { ...andamento(abertos.flatMap(({ cards }) => cards)), rodando: 0, terminaram: 0 }

  const arrastavel = (projeto: string) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => e.dataTransfer.setData(ARRASTADO, projeto),
    onDragOver: (e: DragEvent) => {
      if (!e.dataTransfer.types.includes(ARRASTADO)) return
      e.preventDefault()
      setSobre(projeto)
    },
    onDragLeave: () => setSobre(null),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      setSobre(null)
      aoMover(e.dataTransfer.getData(ARRASTADO), projeto)
    },
    onKeyDown: (e: KeyboardEvent) => {
      const lado = { ArrowUp: -1, ArrowDown: 1 }[e.key]
      if (!lado || !comAtalho(e) || !e.shiftKey) return
      e.preventDefault()
      const vizinho = abertos[abertos.findIndex(({ id }) => id === projeto) + lado]
      if (vizinho) aoMover(projeto, vizinho.id)
    },
  })

  return (
    <nav className={encolhida ? 'projetos encolhida' : 'projetos'} aria-label="Projects">
      <header>
        {!encolhida && <h1>Projects</h1>}
        <button type="button" className="so-icone" aria-label={textoDoEncolher} title={textoDoEncolher} aria-expanded={!encolhida} onClick={() => aoEncolher(!encolhida)}>
          <Icone desenho={encolhida ? 'mostrar' : 'encolher'} />
        </button>
      </header>
      <ul className="lista-de-projetos">
        <li className="projeto">
          <Botao nome="All" curto="All" encolhida={encolhida} ativo={atual === TODOS} sinais={deTodos} aoClicar={() => aoEscolher(TODOS)} />
        </li>
        {abertos.map(({ id, nome, cards }, i) => (
          <li key={id} className={sobre === id ? 'projeto sobre' : 'projeto'} {...arrastavel(id)}>
            <Botao
              nome={nome}
              curto={curtos[i]!}
              encolhida={encolhida}
              ativo={atual === id}
              sinais={andamento(cards)}
              dica={`Drag to change the order, or use ${ATALHOS.mover}`}
              aoClicar={() => aoEscolher(id)}
            />
            {!encolhida && (
              <div className="opcoes">
                <Menu texto="⋯" nome={`More options for ${nome}`}>
                  <Item aoClicar={() => pedir('renomear-projeto', id)}>Rename</Item>
                  {aoPreparar && <Item aoClicar={() => aoPreparar(id)}>Prepare this project</Item>}
                  <Item aoClicar={() => aoFechar(id)}>Close project</Item>
                  <Item perigo aoClicar={() => pedir('apagar-projeto', id)}>
                    Delete project
                  </Item>
                </Menu>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className={encolhida ? 'so-icone novo-projeto' : 'novo-projeto'} aria-label="New project" title="New project" onClick={aoCriar}>
        {encolhida ? '+' : 'New project'}
      </button>
      <span className="folga" />
      {antigos.length > 0 && encolhida && (
        <button
          type="button"
          className="so-icone"
          aria-label="Old projects"
          title="Old projects"
          onClick={() => {
            aoEncolher(false)
            setMostraAntigos(true)
          }}
        >
          <Icone desenho="relogio" />
        </button>
      )}
      {antigos.length > 0 && !encolhida && (
        <section className="antigos" aria-label="Old projects">
          <div className="barra">
            <button type="button" className="abre-e-fecha" aria-expanded={mostraAntigos} onClick={() => setMostraAntigos(!mostraAntigos)}>
              <Icone desenho={mostraAntigos ? 'aberto' : 'mostrar'} />
              Old projects <small>{antigos.length}</small>
            </button>
            {mostraAntigos && (
              <button type="button" aria-label="Clean up old projects" onClick={aoLimpar}>
                Clean up...
              </button>
            )}
          </div>
          {mostraAntigos && (
            <ul>
              {antigos
                .map((projeto) => ({ ...projeto, abertoEm: ultimaAbertura(projeto.cards) }))
                .sort(maisRecente)
                .map(({ id, nome, abertoEm }) => (
                  <li key={id} className="antigo">
                    <button type="button" className="reabrir" aria-label={nome} title={`Open ${nome} again`} onClick={() => aoReabrir(id)}>
                      <span className="nome">{nome}</span>
                      <small>{quandoAbriu(abertoEm)}</small>
                    </button>
                    <div className="acoes">
                      <button type="button" className="perigo" aria-label={`Delete ${nome}`} onClick={() => pedir('apagar-projeto', id)}>
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
            </ul>
          )}
        </section>
      )}
      <footer>
        {atualizacao && (
          <button type="button" className="principal" aria-label={`Update to version ${atualizacao}`} title={`Update to version ${atualizacao}`} onClick={aoAtualizar}>
            {encolhida ? '↑' : `Update to version ${atualizacao}`}
          </button>
        )}
        {uso && <MedidorDeUso uso={uso} encolhida={encolhida} />}
        {encolhida ? (
          <button type="button" className="so-icone" aria-label="Settings" title="Settings" onClick={aoConfigurar}>
            <Icone desenho="ajustes" />
          </button>
        ) : (
          <button type="button" onClick={aoConfigurar}>
            Settings
          </button>
        )}
      </footer>
    </nav>
  )
}

interface PropsDoBotao {
  nome: string
  curto: string
  encolhida: boolean
  ativo: boolean
  sinais: ReturnType<typeof andamento>
  dica?: string
  aoClicar: () => void
}

function Botao({ nome, curto, encolhida, ativo, sinais, dica, aoClicar }: PropsDoBotao) {
  const completo = nomeComAndamento(nome, sinais)
  return (
    <button type="button" className="escolher" aria-pressed={ativo} aria-label={completo} title={[completo, dica].filter(Boolean).join('. ')} onClick={aoClicar}>
      <span className="nome">{encolhida ? curto : nome}</span>
      <span className="bolas">
        {sinais.rodando > 0 && <span className="bola rodando" />}
        {sinais.terminaram > 0 && <span className="bola terminou" />}
      </span>
      {sinais.chamam > 0 && <span className="marca">{sinais.chamam}</span>}
    </button>
  )
}

function MedidorDeUso({ uso, encolhida }: { uso: Uso; encolhida: boolean }) {
  const janelas = [
    ['5-hour session', '5 h', uso.sessao],
    ['Week', 'week', uso.semana],
  ] as const
  return (
    <section className="uso" aria-label="Claude usage" title={`Read at ${new Date(uso.lidoEm).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}>
      {janelas.map(([nome, curto, { porcento, renovaEm }]) => (
        <div key={nome} title={encolhida ? `${nome}, ${quandoRenova(renovaEm)}` : undefined}>
          <p>
            <span>{encolhida ? curto : nome}</span> <strong>{porcento}%</strong>
          </p>
          {!encolhida && (
            <>
              <meter aria-label={nome} min={0} max={100} low={70} high={90} optimum={0} value={porcento} />
              <small>{quandoRenova(renovaEm)}</small>
            </>
          )}
        </div>
      ))}
    </section>
  )
}
