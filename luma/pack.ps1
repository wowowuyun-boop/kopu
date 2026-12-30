# Assembles ../Luma from built output. Never touches LumaData-*. ASCII only.
param([switch]$CheckOnly,[string]$Name='Luma')
$ErrorActionPreference='Stop'
$src=Split-Path $PSScriptRoot
$base=Split-Path $src
$dest=Join-Path $base $Name
$cache=Join-Path $base '.build'
$running=@(Get-CimInstance Win32_Process | Where-Object {$_.ExecutablePath -and $_.ExecutablePath.StartsWith($dest+'\',[StringComparison]::OrdinalIgnoreCase)})
if($running.Count){throw "Close Luma first: $($running.ProcessId -join ', ')"}
if($CheckOnly){'ok';return}
# Use the same six-component baseline build as public distribution, with the existing local Electron.
& "$cache\node-dl\node.exe" -e 'const [modulePath,root,cache,dest]=process.argv.slice(1); const n=require(modulePath); n.installNativeBaseline(dest,n.buildNativeBaseline({root,cache,electronPath:require("node:path").join(dest,"Luma.exe")}),{legacyLayout:true})' "$PSScriptRoot\distribution\native-baseline.cjs" $src $cache $dest
if($LASTEXITCODE -ne 0){throw "Native x64 baseline build failed: $LASTEXITCODE"}
robocopy "$src\out" "$dest\app\out" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if($LASTEXITCODE -ge 8){throw "robocopy out failed: $LASTEXITCODE"}
$cli="$dest\app\out\cli\index.js"
$lines=[Collections.Generic.List[string]][IO.File]::ReadAllLines($cli)
$guard='if (!process.env.LUMA_ROOT || process.env.ORCA_USER_DATA_PATH !== require("path").join(process.env.LUMA_ROOT,"profile") || require("os").homedir() !== require("path").join(process.env.LUMA_ROOT,"home")) process.exit(78);'
$at=0; for($i=0;$i -lt 5;$i++){if($lines[$i] -match '^["'']use strict["'']'){$at=$i+1}}
if($at -eq 0){throw 'CLI entry has no use strict line'}
$lines.Insert($at,$guard)
[IO.File]::WriteAllLines($cli,$lines,(New-Object Text.UTF8Encoding $false))
Copy-Item "$PSScriptRoot\boot.cjs","$PSScriptRoot\kopu.png" "$dest\app" -Force
Copy-Item "$PSScriptRoot\net-guard.cjs","$PSScriptRoot\restore.cjs" "$dest\app" -Force
New-Item -ItemType Directory -Force "$dest\app\guard" | Out-Null
Copy-Item "$PSScriptRoot\guard\*.mjs" "$dest\app\guard" -Force
Copy-Item "$PSScriptRoot\launch.ps1" "$dest\launch.ps1" -Force
Copy-Item "$PSScriptRoot\proxy.json" "$dest\proxy.json" -Force
New-Item -ItemType Directory -Force "$dest\bin" | Out-Null
New-Item -ItemType Directory -Force "$dest\shim" | Out-Null
if(Test-Path "$dest\bin\orca.cmd"){Remove-Item "$dest\bin\orca.cmd"}
Copy-Item "$src\native\windows-security\index.js" "$dest\app\node_modules\@orca\windows-security\index.js" -Force
if($Name -eq 'Luma'){Get-ChildItem "$PSScriptRoot\*.cmd" | Copy-Item -Destination $base -Force}
if(!(Test-Path "$dest\providers\agy\agy.exe")){throw 'providers\agy\agy.exe missing'}
foreach($need in @('bin\node.exe','bin\dsh.cmd','dsh\node_modules\@deepseek-ai\dsh\lib\bin.js')){if(!(Test-Path "$dest\providers\$need")){throw "providers\$need missing"}}
if($Name -eq 'Luma' -and (Test-Path "$PSScriptRoot\docs")){Copy-Item "$PSScriptRoot\docs\*" $base -Recurse -Force}
'packed'
