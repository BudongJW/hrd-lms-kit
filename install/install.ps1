# HRD LMS Kit installer for Windows Server and Windows 10/11
#
#   Run PowerShell as Administrator, then:  powershell -ExecutionPolicy Bypass -File install.ps1
#
# Uses Docker when it is installed (Linux containers). Otherwise runs the Node.js build
# (Node.js 22.13 or later) as a scheduled task that starts with Windows.
param(
  [string]$InstallDir = "C:\hrd-lms",
  [int]$Port = 8080,
  [string]$Preset = "",
  [string]$Modules = "",
  [string]$SetupToken = ""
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

New-Item -ItemType Directory -Force -Path "$InstallDir\data\backups" | Out-Null
Set-Location $InstallDir

$envPath = Join-Path $InstallDir ".env"
if (-not (Test-Path $envPath)) {
  $envText = @'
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
'@
  [IO.File]::WriteAllText((Join-Path $InstallDir "docker-compose.yml"), $compose, (New-Object Text.UTF8Encoding($false)))
  $caddy = @'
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
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/BudongJW/hrd-lms-kit/releases/latest/download/hrd-lms-kit-server.zip" -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath $InstallDir -Force
  Remove-Item $zip

  # Paths and port for the Node build go into .env next to the other settings
  $extra = @{ "DB_PATH" = "$InstallDir\data\hrd-lms.sqlite"; "BACKUP_DIR" = "$InstallDir\data\backups"; "PUBLIC_DIR" = "$InstallDir\public"; "PORT" = "$Port" }
  $lines = Get-Content $envPath
  foreach ($k in $extra.Keys) { if (-not ($lines | Where-Object { $_ -like "$k=*" })) { Add-Content -Path $envPath -Value "$k=$($extra[$k])" -Encoding UTF8 } }

  $nodePath = $node.Source
  $nodeArgs = "--disable-warning=ExperimentalWarning --env-file=""$envPath"" ""$InstallDir\server.mjs"""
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
Write-Host "  설치 위치:  $InstallDir (데이터와 백업: $InstallDir\data)"
Write-Host "  외부 공개 시 HTTPS 리버스 프록시(IIS, nginx, Caddy) 뒤에 두고 .env 의 TRUST_PROXY=1 설정 권장"
