#!/usr/bin/env bash
# HRD LMS Kit installer for Linux servers (Docker)
#
#   sudo bash install.sh
#   or non-interactive: sudo DOMAIN=lms.example.ac.kr ACME_EMAIL=admin@example.ac.kr NONINTERACTIVE=1 bash install.sh
#
# Installs into /opt/hrd-lms (INSTALL_DIR to change), keeps an existing .env and data folder,
# and starts the service with Docker Compose. Run it again to update.
set -euo pipefail

INSTALL_DIR="${INSTALL_DIR:-/opt/hrd-lms}"
IMAGE="${IMAGE:-ghcr.io/budongjw/hrd-lms-kit:latest}"
DOMAIN="${DOMAIN-}"
ACME_EMAIL="${ACME_EMAIL-}"
HTTP_PORT="${HTTP_PORT:-8080}"
POLICY_PRESET="${POLICY_PRESET-}"
MODULES="${MODULES-}"
SETUP_TOKEN="${SETUP_TOKEN-}"
CUSTOM_IMAGE="0"
NONINTERACTIVE="${NONINTERACTIVE:-0}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n오류: %s\n' "$*" >&2; exit 1; }
ask() { # ask VAR "question" default
  local var="$1" q="$2" def="$3" ans=""
  if [ "$NONINTERACTIVE" = "1" ] || [ ! -r /dev/tty ]; then printf -v "$var" '%s' "$def"; return; fi
  read -r -p "$q [${def:-없음}]: " ans </dev/tty || true
  printf -v "$var" '%s' "${ans:-$def}"
}

[ "$(id -u)" -eq 0 ] || die "관리자 권한으로 실행 바람: sudo bash install.sh"

say "1/5 Docker 확인"
if ! command -v docker >/dev/null 2>&1; then
  ok="n"; ask ok "Docker 미설치. Docker 공식 설치 스크립트(get.docker.com)로 설치 진행 여부 (y/n)" "n"
  [ "$ok" = "y" ] || die "Docker 설치 후 다시 실행 바람: https://docs.docker.com/engine/install/"
  curl -fsSL https://get.docker.com | sh
  systemctl enable --now docker >/dev/null 2>&1 || true
fi
docker compose version >/dev/null 2>&1 || die "Docker Compose 플러그인이 필요함 (docker compose version 확인)"

say "2/5 설정 입력"
ask DOMAIN "접속 도메인 (없으면 비워 두고 IP와 포트로 접속)" "$DOMAIN"
if [ -n "$DOMAIN" ]; then ask ACME_EMAIL "인증서 안내 메일 주소 (선택)" "$ACME_EMAIL"; else ask HTTP_PORT "접속 포트" "$HTTP_PORT"; fi

say "3/5 파일 작성: $INSTALL_DIR"
mkdir -p "$INSTALL_DIR/data/backups"
chown -R 1000:1000 "$INSTALL_DIR/data"
cd "$INSTALL_DIR"

if [ -z "$SETUP_TOKEN" ]; then
  SETUP_TOKEN="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || true)"
fi

if [ ! -f .env ]; then
  if [ -f "$HERE/.env" ] && [ "$HERE" != "$INSTALL_DIR" ]; then cp "$HERE/.env" .env; else
cat > .env <<'HRD_ENV'
# HRD LMS Kit settings. Keep this file private (it holds the setup token and API keys).
# Change a value, then restart: docker compose up -d

# One-time token for the first-run setup screen (/setup). Any random string of 16+ letters and digits
SETUP_TOKEN=

# Policy preset for the first institution: kdt, ai-metro, ai-nonmetro, ai-depop, partner-metro, partner-nonmetro, partner-depop, card
POLICY_PRESET=

# Optional features (comma list). Empty means all. Core features are always on.
# applicants,counseling,leaves,allowance,assessments,completion,employment,logs,notices,selfCheckin,integrations,intro,protect
MODULES=

# Public address. With a domain, Caddy issues an HTTPS certificate automatically
DOMAIN=
ACME_EMAIL=
SITE_URL=

# Network. With a domain the app listens on 127.0.0.1 only and Caddy faces the internet
HTTP_PORT=8080
BIND_ADDRESS=0.0.0.0
TRUST_PROXY=0

# Backups: a copy of the database is written to data/backups every night at 03:30 (KST); 14 are kept
BACKUP_KEEP=14

# Password hashing rounds (lower to 20000 only on very small CPUs)
PBKDF2_ITERATIONS=100000

# Public-sector API keys (optional, see docs/06-integrations.md)
DATA_GO_KR_KEY=
WORK24_COURSE_KEY=
WORK24_JOB_KEY=
HRDNET_KEY=

