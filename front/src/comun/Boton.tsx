import {useState, type ReactNode} from 'react';
import {useSesion} from '../nucleo/sesion';

type Props = {
  accion: () => Promise<unknown>;
  children: ReactNode;
  className?: string;
  /** Si está, hay que tocar dos veces: la primera muestra este texto. */
  confirmar?: string;
};

/** Botón que habla con el servidor: gira mientras espera y avisa si algo falla. */
export function Boton({accion, children, className = '', confirmar}: Props) {
  const {hacer} = useSesion();
  const [ocupado, setOcupado] = useState(false), [tocado, setTocado] = useState(false);
  async function tocar() {
    if (confirmar && !tocado) return setTocado(true);
    setOcupado(true);
    await hacer(accion);
    setOcupado(false);
    setTocado(false);
  }
  return <button type="button" className={`${className} ${ocupado ? 'girando' : ''}`} disabled={ocupado} aria-busy={ocupado} onClick={tocar}>
    {tocado ? confirmar : children}
  </button>;
}

export const Aprobar = ({accion, children}: Pick<Props, 'accion' | 'children'>) =>
  <Boton className="si" accion={accion}><span aria-hidden="true">✓</span> {children}</Boton>;
