# Probar en Windows, en el emulador y en tu Android

## 1. Levantar todo en la PC
1. Instalá [Docker Desktop](https://www.docker.com/products/docker-desktop/) y abrilo.
2. En PowerShell, dentro de la carpeta del proyecto:
   ```
   docker compose up --build
   ```
3. Cuando diga "Servidor listo", abrí cada pantalla en el navegador:
   - Backoffice: http://localhost:3000/admin/
   - Chofer: http://localhost:3000/chofer/
   - Cliente: http://localhost:3000/cliente/

| Cuenta de prueba | Celular | Clave |
|---|---|---|
| Backoffice | 11 0000 0000 | prueba123 |
| Chofer 1 (utilitario) | 11 0000 0001 | prueba123 |
| Chofer 2 (camión chico) | 11 0000 0002 | prueba123 |
| Cliente | 11 0000 0003 | prueba123 |

Para apagar: `Ctrl+C`. Los datos quedan guardados. No uses `docker compose down -v` ni "Clean / Purge data" en Docker Desktop: borran la base entera.

Estas claves son públicas: usá este modo solo en tu red de casa y sin datos reales.

### Actualizar a una versión nueva
1. Bajá los cambios en la misma carpeta: `git pull` si la clonaste, o descomprimí el zip nuevo encima.
2. Ejecutá otra vez `docker compose up --build`. Las cuentas y los pedidos se conservan.
3. Instalá los APK nuevos encima de los anteriores, sin desinstalar.

### Copias de seguridad
Con Docker abierto, cada día se guarda una copia de la base en la carpeta `fletes-respaldos`, al lado de la del proyecto. Hay un archivo por día del mes, así que queda alrededor de un mes de copias. Tienen datos personales y no están cifradas: no las compartas ni las subas a GitHub. Si se rompe el disco se pierden junto con la base, así que conviene pasar alguna a un pendrive.

Para volver a una copia, desde la carpeta del proyecto y cambiando el día. Se carga en una base aparte, sin tocar la actual:
```
docker compose exec respaldo createdb fletes_dia28
docker compose exec respaldo pg_restore -d fletes_dia28 /respaldos/fletes-dia-28.dump
```
Después agregá la línea `BASE=fletes_dia28` al archivo `.env` de esa carpeta (crealo si no existe) y ejecutá `docker compose up -d`. Para volver a la base anterior, sacá esa línea y repetí el último comando.

## 2. Tu Android
1. Pasá `fletes-cliente-prueba.apk` y `fletes-chofer-prueba.apk` al teléfono, por cable o por Drive, y abrilos. Android va a pedir permiso para instalar apps de ese origen.
2. Conectá el teléfono al mismo Wi-Fi que la PC.
3. En PowerShell ejecutá `ipconfig` y buscá "Dirección IPv4", por ejemplo `192.168.0.15`.
4. En la app, escribí esa dirección en "Servidor de prueba" e ingresá con una cuenta de la tabla.

Si no conecta, probá `http://TU-IP:3000/salud` en el navegador del teléfono. Si tampoco abre, Windows está bloqueando el puerto: en PowerShell como administrador,
```
New-NetFirewallRule -DisplayName "Fletes prueba" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
```
y revisá que tu Wi-Fi figure como red privada en Windows.

## 3. Emulador en la PC
1. Instalá [Android Studio](https://developer.android.com/studio).
2. En la pantalla inicial: More Actions, Virtual Device Manager, y creá un teléfono con una versión reciente de Android.
3. Encendelo y arrastrá los dos APK sobre su pantalla para instalarlos.
4. Dejá la dirección que ya viene, `http://10.0.2.2:3000`: así ve el emulador a tu PC.

## 4. Recorrido para probar
1. Chofer: ingresá y tocá "Ponerme disponible".
2. Cliente: pedí un flete con vehículo Utilitario.
3. Chofer: aceptalo y avanzá hasta "Entregado".
4. Backoffice: seguí el pedido y respondé el chat.
