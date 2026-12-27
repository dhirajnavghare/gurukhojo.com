#!/usr/bin/env bash
# ============================================================================
# GuruKhojo Hardened Backup Script (Blueprint §16.5 — Authenticated + PQC-Ready)
#
# Usage:
#   ./scripts/backup.sh incremental   # Every 6h logical full DB snapshot, 7-day retention
#   ./scripts/backup.sh daily         # Daily full DB snapshot + private docs archive, 30-day retention
#
# Required env vars:
#   MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE
#
# Encryption (REQUIRED unless ALLOW_UNENCRYPTED_BACKUP=true):
#   Preferred (Post-Quantum Hybrid X25519+ML-KEM-768, FIPS 203):
#     BACKUP_PQC_PUBLIC_KEY_FILE=/path/to/backup-kem-pub.json   (Node 24+/26+)
#   Standard (Authenticated AES-256-GCM + scrypt N=32768):
#     BACKUP_PASSPHRASE="<16+ char secret>"
#
# Optional env vars:
#   MYSQL_PORT=3306                   # Strict integer 1..65535
#   MYSQL_SSL=false                   # true/1/yes enables VERIFY_IDENTITY TLS
#   MYSQL_SSL_CA=/path/to/ca.pem      # Optional custom CA bundle
#   BACKUP_DIR="$HOME/backups/gurukhojo"  # MUST stay outside public_html & repo public/
#   PRIVATE_UPLOAD_DIR="<repo>/.private-uploads"
#   ALLOW_UNENCRYPTED_BACKUP=false    # Only for isolated local dev testing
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

MYSQL_PORT_VAL="${MYSQL_PORT:-3306}"
if [[ ! "$MYSQL_PORT_VAL" =~ ^[0-9]{1,5}$ ]] || (( MYSQL_PORT_VAL < 1 || MYSQL_PORT_VAL > 65535 )); then
  echo "[BACKUP ERROR] MYSQL_PORT must be an integer between 1 and 65535." >&2
  exit 1
fi

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"

BACKUP_ROOT="${BACKUP_DIR:-$HOME/backups/gurukhojo}"
# Safety guard: refuse dangerous root, home, or web-exposed directories before chmod/find.
case "$BACKUP_ROOT" in
  ""|"/"|"$HOME"|"$HOME/"|*"public_html"*|"$REPO_ROOT/public"*|"$REPO_ROOT")
    echo "[BACKUP ERROR] Refusing unsafe BACKUP_DIR='$BACKUP_ROOT' (must be a dedicated dir outside public_html and repo)." >&2
    exit 1
    ;;
esac

ENC_MODE=""
if [[ -n "${BACKUP_PQC_PUBLIC_KEY_FILE:-}" ]]; then
  if [[ ! -r "$BACKUP_PQC_PUBLIC_KEY_FILE" ]]; then
    echo "[BACKUP ERROR] BACKUP_PQC_PUBLIC_KEY_FILE is not readable: $BACKUP_PQC_PUBLIC_KEY_FILE" >&2
    exit 1
  fi
  ENC_MODE="pqc"
