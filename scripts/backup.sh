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
#   BACKUP_DIR="$HOME/backups/gurukhojo"      # MUST stay outside public_html!
#   PRIVATE_UPLOAD_DIR="$PWD/.private-uploads"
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

BACKUP_ROOT="${BACKUP_DIR:-$HOME/backups/gurukhojo}"
TARGET_DIR="$BACKUP_ROOT/$MODE"
RETENTION_DAYS=30
if [[ "$MODE" == "incremental" ]]; then
  RETENTION_DAYS=7
fi

mkdir -p "$TARGET_DIR"
chmod 700 "$BACKUP_ROOT" "$TARGET_DIR"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_FILE="$TARGET_DIR/db-${MODE}-${STAMP}.sql.gz"

echo "[BACKUP] Starting ${MODE} MySQL dump -> ${DB_FILE}"
MYSQL_PWD="$MYSQL_PASSWORD" mysqldump \
  --single-transaction \
  --routines \
  --triggers \
  --no-tablespaces \
  -h "$MYSQL_HOST" \
  -P "${MYSQL_PORT:-3306}" \
  -u "$MYSQL_USER" \
  "$MYSQL_DATABASE" | gzip -9 > "$DB_FILE"

if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
    -in "$DB_FILE" -out "${DB_FILE}.enc" \
    -pass env:BACKUP_PASSPHRASE
  rm -f "$DB_FILE"
  DB_FILE="${DB_FILE}.enc"
  echo "[BACKUP] Encrypted DB backup -> ${DB_FILE}"
fi

# Daily mode also archives private uploaded documents (outside public_html)
DOCS_SRC="${PRIVATE_UPLOAD_DIR:-$PWD/.private-uploads}"
if [[ "$MODE" == "daily" && -d "$DOCS_SRC" ]]; then
  DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz"
  tar -czf "$DOCS_FILE" -C "$(dirname "$DOCS_SRC")" "$(basename "$DOCS_SRC")"
  if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
    openssl enc -aes-256-cbc -salt -pbkdf2 -iter 100000 \
      -in "$DOCS_FILE" -out "${DOCS_FILE}.enc" \
      -pass env:BACKUP_PASSPHRASE
    rm -f "$DOCS_FILE"
    DOCS_FILE="${DOCS_FILE}.enc"
  fi
  echo "[BACKUP] Archived private uploads -> ${DOCS_FILE}"
fi

# Prune backups older than policy retention (7d incremental / 30d daily)
find "$TARGET_DIR" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[BACKUP] Complete (${MODE}, retention ${RETENTION_DAYS}d)."
