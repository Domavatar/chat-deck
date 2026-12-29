import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MODOS_DE_PERMISSAO, type CardNaTela, type Central, type EstadoDaTela } from '../nucleo/contratos'
import { MODOS, textoImportados } from './textos'

/** Devolve verdadeiro se o pedido deu certo; o erro vira o aviso da tela. */
export type Tentar = (pedido: () => Promise<unknown>) => Promise<boolean>

function Dialogo({ titulo, aviso, aoFechar, children }: { titulo: string; aviso: ReactNode; aoFechar: () => void; children: ReactNode }) {
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => dialogo.current!.showModal(), [])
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

interface PropsDoNovoChat extends Comum {
  central: Central
  pastaInicial: string
  projetoNovo: boolean
  aoCriar: (id: string, pasta: string) => void
}

export function NovoChat({ central, pastaInicial, projetoNovo, aoCriar, aviso, tentar, aoFechar }: PropsDoNovoChat) {
  const [pasta, setPasta] = useState(pastaInicial)

  async function criar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const campos = new FormData(evento.currentTarget)
    await tentar(async () => {
      const id = await central.criarCard({
        nome: String(campos.get('nome')),
        pasta,
        modelo: String(campos.get('modelo')).trim() || null,
        modoPermissao: campos.get('modo') as CardNaTela['modoPermissao'],
        sessaoId: null,
      })
      aoCriar(id, pasta)
    })
  }

  return (
    <Dialogo titulo={projetoNovo ? 'Novo projeto' : 'Novo chat'} aviso={aviso} aoFechar={aoFechar}>
      {projetoNovo && <p>O projeto ganha uma aba assim que o primeiro chat dele for criado.</p>}
      <form onSubmit={criar}>
        <label>
          {projetoNovo ? 'Nome do primeiro chat' : 'Nome'}
          <input name="nome" required maxLength={80} placeholder="uma ou duas palavras" autoFocus />
        </label>
        <label>
          Pasta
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
              Escolher pasta
            </button>
          </span>
        </label>
        <label>
          Modelo (opcional)
          <input name="modelo" pattern="[A-Za-z0-9._\[\]\-]{1,64}" placeholder="o padrão do Claude" />
        </label>
        <label>
          Modo de permissão
          <select name="modo" defaultValue="auto">
            {MODOS_DE_PERMISSAO.map((modo) => (
              <option key={modo} value={modo}>
                {MODOS[modo]}
              </option>
            ))}
          </select>
        </label>
        <div className="botoes">
          <button type="button" onClick={aoFechar}>
            Cancelar
          </button>
          <button className="principal">Criar</button>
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
          Nome novo
          <input name="nome" defaultValue={atual} required maxLength={80} autoFocus />
        </label>
        <div className="botoes">
          <button type="button" onClick={aoFechar}>
            Cancelar
          </button>
          <button className="principal">Renomear</button>
        </div>
      </form>
    </Dialogo>
  )
}

interface PropsDoApagar extends Comum {
  nome: string
  cards: CardNaTela[]
  central: Central
  aoApagar?: () => Promise<unknown>
}

