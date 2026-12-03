[CmdletBinding()]
param([string]$XournalConfig = (Join-Path $env:LOCALAPPDATA 'xournalpp'))

$ErrorActionPreference = 'Stop'
$root = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'plugin')) { $PSScriptRoot } else { Split-Path -Parent $PSScriptRoot }
$source = Join-Path $root 'plugin/XournalppMcp'
$target = Join-Path $XournalConfig 'plugins/XournalppMcp'
New-Item -ItemType Directory -Path $target -Force | Out-Null

foreach ($file in @('plugin.ini', 'main.lua')) {
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination (Join-Path $target $file) -Force
}

Write-Output "Installed Xournal++ MCP in $target"
Write-Output 'Open Xournal++, enable the plugin under Plugin > Plugin Manager and restart Xournal++.'
