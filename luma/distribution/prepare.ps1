# Fetches what pack.cjs needs besides the packages: Node, its headers, Zig, and DeepSeek Harness.
# Everything goes to .build next to this repository's folder. Set HTTPS_PROXY first if you need a proxy. ASCII only.
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
$root=Split-Path (Split-Path $PSScriptRoot)
$cache=Join-Path (Split-Path $root) '.build'
$get=Join-Path $cache 'get'
New-Item -ItemType Directory -Force $get | Out-Null
$node='24.24.0'
$tar="$env:SystemRoot\System32\tar.exe"
function Fetch($url,$sha){
  $file=Join-Path $get (Split-Path $url -Leaf)
  if(-not (Test-Path $file)){ & "$env:SystemRoot\System32\curl.exe" -fL --retry 3 -o $file $url; if($LASTEXITCODE){throw "Download failed: $url"} }
  $stream=[IO.File]::OpenRead($file); try{$hash=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($stream)).Replace('-','')}finally{$stream.Dispose()}
  if($hash -ne $sha){Remove-Item $file; throw "Checksum mismatch: $url"}
  & $tar -xf $file -C $get; if($LASTEXITCODE){throw "Cannot unpack $file"}
}
Fetch "https://nodejs.org/dist/v$node/node-v$node-win-x64.zip" '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
Fetch "https://nodejs.org/dist/v$node/node-v$node-headers.tar.gz" '5e9405ddbc35b4272cea7c6a45065eb446d88793dc0a4ff8756a91af82c472a5'
Fetch 'https://ziglang.org/download/0.14.1/zig-x86_64-windows-0.14.1.zip' '554f5378228923ffd558eac35e21af020c73789d87afeabf4bfd16f2e6feed2c'
New-Item -ItemType Directory -Force "$cache\node-dl","$cache\npm_config_devdir\$node","$cache\tool\ziglang","$cache\pack\dsh" | Out-Null
Copy-Item "$get\node-v$node-win-x64\node.exe","$get\node-v$node-win-x64\LICENSE" "$cache\node-dl" -Force
Copy-Item "$get\node-v$node\include" "$cache\npm_config_devdir\$node" -Recurse -Force
Copy-Item "$get\zig-x86_64-windows-0.14.1\*" "$cache\tool\ziglang" -Recurse -Force
Copy-Item "$root\luma\providers\dsh\package*.json" "$cache\pack\dsh" -Force
& "$get\node-v$node-win-x64\npm.cmd" ci --prefix "$cache\pack\dsh" --no-audit --no-fund --ignore-scripts
if($LASTEXITCODE){throw 'npm ci failed'}
# pack.cjs refuses to pack files that contain any word listed here (one per line), such as your e-mail address.
$words="$cache\pack\owner-words.txt"
if(-not (Test-Path $words)){New-Item -ItemType File $words | Out-Null}
"Ready: $cache"
