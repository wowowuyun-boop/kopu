. "$PSScriptRoot/env.ps1"
Set-Location "$d/../orca-src"
$env:ZIG_GLOBAL_CACHE_DIR="$d\zig"; $env:ZIG_LOCAL_CACHE_DIR="$d\zig-local"
$zig="$d\tool\ziglang\zig.exe"
$dir="node_modules/@vscode/windows-process-tree"
$out="$d\native-out"; New-Item -Force -ItemType Directory $out | Out-Null
$files=(Get-ChildItem "$dir/src/*.cc").FullName
& $zig c++ -target x86_64-windows-gnu -mcpu=baseline -s -shared -std=c++17 -O2 -fexceptions -DNAPI_VERSION=8 -DNAPI_CPP_EXCEPTIONS -DReserved2=InheritedFromUniqueProcessId -I node_modules/node-addon-api -I "$d/npm_config_devdir/24.24.0/include/node" $files "$d/Luma.lib" -lpsapi -lntdll -ladvapi32 -o "$out/windows_process_tree.node"
exit $LASTEXITCODE
