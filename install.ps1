# Installs flashbench for Windows:
#   irm https://raw.githubusercontent.com/NickTacke/flashbench/main/install.ps1 | iex
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$repository = "NickTacke/flashbench"
$asset = "flashbench-windows-x64.exe"
$baseUrl = "https://github.com/$repository/releases/latest/download"
$installDir = if ($env:FLASHBENCH_INSTALL_DIR) { $env:FLASHBENCH_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA "Programs\flashbench" }

$workDir = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
New-Item -ItemType Directory -Path $workDir | Out-Null
try {
  Write-Host "Downloading $asset"
  Invoke-WebRequest "$baseUrl/$asset" -OutFile (Join-Path $workDir $asset)
  Invoke-WebRequest "$baseUrl/checksums.txt" -OutFile (Join-Path $workDir "checksums.txt")

  $line = Get-Content (Join-Path $workDir "checksums.txt") | Where-Object { $_ -match " $([regex]::Escape($asset))$" }
  $expected = ($line -split " ")[0]
  $actual = (Get-FileHash (Join-Path $workDir $asset) -Algorithm SHA256).Hash.ToLower()
  if ($actual -ne $expected) {
    throw "checksum of $asset does not match checksums.txt"
  }

  New-Item -ItemType Directory -Force -Path $installDir | Out-Null
  Move-Item -Force (Join-Path $workDir $asset) (Join-Path $installDir "flashbench.exe")
} finally {
  Remove-Item -Recurse -Force $workDir
}

$userPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (($userPath -split ";") -notcontains $installDir) {
  [Environment]::SetEnvironmentVariable("Path", "$userPath;$installDir", "User")
  Write-Host "Added $installDir to your PATH. Open a new terminal to use it."
}

Write-Host "Installed $(& (Join-Path $installDir 'flashbench.exe') --version) in $installDir"
