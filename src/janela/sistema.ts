export const MAC = navigator.platform.startsWith('Mac')

/** No Mac, Ctrl+clique é o botão direito e Ctrl+letra vai para o terminal: os atalhos do app usam Cmd. */
export const comAtalho = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => (MAC ? e.metaKey : e.ctrlKey)

/** Na ordem e com os símbolos que a Apple usa. */
export const ATALHOS = MAC
  ? { aoLado: '⌘-click', encolher: '⌘B', mover: '⇧⌘↑ and ⇧⌘↓' }
  : { aoLado: 'Ctrl+click', encolher: 'Ctrl+B', mover: 'Ctrl+Shift+Up and Down' }
