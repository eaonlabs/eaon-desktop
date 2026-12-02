# Installs Eaon on Windows from a terminal, in one line:
#
#   irm https://raw.githubusercontent.com/eaonlabs/eaon-desktop/main/scripts/install.ps1 | iex
#
# Why this exists: the Windows builds are not Authenticode-signed yet, so a
# setup.exe downloaded in a browser carries the "downloaded from the internet"
# mark and SmartScreen stops it with "Windows protected your PC". A file
# fetched here by curl.exe or Invoke-WebRequest gets no such mark, so the
# installer runs without that screen. Defender still scans it as usual, and the
# file is checked against the SHA-512 the release publishes in latest.yml.
#
# What it does: downloads the newest release's setup.exe, verifies it, and runs
# it silently, which is the same per-user install as double-clicking it (no
# admin prompt; Start menu and desktop shortcuts; listed in Installed apps).
# After that Eaon opens like any other app, and it updates itself; this command
# is only needed once. Running it again reinstalls the newest version.
#
# Windows 10 or later, x64 or arm64 (the one installer carries both).

& {
  $ErrorActionPreference = 'Stop'
  # Windows PowerShell 5.1 can default to TLS 1.0, which GitHub refuses.
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  # Invoke-WebRequest's progress bar makes 5.1 downloads many times slower.
  $ProgressPreference = 'SilentlyContinue'

  $repo = 'eaonlabs/eaon-desktop'
  $base = "https://github.com/$repo/releases/latest/download"
  $installDir = Join-Path $env:LOCALAPPDATA 'Programs\Eaon'
  $exe = Join-Path $installDir 'Eaon.exe'

  function Say($text) { Write-Host "  $text" }

  if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw 'This installer is for Windows.' }
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'Eaon needs 64-bit Windows (x64 or arm64).' }

  Write-Host ''
  Write-Host 'Installing Eaon' -ForegroundColor Cyan

  # latest.yml is what the app's own updater reads: the installer's file name
  # and its SHA-512, for the newest stable release.
  $manifest = (Invoke-WebRequest -UseBasicParsing -Uri "$base/latest.yml").Content
  if ($manifest -is [byte[]]) { $manifest = [Text.Encoding]::UTF8.GetString($manifest) }
  $file = [regex]::Match($manifest, '(?m)^path:\s*(\S+)').Groups[1].Value
  $sha512 = [regex]::Match($manifest, '(?m)^sha512:\s*(\S+)').Groups[1].Value
  if (-not $file -or -not $sha512) { throw 'Could not read the latest release from GitHub. Try again in a minute.' }
  $version = [regex]::Match($file, 'Eaon-(.+)-setup\.exe').Groups[1].Value
  Say "Version $version"

  $tmp = Join-Path ([IO.Path]::GetTempPath()) "eaon-install-$([guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Path $tmp | Out-Null
  $setup = Join-Path $tmp $file

  try {
    Say 'Downloading...'
    $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
    if (Test-Path $curl) {
      # curl.exe ships with Windows 10 1803 and later, and shows progress.
      & $curl -fL --retry 3 --progress-bar -o $setup "$base/$file"
      if ($LASTEXITCODE -ne 0) { throw "Download failed (curl exit $LASTEXITCODE)." }
    } else {
      Invoke-WebRequest -UseBasicParsing -Uri "$base/$file" -OutFile $setup
    }

    Say 'Verifying...'
    $hex = (Get-FileHash -Algorithm SHA512 -Path $setup).Hash
    $bytes = [byte[]]::new($hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) { $bytes[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16) }
    if ([Convert]::ToBase64String($bytes) -ne $sha512) {
      throw 'The download does not match the checksum the release publishes. Nothing was installed.'
    }
    # Belt and braces: make sure no "downloaded from the internet" mark is set.
    Unblock-File -Path $setup

    if (Get-Process -Name Eaon -ErrorAction SilentlyContinue) {
      Say 'Closing the running Eaon so it can be replaced...'
      Get-Process -Name Eaon -ErrorAction SilentlyContinue | Stop-Process -Force
      Start-Sleep -Seconds 2
    }

    Say 'Installing...'
    $proc = Start-Process -FilePath $setup -ArgumentList '/S' -Wait -PassThru
    for ($i = 0; $i -lt 30 -and -not (Test-Path $exe); $i++) { Start-Sleep -Seconds 1 }
    if (-not (Test-Path $exe)) { throw "The installer did not put Eaon.exe at $exe (exit code $($proc.ExitCode))." }
  } finally {
    Remove-Item -Recurse -Force -Path $tmp -ErrorAction SilentlyContinue
  }

  Write-Host ''
  Write-Host "Eaon $version is installed." -ForegroundColor Green
  Say 'Open it from the Start menu or the desktop shortcut from now on; it updates itself.'

  # Local models need the Visual C++ runtime, which most PCs already have.
  if (-not (Test-Path (Join-Path $env:SystemRoot 'System32\vcruntime140.dll'))) {
    $arm = $env:PROCESSOR_ARCHITECTURE -eq 'ARM64'
    $redist = if ($arm) { 'https://aka.ms/vs/17/release/vc_redist.arm64.exe' } else { 'https://aka.ms/vs/17/release/vc_redist.x64.exe' }
    Write-Host ''
    Say "Local models also need Microsoft's Visual C++ Redistributable: $redist"
  }
  Write-Host ''

  Start-Process -FilePath $exe
}
