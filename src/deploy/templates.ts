/**
 * Deployment file templates (single source)
 *
 * Used by the package builder page (/download) to make a custom install package, and by
 * scripts/gen-deploy.mjs to write the default files in the repository (docker-compose.yml,
 * Caddyfile, .env.example, install/install.sh, install/install.ps1). A test keeps them in sync.
 *
 * Plain TypeScript only (no enums or parameter properties) so Node can load it without a build.
 */

export const REPO = 'https://github.com/BudongJW/hrd-lms-kit';
export const IMAGE = 'ghcr.io/budongjw/hrd-lms-kit:latest';
export const SERVER_ZIP = `${REPO}/releases/latest/download/hrd-lms-kit-server.zip`;

export type Target = 'docker' | 'windows' | 'cloudflare';

export interface PackageOptions {
  target: Target;
  preset: string; // POLICY_PRESET key, '' for none
  modules: string[]; // optional module keys; empty means all
  domain: string; // public host name, '' for none (plain HTTP on the port)
  email: string; // certificate notices (Caddy), optional
  port: number; // host port for plain HTTP
  scale: string; // sizing tier key
  setupToken: string; // '' means "generate at install time"
  customImage: boolean; // docker: build a custom image with settings baked in
}

export const DEFAULTS: PackageOptions = {
  target: 'docker',
  preset: '',
  modules: [],
  domain: '',
  email: '',
  port: 8080,
  scale: 's',
  setupToken: '',
  customImage: false,
};

/* ---------- Programs and sizing ---------- */

export interface Program {
  key: string; // POLICY_PRESET key ('' when there is no preset)
  label: string;
  cohort: string; // usual class size
  length: string; // usual course length
  retention: string; // how long training records must be kept
  supported: boolean; // false: the kit alone cannot run this program
}

/**
 * Class sizes and lengths are typical ranges (check the year's call and course approval).
 * Retention: 국민내일배움카드 운영규정 제58조 (5 years, covers KDT and AI 캠퍼스),
 * 국민 평생 직업능력 개발법 제23조의2 and 시행규칙 제7조의2 (3 years). See docs/08-server-requirements.md
 */
export const PROGRAMS: Program[] = [
  { key: 'kdt', label: 'K-디지털 트레이닝 (KDT)', cohort: '반당 20~30명', length: '장기 약 6개월 950~1,000시간, 단기 340시간 안팎', retention: '5년', supported: true },
  { key: 'ai-metro', label: 'KDT AI 캠퍼스 (수도권)', cohort: '반당 20~30명', length: '약 6개월, 프로젝트 30% 이상', retention: '5년', supported: true },
  { key: 'ai-nonmetro', label: 'KDT AI 캠퍼스 (비수도권)', cohort: '반당 20~30명', length: '약 6개월, 프로젝트 30% 이상', retention: '5년', supported: true },
  { key: 'ai-depop', label: 'KDT AI 캠퍼스 (인구감소지역)', cohort: '반당 15~30명', length: '약 6개월, 프로젝트 30% 이상', retention: '5년', supported: true },
  { key: 'partner-metro', label: 'KDT 기업, 대학, 혁신 유형 (수도권)', cohort: '반당 20~40명', length: '3~7개월', retention: '5년', supported: true },
  { key: 'partner-nonmetro', label: 'KDT 기업, 대학, 혁신 유형 (비수도권)', cohort: '반당 20~40명', length: '3~7개월', retention: '5년', supported: true },
  { key: 'partner-depop', label: 'KDT 기업, 대학, 혁신 유형 (인구감소지역)', cohort: '반당 20~40명', length: '3~7개월', retention: '5년', supported: true },
  { key: 'card', label: '국민내일배움카드 일반 과정', cohort: '반당 10~25명', length: '10일 40시간 이상, 최장 12개월', retention: '5년', supported: true },
  { key: '', label: '사업주훈련, 재직자 집체 과정', cohort: '반당 최대 60명', length: '2일 16시간 이상', retention: '3년 (내일배움카드 과정 병행 시 5년)', supported: true },
  { key: '', label: '원격훈련, 혼합훈련의 온라인 부분', cohort: '해당 없음', length: '해당 없음', retention: '3년 이상', supported: false },
];

