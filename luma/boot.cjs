const {app}=require('electron'),p=require('path'),fs=require('fs'),os=require('os')
const env=process.env,base=p.resolve(__dirname,'../..')
const root=p.join(base,'LumaData-'+env.LUMA_MODE)
// Fail closed unless launch.ps1 built the whole private environment.
if(!['test','parallel','user'].includes(env.LUMA_MODE)||root!==env.LUMA_ROOT||env.LUMA_BIN!==p.resolve(__dirname,'..')||env.ORCA_USER_DATA_PATH!==p.join(root,'profile')||os.homedir()!==p.join(root,'home')||env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE!=='1'||app.commandLine.getSwitchValue('user-data-dir')!==env.ORCA_USER_DATA_PATH)process.exit(78)
const PROXY=env.LUMA_PROXY,LOOPBACK='<-loopback>;localhost;*.localhost;127.0.0.0/8;[::1]'
if(!/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(PROXY||'')||[env.HTTP_PROXY,env.HTTPS_PROXY,env.ALL_PROXY].some(v=>v!==PROXY)||!env.NO_PROXY)process.exit(78)
const guard=require('./net-guard.cjs')
// Every Chromium request uses this one proxy; names never resolve locally, so nothing can fall back to a direct connection.
for(const [key,value] of Object.entries({'proxy-server':PROXY,'proxy-bypass-list':LOOPBACK,'host-resolver-rules':'MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE *.localhost , EXCLUDE 127.0.0.1 , EXCLUDE [::1]','force-webrtc-ip-handling-policy':'disable_non_proxied_udp','disable-quic':''}))app.commandLine.appendSwitch(key,value)
const FIXED={mode:'fixed_servers',proxyRules:PROXY,proxyBypassRules:LOOPBACK}
// Orca would otherwise follow the Windows system proxy.
const pin=target=>{const set=target.setProxy.bind(target);target.setProxy=()=>set(FIXED);return set(FIXED)}
app.on('session-created',session=>{pin(session).catch(error=>{console.error('[luma] proxy pin failed',error);app.exit(78)})})
app.on('web-contents-created',(_,contents)=>contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp'))
// Links go to the owner's own browser: the running desktop shell starts it, so none of Luma's private
// environment reaches it (a browser started from here would open an empty profile under LumaData).
const {shell}=require('electron')
const VIA_SHELL="$ErrorActionPreference='Stop';$w=[Activator]::CreateInstance([type]::GetTypeFromCLSID([guid]'9BA05972-F6A8-11CF-A442-00A0C90A8F39'));$h=0;$w.FindWindowSW(0,[Type]::Missing,8,[ref]$h,1).Document.Application.ShellExecute($env:LUMA_OPEN_TARGET)"
const openAsOwner=target=>new Promise((resolve,reject)=>require('child_process').execFile(p.join(env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(VIA_SHELL,'utf16le').toString('base64')],{env:{SystemRoot:env.SystemRoot,PATH:env.PATH,TEMP:env.TEMP,LUMA_OPEN_TARGET:target},windowsHide:true,timeout:15000},error=>error?reject(new Error('没能打开你的浏览器，请复制链接自己打开')):resolve()))
const openExternal=shell.openExternal.bind(shell),openPath=shell.openPath.bind(shell)
shell.openExternal=(url,options)=>/^https?:$/.test(new URL(url).protocol)?openAsOwner(new URL(url).href):openExternal(url,options)
shell.openPath=path=>/\.(x?html?|mhtml?|svg|pdf)$/i.test(path)&&fs.existsSync(path)?openAsOwner(p.resolve(path)).then(()=>'',error=>error.message):openPath(path)
// Windows takes in what a program without a registered name has to say, but never shows it.
// Only this account's list of names is written to, and only when the name or its folder is new.
const nameForWindows=()=>{
 const reg=p.join(env.SystemRoot,'System32/reg.exe'),key='HKCU\\Software\\Classes\\AppUserModelId\\local.luma.workbench.'+env.LUMA_MODE,icon=p.join(__dirname,'kopu.png')
 const run=args=>new Promise(resolve=>require('child_process').execFile(reg,args,{windowsHide:true,timeout:10000},(error,out)=>resolve(error?null:String(out))))
 return run(['query',key,'/v','IconUri']).then(async now=>{
  if(now?.includes(icon))return
  await run(['add',key,'/v','DisplayName','/t','REG_SZ','/d','Kopu','/f']);await run(['add',key,'/v','IconUri','/t','REG_SZ','/d',icon,'/f'])
 })
}
let proxyDown=false
const checkProxy=()=>{
 const socket=require('net').connect({host:'127.0.0.1',port:guard.proxy.port,timeout:3000})
 const settle=down=>{socket.destroy();if(down===proxyDown)return;proxyDown=down
  console.warn('[luma] proxy',down?'down':'up')
  if(env.ORCA_BACKGROUND_LAUNCH==='1')return
  const {Notification}=require('electron')
  if(Notification.isSupported())new Notification(down?{title:'代理没有打开',body:'请先启动 v2rayN。在这之前 Kopu 不会联网，也不会改走直连。'}:{title:'代理已恢复',body:'Kopu 可以继续联网了。'}).show()}
 socket.once('connect',()=>settle(false));socket.once('timeout',()=>settle(true));socket.once('error',()=>settle(true))
}
if(env.ORCA_BACKGROUND_LAUNCH!=='1')void nameForWindows()
app.whenReady().then(()=>{pin(app).catch(()=>{});checkProxy();setInterval(checkProxy,15000).unref()})
Object.defineProperty(app,'isPackaged',{value:false})
app.setName('Luma')
for(const [key,dir] of Object.entries({home:'home',appData:'roaming',userData:'profile',sessionData:'profile',temp:'temp',logs:'logs',crashDumps:'crashes',documents:'work',downloads:'downloads',desktop:'desktop'})){
 const path=p.join(root,dir);fs.mkdirSync(path,{recursive:true});app.setPath(key,path)
}
app.setAppLogsPath(p.join(root,'logs'))
// Only the one Luma on this data may restore, and only before it opens anything.
if(fs.existsSync(p.join(root,'restore.json'))&&app.requestSingleInstanceLock()){
 try{const done=require('./restore.cjs').restore(root);if(done)console.warn('[luma] restored',done.id,'previous data kept in',done.aside)}
 catch(error){console.error('[luma] restore failed',error);if(env.ORCA_BACKGROUND_LAUNCH!=='1')app.whenReady().then(()=>require('electron').dialog.showErrorBox('没能恢复备份',`数据没有变。\n${error.message}`))}
}
fs.writeFileSync(p.join(root,'launch.json'),JSON.stringify({pid:process.pid,exe:process.execPath,profile:app.getPath('userData'),home:os.homedir(),path:env.PATH,keys:Object.keys(env)},null,2))
if(env.LUMA_MODE!=='user'){
 for(const method of ['warn','error']) console[method]=(...args)=>fs.appendFileSync(p.join(root,'diagnostics.txt'),require('util').format(...args)+'\n')
}
// What the owner reads on the window and the taskbar. Folders, the data and the sign-ins keep their old name.
const shown=title=>String(title).replace(/Orca|Luma(?:ko)?/g,'Kopu')
app.on('browser-window-created',(_,win)=>{
 const set=win.setTitle.bind(win);win.setTitle=title=>set(shown(title));set(shown(win.getTitle()))
 win.on('page-title-updated',(event,title)=>{if(shown(title)!==title){event.preventDefault();win.setTitle(title)}})
})
require('./out/main/index.js')
