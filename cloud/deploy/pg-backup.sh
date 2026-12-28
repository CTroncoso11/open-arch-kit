#!/bin/sh
# Postgres backups for docker-compose.yml. Connection from PGHOST, PGUSER, PGPASSWORD and PGDATABASE.
#   sh pg-backup.sh loop             one backup every BACKUP_EVERY_HOURS (24); keeps BACKUP_KEEP_DAYS (14) days
#   sh pg-backup.sh once             one backup now
#   sh pg-backup.sh list             backups, newest first
#   sh pg-backup.sh verify <file>    restores <file> into a scratch database, counts its rows and drops it
#   sh pg-backup.sh restore <file>   replaces the database with <file> (stop the app first)
set -eu

DIR=/backups
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
EVERY_HOURS=${BACKUP_EVERY_HOURS:-24}
RETRY_SECONDS=300

once() {
  file="$DIR/oak-$(date -u +%Y%m%d-%H%M%S).dump"
  if ! pg_dump --format=custom --file="$file.part"; then
    rm -f "$file.part"
    echo "Falló el respaldo." >&2
    return 1
  fi
  mv "$file.part" "$file"
  echo "Respaldo: $file ($(du -h "$file" | cut -f1))"
  find "$DIR" -name 'oak-*.dump' -mmin +$((KEEP_DAYS * 1440)) -print -delete | sed 's/^/Borrado por antiguo: /'
}

recent() {
  [ -n "$(find "$DIR" -name 'oak-*.dump' -mmin -$((EVERY_HOURS * 60)))" ]
}

loop() {
  trap 'exit 0' TERM INT
  echo "Respaldos cada $EVERY_HOURS h en $DIR; se guardan $KEEP_DAYS días."
  while :; do
    if ! recent; then once || echo "Se reintenta en $((RETRY_SECONDS / 60)) minutos." >&2; fi
    sleep "$RETRY_SECONDS" &
    wait $!
  done
}

resolve() {
  if [ -f "$1" ]; then echo "$1"; elif [ -f "$DIR/$1" ]; then echo "$DIR/$1"; else
    echo "No existe el respaldo $1. Mira la lista con: sh pg-backup.sh list" >&2
    exit 1
  fi
}

verify() {
  file=$(resolve "$1")
  scratch="oak_verify_$$"
  createdb "$scratch"
  trap 'dropdb --if-exists "$scratch"' EXIT
  pg_restore --no-owner --exit-on-error --dbname="$scratch" "$file"
  psql --dbname="$scratch" --tuples-only --no-align --command="SELECT 'documentos: ' || count(*) FROM documents UNION ALL SELECT 'usuarios: ' || count(*) FROM users UNION ALL SELECT 'cambios: ' || count(*) FROM doc_updates"
  echo "Respaldo válido: $file"
}

restore() {
  file=$(resolve "$1")
  pg_restore --clean --if-exists --no-owner --exit-on-error --single-transaction --dbname="$PGDATABASE" "$file"
  echo "Restaurado: $file"
}

case "${1:-loop}" in
  loop) loop ;;
  once) once ;;
  list) ls -1t "$DIR"/oak-*.dump 2>/dev/null || echo "Aún no hay respaldos." ;;
  verify) verify "${2:?Falta el archivo del respaldo.}" ;;
  restore) restore "${2:?Falta el archivo del respaldo.}" ;;
  *)
    echo "Uso: sh pg-backup.sh loop|once|list|verify <archivo>|restore <archivo>" >&2
    exit 2
    ;;
esac
