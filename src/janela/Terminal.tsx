import { useEffect, useRef, type ReactNode } from 'react'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as Xterm } from '@xterm/xterm'
import type { CardNaTela, Central } from '../nucleo/contratos'
import { MAC } from './sistema'
import { estadoDe } from './textos'

// Abrir e fechar o mesmo card vão em fila: um fechar que ultrapassa um abrir lento deixaria o principal mandando saída.
const filas = new Map<string, Promise<unknown>>()

function naFila<T>(id: string, pedido: () => Promise<T>): Promise<T> {
  const proximo = (filas.get(id) ?? Promise.resolve()).then(pedido)
  filas.set(id, proximo.catch(() => {}))
  return proximo
}

interface Props {
  central: Central
  card: CardNaTela
  projeto: string
  ligados: CardNaTela[]
  menu: ReactNode
  focado: boolean
  /** Muda a cada clique no chat, para o foco voltar ao terminal que já estava escolhido. */
  vez: number
  aoFocar: () => void
  aoFechar: () => void
  aoLigar: () => void
  aoDesligar: (outro: string) => void
  aoSair: () => void
  aoFalhar: (erro: unknown) => void
}

export function Terminal({ central, card, projeto, ligados, menu, focado, vez, aoFocar, aoFechar, aoLigar, aoDesligar, aoSair, aoFalhar }: Props) {
  const { id, nome } = card
  const caixa = useRef<HTMLDivElement>(null)
  const terminal = useRef<Xterm>(null)
  const avisos = useRef({ aoSair, aoFalhar })
  useEffect(() => {
    avisos.current = { aoSair, aoFalhar }
  })

  useEffect(() => {
    const tela = caixa.current!
    const xterm = new Xterm({
      scrollback: 3000,
      cursorBlink: !matchMedia('(prefers-reduced-motion: reduce)').matches,
      fontFamily: "'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace",
      fontSize: 13,
      theme: { background: '#14161a', foreground: '#e4e6ea' },
      linkHandler: {
        activate: (_evento, endereco) => void window.open(endereco),
        // O texto do link pode dizer uma coisa e o endereço ser outro.
        hover: (_evento, endereco) => (tela.title = endereco),
        leave: () => tela.removeAttribute('title'),
      },
    })
    const ajuste = new FitAddon()
    xterm.loadAddon(ajuste)
    xterm.open(tela)
    ajuste.fit()
    terminal.current = xterm

    xterm.attachCustomKeyEventHandler((tecla) => {
      const apertou = tecla.type === 'keydown'
      // O terminal prende o Tab, então o teclado precisa de outra saída.
      if (tecla.key === 'F6') {
        if (apertou) avisos.current.aoSair()
      } else if (tecla.key === 'Enter' && tecla.shiftKey) {
        if (apertou) central.escrever(id, '\x1b\r')
      } else if (MAC) {
        // Ctrl+C e Ctrl+V são do Claude; Cmd+C e Cmd+V chegam pelo menu Edit, como eventos que o xterm já trata.
        return true
      } else if (tecla.ctrlKey && tecla.key.toLowerCase() === 'c' && xterm.hasSelection()) {
        if (apertou) {
          navigator.clipboard.writeText(xterm.getSelection()).catch(avisos.current.aoFalhar)
          xterm.clearSelection()
        }
      } else {
        // Sem preventDefault, o Ctrl+V vira o evento paste, que o xterm já trata.
        return !(tecla.ctrlKey && tecla.key.toLowerCase() === 'v')
      }
      tecla.preventDefault()
      return false
    })

    let montado = true
    let espera: string[] | null = []
    const parar = central.aoReceberSaida((de, dados) => {
      if (de !== id) return
      if (espera) espera.push(dados)
      else xterm.write(dados)
    })
    xterm.onResize(({ cols, rows }) => central.redimensionar(id, cols, rows))
    naFila(id, () => central.abrirTerminal(id, xterm.cols, xterm.rows)).then(
      (historico) => {
        if (!montado) return
        // A digitação só liga depois do histórico: perguntas de terminal gravadas nele não podem ser respondidas de novo.
        xterm.write(historico, () => xterm.onData((dados) => central.escrever(id, dados)))
        for (const dados of espera ?? []) xterm.write(dados)
        espera = null
      },
      (erro) => avisos.current.aoFalhar(erro),
    )

    const observador = new ResizeObserver(() => ajuste.fit())
    observador.observe(tela)

    return () => {
      montado = false
      observador.disconnect()
      parar()
      naFila(id, () => central.fecharTerminal(id)).catch((erro) => avisos.current.aoFalhar(erro))
      xterm.dispose()
    }
  }, [central, id])

  useEffect(() => {
    // Quem chegou pelo teclado a um botão do cabeçalho fica nele: senão não alcançaria o de desligar.
    if (focado && !caixa.current!.parentElement!.contains(document.activeElement)) terminal.current?.focus()
  }, [focado, vez])

  return (
    <section className={focado ? 'terminal focado' : 'terminal'} aria-label={`${nome} terminal`} data-estado={estadoDe(card)} onFocus={aoFocar} onPointerDown={aoFocar}>
      <header>
        <span className="ponto" />
        <h2>{nome}</h2>
        <span className="do-projeto">{projeto}</span>
        <span className="folga" />
        <button type="button" className="ligar" aria-label={`Link ${nome} to...`} onClick={aoLigar}>
          Link to...
        </button>
        {menu}
        <button type="button" onClick={aoFechar} title="F6 returns to the list" aria-label={`Close the ${nome} terminal`}>
          Close
        </button>
      </header>
      {ligados.length > 0 && (
        <div className="ligados">
          <span>Linked to</span>
          <ul aria-label={`Linked to ${nome}`}>
            {ligados.map((outro) => (
              <li key={outro.id}>
                {outro.nome}
                <button type="button" aria-label={`Unlink from ${outro.nome}`} title={`Unlink from ${outro.nome}`} onClick={() => aoDesligar(outro.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="tela" ref={caixa} />
    </section>
  )
}