export interface Tier {
  key: string;
  label: string;
  trainees: string; // concurrent enrolled trainees
  example: string;
  cpu: string;
  ram: string;
  disk: string;
  note: string;
}

/**
 * Sizing for the self-hosted server (Docker or Node, SQLite). Basis: one login costs about
 * 40 to 80 ms of CPU (PBKDF2, 100,000 rounds); a page view costs a few ms; one trainee adds
 * roughly 50 KB a year including attendance and access logs. Records are kept 5 years, so a
 * year's intake of 2,000 trainees grows to about 0.5 GB. Disk mostly holds the OS, Docker
 * images and 14 daily backups.
 */
export const TIERS: Tier[] = [
  { key: 's', label: '소규모', trainees: '150명 이하', example: 'KDT 5개 반 동시 운영', cpu: '1 vCPU', ram: '1 GB', disk: '20 GB SSD', note: '클라우드 최소 사양 VM 수준' },
  { key: 'm', label: '중규모', trainees: '150~600명', example: 'KDT와 AI 캠퍼스 10~20개 반', cpu: '2 vCPU', ram: '2 GB', disk: '40 GB SSD', note: '오전 입실 시간대 로그인 집중에 여유' },
  { key: 'l', label: '대규모', trainees: '600~2,000명', example: '여러 사업 동시 운영, 대학 사업단', cpu: '4 vCPU', ram: '4 GB', disk: '80 GB SSD', note: '백업을 다른 서버로 복사하는 설정 권장' },
  { key: 'xl', label: '다기관 운영', trainees: '2,000명 초과', example: '여러 기관을 한 서버에서 운영', cpu: '4~8 vCPU', ram: '8 GB', disk: '160 GB SSD', note: '기관별 서버 분리 또는 Cloudflare 배포 검토' },
];

export const tierOf = (key: string): Tier => TIERS.find((t) => t.key === key) ?? TIERS[0];
export const programOf = (key: string): Program | undefined => (key ? PROGRAMS.find((p) => p.key === key) : undefined);

/* ---------- Helpers ---------- */

const host = (o: PackageOptions) => o.domain.trim().toLowerCase();
const modulesValue = (o: PackageOptions) => (o.modules.length ? o.modules.join(',') : '');

