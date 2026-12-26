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
TMP_ENC=""
cleanup() {
  rm -f "$TMP_CNF" "${TMP_DB:-}" "${TMP_DOCS:-}" "${TMP_ENC:-}"
}
trap cleanup EXIT

ini_escape() {
  local val="$1"
  local name="$2"
  if [[ "$val" == *$'\n'* || "$val" == *$'\r'* ]]; then
    echo "[BACKUP ERROR] Env var $name contains a newline, which is forbidden in MySQL option files." >&2
    exit 1
  fi
  val="${val//\\/\\\\}"
  val="${val//\"/\\\"}"
  printf '"%s"' "$val"
}

HOST_ESC="$(ini_escape "$MYSQL_HOST" MYSQL_HOST)"
USER_ESC="$(ini_escape "$MYSQL_USER" MYSQL_USER)"
PASS_ESC="$(ini_escape "$MYSQL_PASSWORD" MYSQL_PASSWORD)"

cat > "$TMP_CNF" <<EOF
[client]
host=${HOST_ESC}
port=${MYSQL_PORT:-3306}
user=${USER_ESC}
password=${PASS_ESC}
default-character-set=utf8mb4
EOF
chmod 600 "$TMP_CNF"

SSL_ARGS=()
MYSQL_SSL_NORM="$(printf '%s' "${MYSQL_SSL:-false}" | tr '[:upper:]' '[:lower:]')"
if [[ "$MYSQL_SSL_NORM" == "true" || "$MYSQL_SSL_NORM" == "1" || "$MYSQL_SSL_NORM" == "yes" ]]; then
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
  ${SSL_ARGS[@]+"${SSL_ARGS[@]}"} \
  --single-transaction \
  --routines \
  --triggers \
  --hex-blob \
  --default-character-set=utf8mb4 \
  --no-tablespaces \
  -- "$MYSQL_DATABASE" | gzip -9 > "$TMP_DB"

# Verify archive integrity and non-empty dump output before promoting.
gzip -t "$TMP_DB"
if [[ ! -s "$TMP_DB" ]]; then
  echo "[BACKUP ERROR] Produced empty compressed dump." >&2
  exit 1
fi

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
  TMP_ENC=""
  echo "[BACKUP] Encrypted DB backup -> ${DB_FILE}"
else
  echo "[BACKUP WARN] BACKUP_PASSPHRASE is not set — DB backup written unencrypted (set BACKUP_PASSPHRASE for PII protection)." >&2
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$DB_FILE" > "${DB_FILE}.sha256"
elif command -v shasum >/dev/null 2>&1; then
  shasum -a 256 "$DB_FILE" > "${DB_FILE}.sha256"
else
  echo "[BACKUP WARN] Neither sha256sum nor shasum found — skipping checksum file for ${DB_FILE}." >&2
fi

# Daily mode also archives private uploaded documents (outside public_html)
DOCS_SRC="${PRIVATE_UPLOAD_DIR:-$REPO_ROOT/.private-uploads}"
if [[ "$MODE" == "daily" ]]; then
  if [[ -d "$DOCS_SRC" ]]; then
    DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz"
    TMP_DOCS="$(mktemp "$TARGET_DIR/.docs-${STAMP}.XXXXXX.tmp")"
    tar -czf "$TMP_DOCS" -C "$(dirname "$DOCS_SRC")" "$(basename "$DOCS_SRC")"
    gzip -t "$TMP_DOCS"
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
      TMP_ENC=""
    fi
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum "$DOCS_FILE" > "${DOCS_FILE}.sha256"
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 "$DOCS_FILE" > "${DOCS_FILE}.sha256"
    else
      echo "[BACKUP WARN] Neither sha256sum nor shasum found — skipping checksum file for ${DOCS_FILE}." >&2
    fi
    echo "[BACKUP] Archived private uploads -> ${DOCS_FILE}"
  else
    echo "[BACKUP WARN] Private uploads directory not found at ${DOCS_SRC} — skipping docs archive." >&2
  fi
fi

# Prune backups and sidecar checksums older than policy retention (7d incremental / 30d daily)
find "$TARGET_DIR" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[BACKUP] Complete (${MODE}, retention ${RETENTION_DAYS}d)."