export function Apagar({ nome, cards, central, aoApagar, aviso, tentar, aoFechar }: PropsDoApagar) {
  const [comConversa, setComConversa] = useState(false)
  const [apagando, setApagando] = useState(false)
  const varios = cards.length > 1
  const trabalhando = cards.filter((card) => card.atividade === 'trabalhando').length

  async function apagar() {
    setApagando(true)
    const apagou = await tentar(async () => {
      const respostas = await Promise.allSettled(cards.map((card) => central.apagarCard(card.id, comConversa)))
      const falha = respostas.find((resposta) => resposta.status === 'rejected')
      if (falha) throw falha.reason
      await aoApagar?.()
    })
    setApagando(false)
    if (apagou) aoFechar()
  }

  return (
    <Dialogo titulo={`Apagar ${nome}?`} aviso={aviso} aoFechar={aoFechar}>
      <p>{varios ? `Os ${cards.length} chats e as ligações deles somem daqui.` : 'O chat e as ligações dele somem daqui.'} Os arquivos da pasta do projeto não mudam.</p>
      {trabalhando > 0 && (
        <p>
          <strong>{trabalhando === 1 ? '1 chat está trabalhando e será interrompido.' : `${trabalhando} chats estão trabalhando e serão interrompidos.`}</strong>
        </p>
      )}
      <label className="marcar">
        <input type="checkbox" checked={comConversa} disabled={apagando} onChange={(e) => setComConversa(e.target.checked)} />
        {varios ? 'Apagar também as conversas do Claude' : 'Apagar também a conversa do Claude'}
      </label>
      <p>{comConversa ? 'Não dá para desfazer.' : 'Sem marcar, o que foi conversado continua nos arquivos do Claude.'}</p>
      <div className="botoes">
        <button type="button" onClick={aoFechar} autoFocus>
          Cancelar
        </button>
        <button type="button" className="perigo" disabled={apagando} onClick={apagar}>
          {apagando ? 'Apagando...' : comConversa ? 'Apagar em definitivo' : 'Apagar'}
        </button>
      </div>
    </Dialogo>
  )
}

export function Ligar({ card, outros, central, aviso, tentar, aoFechar }: Comum & { card: CardNaTela; outros: CardNaTela[]; central: Central }) {
  return (
    <Dialogo titulo={`Ligar ${card.nome} a...`} aviso={aviso} aoFechar={aoFechar}>
      {outros.length === 0 && <p>Não há outro chat nesta pasta para ligar.</p>}
      <ul className="escolhas">
        {outros.map((outro) => (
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
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
          Cancelar
        </button>
      </div>
    </Dialogo>
  )
}

export function Configuracoes({ estado, central, aviso, tentar, aoFechar }: Comum & { estado: EstadoDaTela; central: Central }) {
  const [importados, setImportados] = useState('')
  return (
    <Dialogo titulo="Configurações" aviso={aviso} aoFechar={aoFechar}>
      <label className="marcar">
        <input
          type="checkbox"
          checked={estado.iniciaComWindows}
          onChange={(e) => tentar(() => central.configurar({ iniciaComWindows: e.target.checked }))}
        />
        Iniciar com o Windows
      </label>
      <form
        onSubmit={(evento) => {
          evento.preventDefault()
          const minutosParaDormir = Number(new FormData(evento.currentTarget).get('minutos'))
          void tentar(() => central.configurar({ minutosParaDormir }))
        }}
      >
        <label>
          Minutos parado até dormir
          <span className="linha">
            <input name="minutos" type="number" min={5} max={1440} required defaultValue={estado.minutosParaDormir} />
            <button>Salvar</button>
          </span>
        </label>
      </form>
      <h3>Trazer os chats do nodeterm</h3>
      <p>O mesmo chat não pode ficar aberto nos dois: feche-o no nodeterm antes de usar aqui.</p>
      <button type="button" onClick={() => tentar(async () => setImportados(textoImportados(await central.importarDoNodeterm())))}>
        Importar do nodeterm
      </button>
      <p role="status">{importados}</p>
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
          Fechar
        </button>
      </div>
    </Dialogo>
  )
}

export function Atualizar({ versao, trabalhando, central, aviso, tentar, aoFechar }: Comum & { versao: string; trabalhando: number; central: Central }) {
  return (
    <Dialogo titulo={`Atualizar para a versão ${versao}`} aviso={aviso} aoFechar={aoFechar}>
      <p>O app fecha, instala e abre de novo. Os chats voltam sozinhos, menos os pausados.</p>
      {trabalhando > 0 && (
        <p>
          <strong>{trabalhando === 1 ? '1 chat está trabalhando e será interrompido.' : `${trabalhando} chats estão trabalhando e serão interrompidos.`}</strong>
        </p>
      )}
      <div className="botoes">
        <button type="button" onClick={aoFechar}>
          Depois
        </button>
        <button type="button" className="principal" onClick={() => tentar(async () => central.atualizar?.())}>
          Atualizar agora
        </button>
      </div>
    </Dialogo>
  )
}
