param(
  [string]$ConnectionString = $env:SUPABASE_DB_URL,
  [string]$OutputDir = (Join-Path $env:USERPROFILE 'Documents\presisi7-backups'),
  [string]$PgBin = $env:PRESISI7_PG_BIN
)

$ErrorActionPreference = 'Stop'

if (-not $PgBin) {
  $candidates = @(
    (Join-Path $env:LOCALAPPDATA 'presisi7-pgsql\pgsql\bin'),
    'G:\000. react_js\pgsql\bin',
    'C:\Program Files\PostgreSQL\17\bin'
  )
  $PgBin = $candidates | Where-Object { Test-Path (Join-Path $_ 'pg_dump.exe') } | Select-Object -First 1
}

if (-not $PgBin) {
  throw 'Folder bin PostgreSQL tidak ditemukan. Jalankan dengan -PgBin "G:\path\pgsql\bin".'
}

$pgDump = Join-Path $PgBin 'pg_dump.exe'
$pgRestore = Join-Path $PgBin 'pg_restore.exe'

if (-not (Test-Path $pgDump)) {
  throw "pg_dump tidak ditemukan di $pgDump."
}

if (-not $ConnectionString) {
  $ConnectionString = Read-Host 'Tempel connection string Supabase (Session pooler)'
}
if (-not $ConnectionString) {
  throw 'Connection string kosong.'
}

New-Item -ItemType Directory -Force $OutputDir | Out-Null
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$file = Join-Path $OutputDir "presisi7-$timestamp.dump"

Write-Host "Membuat backup ke $file ..."
& $pgDump --dbname $ConnectionString --format=custom --no-owner --no-privileges --file $file
if ($LASTEXITCODE -ne 0) {
  throw "pg_dump gagal dengan exit code $LASTEXITCODE."
}

if (-not (Test-Path $file) -or (Get-Item $file).Length -lt 1024) {
  throw 'File backup tidak terbentuk atau terlalu kecil.'
}

# Membaca daftar isi memastikan file dump tidak korup.
& $pgRestore --list $file | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw "Verifikasi pg_restore gagal dengan exit code $LASTEXITCODE."
}

$sizeMb = [Math]::Round((Get-Item $file).Length / 1MB, 2)
$hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
"$hash  $(Split-Path $file -Leaf)" | Set-Content "$file.sha256" -Encoding ascii
Write-Host "Backup selesai: $file ($sizeMb MB)" -ForegroundColor Green
Write-Host "SHA256: $hash"
