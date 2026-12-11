# Run only on a disposable GitHub-hosted Windows runner.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'This check requires a disposable GitHub-hosted Windows runner.'
}
$repo = $PWD.Path
$work = (New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP 'client acceptance')).FullName
$vault = (New-Item -ItemType Directory "$work/Vault école").FullName
function Download($url, $file, $sha) {
    Invoke-WebRequest $url -OutFile $file
    if ((Get-FileHash $file).Hash -ne $sha) { throw "Unexpected digest: $file" }
}
Download 'https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.3.0/xournalpp-mcp-0.3.0-win-x64.zip' "$work/pilot.zip" 'fa8e74a79190377523315b757f073453eae247952f916af504ad56caa9bc1a35'
Expand-Archive "$work/pilot.zip" "$work/package"
Copy-Item ./scripts/setup-gemini.mjs "$work/package"
New-Item -ItemType Directory "$repo/artifacts" | Out-Null
Download 'https://github.com/xournalpp/xournalpp/releases/download/v1.3.8/xournalpp-1.3.8-windows-portable-AMD64.zip' "$work/editor.zip" 'ed85dc5765c2cea8b3f3d224bbda1dd454f197c4c938ecd939f3d922daae488d'
Expand-Archive "$work/editor.zip" "$work/editor"
$editor = (Get-ChildItem "$work/editor" -Recurse -Filter xournalpp-wrapper.exe | Select-Object -First 1).FullName
& $editor --version
Set-Location "$work/package"
./install-plugin.ps1
# Seed the same enabled-plugin preference that Plugin Manager saves, only in the fresh runner profile.
$config = Join-Path $env:LOCALAPPDATA 'xournalpp'
$pluginPath = Join-Path $config 'plugins/XournalppMcp'
$xml = [xml]('<settings><property name="pluginEnabled" value=""/></settings>')
$xml.settings.property.SetAttribute('value', (Get-Item $pluginPath).FullName)
$settings = Join-Path $config 'settings.xml'
if (Test-Path $settings) { throw 'Expected a fresh Xournal++ profile' }
$xml.Save($settings)
Download 'https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.4.0/xournalpp-mcp-0.4.0-win-x64.zip' "$work/v0.4.0.zip" '75178b81b2893be6e84209aefde8bc66c8b2f51fe55284d23b023165624e768f'
Expand-Archive "$work/v0.4.0.zip" "$work/v0.4.0"
Download 'https://github.com/Eugeniouo/xournalpp-mcp/releases/download/v0.5.0/xournalpp-mcp-0.5.0-win-x64.zip' "$work/v0.5.0.zip" 'fe8d230875d9f8f2fc1695ddb897c65ebd5a52ac0d6a4e3d5f8bc2f153445af5'
Expand-Archive "$work/v0.5.0.zip" "$work/v0.5.0"
$env:GEMINI_CLI_HOME = "$work/gemini-home"
$env:GEMINI_CLI_TRUSTED_FOLDERS_PATH = "$work/trusted-folders.json"
$env:NO_COLOR = '1'
foreach ($package in @("$work/v0.5.0", "$work/v0.4.0", "$work/package")) {
    Set-Location $package
    node ./setup-gemini.mjs --root $vault $editor
    Set-Location gemini-project
    @{ $PWD.Path = 'TRUST_FOLDER' } | ConvertTo-Json | Set-Content $env:GEMINI_CLI_TRUSTED_FOLDERS_PATH
    $output = npm.cmd exec --yes --package=@google/gemini-cli@0.73.0 -- gemini mcp list 2>&1 | Out-String
    Write-Output $output
    if (($output -replace '\x1b\[[0-9;]*m','') -notmatch '(?im)xournalpp:.*\bConnected\b') { throw "Gemini did not connect: $package" }
}

$plugin = (New-Item -ItemType Directory -Force "$vault/.obsidian/plugins/xournalpp").FullName
$source = 'https://github.com/jonjampen/obsidian-xournalpp/releases/download/1.2.1'
Download "$source/main.js" "$plugin/main.js" '41ab0d178a31f6dfa33fb0a3c47b57305a4269fe1787386c802050fb54201ee0'
Download "$source/manifest.json" "$plugin/manifest.json" 'd4a3f49db1787a7f3c7587045909ee0d94c21f3090a3cac5076e9f0b92479736'
Download "$source/styles.css" "$plugin/styles.css" '82299147c660da136adf4bfb28b39c6e3ce570b587ec007edbb37b291e869128'
@{autoExport=$true; xournalppPath=('"'+$editor+'"')} | ConvertTo-Json | Set-Content "$plugin/data.json"
'["xournalpp"]' | Set-Content "$vault/.obsidian/community-plugins.json"
'![[Lecture A.pdf]]' | Set-Content "$vault/Index.md"
$profile = (New-Item -ItemType Directory -Force "$work/appdata/obsidian").FullName
@{vaults=@{ '0123456789abcdef'=@{path=$vault; ts=1; open=$true} }} | ConvertTo-Json -Depth 4 | Set-Content "$profile/obsidian.json"
Download 'https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/Obsidian-1.15.1.exe' "$work/installer.exe" '218c7d30acc065355ce94719dd996d5e2a2347cde3811ea5dc29380583f02b58'
$install = Start-Process "$work/installer.exe" -ArgumentList '/S /currentuser' -PassThru -Wait
if ($install.ExitCode) { throw "Obsidian setup failed: $($install.ExitCode)" }
$candidates = @("$env:LOCALAPPDATA/Programs/Obsidian/Obsidian.exe", "$env:ProgramFiles/Obsidian/Obsidian.exe", "$env:LOCALAPPDATA/Obsidian/Obsidian.exe")
$obsidian = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (!$obsidian) { throw "Obsidian setup exited successfully but the executable was absent from $candidates" }
npm.cmd install --prefix "$work/driver" playwright-core@1.57.0 --no-audit --no-fund
$ocr = "$env:ProgramFiles/Tesseract-OCR/tesseract.exe"
if (!(Test-Path $ocr)) { choco install tesseract --yes --no-progress }
$env:PATH = (Split-Path $ocr) + ';' + $env:PATH
python -m pip install --disable-pip-version-check pywinauto==0.6.9 Pillow==11.3.0 pytesseract==0.3.13 pymupdf==1.26.7
node "$repo/test/windows-client.mjs" $work "$repo/artifacts/obsidian-embed.png" $obsidian
