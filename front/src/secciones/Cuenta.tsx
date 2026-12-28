import {useState} from 'react';
import {CampoClave, Formulario} from '../comun/Formulario';
import {useSesion} from '../nucleo/sesion';

export function Cuenta() {
  const {llamar} = useSesion();
  const [actual, setActual] = useState(''), [nueva, setNueva] = useState('');
  return <Formulario boton="Cambiar clave" hecho="Clave cambiada." alEnviar={() => llamar('clave', {current: actual, password: nueva})}
    alTerminar={() => { setActual(''); setNueva(''); }}>
    <h3>Cambiar mi clave</h3>
    <CampoClave rotulo="Clave actual" valor={actual} cambiar={setActual} autoComplete="current-password" />
    <CampoClave rotulo="Clave nueva" valor={nueva} cambiar={setNueva} minLength={8} autoComplete="new-password" />
  </Formulario>;
}
