[CmdletBinding()]
param([string]$XournalConfig = (Join-Path $env:LOCALAPPDATA 'xournalpp'))

$ErrorActionPreference = 'Stop'
$root = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot 'plugin')) { $PSScriptRoot } else { Split-Path -Parent $PSScriptRoot }
$source = Join-Path $root 'plugin/XournalppMcp'
$plugins = Join-Path $XournalConfig 'plugins'
$target = Join-Path $plugins 'XournalppMcp'
$files = @('plugin.ini', 'main.lua')

foreach ($directory in @($plugins, $target)) {
    $entry = Get-Item -Force -LiteralPath $directory -ErrorAction SilentlyContinue
    if ($entry -and (!$entry.PSIsContainer -or ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint))) {
        throw "Conflict at $directory. Review the existing path."
    }
}
if (Test-Path -LiteralPath $target) {
    foreach ($name in $files) {
        $installed = Get-Item -Force -LiteralPath (Join-Path $target $name) -ErrorAction SilentlyContinue
        if (!$installed -or $installed.PSIsContainer -or ($installed.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            (Get-FileHash -LiteralPath $installed.FullName).Hash -ne (Get-FileHash -LiteralPath (Join-Path $source $name)).Hash) {
            throw "Conflict at $target. Review and move the existing plugin aside before installing."
        }
    }
    Write-Output "Already installed: $target"
    return
}

[IO.Directory]::CreateDirectory($plugins) | Out-Null
$stage = Join-Path $plugins ('.XournalppMcp.' + [Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $stage | Out-Null
try {
    foreach ($name in $files) {
        Copy-Item -LiteralPath (Join-Path $source $name) -Destination $stage
    }
    [IO.Directory]::Move($stage, $target)
} finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -Recurse -LiteralPath $stage }
}
Write-Output "Installed Xournal++ MCP in $target. Restart Xournal++."
