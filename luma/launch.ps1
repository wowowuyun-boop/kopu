param([ValidateSet('user','test','parallel')][string]$Mode='user',[switch]$Background,[switch]$Wait,[string[]]$AppArgs=@())
$ErrorActionPreference='Stop'
try {
$bin=$PSScriptRoot
$root=[IO.Path]::GetFullPath((Join-Path (Split-Path $bin) ("LumaData-"+$Mode)))
$homeDir="$root\home"
$profileDir="$root\profile"
foreach($dir in @($root,$homeDir,$profileDir,"$root\cache","$root\temp","$root\roaming","$root\local","$root\work","$homeDir\.codex","$homeDir\.claude","$homeDir\.gemini")){
 [IO.Directory]::CreateDirectory($dir)|Out-Null
 if((Get-Item -Force $dir).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "数据目录不安全（是链接）：$dir"}
}
# 代理只认 Luma 自己的 proxy.json，不读系统或继承来的设置；测试数据可用自己的 proxy.json 临时改指向。
$proxyFile="$bin\proxy.json"
if($Mode -ne 'user' -and (Test-Path "$root\proxy.json")){$proxyFile="$root\proxy.json"}
try{$proxy=Get-Content -Raw -Encoding UTF8 $proxyFile|ConvertFrom-Json}catch{throw "代理配置读不出来：$proxyFile"}
$proxyUrl=[string]$proxy.url; $noProxy=[string]$proxy.noProxy
if($proxyUrl -notmatch '^http://127\.0\.0\.1:\d{2,5}$'){throw "代理地址不对（只接受 http://127.0.0.1:端口）：$proxyFile"}
$guard=("$bin\app\net-guard.cjs") -replace '\\','/'
if(!(Test-Path $guard)){throw "缺少文件：$guard"}
# 上次留下的终端后台若早于现在的代理设置，它开的终端不会走代理。
$since=(Get-Item $proxyFile).LastWriteTime
$old=@(Get-CimInstance Win32_Process -Filter "Name='Luma.exe'"|Where-Object {$_.CommandLine -like '*daemon-entry.js*' -and $_.CommandLine -like "*$profileDir\*" -and $_.CreationDate -lt $since})
if($old.Count){
 if(!$Background){
  Add-Type -AssemblyName System.Windows.Forms
  $answer=[Windows.Forms.MessageBox]::Show("上次留下的终端还开着，它们没有走代理。`n`n点「是」关掉这些终端并启动 Kopu；点「否」先不启动，你可以先回去保存。`n聊天记录不受影响。",'Kopu','YesNo','Warning')
  if($answer -ne 'Yes'){exit 0}
 }
 $old|ForEach-Object {& "$env:SystemRoot\System32\taskkill.exe" /T /F /PID $_.ProcessId|Out-Null}
}
# 「文档」的真实位置（可能被 OneDrive 挪过）：Lumako 里的用户目录是自己的，只有这里问得到。试用数据用自己里面的假「文档」，不碰主人的。
$documents=if($Mode -eq 'user'){[Environment]::GetFolderPath('MyDocuments')}else{"$root\文档"}
$psi=New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName="$bin\Luma.exe"
$psi.WorkingDirectory="$root\work"
$psi.Arguments=('"'+$bin+'\app" --user-data-dir="'+$profileDir+'" --disable-background-networking --disable-component-update --no-first-run --lang=zh-CN '+($AppArgs -join ' ')).Trim()
$psi.UseShellExecute=$false
$e=$psi.EnvironmentVariables
$e.Clear()
foreach($k in @('SystemRoot','WINDIR','SystemDrive','COMSPEC','PATHEXT','PROCESSOR_ARCHITECTURE','PROCESSOR_IDENTIFIER','NUMBER_OF_PROCESSORS','COMPUTERNAME','USERNAME','USERDOMAIN','ProgramFiles','ProgramFiles(x86)','ProgramW6432','ProgramData','CommonProgramFiles','OS')){
 $v=[Environment]::GetEnvironmentVariable($k)
 if($v){$e[$k]=$v}
}
@{
 LUMA_MODE=$Mode; LUMA_ROOT=$root; LUMA_DOCUMENTS=$documents; LUMA_BIN=$bin; HOME=$homeDir; USERPROFILE=$homeDir; HOMEDRIVE=$homeDir.Substring(0,2); HOMEPATH=$homeDir.Substring(2)
 APPDATA="$root\roaming"; LOCALAPPDATA="$root\local"; TEMP="$root\temp"; TMP="$root\temp"
 XDG_CONFIG_HOME="$homeDir\.config"; XDG_DATA_HOME="$homeDir\.local\share"; XDG_CACHE_HOME="$root\cache"
 ORCA_USER_DATA_PATH=$profileDir; ORCA_DEV_USER_DATA_PATH=$profileDir; ORCA_DEV_REPO_ROOT="$bin\app"; ORCA_DEV_DOCK_TITLE='Luma'; ORCA_DEV_INSTANCE_LABEL="Luma-$Mode"
 ORCA_APP_EXECUTABLE="$bin\Luma.exe"; ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT='1'; ORCA_APP_ROOT="$bin\app"
 CODEX_HOME="$homeDir\.codex"; CLAUDE_CONFIG_DIR="$homeDir\.claude"; GIT_CONFIG_NOSYSTEM='1'; GIT_CONFIG_GLOBAL="$homeDir\.gitconfig"
 # Windows 环境变量不分大小写，http_proxy 等小写名读到的是同一个值。
 LUMA_PROXY=$proxyUrl; HTTP_PROXY=$proxyUrl; HTTPS_PROXY=$proxyUrl; ALL_PROXY=$proxyUrl; NO_PROXY=$noProxy
 NODE_USE_ENV_PROXY='1'; NODE_OPTIONS="--require=`"$guard`""
 # DeepSeek Harness：关闭会话反馈遥测。
 DSH_TELEMETRY_MODE='DISABLED'
 # 反重力默认把登录存进整个 Windows 用户共用的凭据管理器；强制改用 Luma 数据目录里的文件。
 AGY_CLI_FORCE_FILE_TOKEN_STORAGE='1'; AGY_CLI_DISABLE_AUTO_UPDATE='true'
 PATH="$bin\bin;$bin\providers\agy;$bin\providers\bin;$bin\providers\node_modules\@openai\codex-win32-x64\vendor\x86_64-pc-windows-msvc\bin;$homeDir\bin;$homeDir\.local\bin;$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0;$env:ProgramFiles\Git\cmd"
 ELECTRON_ENABLE_LOGGING='file'; ELECTRON_LOG_FILE="$root\electron.log"; DO_NOT_TRACK='1'
}.GetEnumerator() | ForEach-Object {$e[$_.Key]=$_.Value}
if($Background){$e['ORCA_BACKGROUND_LAUNCH']='1'}
$p=[Diagnostics.Process]::Start($psi)
$p.Id
if($Wait){$p.WaitForExit()}
} catch {
 if($Background){throw}
 Add-Type -AssemblyName System.Windows.Forms
 [void][Windows.Forms.MessageBox]::Show("Kopu 没能启动：`n$($_.Exception.Message)",'Kopu')
 exit 1
}
