#!/usr/bin/env bash
#
# Takes an encrypted backup of the DevForge database and proves it can be restored.
#
#   1. pg_dump the "public" schema of the source database to a custom-format file.
#   2. Restore that file into a scratch database and check the tables came back.
#   3. Encrypt the dump with a public certificate. Only the owner of the matching
#      private key can read the result, so it is safe to keep in a public
#      repository's Actions artifacts. The plain dump is deleted.
#
# It never prints a connection string. Used by .github/workflows/db-backup.yml;
# docs/DEPLOY.md ("Backups") explains the setup and how to restore.
#
# Required environment:
#   SOURCE_DATABASE_URL         the database to back up (a direct, non-pooled URL)
#   RESTORE_CHECK_DATABASE_URL  an EMPTY scratch database to prove the restore on.
#                               Everything in its public schema is dropped first.
#   BACKUP_CERT_FILE            path to the public certificate (PEM) to encrypt for
# Optional:
#   OUT_DIR                     where the encrypted file goes (default ./backup-out)
#   PG_DOCKER_IMAGE             run the PostgreSQL tools from this image (for
#                               example postgres:16-alpine) instead of the ones on
#                               PATH. Use the major version of the SOURCE server:
#                               a newer pg_dump writes files an older server
#                               cannot load.

set -euo pipefail
shopt -s inherit_errexit
set +x

for name in SOURCE_DATABASE_URL RESTORE_CHECK_DATABASE_URL BACKUP_CERT_FILE; do
  if [ -z "${!name:-}" ]; then
    echo "error: $name is not set" >&2
    exit 2
  fi
done

OUT_DIR="${OUT_DIR:-backup-out}"
mkdir -p "$OUT_DIR"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# libpq (unlike the pg driver the app uses) looks for the CA of a verify-full
# server in ~/.postgresql/root.crt, which does not exist here. sslrootcert=system
# means the operating system's CA list (PostgreSQL 16+), which covers Neon. It is
# added only to a URL that already asks for verification, and only to that URL,
# because it also forbids a non-SSL connection (the scratch database may be one).
with_system_ca() {
  if [[ "$1" == *sslmode=verify-* && "$1" != *sslrootcert=* ]]; then
    printf '%s&sslrootcert=system' "$1"
  else
    printf '%s' "$1"
  fi
}
SOURCE_DATABASE_URL="$(with_system_ca "$SOURCE_DATABASE_URL")"
RESTORE_CHECK_DATABASE_URL="$(with_system_ca "$RESTORE_CHECK_DATABASE_URL")"

# Run a PostgreSQL client tool: from PATH, or from a pinned Docker image.
pg() {
  if [ -n "${PG_DOCKER_IMAGE:-}" ]; then
    # --user: files the container writes (the dump) must belong to us, or the
    # openssl step below could not read them.
    docker run --rm --network host --user "$(id -u):$(id -g)" \
      -v "$WORK:/work" "$PG_DOCKER_IMAGE" "$@"
  else
    "$@"
  fi
}

# Where the dump lives, as the tool sees it.
if [ -n "${PG_DOCKER_IMAGE:-}" ]; then DUMP_FOR_TOOL=/work/devforge.dump; else DUMP_FOR_TOOL="$WORK/devforge.dump"; fi
DUMP="$WORK/devforge.dump"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FINAL="$OUT_DIR/devforge-$STAMP.dump.cms"

echo "==> Dumping the source database (schema public)"
# --no-owner/--no-privileges: the restore target has different roles.
# -n public: the application's tables only. Extensions and provider-internal
# schemas stay out, so a restore does not depend on what the host pre-installs.
pg pg_dump --format=custom --no-owner --no-privileges --schema=public \
  --file="$DUMP_FOR_TOOL" "$SOURCE_DATABASE_URL"

