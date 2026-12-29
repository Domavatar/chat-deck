import { useId, type ReactNode } from 'react'
import { MODOS_DE_PERMISSAO, type CardNaTela, type Central, type MudancaDeCard } from '../nucleo/contratos'
import type { Tentar } from './Dialogos'
import { MODOS } from './textos'

/** O popover do navegador fica por cima de tudo, fecha com Esc ou clique fora e se posiciona pelo botão. */
export function Menu({ texto, nome, children }: { texto: string; nome: string; children: ReactNode }) {
  const id = useId()
  return (
    <>
      <button type="button" popoverTarget={id} aria-label={nome}>
        {texto}
      </button>
      <div id={id} popover="auto" className="menu">
        {children}
      </div>
    </>
  )
}

export function Item({ perigo, aoClicar, children }: { perigo?: boolean; aoClicar: () => unknown; children: ReactNode }) {
  return (
    <button
      type="button"
      className={perigo ? 'perigo' : undefined}
      onClick={(e) => {
        // Antes da ação: o foco volta ao botão do menu, e é para lá que o diálogo o devolve.
        e.currentTarget.closest<HTMLElement>('[popover]')!.hidePopover?.()
        aoClicar()
      }}
    >
      {children}
    </button>
  )
}

export type PedidoDoChat = 'ligar' | 'renomear' | 'apagar'

interface PropsDoMenuDoChat {
  card: CardNaTela
  central: Central
  tentar: Tentar
  pedir: (tipo: PedidoDoChat, id: string) => void
}

const VALE_DEPOIS = 'Applies the next time the chat opens.'

export function MenuDoChat({ card, central, tentar, pedir }: PropsDoMenuDoChat) {
  const mudar = (mudanca: MudancaDeCard) => tentar(() => central.mudarCard(card.id, mudanca))
  return (
    <Menu texto="More" nome={`More options for ${card.nome}`}>
      <Item aoClicar={() => pedir('ligar', card.id)}>Link to...</Item>
      <Item aoClicar={() => pedir('renomear', card.id)}>Rename</Item>
      {card.atividade !== 'dormindo' && card.atividade !== 'pausado' && <Item aoClicar={() => tentar(() => central.dormir(card.id))}>Sleep</Item>}
      {(card.atividade === 'dormindo' || card.atividade === 'falhou') && <Item aoClicar={() => tentar(() => central.acordar(card.id))}>Wake up</Item>}
      <Item aoClicar={() => mudar({ pausado: !card.pausado })}>{card.pausado ? 'Resume' : 'Pause'}</Item>
      <hr />
      <label className="marcar">
        <input type="checkbox" checked={card.sempreAcordado} onChange={(e) => mudar({ sempreAcordado: e.target.checked })} />
        Always awake
      </label>
      <label className="marcar" title="This chat’s Claude can open chats in this folder, link to the ones already there and close linked ones that are done.">
        <input type="checkbox" checked={card.podeCriarChats === true} onChange={(e) => mudar({ podeCriarChats: e.target.checked })} />
        Can create, link and close chats
      </label>
      <hr />
      <label className="campo" title={`${VALE_DEPOIS} To change it now, use Shift+Tab in the terminal.`}>
        Permission mode
        <select value={card.modoPermissao} onChange={(e) => mudar({ modoPermissao: e.target.value as CardNaTela['modoPermissao'] })}>
          {MODOS_DE_PERMISSAO.map((modo) => (
            <option key={modo} value={modo}>
              {MODOS[modo]}
            </option>
          ))}
        </select>
      </label>
      <label className="campo" title={VALE_DEPOIS}>
        Model
        <input
          key={card.modelo}
          defaultValue={card.modelo ?? ''}
          placeholder="Claude’s default"
          pattern="[A-Za-z0-9._\[\]\-]{1,64}"
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          onBlur={({ currentTarget: campo }) => {
            if ((campo.value || null) === card.modelo) return
            if (campo.validity.valid) return void mudar({ modelo: campo.value || null })
            campo.value = card.modelo ?? ''
            void tentar(() => Promise.reject(new Error('That model name is not valid. Use letters, numbers, dots and hyphens.')))
          }}
        />
      </label>
      <hr />
      <Item perigo aoClicar={() => pedir('apagar', card.id)}>
        Delete
      </Item>
    </Menu>
  )
}
