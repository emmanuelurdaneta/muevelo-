# Fletes: primera versión

App del cliente, app del chofer y backoffice web para fletes en la Ciudad de Buenos Aires, sobre un mismo servidor.

- `server/`: servidor Node 22 y base PostgreSQL. `schema.sql` se aplica solo al arrancar.
- `web/cliente`, `web/chofer`, `web/admin`: las tres pantallas. También funcionan desde el navegador en `/cliente/`, `/chofer/` y `/admin/`.
- `android/`: arma las dos apps Android con Capacitor a partir de `web/`.
- `test/`: pruebas del servidor.

## Probarlo rápido
`docker compose up --build` levanta el servidor, la base y cuentas de ejemplo. Paso a paso para Windows, emulador y teléfono en [GUIA-WINDOWS.md](GUIA-WINDOWS.md).

## Usarlo sin Docker
1. Instalar Node 22 y PostgreSQL, y crear una base llamada `fletes`.
2. Copiar `.env.example` como `.env` y completar la base, el celular y la clave del primer usuario del backoffice.
3. `npm install` y después `node --env-file=.env server/index.js`.
4. Abrir `http://localhost:3000/admin/`, cargar a los choferes y probar.

## Publicarlo
Cualquier servicio que acepte un `Dockerfile` y tenga PostgreSQL. Definir las variables de `.env.example`, con `TRUST_PROXY=1` si hay un proxy delante. La dirección pública tiene que ser https. Usar un solo servidor: el freno a los intentos de clave está en memoria.

## Compilar las apps Android
Requiere JDK 21 y el SDK de Android 36 (`ANDROID_HOME`).
```
cd android && npm install
node armar.mjs https://direccion-del-servidor
cd chofer/android && ./gradlew assembleDebug
```
Lo mismo en `cliente/android`. Con `node armar.mjs --prueba` se arman las apps de prueba, que aceptan http y dejan escribir la dirección del servidor. Para Google Play falta firmar la versión final. Los identificadores `ar.fletes.cliente` y `ar.fletes.chofer` son provisorios y no se pueden cambiar después de publicar.

## Pruebas
`TEST_DATABASE_URL=postgres://.../fletes_test npm test`. Borra por completo esa base: no usar la real.

## Mapa
Usa servicios gratuitos, sin claves: mapa de OpenStreetMap, direcciones, sugerencias y barrio de USIG (Gobierno de la Ciudad), con Georef (Estado argentino) de respaldo, y recorridos del servidor público de OSRM. El servidor les envía las direcciones y coordenadas de cada pedido. Sirven para probar; OpenStreetMap y OSRM pueden cortar el acceso si hay mucho uso, así que con clientes reales hay que contratar o instalar los propios (`OSRM_URL` en `.env.example` y `TESELAS` en `web/comun/mapa.js`).

La ubicación del chofer se guarda solo con un flete en curso, si él la activa. El cliente la ve desde que el chofer sale hacia el retiro hasta la entrega, y al entregar se borra.

## Ayuda, sugerencias y tickets
- **Sugerencias**: en el backoffice se aceptan (✓, crea el ticket) o se descartan (✗). La persona ve cuándo se aceptó y cuándo ya está en la app; una descartada le sigue figurando como enviada.
- **Soporte**: `server/bot.js` reconoce palabras clave y responde en el momento, sin inteligencia artificial ni costo. También resuelve: cancela un pedido, busca otro chofer o libera un flete, siempre con confirmación y antes de la carga. Lo que no puede resolver queda como caso en el backoffice. Las preguntas frecuentes se editan en la pestaña Bot.

## Límites conocidos
- El bot solo entiende las palabras cargadas; si no reconoce el mensaje, ofrece opciones o registrar un caso.
- Si no se encuentra una dirección, la persona elige el barrio y el precio se calcula entre los centros aproximados de los 48 barrios.
- La ubicación del chofer se actualiza con la app abierta y en pantalla.
- El aviso sonoro de pedidos nuevos funciona con la app abierta. Con la app cerrada hacen falta notificaciones push (Firebase).
- El celular no se verifica por SMS y no hay recuperación de clave para clientes.
- No hay cobro dentro de la app.
