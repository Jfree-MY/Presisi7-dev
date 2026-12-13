# Smoke test for the backup retention logic. Uses dummy files only, so no
# database connection is required. Safe to run in CI.

$ErrorActionPreference = 'Stop'

function Assert-True {
  param([bool]$Condition, [string]$Message)
  if (-not $Condition) {
    throw "Assertion failed: $Message"
  }
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$backupScript = Join-Path $scriptDir 'backup-db.ps1'
$dir = Join-Path ([IO.Path]::GetTempPath()) ("p7-retention-{0}" -f ([guid]::NewGuid().ToString('N')))

try {
  New-Item -ItemType Directory -Force $dir | Out-Null

  $names = @(
    'presisi7-20260101-010101.dump',
    'presisi7-20260102-010101.dump',
    'presisi7-20260103-010101.dump',
    'presisi7-20260104-010101.dump',
    'presisi7-20260105-010101.dump'
  )

  $index = 0
  foreach ($name in $names) {
    $path = Join-Path $dir $name
    Set-Content -Path $path -Value 'dummy dump'
    Set-Content -Path "$path.sha256" -Value 'dummy checksum'
    (Get-Item $path).LastWriteTime = (Get-Date).AddDays(-10 + $index)
    $index++
  }

  Set-Content -Path (Join-Path $dir 'notes.txt') -Value 'keep'
  Set-Content -Path (Join-Path $dir 'presisi7-manual.dump') -Value 'keep'

  & $backupScript -PruneOnly -OutputDir $dir -Keep 2

  $remaining = @(Get-ChildItem -Path $dir -Filter 'presisi7-*.dump' -File | Where-Object { $_.Name -match '^presisi7-\d{8}-\d{6}\.dump$' } | Select-Object -ExpandProperty Name | Sort-Object)
  $expected = @('presisi7-20260104-010101.dump', 'presisi7-20260105-010101.dump')
  Assert-True (($remaining -join '|') -eq ($expected -join '|')) "expected newest two dumps, got: $($remaining -join ', ')"

  Assert-True (-not (Test-Path (Join-Path $dir 'presisi7-20260101-010101.dump.sha256'))) 'old checksum must be removed'
  Assert-True (Test-Path (Join-Path $dir 'presisi7-20260105-010101.dump.sha256')) 'kept checksum must remain'
  Assert-True (Test-Path (Join-Path $dir 'notes.txt')) 'unrelated file must remain'
  Assert-True (Test-Path (Join-Path $dir 'presisi7-manual.dump')) 'non-pattern dump must remain'

  & $backupScript -PruneOnly -OutputDir $dir -Keep 1
  $remaining = @(Get-ChildItem -Path $dir -Filter 'presisi7-*.dump' -File | Where-Object { $_.Name -match '^presisi7-\d{8}-\d{6}\.dump$' } | Select-Object -ExpandProperty Name)
  Assert-True ($remaining.Count -eq 1) "expected one dump, got: $($remaining -join ', ')"
  Assert-True ($remaining[0] -eq 'presisi7-20260105-010101.dump') 'newest dump must be kept'

  $failed = $false
  try {
    & $backupScript -PruneOnly -OutputDir $dir -Keep 0
  } catch {
    $failed = $true
  }
  Assert-True $failed 'Keep 0 must be rejected'

  Write-Host 'Backup retention test passed.'
} finally {
  if (Test-Path $dir) {
    Remove-Item -Recurse -Force $dir
  }
}
