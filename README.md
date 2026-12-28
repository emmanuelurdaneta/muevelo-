# Fletes: primera versión

App del cliente, app del chofer y backoffice web para fletes en la Ciudad de Buenos Aires, sobre un mismo servidor.

- `back/`: servidor Python (FastAPI) y base PostgreSQL, separado por módulos. `esquema.sql` se aplica solo al arrancar. Ver [ARQUITECTURA.md](ARQUITECTURA.md).
- `front/`: backoffice en React, en `/admin/`.
- `web/cliente`, `web/chofer`: las pantallas del cliente y del chofer. También funcionan desde el navegador en `/cliente/` y `/chofer/`.
- `web/seguir`: página pública para ver un flete con un enlace.
- `android/`: arma las dos apps Android con Capacitor a partir de `web/`.
- `test/`: pruebas de la API completa. `back/pruebas/`: pruebas de cada pieza.

## Probarlo rápido
`docker compose up --build` levanta el servidor, la base y cuentas de ejemplo. Paso a paso para Windows, emulador y teléfono en [GUIA-WINDOWS.md](GUIA-WINDOWS.md).

## Usarlo sin Docker
1. Instalar Python 3.13 y PostgreSQL, y crear una base llamada `fletes`.
2. Copiar `.env.example` como `.env` y completar la base, el celular y la clave del primer usuario del backoffice.
3. En `back/`: `pip install -r requirements.txt` y después `python -m fletes`, con las variables de `.env` cargadas.
4. Abrir `http://localhost:3000/admin/`, cargar a los choferes y probar.

## Publicarlo
Cualquier servicio que acepte un `Dockerfile` y tenga PostgreSQL, con https. El archivo es `back/Dockerfile` y se arma desde la raíz del proyecto. Completar las variables de `.env.example`:
1. `PUBLIC_URL`, con la dirección https. Activa la redirección a https, el sitemap y los buscadores.
2. `TITULAR`, `CUIT`, `DOMICILIO`, `CONTACTO`, `VIGENCIA` y `ALOJAMIENTO`, para los textos legales.
3. `TRUST_PROXY=1` si hay un proxy delante, que es lo habitual. Sin eso no se fuerza https.
4. `ADMIN_PHONE` y `ADMIN_PASSWORD` para el primer usuario del backoffice. `DATOS_DE_PRUEBA` va vacío.

El servidor no arranca si falta un dato legal o si hay cuentas de prueba con la clave conocida. Usar un solo servidor: los frenos contra abusos están en memoria.

Los textos de `back/fletes/sitio/paginas` son borradores: los tiene que revisar un abogado antes de publicar. Las páginas públicas son `/`, `/privacidad`, `/terminos` y `/arrepentimiento`; el resto lleva `noindex`. `test/sitio.test.js` revisa enlaces, títulos, textos alternativos, https, secretos y antispam.

## Compilar las apps Android
Requiere JDK 21 y el SDK de Android 36 (`ANDROID_HOME`).
```
cd android && npm install
node armar.mjs https://direccion-del-servidor
cd chofer/android && ./gradlew assembleDebug
```
Lo mismo en `cliente/android`. Con `node armar.mjs --prueba` se arman las apps de prueba, que aceptan http y dejan escribir la dirección del servidor. Para Google Play falta firmar la versión final. Los identificadores `ar.fletes.cliente` y `ar.fletes.chofer` son provisorios y no se pueden cambiar después de publicar.

## Pruebas
Las dos borran por completo la base indicada: no usar la real.
```
pip install -r back/requirements-pruebas.txt
cd back && TEST_DATABASE_URL=postgres://.../fletes_test python -m pytest
```
Las de `test/` necesitan el backoffice armado (`npm install` y `npm run build` en `front/`). Levantan el servidor y le hablan como las apps. Requieren Node 22: `npm install` y `TEST_DATABASE_URL=... npm test`. `PYTHON` indica qué Python usar.

## Mapa
Usa servicios gratuitos, sin claves: mapa de OpenStreetMap, direcciones, sugerencias y barrio de USIG (Gobierno de la Ciudad), con Georef (Estado argentino) de respaldo, y recorridos del servidor público de OSRM. El servidor les envía las direcciones y coordenadas de cada pedido. Sirven para probar; OpenStreetMap y OSRM pueden cortar el acceso si hay mucho uso, así que con clientes reales hay que contratar o instalar los propios (`OSRM_URL` en `.env.example` y `TESELAS` en `web/comun/mapa.js`).

