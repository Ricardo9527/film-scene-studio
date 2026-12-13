[CmdletBinding()]
param([string]$Archive)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or [Environment]::OSVersion.Platform -ne 'Win32NT' -or
    ($env:PROCESSOR_ARCHITEW6432 -ne 'AMD64' -and $env:PROCESSOR_ARCHITECTURE -ne 'AMD64')) {
    throw 'Requires Windows x64.'
}
$version = '0.2.5'
$asset = "Film-Scene-Viewfinder-$version-win-x64.zip"
$url = "https://github.com/Ricardo9527/film-scene-viewfinder/releases/download/v$version/$asset"
$root = Join-Path $env:LOCALAPPDATA 'Programs'
$app = Join-Path $root "Film Scene Viewfinder $version"
$tmp = Join-Path $root ('.viewfinder-' + [guid]::NewGuid().ToString())
$zip = Join-Path $tmp $asset
$src = Join-Path $tmp 'app'
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
try {
    if ($Archive) { Copy-Item -LiteralPath $Archive -Destination $zip }
    else { Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing }
    $line = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\SHA256SUMS.txt') | Where-Object { $_.EndsWith("  $asset") })
    if ($line.Count -ne 1 -or $line[0] -ne ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash + "  $asset")) { throw 'SHA-256 mismatch.' }
    Expand-Archive -LiteralPath $zip -DestinationPath $src
    if (Test-Path -LiteralPath $app) {
        function Get-ViewfinderInventory([string]$Folder) {
            if ((Get-Item -LiteralPath $Folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link.' }
            Get-ChildItem -LiteralPath $Folder -Recurse -Force -File | ForEach-Object {
                $_.FullName.Substring($Folder.Length) + ' ' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
            }
        }
        if (Compare-Object (Get-ViewfinderInventory $src) (Get-ViewfinderInventory $app)) {
            throw "Different installation at $app. No overwrite."
        }
    } else { Move-Item -LiteralPath $src -Destination $app }
    $exe = Join-Path $app 'Film Scene Viewfinder.exe'
    Write-Output "Installed: $exe"
    $old = $env:ELECTRON_RUN_AS_NODE
    try {
        $env:ELECTRON_RUN_AS_NODE = '1'
        & $exe (Join-Path $PSScriptRoot 'setup.cjs') | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'MCP setup failed. See MCP.md.' }
    } finally { $env:ELECTRON_RUN_AS_NODE = $old }
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
}
