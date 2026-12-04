# Called by start-trial.bat / start-backend.bat when no Python 3 is found.
# Downloads the official *embeddable* Python (no installer, no admin rights, no system changes)
# into runtime\python, and only keeps it if python.exe carries a valid signature from the
# Python Software Foundation. Delete the runtime folder to remove it.
param([string]$Version = '3.14.10')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # the progress bar makes downloads very slow in Windows PowerShell 5.1
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch {}

$arch = 'amd64'
if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { $arch = 'arm64' }
$root = Split-Path -Parent $PSScriptRoot
$runtime = if ($env:WF_RUNTIME) { $env:WF_RUNTIME } else { Join-Path $root 'runtime' }
$dest = Join-Path $runtime 'python'
$name = "python-$Version-embed-$arch.zip"
$zip = Join-Path $runtime $name
$tmp = Join-Path $runtime 'python.new'

New-Item -ItemType Directory -Force -Path $runtime | Out-Null
if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
try {
  Invoke-WebRequest -Uri "https://www.python.org/ftp/python/$Version/$name" -OutFile $zip -UseBasicParsing
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force
  $sig = Get-AuthenticodeSignature -FilePath (Join-Path $tmp 'python.exe')
  if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Python Software Foundation') {
    throw "python.exe signature check failed ($($sig.Status)); not used"
  }
  if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }
  Move-Item -LiteralPath $tmp -Destination $dest
} catch {
  Write-Host "ERROR: $($_.Exception.Message)"
  if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
  exit 1
} finally {
  if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
}
Write-Host "OK: Python $Version ($arch)"
