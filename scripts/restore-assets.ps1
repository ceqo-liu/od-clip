# OD Clip binary assets (icons, sound presets) are stored as base64 text in
# assets-b64/ so the repository can be pushed through text-only tooling.
# Run this once after cloning to restore the real binary files.
$root = Split-Path -Parent $PSScriptRoot
Get-ChildItem -Recurse -Path (Join-Path $root "assets-b64") -Filter *.b64 | ForEach-Object {
    $rel = $_.FullName.Substring((Join-Path $root "assets-b64").Length + 1) -replace '\.b64$', ''
    $dest = Join-Path $root $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dest) | Out-Null
    [IO.File]::WriteAllBytes($dest, [Convert]::FromBase64String((Get-Content -Raw $_.FullName)))
    Write-Host "restored $rel"
}
