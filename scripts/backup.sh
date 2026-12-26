#!/usr/bin/env bash
# ============================================================================
# GuruKhojo Hostinger-Compatible Backup Script (Blueprint §16.5)
#
# Usage:
#   ./scripts/backup.sh incremental   # Every 6h logical DB dump, 7-day retention
#   ./scripts/backup.sh daily         # Daily full DB dump + private docs archive, 30-day retention
#
# Required env vars (e.g. sourced from Hostinger hbuilds/config/.env):
#   MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE
#
# Optional env vars:
#   MYSQL_PORT=3306
#   MYSQL_SSL=false                           # Set true for TLS MySQL connections
#   BACKUP_DIR="$HOME/backups/gurukhojo"      # MUST stay outside public_html!
#   PRIVATE_UPLOAD_DIR="<repo>/.private-uploads"
#   BACKUP_PASSPHRASE="..."                   # Encrypts backups with AES-256-CBC PBKDF2
# ============================================================================
set -euo pipefail
umask 077

MODE="${1:-daily}"
if [[ "$MODE" != "incremental" && "$MODE" != "daily" ]]; then
  echo "[BACKUP ERROR] Mode must be 'incremental' or 'daily'." >&2
  exit 1
fi

for var in MYSQL_HOST MYSQL_USER MYSQL_PASSWORD MYSQL_DATABASE; do
  if [[ -z "${!var:-}" ]]; then
    echo "[BACKUP ERROR] Missing required env var: $var" >&2
    exit 1
  fi
done

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

BACKUP_ROOT="${BACKUP_DIR:-$HOME/backups/gurukhojo}"
TARGET_DIR="$BACKUP_ROOT/$MODE"
RETENTION_DAYS=30
if [[ "$MODE" == "incremental" ]]; then
  RETENTION_DAYS=7
fi

mkdir -p "$TARGET_DIR"
chmod 700 "$BACKUP_ROOT" "$TARGET_DIR"

TMP_CNF="$(mktemp)"
TMP_DB=""
TMP_DOCS=""
cleanup() {
  rm -f "$TMP_CNF" "${TMP_DB:-}" "${TMP_DOCS:-}"
}
trap cleanup EXIT

cat > "$TMP_CNF" <<EOF
[client]
host=${MYSQL_HOST}
port=${MYSQL_PORT:-3306}
user=${MYSQL_USER}
password=${MYSQL_PASSWORD}
default-character-set=utf8mb4
EOF
chmod 600 "$TMP_CNF"

SSL_ARGS=()
if [[ "${MYSQL_SSL:-false}" == "true" ]]; then
  if mysqldump --help 2>/dev/null | grep -q -- '--ssl-mode'; then
    SSL_ARGS+=(--ssl-mode=REQUIRED)
  else
    SSL_ARGS+=(--ssl)
  fi
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_FILE="$TARGET_DIR/db-${MODE}-${STAMP}.sql.gz"
TMP_DB="$(mktemp "$TARGET_DIR/.db-${MODE}-${STAMP}.XXXXXX.tmp")"

echo "[BACKUP] Starting ${MODE} MySQL dump -> ${DB_FILE}"
mysqldump \
  --defaults-extra-file="$TMP_CNF" \
  "${SSL_ARGS[@]}" \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  --default-character-set=utf8mb4 \
  --no-tablespaces \
  -- "$MYSQL_DATABASE" | gzip -9 > "$TMP_DB"

mv -f "$TMP_DB" "$DB_FILE"
TMP_DB=""

if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  TMP_ENC="$(mktemp "$TARGET_DIR/.enc-${STAMP}.XXXXXX.tmp")"
  openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
    -in "$DB_FILE" -out "$TMP_ENC" \
    -pass env:BACKUP_PASSPHRASE
  rm -f "$DB_FILE"
  DB_FILE="${DB_FILE}.enc"
  mv -f "$TMP_ENC" "$DB_FILE"
  echo "[BACKUP] Encrypted DB backup -> ${DB_FILE}"
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$DB_FILE" > "${DB_FILE}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$DB_FILE" > "${DB_FILE}.sha256"
fi

# Daily mode also archives private uploaded documents (outside public_html)
DOCS_SRC="${PRIVATE_UPLOAD_DIR:-$REPO_ROOT/.private-uploads}"
if [[ "$MODE" == "daily" ]]; then
  if [[ -d "$DOCS_SRC" ]]; then
    DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz"
    TMP_DOCS="$(mktemp "$TARGET_DIR/.docs-${STAMP}.XXXXXX.tmp")"
    tar -czf "$TMP_DOCS" -C "$(dirname "$DOCS_SRC")" "$(basename "$DOCS_SRC")"
    mv -f "$TMP_DOCS" "$DOCS_FILE"
    TMP_DOCS=""
    if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
      TMP_ENC="$(mktemp "$TARGET_DIR/.docs-enc-${STAMP}.XXXXXX.tmp")"
      openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
        -in "$DOCS_FILE" -out "$TMP_ENC" \
        -pass env:BACKUP_PASSPHRASE
      rm -f "$DOCS_FILE"
      DOCS_FILE="${DOCS_FILE}.enc"
      mv -f "$TMP_ENC" "$DOCS_FILE"
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "$DOCS_FILE" > "${DOCS_FILE}.sha256"
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 "$DOCS_FILE" > "${DOCS_FILE}.sha256"
    fi
    echo "[BACKUP] Archived private uploads -> ${DOCS_FILE}"
  else
    echo "[BACKUP WARN] Private uploads directory not found at ${DOCS_SRC} — skipping docs archive." >&2
  fi
fi

# Prune backups and sidecar checksums older than policy retention (7d incremental / 30d daily)
find "$TARGET_DIR" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[BACKUP] Complete (${MODE}, retention ${RETENTION_DAYS}d)."