La ubicación del chofer se guarda solo con un flete en curso, si él la activa. El cliente la ve desde que el chofer sale hacia el retiro hasta la entrega, y al entregar se borra.

## Fotos y enlace para compartir
- **Fotos**: hasta 4 de la carga al pedir, una al retirar y una al entregar. Se guardan en la base (`trip_photos`). Cada una se abre con una dirección imposible de adivinar, sin pedir ingreso.
- **Compartir**: el cliente crea un enlace `/seguir/#clave`. Muestra estado, mapa, nombre de pila del chofer, vehículo y patente; no muestra teléfonos, precio ni chat. Se puede apagar, y deja de andar un día después de terminar. Fuera de la red de la casa funciona recién con el servidor publicado.

## Paradas y chofer favorito
- **Paradas**: hasta 3 entre el retiro y la entrega, para retirar o entregar. El precio usa los kilómetros del recorrido entero, y en Tarifas se puede sumar un monto por parada (empieza en $0).
- **Favoritos**: el cliente los elige al terminar un flete. Sus pedidos los ven primero solo ellos, durante 3 minutos o hasta que todos digan que no pueden. Si ninguno está disponible, los ven todos desde el principio.

## Ayuda, sugerencias y tickets
- **Sugerencias**: en el backoffice se aceptan (✓, crea el ticket) o se descartan (✗). La persona ve cuándo se aceptó y cuándo ya está en la app; una descartada le sigue figurando como enviada.
- **Soporte**: `back/fletes/soporte/decidir.py` reconoce palabras clave y responde en el momento, sin inteligencia artificial ni costo. También resuelve: cancela un pedido, busca otro chofer o libera un flete, siempre con confirmación y antes de la carga. Lo que no puede resolver queda como caso en el backoffice. Las preguntas frecuentes se editan en la pestaña Bot.

## Validación, seguridad e incentivos
- **Choferes**: suben 7 documentos desde "Mi perfil" y soporte aprueba (✓) o rechaza (✗) cada uno en el backoffice. Sin los 7 aprobados y vigentes no reciben viajes (vista `enabled_drivers`). Cada 7 días se pide una selfie de control. Con promedio menor a 4 en 3 o más calificaciones, la cuenta se suspende sola.
- Las imágenes se guardan en la base y solo se entregan con sesión del backoffice. Al rechazar o reemplazar un documento se borra la imagen. **Son datos personales: hasta publicar el servidor con https, usar solo documentos de ejemplo.** Con `DATOS_DE_PRUEBA=true` el backoffice puede completarlos.
- **Viaje**: el cliente le dicta al chofer un código de 4 números al retirar. Ambos tienen botón de emergencia y pueden pedir no volver a cruzarse.
- **Incentivos**: insignias por fletes y estrellas, y un descuento en el segundo flete del cliente, con tope mensual. El chofer cobra menos ese día y el backoffice muestra cuánto reintegrarle.

## Simulación y avisos del chofer
- **Simulación**: con `DATOS_DE_PRUEBA=true` arranca activada. El auto recorre solo la ruta según el estado y no se usa la ubicación real. Se apaga en Pedidos, en el backoffice.
- **Avisos** (`android/nativo`): mientras el chofer está conectado, la app consulta al servidor cada 7 segundos aunque use otra app, y muestra el viaje nuevo encima. Si el teléfono pasa mucho tiempo quieto con la pantalla apagada, Android puede demorar el aviso; la solución completa son las notificaciones push.

## Límites conocidos
- El bot solo entiende las palabras cargadas; si no reconoce el mensaje, ofrece opciones o registrar un caso.
- Si no se encuentra una dirección, la persona elige el barrio y el precio se calcula entre los centros aproximados de los 48 barrios.
- En la web, el aviso sonoro de pedidos nuevos funciona con la página abierta. Con la app cerrada del todo hacen falta notificaciones push (Firebase).
- La identidad se revisa a mano: no se consulta al Renaper ni a otros registros.
- El celular no se verifica por SMS y no hay recuperación de clave para clientes.
- No hay cobro dentro de la app.