# Discord community (optional, see docs/12-discord.md)
DISCORD_APP_ID=
DISCORD_PUBLIC_KEY=
DISCORD_BOT_TOKEN=
DISCORD_CLIENT_SECRET=

# Optional: Cloudflare Turnstile on the login and application forms
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET=

# "off" turns off the 403 response for AI crawlers and scraping tools
BOT_POLICY=block-ai
HRD_ENV
  fi
  sed -i "s|^SETUP_TOKEN=.*|SETUP_TOKEN=$SETUP_TOKEN|" .env
else
  echo "기존 .env 유지 (설정과 토큰을 바꾸지 않음)"
  SETUP_TOKEN="$(grep -E '^SETUP_TOKEN=' .env | cut -d= -f2- || true)"
fi
set_env() { if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
set_env POLICY_PRESET "$POLICY_PRESET"
set_env MODULES "$MODULES"
set_env HTTP_PORT "$HTTP_PORT"
set_env IMAGE "$IMAGE"
if [ -n "$DOMAIN" ]; then
  set_env DOMAIN "$DOMAIN"; set_env ACME_EMAIL "$ACME_EMAIL"; set_env SITE_URL "https://$DOMAIN"
  set_env BIND_ADDRESS 127.0.0.1; set_env TRUST_PROXY 1
else
  set_env DOMAIN ""; set_env SITE_URL ""; set_env BIND_ADDRESS 0.0.0.0; set_env TRUST_PROXY 0
fi
chmod 600 .env

cat > docker-compose.yml <<'HRD_COMPOSE'
# HRD LMS Kit on Docker
#   Start:              docker compose up -d
#   With HTTPS:         set DOMAIN in .env, then docker compose --profile https up -d
#   Update:             docker compose pull && docker compose up -d
#   Logs:               docker compose logs -f app
#   Backup now:         docker compose exec app node server.mjs backup
name: hrd-lms

services:
  app:
    image: ${IMAGE:-ghcr.io/budongjw/hrd-lms-kit:latest}
    restart: unless-stopped
    env_file: .env
    environment:
      DB_PATH: /data/hrd-lms.sqlite
      BACKUP_DIR: /data/backups
    volumes:
      # Database and nightly backups. The folder must be writable by uid 1000 (the installer sets this)
      - ./data:/data
    ports:
      - "${BIND_ADDRESS:-0.0.0.0}:${HTTP_PORT:-8080}:8080"
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL

  caddy:
    image: caddy:2
    profiles: ["https"]
    restart: unless-stopped
    depends_on:
      - app
    environment:
      DOMAIN: ${DOMAIN:-localhost}
      ACME_EMAIL: ${ACME_EMAIL:-}
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
      - caddy-config:/config

volumes:
  caddy-data:
  caddy-config:
HRD_COMPOSE

cat > Caddyfile <<'HRD_CADDY'
# HTTPS reverse proxy (used with: docker compose --profile https up -d)
# Caddy gets and renews the certificate for DOMAIN automatically. Ports 80 and 443 must be open.
{
	email {$ACME_EMAIL}
}

{$DOMAIN} {
	encode zstd gzip
	# Abuse cap at the proxy. The app itself allows 4 MB and answers larger uploads with a message
	request_body {
		max_size 10MB
	}
	reverse_proxy app:8080
}
HRD_CADDY

say "4/5 시작"
PROFILE=""; [ -n "$DOMAIN" ] && PROFILE="--profile https"
if [ "$CUSTOM_IMAGE" = "1" ]; then docker compose $PROFILE up -d --build; else docker compose $PROFILE pull && docker compose $PROFILE up -d; fi

say "5/5 상태 확인"
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$HTTP_PORT/health" >/dev/null 2>&1; then OK=1; break; fi; sleep 2
done
[ "${OK:-0}" = "1" ] || die "서버가 응답하지 않음. 로그 확인: cd $INSTALL_DIR && docker compose logs app"

if [ -n "$DOMAIN" ]; then URL="https://$DOMAIN"; else URL="http://$(hostname -I 2>/dev/null | awk '{print $1}'):$HTTP_PORT"; fi
say "설치 완료"
echo "  접속 주소:   $URL/setup"
echo "  설치 토큰:   $SETUP_TOKEN"
echo "  설치 위치:   $INSTALL_DIR (데이터: $INSTALL_DIR/data, 백업: $INSTALL_DIR/data/backups)"
echo "  업데이트:    cd $INSTALL_DIR && docker compose $PROFILE pull && docker compose $PROFILE up -d"
echo "  설치 화면에서 기관명과 관리자 계정을 만들면 토큰은 더 이상 쓰이지 않음"
