#!/bin/sh
# Copia diaria de la base en la carpeta indicada. Cada 10 minutos mira si falta la de hoy,
# así que también la hace si la computadora estuvo apagada.
# Hay un archivo por día del mes: el del mes anterior se reemplaza recién cuando la copia nueva está bien.
# Uso: respaldo.sh CARPETA [una]   Con "una" revisa una sola vez y termina.
cd "$1" || exit 1
while true; do
  hoy=$(date +%F)
  archivo=fletes-dia-$(date +%d).dump
  hecha=$(date -r "$archivo" +%F 2>/dev/null)
  if [ "$hecha" != "$hoy" ]; then
    if pg_dump -Fc -f nueva.tmp && pg_restore --list nueva.tmp >/dev/null && mv -f nueva.tmp "$archivo"; then
      echo "Copia lista: $archivo"
    else
      echo "No se pudo hacer la copia. Se reintenta en 10 minutos."
    fi
  fi
  [ "$2" = una ] && exit 0
  sleep 600
done