echo "==> Restoring into the scratch database to prove the dump loads"
# Start from an empty public schema. Some pg_dump versions write CREATE SCHEMA
# public into the dump and some do not, so only create it when the dump will not.
# (Read the list into a variable first: grep -q quits early, which would make
# the tool fail with a broken pipe under pipefail.)
DUMP_LIST="$(pg pg_restore --list "$DUMP_FOR_TOOL")"
if grep -qE ' SCHEMA - public ' <<<"$DUMP_LIST"; then
  RESET_SQL='SET client_min_messages = warning; DROP SCHEMA IF EXISTS public CASCADE;'
else
  RESET_SQL='SET client_min_messages = warning; DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;'
fi
pg psql "$RESTORE_CHECK_DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "$RESET_SQL"
pg pg_restore --no-owner --no-privileges --exit-on-error \
  --dbname="$RESTORE_CHECK_DATABASE_URL" "$DUMP_FOR_TOOL"

# Table list and row counts, as "name<TAB>rows", one per line. A failing query
# stops the script (the explicit returns matter: errexit does not reach into
# command substitutions that are only arguments). tr removes the carriage returns
# that psql prints on Windows.
table_counts() {
  local url="$1" tables t n
  tables="$(pg psql "$url" -At -v ON_ERROR_STOP=1 -c \
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1" | tr -d '\r')" || return 1
  while IFS= read -r t; do
    [ -z "$t" ] && continue
    n="$(pg psql "$url" -At -v ON_ERROR_STOP=1 -c \
      "SELECT count(*) FROM public.\"$t\"" | tr -d '\r')" || return 1
    [[ "$n" =~ ^[0-9]+$ ]] || { echo "error: no row count for table $t" >&2; return 1; }
    printf '%s\t%s\n' "$t" "$n"
  done <<<"$tables"
}

# LC_ALL=C so both lists sort the same way, and join below can pair them.
SOURCE_COUNTS="$(table_counts "$SOURCE_DATABASE_URL" | LC_ALL=C sort)"
RESTORED_COUNTS="$(table_counts "$RESTORE_CHECK_DATABASE_URL" | LC_ALL=C sort)"

TABLE_COUNT="$(printf '%s\n' "$RESTORED_COUNTS" | grep -c . || true)"
if [ "$TABLE_COUNT" -eq 0 ]; then
  echo "error: the restored database has no tables" >&2
  exit 1
fi

# The tables must be the same. Row counts may differ by a few rows, because people
# can write between the dump and the count, so they are shown, not enforced,
# except for migrations, which never change while this runs.
if [ "$(printf '%s\n' "$SOURCE_COUNTS" | cut -f1)" != "$(printf '%s\n' "$RESTORED_COUNTS" | cut -f1)" ]; then
  echo "error: the restored database has different tables than the source" >&2
  exit 1
fi

migrations() { printf '%s\n' "$1" | awk -F'\t' '$1=="_prisma_migrations"{print $2}'; }
if [ "$(migrations "$SOURCE_COUNTS")" != "$(migrations "$RESTORED_COUNTS")" ]; then
  echo "error: the restored database has a different number of applied migrations" >&2
  exit 1
fi

echo "==> Restore check passed: $TABLE_COUNT tables. Rows (source -> restored):"
LC_ALL=C join -t "$(printf '\t')" <(printf '%s\n' "$SOURCE_COUNTS") <(printf '%s\n' "$RESTORED_COUNTS") |
  awk -F'\t' '{printf "    %-28s %8s -> %s\n", $1, $2, $3}'

echo "==> Encrypting (CMS, AES-256) for the owner of the private key"
openssl cms -encrypt -binary -aes-256-cbc -outform DER \
  -in "$DUMP" -out "$FINAL" "$BACKUP_CERT_FILE"

# Never leave a plain dump anywhere it could be uploaded.
rm -f "$DUMP"

SIZE="$(wc -c <"$FINAL" | tr -d ' ')"
echo "==> Wrote $FINAL ($SIZE bytes)"
