// Bot de soporte: siempre contesta en el momento. Reconoce palabras clave; no usa inteligencia artificial ni servicios pagos.
// "decidir" elige qué hacer con un mensaje; las acciones que tocan pedidos están en app.js.
export const FAQS=[
['Cliente','¿Cómo se calcula el precio?','precio, cuesta, cuanto sale, tarifa, caro, cobran','{tarifas}'],
['Cliente','¿Cómo pago?','pago, pagar, efectivo, transferencia, tarjeta, mercado pago','Le pagás directo al chofer, en efectivo o por transferencia, según lo que elegiste al pedir. La app no cobra.'],
['Cliente','¿Puedo cambiar un pedido?','cambiar, modificar, editar, me equivoque','Un pedido creado no se puede modificar. Si el chofer todavía no salió, escribime "cancelar" y hacé uno nuevo.'],
['Cliente','No encuentra mi dirección','direccion, no ubica, no encuentra, barrio, mapa','Escribí calle y altura, por ejemplo "Corrientes 1234", y elegila de la lista. Por ahora solo llegamos a direcciones de la Ciudad. Si igual no aparece, elegí el barrio y pedí lo mismo.'],
['Chofer','¿Por qué no me llegan pedidos?','no me llegan, no llega, no recibo, no aparecen, sin pedidos','Fijate que diga "Disponible" en la pantalla Pedidos y dejá la app abierta. Solo ves los pedidos que entran en tu vehículo.'],
['Chofer','¿Cuándo y cómo cobro?','cobro, cobrar, pago, pagan, comision, ganancia','El cliente te paga directo al entregar, en efectivo o por transferencia. La comisión actual es del {comision} %.'],
['Chofer','¿Cómo comparto mi ubicación?','ubicacion, gps, mapa','Abrí el flete en curso y tocá "Activar" debajo del mapa. Se comparte con la app abierta, y el cliente la ve desde que salís hasta que entregás.'],
['Chofer','¿Cómo cambio mi foto?','foto, imagen, perfil','Entrá a "Mi perfil" y tocá "Subir mi foto" o "Cambiar foto".'],
];
/** Opciones del menú: [texto del botón, acción]. */
export const MENU={
  cliente:[['¿Dónde está mi flete?','flete'],['Cancelar un pedido','cancelar'],['El chofer demora','demora'],['Se dañó o falta algo','dano'],['Preguntas frecuentes','preguntas'],['Otro problema','otro']],
  chofer:[['No puedo hacer un flete','soltar'],['El cliente no aparece','ausente'],['Se dañó algo','dano'],['Preguntas frecuentes','preguntas'],['Otro problema','otro']]};
export const CASOS={dano:'Daño o faltante',ausente:'Cliente ausente',demora:'Demora del chofer',cancelar:'Cancelación en viaje',soltar:'Chofer no puede seguir',urgente:'Urgente',otro:'Otro problema'};
const CLAVES={
  urgente:['accident','choque','choco','chocaron','emergencia','lastim','herid','me robaron','asalt'],
  dano:['se rompio','rompieron','rompio','roto','rota','danad','dano','falta una','falta un','faltan cosas','perdieron','se perdio'],
  cancelar:['cancel','anular'],
  demora:['demora','tarda','no llega','no vino','no viene','atras'],
  soltar:['no puedo ir','no puedo hacer','no puedo llegar','no puedo seguir','cancel','se me rompio','pinche','liberar'],
  ausente:['no aparece','no atiende','no contesta','no esta','nadie'],
  flete:['donde esta','estado','cuanto falta','cuando llega','mi flete','mi pedido'],
  otro:['reclamo','denuncia','queja','persona','humano','asesor','operador'],
  menu:['hola','buenas','buen dia','buenos dias','ayuda','opciones','menu']};
const ORDEN={cliente:['urgente','dano','cancelar','demora','flete'],chofer:['urgente','soltar','dano','ausente']};
export const normal=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const tiene=(t,k)=>(' '+t).includes(' '+k); // compara desde el inicio de palabra: "cancel" encuentra "cancelar"
/** Devuelve {faq}, {accion} o {nada:true}. */
export function decidir(mensaje,faqs,rol){const t=normal(mensaje),busca=a=>CLAVES[a].some(k=>tiene(t,k));
  if(/^(muchas |mil )?gracias$|^(ok|dale|listo|perfecto)( gracias)?$/.test(t))return{accion:'gracias'};
  const exacta=faqs.find(f=>normal(f.question)===t);if(exacta)return{faq:exacta};
  const a=ORDEN[rol].find(busca);let mejor=null,puntos=0;
  // La frase de un problema gana, salvo que una pregunta frecuente coincida con algo más específico.
  for(const f of faqs){const p=f.keywords.split(',').map(normal).filter(k=>k&&tiene(t,k)).reduce((s,k)=>s+k.length,0);if(p>puntos){puntos=p;mejor=f}}
  if(a&&(a==='urgente'||!mejor||Math.max(...CLAVES[a].filter(k=>tiene(t,k)).map(k=>k.length))>=puntos))return{accion:a};
  if(mejor)return{faq:mejor};
  return busca('otro')?{accion:'otro'}:busca('menu')?{accion:'menu'}:{nada:true}}
