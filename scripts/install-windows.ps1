[CmdletBinding()]
param([string]$Archive, [switch]$WithMCP)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($env:OS -ne 'Windows_NT' -or [Environment]::OSVersion.Platform -ne 'Win32NT' -or
    ($env:PROCESSOR_ARCHITEW6432 -ne 'AMD64' -and $env:PROCESSOR_ARCHITECTURE -ne 'AMD64')) {
    throw 'Requires Windows x64.'
}
$version = '0.3.13'
$asset = "Film-Scene-Studio-$version-win-x64.zip"
$url = "https://github.com/Ricardo9527/film-scene-studio/releases/download/v$version/$asset"
$root = Join-Path $env:LOCALAPPDATA 'Programs'
$app = Join-Path $root "Film Scene Studio $version"
$tmp = Join-Path $root ('.studio-' + [guid]::NewGuid().ToString())
$zip = Join-Path $tmp $asset
$src = Join-Path $tmp 'app'
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
try {
    if ($Archive) { Copy-Item -LiteralPath $Archive -Destination $zip }
    else { Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing }
    $line = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\SHA256SUMS.txt') | Where-Object { $_.EndsWith("  $asset") })
    if ($line.Count -ne 1 -or $line[0] -ne ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash + "  $asset")) { throw 'SHA-256 mismatch.' }
    Expand-Archive -LiteralPath $zip -DestinationPath $src
    if (!(Test-Path -LiteralPath (Join-Path $src 'Film Scene Studio.exe') -PathType Leaf)) { throw 'Missing Studio executable.' }
    if (Test-Path -LiteralPath $app) {
        function Get-StudioInventory([string]$Folder) {
            if ((Get-Item -LiteralPath $Folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link.' }
            Get-ChildItem -LiteralPath $Folder -Recurse -Force -File | ForEach-Object {
                $_.FullName.Substring($Folder.Length) + ' ' + (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash
            }
        }
        if (Compare-Object (Get-StudioInventory $src) (Get-StudioInventory $app)) {
            throw "Different installation at $app. No overwrite."
        }
    } else { Move-Item -LiteralPath $src -Destination $app }
    $exe = Join-Path $app 'Film Scene Studio.exe'
    Write-Output "Installed: $exe"
    if ($WithMCP) {
        $server = Join-Path $app 'resources\MCP\server.mjs'
        & node (Join-Path $PSScriptRoot 'setup.cjs') --server $server --register
        if ($LASTEXITCODE -ne 0) { throw 'MCP setup failed. See MCP.md.' }
    }
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
}
