param(
  [int]$Port = 3876,
  [switch]$NoBrowser,
  [switch]$Restart
)

$ErrorActionPreference = 'Stop'
$StudioRoot = Split-Path -Parent $PSScriptRoot
$ServerModules = Join-Path $PSScriptRoot 'server\node_modules\.bin\tsc.cmd'
$WebModules = Join-Path $PSScriptRoot 'web\node_modules\.bin\vite.cmd'
$ServerDist = Join-Path $PSScriptRoot 'server\dist\index.js'
$WebDist = Join-Path $PSScriptRoot 'web\dist\index.html'
$DataDir = Join-Path $StudioRoot 'data'
$PidFile = Join-Path $DataDir 'studio.pid'
$StdoutLog = Join-Path $DataDir 'studio.stdout.log'
$StderrLog = Join-Path $DataDir 'studio.stderr.log'
$Url = "http://127.0.0.1:$Port"

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw '未检测到 Node.js / npm，请先安装 Node.js v22+ (https://nodejs.org/) 后重试。'
}

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

# Auto-install dependencies on fresh clone
if (-not (Test-Path $ServerModules) -or -not (Test-Path $WebModules)) {
  Write-Host '首次启动，正在自动安装前端与后端依赖 (npm install)...' -ForegroundColor Cyan
  Push-Location $PSScriptRoot
  try {
    npm run install:all
    if ($LASTEXITCODE -ne 0) { throw '依赖安装失败，请检查网络连接或 Node.js 版本' }
  } finally {
    Pop-Location
  }
}

# Build if needed
if (-not (Test-Path $ServerDist) -or -not (Test-Path $WebDist)) {
  Write-Host '首次启动，正在构建 TELA Studio 前端与后端...' -ForegroundColor Cyan
  Push-Location $PSScriptRoot
  try {
    npm run build
    if ($LASTEXITCODE -ne 0) { throw '构建失败' }
  } finally {
    Pop-Location
  }
}

function Stop-ExistingStudio {
  $pidsToKill = @()
  if (Test-Path $PidFile) {
    $raw = (Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($raw -and ($raw -match '^\d+$')) { $pidsToKill += [int]$raw }
  }
  $listeners = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  foreach ($l in $listeners) {
    if ($l.OwningProcess -gt 0) { $pidsToKill += [int]$l.OwningProcess }
  }
  foreach ($pidItem in ($pidsToKill | Select-Object -Unique)) {
    & taskkill /PID $pidItem /T /F 2>$null | Out-Null
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 400
}

# Check if already running (and whether server dist was updated since process started)
$alreadyRunning = $false
$needsRestart = $Restart.IsPresent
try {
  $resp = Invoke-WebRequest -Uri "$Url/api/health" -TimeoutSec 2 -UseBasicParsing
  if ($resp.StatusCode -eq 200) {
    $alreadyRunning = $true
    $listener = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
      $procObj = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
      $procInfo = Get-CimInstance Win32_Process -Filter "ProcessId=$($listener.OwningProcess)" -ErrorAction SilentlyContinue
      $latestDistTime = (Get-ChildItem (Join-Path $PSScriptRoot 'server\dist') -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1).LastWriteTime
      if ($procInfo -and $procInfo.CommandLine -and ($procInfo.CommandLine -notlike "*$ServerDist*")) {
        Write-Host '检测到另一目录的 TELA Studio 正在占用端口，正在切换至当前目录启动...' -ForegroundColor Yellow
        $needsRestart = $true
      } elseif ($procObj -and $latestDistTime -and ($latestDistTime -gt $procObj.StartTime)) {
        Write-Host '检测到后端代码已更新，正在自动重启 TELA Studio...' -ForegroundColor Yellow
        $needsRestart = $true
      }
    }
  }
} catch {}

if ($alreadyRunning -and -not $needsRestart) {
  Write-Host "TELA Studio 已在运行: $Url" -ForegroundColor Green
  if (-not $NoBrowser) { Start-Process $Url }
  exit 0
}

if ($alreadyRunning -and $needsRestart) {
  Stop-ExistingStudio
}

$env:TELA_STUDIO_PORT = "$Port"
$env:TELA_STUDIO_HOST = '127.0.0.1'

$proc = Start-Process -FilePath 'node' `
  -ArgumentList "`"$ServerDist`"" `
  -WorkingDirectory (Join-Path $PSScriptRoot 'server') `
  -WindowStyle Hidden `
  -RedirectStandardOutput $StdoutLog `
  -RedirectStandardError $StderrLog `
  -PassThru

Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII

Write-Host "正在启动 TELA Studio (PID $($proc.Id))..." -ForegroundColor Cyan
$ready = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 250
  if ($proc.HasExited) {
    Write-Host '服务启动失败，请查看错误日志:' -ForegroundColor Red
    if (Test-Path $StderrLog) { Get-Content $StderrLog -Tail 30 }
    exit 1
  }
  try {
    $r = Invoke-WebRequest -Uri "$Url/api/health" -TimeoutSec 2 -UseBasicParsing
    if ($r.StatusCode -eq 200) {
      $ready = $true
      break
    }
  } catch {}
}

if (-not $ready) {
  Write-Host "等待服务响应超时，请查看日志: $StderrLog" -ForegroundColor Yellow
  exit 1
}

Write-Host "TELA Studio 已就绪: $Url" -ForegroundColor Green
if (-not $NoBrowser) {
  Start-Process $Url
}
