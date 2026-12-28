import {useEffect, useRef, useState} from 'react';
import {Formulario, Lista, Parrafo, Texto} from '../comun/Formulario';
import {Pestanas} from '../comun/Pestanas';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Ticket} from '../nucleo/tipos';

const COLUMNAS = ['Nuevo', 'En análisis', 'En desarrollo', 'Listo'], ESTADOS = [...COLUMNAS, 'Descartado'];
const PRIORIDADES = ['Alta', 'Media', 'Baja'], AREAS = ['Cliente', 'Chofer', 'Backoffice', 'General'];

/** Ticket abierto para editar: su número, "nuevo", o ninguno. */
export type Edicion = number | 'nuevo' | null;

export function Tickets({editando, editar}: {editando: Edicion; editar: (e: Edicion) => void}) {
  const {tickets} = useEstado();
  const [area, setArea] = useState('Todas');
  const lista = tickets.filter(k => area === 'Todas' || k.area === area)
    .sort((a, b) => PRIORIDADES.indexOf(a.priority) - PRIORIDADES.indexOf(b.priority) || b.id - a.id);
  const fichas = (estado: string) => lista.filter(k => k.status === estado).map(k => <Ficha key={k.id} k={k} abrir={() => editar(k.id)} />);
  const descartados = fichas('Descartado');
  return <div className="pila">
    {editando && <Edicion key={editando} k={tickets.find(k => k.id === editando)} cerrar={() => editar(null)} />}
    <div className="row"><h2>Tickets</h2><button onClick={() => editar('nuevo')}>Crear ticket</button></div>
    <Pestanas opciones={['Todas', ...AREAS].map(a => [a, a])} elegida={area} elegir={setArea} />
    <div className="tablero">{COLUMNAS.map(e => {
      const f = fichas(e);
      return <div key={e}><h3>{e} ({f.length})</h3>{f}</div>;
    })}</div>
    {descartados.length > 0 && <><h3>Descartados ({descartados.length})</h3><div className="grid">{descartados}</div></>}
  </div>;
}

function Ficha({k, abrir}: {k: Ticket; abrir: () => void}) {
  const {llamar, hacer} = useSesion();
  // Mientras se guarda muestra el estado elegido, no el anterior.
  const [moviendo, setMoviendo] = useState<string | null>(null);
  return <div className="card">
    <b>{k.title}</b>
    <div className="chapas"><span>{k.kind}</span><span>{k.area}</span><span className={k.priority === 'Alta' ? 'bad' : ''}>Prioridad {k.priority.toLowerCase()}</span></div>
    <span className="mut">Ticket {k.id}{k.from_name && `. Sugerido por ${k.from_name}`}</span>
    <Lista rotulo="Estado" opciones={ESTADOS} valor={moviendo ?? k.status} cambiar={async status => {
      setMoviendo(status);
      await hacer(() => llamar(`tickets/${k.id}`, {...k, status}));
      setMoviendo(null);
    }} />
    <button onClick={abrir}>Ver o editar</button>
  </div>;
}

const VACIO = {title: '', detail: '', kind: 'Mejora', area: 'General', priority: 'Media', status: 'Nuevo'};

function Edicion({k, cerrar}: {k?: Ticket; cerrar: () => void}) {
  const {llamar} = useSesion();
  const [v, setV] = useState(() => k ? {title: k.title, detail: k.detail, kind: k.kind, area: k.area, priority: k.priority, status: k.status} : VACIO);
  const poner = (x: Partial<typeof v>) => setV(y => ({...y, ...x})), arriba = useRef<HTMLDivElement>(null);
  // Con llaves: en los navegadores nuevos scrollIntoView devuelve algo, y React lo tomaría como función de limpieza.
  useEffect(() => { arriba.current?.scrollIntoView({block: 'center'}); }, []);
  return <div ref={arriba}>
    <Formulario boton="Guardar ticket" hecho="Ticket guardado." alEnviar={() => llamar(`tickets${k ? `/${k.id}` : ''}`, v)} alTerminar={cerrar} cancelar={cerrar}>
      <h3>{k ? `Ticket ${k.id}` : 'Nuevo ticket'}</h3>
      {k?.from_name && <p className="mut">Sugerido por {k.from_name}.</p>}
      <Texto rotulo="Título" valor={v.title} cambiar={title => poner({title})} required maxLength={120} autoFocus />
      <Parrafo rotulo="Detalle" valor={v.detail} cambiar={detail => poner({detail})} rows={4} maxLength={3000} />
      <div className="grid">
        <Lista rotulo="Tipo" valor={v.kind} cambiar={kind => poner({kind})} opciones={['Mejora', 'Problema', 'Idea']} />
        <Lista rotulo="Parte de la app" valor={v.area} cambiar={area => poner({area})} opciones={AREAS} />
        <Lista rotulo="Prioridad" valor={v.priority} cambiar={priority => poner({priority})} opciones={PRIORIDADES} />
        <Lista rotulo="Estado" valor={v.status} cambiar={status => poner({status})} opciones={ESTADOS} />
      </div>
    </Formulario>
  </div>;
}
