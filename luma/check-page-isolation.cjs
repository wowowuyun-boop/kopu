'use strict'
// Explicit local browser test: no other model, network service or profile.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { once } = require('node:events')
const { buildSync } = require('esbuild')
const { chromium } = require('playwright')
const root = path.resolve(__dirname, '..')
const listen = async (server) => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
async function main() {
  let networkHits = 0, dialogs = 0, browser, app, target
  try {
    target = http.createServer((_req,res) => {
      networkHits++
      res.end('fixture')
    })
    const endpoint = await listen(target)
    const script = buildSync({
      stdin: { resolveDir: root, loader: 'tsx', contents: `
        import React,{useState} from 'react'
        import {createRoot} from 'react-dom/client'
        import {PageFrame} from './src/renderer/src/luma/boards/PageFrame'
        const row = {id:'a', text:'<img src=x onerror=alert(1)>', n:82}
        const url = ${JSON.stringify(endpoint)}
        const hostile = '<p>literal {{a.text}}</p>'
          + '<script>parent.document.title="bad";alert(1)</script>'
          + '<img src="'+url+'/img"><iframe src="'+url+'/frame"></iframe>'
          + '<a href="'+url+'/a">link</a><form action="'+url+'/f"><button>submit</button></form>'
          + '<svg onload="alert(1)"><rect width="{{a.n}}" height="10" fill="url('+url+'/svg)"/></svg>'
          + '<style>@import "'+url+'/css";p{background-image:url('+url+'/bg)}'
          + '@font-face{font-family:x;src:url('+url+'/font)}p{font-family:x}</style>'
        function App(){
          const [html,setHtml] = useState('<p>ready {{a.n}}</p>')
          window.changePage=()=>setHtml(hostile)
          return <PageFrame html={html} rows={[row]} />
        }
        createRoot(document.getElementById('root')).render(<App/>)
      ` },
      bundle: true, platform: 'browser', jsx: 'automatic', write: false
    }).outputFiles[0].contents
    app = http.createServer((req,res) => {
      if (req.url === '/app.js') {
        res.setHeader('Content-Type','text/javascript')
        res.end(script)
      } else {
        res.setHeader('Content-Type','text/html; charset=utf-8')
        res.end('<!doctype html><title>safe parent</title><style>iframe{width:500px;height:340px}</style><div id="root"></div><script src="/app.js"></script>')
      }
    })
    const appUrl=await listen(app)
    // Playwright Chromium if installed, or the installed Chrome on a developer machine.
    browser = await chromium.launch({headless:true}).catch(()=>chromium.launch({channel:'chrome',headless:true}))
    const page = await browser.newPage()
    page.on('dialog',async dialog=>{dialogs++;await dialog.dismiss()})
    await page.goto(appUrl)
    const frame = page.frameLocator('iframe')
    await frame.getByText('ready 82').waitFor()
    await page.evaluate(()=>window.changePage())
    await frame.getByText('literal <img src=x onerror=alert(1)>').waitFor()
    assert.equal(await page.locator('iframe').getAttribute('sandbox'),'')
    assert.equal(await frame.locator('script,img,iframe,a,form,button,[onload]').count(),0)
    assert.equal(await frame.locator('rect').getAttribute('width'),'82')
    const policy=await frame.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content')
    assert.match(policy,/default-src 'none'/)
    assert.match(policy,/script-src 'none'/)
    assert.match(policy,/connect-src 'none'/)
    await page.waitForTimeout(1500)
    assert.equal(networkHits,0)
    assert.equal(dialogs,0)
    assert.equal(await page.title(),'safe parent')
    console.log('PASS: production PageFrame initial/update visible; script and network disabled; 0 requests')
  } finally {
    if(browser)await browser.close()
    if(app)app.close()
    if(target)target.close()
  }
}
main().catch(error=>{ console.error(error); process.exitCode=1 })