/** Safe values for shell, env and YAML (the builder validates too; this is the last line) */
export function clean(o: PackageOptions): PackageOptions {
  const domain = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(o.domain.trim()) ? o.domain.trim().toLowerCase() : '';
  const email = /^[^\s@'"$`\\]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,}$/i.test(o.email.trim()) ? o.email.trim() : '';
  return {
    target: o.target === 'windows' || o.target === 'cloudflare' ? o.target : 'docker',
    preset: /^[a-z-]{0,30}$/.test(o.preset) ? o.preset : '',
    modules: o.modules.filter((m) => /^[A-Za-z]{2,30}$/.test(m)),
    domain,
    email: domain ? email : '',
    port: Number.isInteger(o.port) && o.port >= 1 && o.port <= 65535 ? o.port : 8080,
    scale: TIERS.some((t) => t.key === o.scale) ? o.scale : 's',
    setupToken: /^[A-Za-z0-9]{16,64}$/.test(o.setupToken) ? o.setupToken : '',
    customImage: o.target === 'docker' && !!o.customImage,
  };
}

/* ---------- .env ---------- */

export function envFile(o: PackageOptions): string {
  const d = host(o);
  return `# HRD LMS Kit settings. Keep this file private (it holds the setup token and API keys).
# Change a value, then restart: docker compose up -d

# One-time token for the first-run setup screen (/setup). Any random string of 16+ letters and digits
SETUP_TOKEN=${o.setupToken}

# Policy preset for the first institution: kdt, ai-metro, ai-nonmetro, ai-depop, partner-metro, partner-nonmetro, partner-depop, card
POLICY_PRESET=${o.preset}

# Optional features (comma list). Empty means all. Core features are always on.
# applicants,counseling,leaves,allowance,assessments,completion,employment,logs,notices,selfCheckin,integrations,intro,protect
MODULES=${modulesValue(o)}

# Public address. With a domain, Caddy issues an HTTPS certificate automatically
DOMAIN=${d}
ACME_EMAIL=${o.email}
SITE_URL=${d ? `https://${d}` : ''}

# Network. With a domain the app listens on 127.0.0.1 only and Caddy faces the internet
HTTP_PORT=${o.port}
BIND_ADDRESS=${d ? '127.0.0.1' : '0.0.0.0'}
TRUST_PROXY=${d ? '1' : '0'}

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
`;
}

/* ---------- docker-compose.yml ---------- */

export function composeFile(o: PackageOptions): string {
  const app = o.customImage
    ? `    build: .
    image: hrd-lms-custom:latest`
    : `    image: \${IMAGE:-${IMAGE}}`;
  return `# HRD LMS Kit on Docker
#   Start:              docker compose up -d
#   With HTTPS:         set DOMAIN in .env, then docker compose --profile https up -d
#   Update:             docker compose pull && docker compose up -d
#   Logs:               docker compose logs -f app
#   Backup now:         docker compose exec app node server.mjs backup
name: hrd-lms

services:
  app:
${app}
    restart: unless-stopped
    env_file: .env
    environment:
      DB_PATH: /data/hrd-lms.sqlite
      BACKUP_DIR: /data/backups
    volumes:
      # Database and nightly backups. The folder must be writable by uid 1000 (the installer sets this)
      - ./data:/data
    ports:
      - "\${BIND_ADDRESS:-0.0.0.0}:\${HTTP_PORT:-8080}:8080"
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
      DOMAIN: \${DOMAIN:-localhost}
      ACME_EMAIL: \${ACME_EMAIL:-}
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
`;
}

/* ---------- Caddyfile ---------- */

export function caddyFile(): string {
  return `# HTTPS reverse proxy (used with: docker compose --profile https up -d)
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
`;
}

/* ---------- Custom Dockerfile (settings baked into an image) ---------- */

export function customDockerfile(o: PackageOptions): string {
  return `# Custom image: the official image plus this institution's defaults.
# Build and run with: docker compose up -d --build
# Values here are defaults; anything in .env still overrides them.
FROM ${IMAGE}

ENV POLICY_PRESET="${o.preset}" \\
    MODULES="${modulesValue(o)}"

# To replace images (for example the landing illustrations), copy files over public/assets:
# COPY my-assets/ /app/public/assets/
`;
}

/* ---------- Linux installer (Docker) ---------- */

export function installSh(o: PackageOptions): string {
  const d = host(o);
  return `#!/usr/bin/env bash
# HRD LMS Kit installer for Linux servers (Docker)
#
#   sudo bash install.sh
#   or non-interactive: sudo DOMAIN=lms.example.ac.kr ACME_EMAIL=admin@example.ac.kr NONINTERACTIVE=1 bash install.sh
#
# Installs into /opt/hrd-lms (INSTALL_DIR to change), keeps an existing .env and data folder,
# and starts the service with Docker Compose. Run it again to update.
set -euo pipefail

INSTALL_DIR="\${INSTALL_DIR:-/opt/hrd-lms}"
IMAGE="\${IMAGE:-${IMAGE}}"
DOMAIN="\${DOMAIN-${d}}"
ACME_EMAIL="\${ACME_EMAIL-${o.email}}"
HTTP_PORT="\${HTTP_PORT:-${o.port}}"
POLICY_PRESET="\${POLICY_PRESET-${o.preset}}"
MODULES="\${MODULES-${modulesValue(o)}}"
SETUP_TOKEN="\${SETUP_TOKEN-${o.setupToken}}"
CUSTOM_IMAGE="${o.customImage ? '1' : '0'}"
NONINTERACTIVE="\${NONINTERACTIVE:-0}"
HERE="$(cd "$(dirname "\${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"

say() { printf '\\n\\033[1m%s\\033[0m\\n' "$*"; }
die() { printf '\\n오류: %s\\n' "$*" >&2; exit 1; }
ask() { # ask VAR "question" default
  local var="$1" q="$2" def="$3" ans=""
  if [ "$NONINTERACTIVE" = "1" ] || [ ! -r /dev/tty ]; then printf -v "$var" '%s' "$def"; return; fi
  read -r -p "$q [\${def:-없음}]: " ans </dev/tty || true
  printf -v "$var" '%s' "\${ans:-$def}"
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
${envFile({ ...o, domain: '', email: '', setupToken: '' }).trim()}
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
${composeFile(o).trim()}
HRD_COMPOSE

cat > Caddyfile <<'HRD_CADDY'
${caddyFile().trim()}
HRD_CADDY
${
  o.customImage
    ? `
cat > Dockerfile <<'HRD_DOCKERFILE'
${customDockerfile(o).trim()}
HRD_DOCKERFILE
`
    : ''
}
say "4/5 시작"
PROFILE=""; [ -n "$DOMAIN" ] && PROFILE="--profile https"
if [ "$CUSTOM_IMAGE" = "1" ]; then docker compose $PROFILE up -d --build; else docker compose $PROFILE pull && docker compose $PROFILE up -d; fi

say "5/5 상태 확인"
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:$HTTP_PORT/health" >/dev/null 2>&1; then OK=1; break; fi; sleep 2
done
[ "\${OK:-0}" = "1" ] || die "서버가 응답하지 않음. 로그 확인: cd $INSTALL_DIR && docker compose logs app"

if [ -n "$DOMAIN" ]; then URL="https://$DOMAIN"; else URL="http://$(hostname -I 2>/dev/null | awk '{print $1}'):$HTTP_PORT"; fi
say "설치 완료"
echo "  접속 주소:   $URL/setup"
echo "  설치 토큰:   $SETUP_TOKEN"
echo "  설치 위치:   $INSTALL_DIR (데이터: $INSTALL_DIR/data, 백업: $INSTALL_DIR/data/backups)"
echo "  업데이트:    cd $INSTALL_DIR && docker compose $PROFILE pull && docker compose $PROFILE up -d"
echo "  설치 화면에서 기관명과 관리자 계정을 만들면 토큰은 더 이상 쓰이지 않음"
`;
}

/* ---------- Windows installer (Docker Desktop, or Node.js as a scheduled task) ---------- */

export function installPs1(o: PackageOptions): string {
  return `# HRD LMS Kit installer for Windows Server and Windows 10/11
#
#   Run PowerShell as Administrator, then:  powershell -ExecutionPolicy Bypass -File install.ps1
#
# Uses Docker when it is installed (Linux containers). Otherwise runs the Node.js build
# (Node.js 22.13 or later) as a scheduled task that starts with Windows.
param(
  [string]$InstallDir = "C:\\hrd-lms",
  [int]$Port = ${o.port},
  [string]$Preset = "${o.preset}",
  [string]$Modules = "${modulesValue(o)}",
  [string]$SetupToken = "${o.setupToken}"
)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Say($m) { Write-Host ""; Write-Host $m -ForegroundColor Cyan }
function Fail($m) { Write-Host ""; Write-Host "오류: $m" -ForegroundColor Red; exit 1 }

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Fail "관리자 권한 PowerShell에서 실행 바람" }

if (-not $SetupToken) {
  $chars = [char[]]"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
  $bytes = New-Object byte[] 32
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $SetupToken = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

New-Item -ItemType Directory -Force -Path "$InstallDir\\data\\backups" | Out-Null
Set-Location $InstallDir

$envPath = Join-Path $InstallDir ".env"
if (-not (Test-Path $envPath)) {
  $envText = @'
${envFile({ ...o, domain: '', email: '', setupToken: '' }).trim()}
'@
  $envText = $envText -replace "(?m)^SETUP_TOKEN=.*$", "SETUP_TOKEN=$SetupToken"
  $envText = $envText -replace "(?m)^POLICY_PRESET=.*$", "POLICY_PRESET=$Preset"
  $envText = $envText -replace "(?m)^MODULES=.*$", "MODULES=$Modules"
  $envText = $envText -replace "(?m)^HTTP_PORT=.*$", "HTTP_PORT=$Port"
  [IO.File]::WriteAllText($envPath, $envText + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
} else {
  Write-Host "기존 .env 유지"
  $SetupToken = ((Get-Content $envPath | Where-Object { $_ -like "SETUP_TOKEN=*" }) -replace "^SETUP_TOKEN=", "")
}

$docker = Get-Command docker -ErrorAction SilentlyContinue
if ($docker) {
  Say "Docker 방식으로 설치"
  $compose = @'
${composeFile(o).trim()}
'@
  [IO.File]::WriteAllText((Join-Path $InstallDir "docker-compose.yml"), $compose, (New-Object Text.UTF8Encoding($false)))
  $caddy = @'
${caddyFile().trim()}
'@
  [IO.File]::WriteAllText((Join-Path $InstallDir "Caddyfile"), $caddy, (New-Object Text.UTF8Encoding($false)))
  docker compose pull
  docker compose up -d
} else {
  Say "Node.js 방식으로 설치"
  $node = Get-Command node -ErrorAction SilentlyContinue
  if (-not $node) {
    $ans = Read-Host "Node.js 미설치. winget으로 Node.js LTS 설치 진행 여부 (y/n)"
    if ($ans -ne "y") { Fail "Node.js 22.13 이상 설치 후 다시 실행 바람: https://nodejs.org" }
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { Fail "Node.js 설치를 확인할 수 없음. 새 PowerShell 창에서 다시 실행 바람" }
  }
  $ver = (& node -p "process.versions.node").Split(".")
  if ([int]$ver[0] -lt 22 -or ([int]$ver[0] -eq 22 -and [int]$ver[1] -lt 13)) { Fail "Node.js 22.13 이상이 필요함 (현재 $($ver -join '.'))" }

  Say "서버 파일 내려받기"
  $zip = Join-Path $env:TEMP "hrd-lms-kit-server.zip"
  Invoke-WebRequest -UseBasicParsing -Uri "${SERVER_ZIP}" -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath $InstallDir -Force
  Remove-Item $zip

  # Paths and port for the Node build go into .env next to the other settings
  $extra = @{ "DB_PATH" = "$InstallDir\\data\\hrd-lms.sqlite"; "BACKUP_DIR" = "$InstallDir\\data\\backups"; "PUBLIC_DIR" = "$InstallDir\\public"; "PORT" = "$Port" }
  $lines = Get-Content $envPath
  foreach ($k in $extra.Keys) { if (-not ($lines | Where-Object { $_ -like "$k=*" })) { Add-Content -Path $envPath -Value "$k=$($extra[$k])" -Encoding UTF8 } }

  $nodePath = $node.Source
  $nodeArgs = "--disable-warning=ExperimentalWarning --env-file=""$envPath"" ""$InstallDir\\server.mjs"""
  $action = New-ScheduledTaskAction -Execute $nodePath -Argument $nodeArgs -WorkingDirectory $InstallDir
  $trigger = New-ScheduledTaskTrigger -AtStartup
  $settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName "HRD LMS Kit" -Action $action -Trigger $trigger -Settings $settings -User "SYSTEM" -RunLevel Highest -Force | Out-Null
  Start-ScheduledTask -TaskName "HRD LMS Kit"

  $fw = Read-Host "Windows 방화벽 포트 $Port 개방 여부 (y/n)"
  if ($fw -eq "y") { New-NetFirewallRule -DisplayName "HRD LMS Kit" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null }
}

Say "상태 확인"
$ok = $false
for ($i = 0; $i -lt 30; $i++) {
  try { if ((Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 3).StatusCode -eq 200) { $ok = $true; break } } catch { Start-Sleep -Seconds 2 }
}
if (-not $ok) { Fail "서버가 응답하지 않음. 작업 스케줄러의 HRD LMS Kit 작업 또는 docker compose logs 확인 바람" }

Say "설치 완료"
Write-Host "  접속 주소:  http://$($env:COMPUTERNAME):$Port/setup"
Write-Host "  설치 토큰:  $SetupToken"
Write-Host "  설치 위치:  $InstallDir (데이터와 백업: $InstallDir\\data)"
Write-Host "  외부 공개 시 HTTPS 리버스 프록시(IIS, nginx, Caddy) 뒤에 두고 .env 의 TRUST_PROXY=1 설정 권장"
`;
}

/* ---------- Cloudflare package ---------- */

export function wranglerJsonc(o: PackageOptions): string {
  const d = host(o);
  return `{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "hrd-lms",
  "main": "src/index.tsx",
  "compatibility_date": "2026-11-01",
  "workers_dev": true,
  "preview_urls": false,
  "assets": { "directory": "./public" },
  "d1_databases": [{ "binding": "DB", "database_name": "hrd-lms" }],
  // Optional modules for this build (empty string means all)
  "define": { "globalThis.HRD_MODULES": ${JSON.stringify(JSON.stringify(modulesValue(o)))} },
  "vars": {
    "DEMO_MODE": "false",
    "PBKDF2_ITERATIONS": "100000",
    "POLICY_PRESET": ${JSON.stringify(o.preset)},
    "SITE_URL": ${JSON.stringify(d ? `https://${d}` : '')},
    "BOT_POLICY": "block-ai"
  },
  "ratelimits": [
    { "name": "RL_AUTH", "namespace_id": "1001", "simple": { "limit": 60, "period": 60 } },
    { "name": "RL_WRITE", "namespace_id": "1002", "simple": { "limit": 300, "period": 60 } }
  ],${d ? `\n  "routes": [{ "pattern": ${JSON.stringify(d)}, "custom_domain": true }],` : ''}
  "triggers": { "crons": ["0 19 * * *", "40 0 * * 1-5"] },
  "observability": { "enabled": true }
}
`;
}

export function cloudflareSh(o: PackageOptions): string {
  return `#!/usr/bin/env bash
# Deploys HRD LMS Kit to your Cloudflare account with the settings in wrangler.jsonc.
# Needs git and Node.js 20+. Opens a browser once for the Cloudflare login.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
DIR="\${DIR:-hrd-lms-kit}"
[ -d "$DIR" ] || git clone --depth 1 ${REPO}.git "$DIR"
cp "$HERE/wrangler.jsonc" "$DIR/wrangler.jsonc"
cd "$DIR"
npm ci --no-audit --no-fund
npx wrangler login
npx wrangler deploy
TOKEN="${o.setupToken}"
[ -n "$TOKEN" ] || TOKEN="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 32 || true)"
printf '%s' "$TOKEN" | npx wrangler secret put SETUP_TOKEN
echo ""
echo "배포 완료. 위에 표시된 주소의 /setup 화면에서 아래 토큰으로 설치를 마치면 됨"
echo "설치 토큰: $TOKEN"
`;
}

/* ---------- README in the package (Korean, for the operator) ---------- */

export function packageReadme(o: PackageOptions, moduleLabels: Record<string, string>): string {
  const t = tierOf(o.scale);
  const p = programOf(o.preset);
  const mods = o.modules.length ? o.modules.map((m) => moduleLabels[m] ?? m).join(', ') : '전체 기능';
  const lines = [
    'HRD LMS 키트 설치 패키지',
    '',
    '구성',
    `- 설치 방식: ${o.target === 'docker' ? (o.customImage ? 'Docker (맞춤 이미지 빌드)' : 'Docker (공식 이미지)') : o.target === 'windows' ? 'Windows 서버' : 'Cloudflare Workers'}`,
    `- 운영 과정: ${p ? p.label : '지정 안 함 (설치 후 정책 화면에서 선택)'}`,
    `- 기능: ${mods}`,
    `- 접속 주소: ${o.domain ? `https://${o.domain}` : `서버 IP와 포트 ${o.port}`}`,
    '',
    `권장 서버 사양 (${t.label}, 동시 재적 ${t.trainees}, 예: ${t.example})`,
    `- CPU ${t.cpu}, 메모리 ${t.ram}, 디스크 ${t.disk}`,
    `- ${t.note}`,
    '- 운영체제: Ubuntu 22.04 또는 24.04 LTS, Rocky Linux 9, Windows Server 2019 이상',
    `- 훈련 기록 보존: ${p ? p.retention : '내일배움카드 과정 5년, 사업주훈련 3년'}. 접속기록은 2년 보관 권장`,
    '- 원격훈련(인터넷원격, 스마트혼합) 과정은 본인인증, 진도 관리, 모니터링 연계 기능이 없어 이 키트만으로 운영 불가',
    o.target === 'cloudflare'
      ? '- Cloudflare 저장은 개인정보 국외 이전에 해당. 개인정보 처리방침에 이전 국가, 항목, 목적 공개 필요. 공공기관과 국립대학은 국내 서버 설치 권장'
      : '- 서버가 국내에 있으면 개인정보 국외 이전 고지가 필요 없음. 공공기관, 국립대학에 적합',
    '',
    '설치 순서',
  ];
  if (o.target === 'docker')
    lines.push(
      '1. 이 폴더를 서버에 복사 (예: scp -r 폴더 user@서버:~/)',
      '2. 서버에서 실행: sudo bash install.sh',
      '3. 안내된 주소의 /setup 화면에서 .env 의 SETUP_TOKEN 값으로 기관과 관리자 계정 생성',
      o.domain ? '4. 도메인 DNS의 A 레코드를 서버 IP로 지정하고 80, 443 포트를 열어 두면 HTTPS 인증서가 자동 발급됨' : '4. 외부에 공개할 때는 도메인을 정하고 install.sh 를 다시 실행해 HTTPS를 켜는 것을 권장',
    );
  else if (o.target === 'windows')
    lines.push(
      '1. 이 폴더를 서버에 복사',
      '2. 관리자 권한 PowerShell에서 실행: powershell -ExecutionPolicy Bypass -File install.ps1',
      '3. 안내된 주소의 /setup 화면에서 설치 토큰으로 기관과 관리자 계정 생성',
      '4. 외부 공개 시 IIS, nginx 등 HTTPS 리버스 프록시 뒤에 두고 .env 의 TRUST_PROXY=1 설정',
    );
  else
    lines.push(
      '1. git, Node.js 20 이상이 있는 PC에서 실행: bash deploy-cloudflare.sh',
      '2. 브라우저에서 Cloudflare 로그인 승인',
      '3. 표시된 주소의 /setup 화면에서 안내된 토큰으로 설치 완료',
    );
  lines.push(
    '',
    '운영',
    o.target === 'cloudflare'
      ? '- 백업: Cloudflare D1 시점 복구(무료 7일, 유료 30일)와 정기 내보내기 병행'
      : '- 백업: 매일 03:30(KST) data/backups 에 자동 저장, 14개 보관. 다른 저장소로의 복사는 별도 설정',
    '- 개인정보 처리방침, 내부 관리계획, 접속기록 점검은 기관 책임',
    `- 문서: ${REPO}`,
    '',
  );
  return lines.join('\n');
}
