import {useState} from 'react';
import {Casilla, Formulario, Lista, Parrafo, Texto} from '../comun/Formulario';
import {useEstado, useSesion} from '../nucleo/sesion';
import type {Respuesta} from '../nucleo/tipos';

export function Bot() {
  const {faqs} = useEstado();
  // "vuelta" limpia el formulario después de guardar una respuesta nueva.
  const [editando, setEditando] = useState<number | null>(null), [vuelta, setVuelta] = useState(0);
  return <div className="cols">
    <div className="pila">
      <h2>Respuestas del bot</h2>
      {faqs.map(f => <button key={f.id} className="trip" aria-pressed={f.id === editando} onClick={() => setEditando(f.id)}>
        <b>{f.audience}</b>
        <span>{f.question}<br /><span className="mut">{f.answer.slice(0, 70)}</span></span>
        <span className={`tag ${f.active ? '' : 'bad'}`}>{f.active ? 'Activa' : 'Apagada'}</span>
      </button>)}
    </div>
    <Edicion key={editando ?? `nueva${vuelta}`} f={faqs.find(f => f.id === editando)} cerrar={() => { setEditando(null); setVuelta(vuelta + 1); }} />
  </div>;
}

function Edicion({f, cerrar}: {f?: Respuesta; cerrar: () => void}) {
  const {llamar} = useSesion();
  const [v, setV] = useState({question: f?.question ?? '', keywords: f?.keywords ?? '', answer: f?.answer ?? '', audience: f?.audience ?? 'Todos', active: f?.active ?? true});
  const poner = (x: Partial<typeof v>) => setV(y => ({...y, ...x}));
  return <Formulario boton="Guardar respuesta" hecho="Respuesta guardada." alEnviar={() => llamar(`respuestas${f ? `/${f.id}` : ''}`, v)} alTerminar={cerrar} cancelar={f && cerrar}>
    <h3>{f ? 'Editar respuesta' : 'Nueva respuesta'}</h3>
    <Texto rotulo="Pregunta" valor={v.question} cambiar={question => poner({question})} required maxLength={120} />
    <Texto rotulo="Palabras que la activan, separadas por coma" valor={v.keywords} cambiar={keywords => poner({keywords})} required maxLength={400} />
    <Parrafo rotulo="Respuesta" valor={v.answer} cambiar={answer => poner({answer})} rows={5} required maxLength={1000} />
    <p className="mut">{'{tarifas} y {comision} se completan con los valores actuales.'}</p>
    <Lista rotulo="Para quién" valor={v.audience} cambiar={audience => poner({audience})} opciones={['Todos', 'Cliente', 'Chofer']} />
    <Casilla rotulo="Activa" valor={v.active} cambiar={active => poner({active})} />
  </Formulario>;
}
