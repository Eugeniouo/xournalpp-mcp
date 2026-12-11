[CmdletBinding()]
param([string]$Destination = 'artifacts')

$ErrorActionPreference = 'Stop'
$project = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $project
$package = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json
$manifest = Get-Content -Raw -LiteralPath 'release/manifest.json' | ConvertFrom-Json
if ($package.version -ne $manifest.version) { throw 'Package and MCPB manifest versions differ.' }
$pluginVersion = (Select-String -LiteralPath 'plugin/XournalppMcp/plugin.ini' -Pattern '^version=(.+)$').Matches[0].Groups[1].Value
if ($package.version -ne $pluginVersion) { throw 'Package and plugin versions differ.' }
if ((node -p 'process.platform + "-" + process.arch') -ne 'win32-x64') { throw 'Build Windows x64 installers with Windows x64 Node.js.' }

$destinationPath = [System.IO.Path]::GetFullPath((Join-Path $project $Destination))
New-Item -ItemType Directory -Path $destinationPath -Force | Out-Null
$stage = Join-Path $destinationPath ('xournalpp-mcp-' + $package.version + '-win-x64')
if (Test-Path -LiteralPath $stage) { throw "The packaging folder already exists: $stage. Choose a new destination." }

npm.cmd run build
if ($LASTEXITCODE) { throw 'Server build failed.' }
New-Item -ItemType Directory -Path $stage | Out-Null
foreach ($path in @('dist', 'plugin', 'docs', 'examples', 'LICENSE', 'README.md', 'package.json', 'package-lock.json')) {
    Copy-Item -LiteralPath $path -Destination $stage -Recurse
}
Copy-Item -LiteralPath 'scripts/install-plugin.ps1' -Destination $stage
Copy-Item -LiteralPath 'scripts/setup-gemini.mjs' -Destination $stage

Push-Location -LiteralPath $stage
try {
    npm.cmd ci --omit=dev --ignore-scripts --no-fund --no-audit
    if ($LASTEXITCODE) { throw 'Release dependency installation failed.' }

    $zipPath = "$stage.zip"
    Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zipPath
    $mcpbPath = "$stage.mcpb"
    Copy-Item -LiteralPath (Join-Path $project 'release/manifest.json') -Destination 'manifest.json'
    npx.cmd --yes @anthropic-ai/mcpb@2.1.2 pack '.' $mcpbPath
    if ($LASTEXITCODE) { throw 'MCPB packaging failed.' }

    $lines = @($zipPath, $mcpbPath) | ForEach-Object {
        $hash = Get-FileHash -Algorithm SHA256 -LiteralPath $_
        $hash.Hash.ToLowerInvariant() + '  ' + (Split-Path -Leaf $_)
    }
    $lines | Set-Content -Encoding ascii -LiteralPath (Join-Path $destinationPath 'SHA256SUMS.txt')
} finally {
    Pop-Location
}
