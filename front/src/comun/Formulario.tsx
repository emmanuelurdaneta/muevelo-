import {useId, useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {celular, digitos} from '../nucleo/formato';
import {useSesion} from '../nucleo/sesion';

type Props = {alEnviar: () => Promise<unknown>; alTerminar?: () => void; boton: string; children: ReactNode; className?: string; cancelar?: () => void; hecho?: string};

/** Formulario que se guarda en el servidor. "hecho" es el aviso si salió bien. */
export function Formulario({alEnviar, alTerminar, boton, children, className = 'card', cancelar, hecho}: Props) {
  const {hacer, avisar} = useSesion();
  const [ocupado, setOcupado] = useState(false);
  return <form className={className} onSubmit={async e => {
    e.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    const bien = await hacer(alEnviar);
    setOcupado(false);
    if (!bien) return;
    if (hecho) avisar(hecho);
    alTerminar?.();
  }}>
    {children}
    <button className={`go ${ocupado ? 'girando' : ''}`} disabled={ocupado}>{boton}</button>
    {cancelar && <button type="button" onClick={cancelar}>Cancelar</button>}
  </form>;
}

type Campo = {rotulo: string; valor: string; cambiar: (v: string) => void};

export function Texto({rotulo, valor, cambiar, ...resto}: Campo & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  return <label>{rotulo}<input {...resto} value={valor} onChange={e => cambiar(e.target.value)} /></label>;
}

export function Numero(p: Campo & {max?: number}) {
  return <Texto {...p} type="number" min={0} step={1} required />;
}

export function Parrafo({rotulo, valor, cambiar, ...resto}: Campo & Omit<ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  return <label>{rotulo}<textarea {...resto} value={valor} onChange={e => cambiar(e.target.value)} /></label>;
}

export function Lista({rotulo, valor, cambiar, opciones}: Campo & {opciones: string[]}) {
  return <label>{rotulo}<select value={valor} onChange={e => cambiar(e.target.value)}>{opciones.map(o => <option key={o}>{o}</option>)}</select></label>;
}

export function Casilla({rotulo, valor, cambiar}: {rotulo: string; valor: boolean; cambiar: (v: boolean) => void}) {
  return <label className="check"><input type="checkbox" checked={valor} onChange={e => cambiar(e.target.checked)} />{rotulo}</label>;
}

/** Separa el número mientras se escribe y dice cuántos dígitos faltan. */
export function CampoCelular({valor, cambiar, ...resto}: Omit<Campo, 'rotulo'> & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const id = useId(), falta = 10 - digitos(valor).length;
  const ayuda = falta === 10 ? 'Código de área y número, sin 0 ni 15.' : falta ? `${falta > 1 ? 'Faltan' : 'Falta'} ${falta} ${falta > 1 ? 'números' : 'número'}.` : 'Número completo.';
  return <label>Celular
    <input {...resto} type="tel" inputMode="numeric" required aria-describedby={id} value={celular(valor)}
      ref={i => i?.setCustomValidity(falta && falta < 10 ? 'El celular tiene que tener 10 números.' : '')}
      onChange={e => {
        const i = e.target, antes = digitos(i.value.slice(0, i.selectionStart ?? undefined)).length, final = i.selectionStart === i.value.length;
        const nuevo = celular(i.value);
        cambiar(nuevo);
        if (final) return;
        // Si corrige en el medio, el cursor queda detrás del mismo dígito.
        let p = 0;
        for (let k = 0; k < antes && p < nuevo.length; p++) if (/\d/.test(nuevo[p])) k++;
        requestAnimationFrame(() => i.setSelectionRange(p, p));
      }} />
    <span className="mut" id={id}>{ayuda}</span>
  </label>;
}

export function CampoClave({rotulo, valor, cambiar, ...resto}: Campo & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const [ver, setVer] = useState(false), campo = useRef<HTMLInputElement>(null);
  return <label>{rotulo}<span className="clave">
    <input {...resto} ref={campo} type={ver ? 'text' : 'password'} autoCapitalize="off" spellCheck={false} required value={valor} onChange={e => cambiar(e.target.value)} />
    <button type="button" aria-pressed={ver} aria-label={ver ? 'Ocultar la clave' : 'Ver la clave'} onClick={() => { setVer(!ver); campo.current?.focus(); }}>{ver ? 'Ocultar' : 'Ver'}</button>
  </span></label>;
}
