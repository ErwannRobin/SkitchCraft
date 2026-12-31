# Fails unless the Windows installer is signed and time-stamped (docs/beta.md, step 5):
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/release/windows-verify.ps1 -Setup <...-setup.exe> [-Install]
#
# -Install also installs it, silently, and checks the programs inside: the app, ffmpeg.exe and the uninstaller. Only for a
# throwaway computer (the Release workflow): it replaces the SkitchCraft of this one. It matters for the uninstaller: when
# signing it fails, the build goes on.
param([Parameter(Mandatory)][string]$Setup, [switch]$Install)
$ErrorActionPreference = "Stop"

function Test-Signature([string]$Path) {
  $signature = Get-AuthenticodeSignature -LiteralPath $Path
  if ($signature.Status -ne "Valid") { throw "$Path is not signed: $($signature.Status), $($signature.StatusMessage)" }
  # The certificates last three days: without a time stamp, the signature ends with them.
  if (-not $signature.TimeStamperCertificate) { throw "$Path has no time stamp" }
  Write-Output "signed: $Path, $($signature.SignerCertificate.Subject)"
}

Test-Signature $Setup
if ($Install) {
  $folder = Join-Path ([IO.Path]::GetTempPath()) "skitchcraft-signed"
  $process = Start-Process -FilePath $Setup -ArgumentList "/S", "/D=$folder" -Wait -PassThru
  if ($process.ExitCode -ne 0) { throw "the installer failed: exit code $($process.ExitCode)" }
  foreach ($name in "skitchcraft.exe", "ffmpeg.exe", "uninstall.exe") { Test-Signature (Join-Path $folder $name) }
}
