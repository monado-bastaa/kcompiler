param(
    [switch]$Force,
    [switch]$Silent
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ManifestPath = Join-Path $ScriptDir "manifest.json"
$LogPath = Join-Path $ScriptDir ".last-update.log"
$VersionUrl = "https://monado-bastaa.github.io/kcompiler/extension/version.json"

function Write-Log {
    param([string]$Message)
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$ts] $Message"
    try {
        Add-Content -Path $LogPath -Value $line -Encoding ASCII
    } catch {}
    if (-not $Silent) {
        Write-Host $line
    }
}

function Compare-SemVer {
    param([string]$A, [string]$B)
    $pa = ($A -split "\.") | ForEach-Object { [int]($_ -replace "[^0-9]", "") }
    $pb = ($B -split "\.") | ForEach-Object { [int]($_ -replace "[^0-9]", "") }
    $len = [Math]::Max($pa.Count, $pb.Count)
    for ($i = 0; $i -lt $len; $i++) {
        $va = if ($i -lt $pa.Count) { $pa[$i] } else { 0 }
        $vb = if ($i -lt $pb.Count) { $pb[$i] } else { 0 }
        if ($va -gt $vb) { return 1 }
        if ($va -lt $vb) { return -1 }
    }
    return 0
}

$TempZip = Join-Path $env:TEMP ("kcompiler-ext-update-" + $PID + ".zip")
$StageDir = Join-Path $env:TEMP ("kcompiler-ext-stage-" + $PID)

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

    if (-not (Test-Path $ManifestPath)) {
        throw "manifest.json not found in $ScriptDir"
    }

    $localManifest = Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    $localVersion = [string]$localManifest.version
    $ticks = [DateTime]::UtcNow.Ticks
    $checkUrl = "${VersionUrl}?t=${ticks}"

    Write-Log "Checking for updates (current: v$localVersion)..."
    $remote = Invoke-RestMethod -Uri $checkUrl -UseBasicParsing -TimeoutSec 20
    $remoteVersion = [string]$remote.version
    $downloadUrl = [string]$remote.downloadUrl
    if (-not $downloadUrl) {
        $downloadUrl = "https://monado-bastaa.github.io/kcompiler/extension/kcompiler-extension.zip"
    }

    $cmp = Compare-SemVer -A $remoteVersion -B $localVersion
    if (-not $Force -and $cmp -le 0) {
        Write-Log "Already up to date (local: v$localVersion, remote: v$remoteVersion)."
        exit 0
    }

    Write-Log "Updating v$localVersion -> v$remoteVersion from $downloadUrl ..."
    Invoke-WebRequest -Uri "${downloadUrl}?t=${ticks}" -OutFile $TempZip -UseBasicParsing -TimeoutSec 60

    if (Test-Path $StageDir) {
        Remove-Item -Path $StageDir -Recurse -Force
    }
    Expand-Archive -Path $TempZip -DestinationPath $StageDir -Force

    $stagedManifest = Join-Path $StageDir "manifest.json"
    if (-not (Test-Path $stagedManifest)) {
        throw "Downloaded archive does not contain root manifest.json"
    }

    # Copy all files except manifest.json first, then manifest.json last
    $items = Get-ChildItem -Path $StageDir -Recurse -File
    foreach ($item in $items) {
        $rel = $item.FullName.Substring($StageDir.Length).TrimStart('\', '/')
        if ($rel -ieq "manifest.json") {
            continue
        }
        $dest = Join-Path $ScriptDir $rel
        $destParent = Split-Path -Parent $dest
        if (-not (Test-Path $destParent)) {
            New-Item -ItemType Directory -Path $destParent -Force | Out-Null
        }
        Copy-Item -Path $item.FullName -Destination $dest -Force
    }

    Copy-Item -Path $stagedManifest -Destination $ManifestPath -Force
    Write-Log "Update complete: v$localVersion -> v$remoteVersion. Reload extension in Chrome or Options page to apply."
    exit 0
} catch {
    Write-Log ("ERROR: " + $_.Exception.Message)
    exit 1
} finally {
    if (Test-Path $TempZip) {
        Remove-Item -Path $TempZip -Force -ErrorAction SilentlyContinue
    }
    if (Test-Path $StageDir) {
        Remove-Item -Path $StageDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
