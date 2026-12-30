import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Central, SituacaoDoClaude } from '../nucleo/contratos'
import { nomeDaPasta } from '../nucleo/regras'
import type { Tentar } from './Dialogos'
import { Icone } from './Icone'

const PAGINA_DE_INSTALACAO = 'https://code.claude.com/docs/en/setup'

const PASSOS = {
  feito: { icone: 'feito', texto: 'Done' },
  fazer: { icone: 'atencao', texto: 'To do' },
  'sem-resposta': { icone: 'atencao', texto: 'Couldn’t check' },
  conferindo: { icone: 'relogio', texto: 'Checking...' },
  depois: { icone: 'relogio', texto: 'Next' },
  opcional: { icone: 'documento', texto: 'Optional' },
} as const

function Passo({ estado, titulo, explica, children }: { estado: keyof typeof PASSOS; titulo: string; explica?: string; children?: ReactNode }) {
  const { icone, texto } = PASSOS[estado]
  return (
    <li className={estado}>
      <Icone desenho={icone} />
      <div>
        <strong>{titulo}</strong>
        {explica && <p className="fraco">{explica}</p>}
        {children && <div className="linha">{children}</div>}
      </div>
      <span>{texto}</span>
    </li>
  )
}

interface Props {
  central: Central
  tentar: Tentar
  aoImportar: () => void
  aoCriar: (pasta: string) => void
  aoPular: () => void
}

export function Abertura({ central, tentar, aoImportar, aoCriar, aoPular }: Props) {
  const [situacao, setSituacao] = useState<SituacaoDoClaude | null>(null)
  const [conferindo, setConferindo] = useState(true)
  const [achadas, setAchadas] = useState(0)
  const [pasta, setPasta] = useState<string | null>(null)
  const emCurso = useRef(false)
  const instalado = situacao?.instalado ?? false
  const conectado = situacao?.conectado ?? false

  async function conferir() {
    if (emCurso.current) return
    emCurso.current = true
    setSituacao(await central.conferirClaude().catch(() => null))
    setConferindo(false)
    emCurso.current = false
  }
  function conferirDeNovo() {
    setConferindo(true)
    void conferir()
  }

  useEffect(() => void conferir(), [])
  // A pessoa volta do navegador, ou de instalar o Claude.
  useEffect(() => {
    if (conectado) return
    window.addEventListener('focus', conferir)
    return () => window.removeEventListener('focus', conferir)
  }, [conectado])
  useEffect(() => {
    // Sem a lista, só não aparece o convite para trazer as conversas.
    if (conectado) central.listarConversas().then(({ conversas }) => setAchadas(conversas.length), () => undefined)
  }, [central, conectado])

  const escolher = () =>
    tentar(async () => {
      const escolhida = await central.escolherPasta()
      if (escolhida) setPasta(escolhida)
    })
  const deNovo = (
    <button type="button" disabled={conferindo} onClick={conferirDeNovo}>
      Check again
    </button>
  )
  const semSituacao = situacao === null
  const naoSei = instalado && situacao?.conectado === null

  return (
    <div className="abertura">
      <div>
        <h2>Set up Chat Deck</h2>
        <p className="fraco">A few quick checks before your first chat.</p>
        <ol aria-live="polite">
          <Passo
            estado={instalado ? 'feito' : conferindo ? 'conferindo' : semSituacao ? 'sem-resposta' : 'fazer'}
            titulo={instalado ? 'Claude Code is installed' : semSituacao ? 'Claude Code' : 'Install Claude Code'}
            explica={semSituacao || instalado ? undefined : 'It’s the program that runs your chats. Install it, then come back here.'}
          >
            {!instalado && !(semSituacao && conferindo) && (
              <>
                {!semSituacao && (
                  <button type="button" className="principal" onClick={() => window.open(PAGINA_DE_INSTALACAO)}>
                    Open install page
                  </button>
                )}
                {deNovo}
              </>
            )}
          </Passo>
          <Passo
            estado={conectado ? 'feito' : conferindo && (semSituacao || instalado) ? 'conferindo' : !instalado ? 'depois' : naoSei ? 'sem-resposta' : 'fazer'}
            titulo={conectado ? 'Your account is connected' : naoSei || (semSituacao && conferindo) ? 'Your Claude account' : 'Connect your Claude account'}
            explica={instalado && !conectado && !naoSei ? 'You sign in on Claude’s page, in your browser. Chat Deck never asks for your password or keeps it.' : undefined}
          >
            {instalado && !conectado && (
              <>
                {!naoSei && (
                  <button
                    type="button"
                    className="principal"
                    onClick={() =>
                      tentar(async () => {
                        await central.entrarNaConta()
                        await conferir()
                      })
                    }
                  >
                    Sign in
                  </button>
                )}
                {deNovo}
              </>
            )}
          </Passo>
          {achadas > 0 && !pasta && (
            <Passo estado="opcional" titulo="Bring chats you already have" explica={achadas === 1 ? 'Found 1 Claude Code conversation on this computer.' : `Found ${achadas} Claude Code conversations on this computer.`}>
              <button type="button" onClick={aoImportar}>
                Choose chats
              </button>
            </Passo>
          )}
          <Passo
            estado={pasta ? 'feito' : conectado ? 'fazer' : 'depois'}
            titulo={pasta ? `First folder: ${nomeDaPasta(pasta)}` : 'Choose your first folder'}
            explica={pasta ? undefined : 'The folder where your project is, or an empty one.'}
          >
            {conectado && !pasta && (
              <button type="button" className="principal" onClick={escolher}>
                Choose folder
              </button>
            )}
          </Passo>
        </ol>
        <div className="linha">
          {pasta ? (
            <>
              <button type="button" className="principal" onClick={() => aoCriar(pasta)}>
                Create first chat
              </button>
              <button type="button" onClick={escolher}>
                Change folder
              </button>
            </>
          ) : (
            <button type="button" onClick={aoPular}>
              Skip setup
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
