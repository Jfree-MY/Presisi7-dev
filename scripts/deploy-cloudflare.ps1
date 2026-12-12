param(
  [string]$ProjectName = 'presisi7',
  [string]$Branch = 'main',
  [string]$ProductionUrl = 'https://presisi7-ejq.pages.dev',
  [switch]$SkipBuild,
  [switch]$SkipVerify,
  [switch]$VerifyOnly
)

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)

function Invoke-Step {
  param([string]$Label, [scriptblock]$Action)
  Write-Host "==> $Label" -ForegroundColor Cyan
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & $Action 2>&1 | ForEach-Object { Write-Host $_ }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) {
    throw "$Label gagal dengan exit code $code."
  }
}

if (-not $SkipBuild -and -not $VerifyOnly) {
  Invoke-Step 'typecheck' { npm run typecheck }
  Invoke-Step 'lint' { npm run lint }
  Invoke-Step 'unit test' { npm test }
  Invoke-Step 'build' { npm run build }
}

if (-not (Test-Path 'dist\_headers')) {
  throw 'dist/_headers tidak ditemukan. Jalankan build terlebih dahulu.'
}

if (-not $VerifyOnly) {
  $env:WRANGLER_HIDE_BANNER = 'true'
  Write-Host "==> deploy $ProjectName ($Branch)" -ForegroundColor Cyan
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $deployOutput = npx --yes wrangler pages deploy dist --project-name $ProjectName --branch $Branch --commit-dirty=true 2>&1
    $deployOutput | ForEach-Object { Write-Host $_ }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previous
  }
  if ($code -ne 0) {
    throw "Deploy Cloudflare gagal dengan exit code $code."
  }
}

if ($SkipVerify) {
  Write-Host 'Verifikasi dilewati.' -ForegroundColor Yellow
  return
}

Start-Sleep -Seconds 3
$login = Invoke-WebRequest "$ProductionUrl/login" -UseBasicParsing
if ($login.StatusCode -ne 200) { throw "$ProductionUrl/login => $($login.StatusCode)" }
if ($login.Headers['X-Content-Type-Options'] -ne 'nosniff') {
  throw 'Header X-Content-Type-Options tidak diterapkan.'
}
if (-not $login.Headers['Content-Security-Policy']) {
  throw 'Header Content-Security-Policy tidak diterapkan.'
}

foreach ($path in @('/dashboard', '/ganti-password')) {
  $response = Invoke-WebRequest "$ProductionUrl$path" -UseBasicParsing
  if ($response.StatusCode -ne 200) {
    throw "$ProductionUrl$path => $($response.StatusCode)"
  }
  Write-Host "$ProductionUrl$path => 200"
}

Write-Host "Deploy dan verifikasi selesai: $ProductionUrl" -ForegroundColor Green
