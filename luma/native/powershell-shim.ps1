. "$PSScriptRoot/env.ps1"
Set-Location "$d/../orca-src"
$env:ZIG_GLOBAL_CACHE_DIR="$d\zig"; $env:ZIG_LOCAL_CACHE_DIR="$d\zig-local"
& "$d\tool\ziglang\zig.exe" cc -target x86_64-windows-gnu -mcpu=baseline -municode -O2 -s luma/native/powershell-shim.c -o "$d\native-out\powershell.exe"
exit $LASTEXITCODE