elif [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  if (( ${#BACKUP_PASSPHRASE} < 16 )); then
    echo "[BACKUP ERROR] BACKUP_PASSPHRASE must be at least 16 characters." >&2
    exit 1
  fi
  ENC_MODE="gkb2"
elif [[ "${ALLOW_UNENCRYPTED_BACKUP:-false}" == "true" ]]; then
  ENC_MODE="none"
  echo "[BACKUP WARN] ALLOW_UNENCRYPTED_BACKUP=true — writing unencrypted backup (dev/test only!)." >&2
else
  echo "[BACKUP ERROR] Encryption required. Set BACKUP_PQC_PUBLIC_KEY_FILE or BACKUP_PASSPHRASE (16+ chars), or ALLOW_UNENCRYPTED_BACKUP=true for local tests only." >&2
  exit 1
fi

TARGET_DIR="$BACKUP_ROOT/$MODE"
RETENTION_DAYS=30
if [[ "$MODE" == "incremental" ]]; then
  RETENTION_DAYS=7
fi

mkdir -p "$TARGET_DIR"
chmod 700 "$BACKUP_ROOT" "$TARGET_DIR"

TMP_CNF="$(mktemp "$TARGET_DIR/.my.XXXXXX.cnf")"
TMP_OUT=""
TMP_DOCS=""
cleanup() {
  rm -f "$TMP_CNF" "${TMP_OUT:-}" "${TMP_DOCS:-}"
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
port=${MYSQL_PORT_VAL}
user=${USER_ESC}
password=${PASS_ESC}
default-character-set=utf8mb4
EOF
chmod 600 "$TMP_CNF"

SSL_ARGS=()
MYSQL_SSL_NORM="$(printf '%s' "${MYSQL_SSL:-false}" | tr '[:upper:]' '[:lower:]')"
if [[ "$MYSQL_SSL_NORM" == "true" || "$MYSQL_SSL_NORM" == "1" || "$MYSQL_SSL_NORM" == "yes" ]]; then
  if mysqldump --help 2>/dev/null | grep -q -- '--ssl-mode'; then
    SSL_ARGS+=(--ssl-mode=VERIFY_IDENTITY)
  else
    SSL_ARGS+=(--ssl)
  fi
  if [[ -n "${MYSQL_SSL_CA:-}" ]]; then
    SSL_ARGS+=(--ssl-ca="$MYSQL_SSL_CA")
  fi
fi

write_sha256() {
  local full_path="$1"
  local dir_name base_name
  dir_name="$(dirname -- "$full_path")"
  base_name="$(basename -- "$full_path")"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$dir_name" && sha256sum "$base_name" > "${base_name}.sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$dir_name" && shasum -a 256 "$base_name" > "${base_name}.sha256")
  else
    echo "[BACKUP WARN] Neither sha256sum nor shasum found — skipping checksum for ${base_name}." >&2
  fi
}

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
echo "[BACKUP] Starting ${MODE} MySQL snapshot (encryption=${ENC_MODE})"

if [[ "$ENC_MODE" == "pqc" ]]; then
  DB_FILE="$TARGET_DIR/db-${MODE}-${STAMP}.sql.gz.gkpq"
  TMP_OUT="$(mktemp "$TARGET_DIR/.db-${MODE}-${STAMP}.XXXXXX.tmp")"
  mysqldump \
    --defaults-extra-file="$TMP_CNF" \
    ${SSL_ARGS[@]+"${SSL_ARGS[@]}"} \
    --single-transaction --routines --triggers --hex-blob \
    --default-character-set=utf8mb4 --no-tablespaces \
    -- "$MYSQL_DATABASE" | gzip -9 | \
    node "$SCRIPT_DIR/crypto-backup.mjs" encrypt-stdin --out "$TMP_OUT" --pqc-pubkey "$BACKUP_PQC_PUBLIC_KEY_FILE"
elif [[ "$ENC_MODE" == "gkb2" ]]; then
  DB_FILE="$TARGET_DIR/db-${MODE}-${STAMP}.sql.gz.gkb2"
  TMP_OUT="$(mktemp "$TARGET_DIR/.db-${MODE}-${STAMP}.XXXXXX.tmp")"
  mysqldump \
    --defaults-extra-file="$TMP_CNF" \
    ${SSL_ARGS[@]+"${SSL_ARGS[@]}"} \
    --single-transaction --routines --triggers --hex-blob \
    --default-character-set=utf8mb4 --no-tablespaces \
    -- "$MYSQL_DATABASE" | gzip -9 | \
    node "$SCRIPT_DIR/crypto-backup.mjs" encrypt-stdin --out "$TMP_OUT" --passphrase-env BACKUP_PASSPHRASE
else
  DB_FILE="$TARGET_DIR/db-${MODE}-${STAMP}.sql.gz"
  TMP_OUT="$(mktemp "$TARGET_DIR/.db-${MODE}-${STAMP}.XXXXXX.tmp")"
  mysqldump \
    --defaults-extra-file="$TMP_CNF" \
    ${SSL_ARGS[@]+"${SSL_ARGS[@]}"} \
    --single-transaction --routines --triggers --hex-blob \
    --default-character-set=utf8mb4 --no-tablespaces \
    -- "$MYSQL_DATABASE" | gzip -9 > "$TMP_OUT"
  gzip -t "$TMP_OUT"
fi

if [[ ! -s "$TMP_OUT" ]]; then
  echo "[BACKUP ERROR] Produced empty backup output." >&2
  exit 1
fi
chmod 600 "$TMP_OUT"
mv -f "$TMP_OUT" "$DB_FILE"
TMP_OUT=""
write_sha256 "$DB_FILE"
echo "[BACKUP] Saved DB backup -> ${DB_FILE}"

# Daily mode also archives private uploaded documents (outside public_html) with zero plaintext staging
DOCS_SRC="${PRIVATE_UPLOAD_DIR:-$REPO_ROOT/.private-uploads}"
if [[ "$MODE" == "daily" ]]; then
  if [[ -d "$DOCS_SRC" ]]; then
    if [[ "$ENC_MODE" == "pqc" ]]; then
      DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz.gkpq"
      TMP_DOCS="$(mktemp "$TARGET_DIR/.docs-${STAMP}.XXXXXX.tmp")"
      tar -czf - -C "$(dirname -- "$DOCS_SRC")" "$(basename -- "$DOCS_SRC")" | \
        node "$SCRIPT_DIR/crypto-backup.mjs" encrypt-stdin --out "$TMP_DOCS" --pqc-pubkey "$BACKUP_PQC_PUBLIC_KEY_FILE"
    elif [[ "$ENC_MODE" == "gkb2" ]]; then
      DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz.gkb2"
      TMP_DOCS="$(mktemp "$TARGET_DIR/.docs-${STAMP}.XXXXXX.tmp")"
      tar -czf - -C "$(dirname -- "$DOCS_SRC")" "$(basename -- "$DOCS_SRC")" | \
        node "$SCRIPT_DIR/crypto-backup.mjs" encrypt-stdin --out "$TMP_DOCS" --passphrase-env BACKUP_PASSPHRASE
    else
      DOCS_FILE="$TARGET_DIR/private-uploads-${STAMP}.tar.gz"
      TMP_DOCS="$(mktemp "$TARGET_DIR/.docs-${STAMP}.XXXXXX.tmp")"
      tar -czf "$TMP_DOCS" -C "$(dirname -- "$DOCS_SRC")" "$(basename -- "$DOCS_SRC")"
      gzip -t "$TMP_DOCS"
    fi
    if [[ ! -s "$TMP_DOCS" ]]; then
      echo "[BACKUP ERROR] Produced empty private uploads archive." >&2
      exit 1
    fi
    chmod 600 "$TMP_DOCS"
    mv -f "$TMP_DOCS" "$DOCS_FILE"
    TMP_DOCS=""
    write_sha256 "$DOCS_FILE"
    echo "[BACKUP] Archived private uploads -> ${DOCS_FILE}"
  else
    echo "[BACKUP WARN] Private uploads directory not found at ${DOCS_SRC} — skipping docs archive." >&2
  fi
fi

# Prune ONLY GuruKhojo backup artifacts older than policy retention (7d incremental / 30d daily)
find "$TARGET_DIR" -maxdepth 1 -type f \( -name 'db-*' -o -name 'private-uploads-*' \) -mtime +"$RETENTION_DAYS" -delete
echo "[BACKUP] Complete (${MODE}, encryption=${ENC_MODE}, retention=${RETENTION_DAYS}d)."
