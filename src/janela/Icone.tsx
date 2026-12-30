const DESENHOS = {
  encolher: 'M8.5 3 L4.5 7 L8.5 11',
  mostrar: 'M5.5 3 L9.5 7 L5.5 11',
  aberto: 'M3 5.5 L7 9.5 L11 5.5',
  feito: 'M2.5 7.5 L5.5 10.5 L11.5 4',
  relogio: 'M7 1.5 a5.5 5.5 0 1 0 0.01 0 M7 4 V7 L9 8.5',
  ajustes: 'M1.5 4 H7 M10.5 4 H12.5 M1.5 10 H3.5 M7 10 H12.5 M7 4 a1.75 1.75 0 1 0 3.5 0 a1.75 1.75 0 1 0 -3.5 0 M3.5 10 a1.75 1.75 0 1 0 3.5 0 a1.75 1.75 0 1 0 -3.5 0',
}

export function Icone({ desenho }: { desenho: keyof typeof DESENHOS }) {
  return (
    <svg className="icone" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <path d={DESENHOS[desenho]} />
    </svg>
  )
}
