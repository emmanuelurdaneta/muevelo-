/** Botones para elegir una vista. */
export function Pestanas<T extends string>({opciones, elegida, elegir}: {opciones: readonly (readonly [T, string])[]; elegida: T; elegir: (k: T) => void}) {
  return <div className="tabs">
    {opciones.map(([k, texto]) => <button key={k} aria-pressed={k === elegida} onClick={() => elegir(k)}>{texto}</button>)}
  </div>;
}

export function Cifra({valor, children, mal}: {valor: string | number; children: string; mal?: boolean}) {
  return <div><p className={`big ${mal ? 'bad' : ''}`}>{valor}</p>{children}</div>;
}
