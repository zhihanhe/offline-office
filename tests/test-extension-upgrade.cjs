/* Launch two releases against one temporary extension directory and profile. */
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
(async () => {
  const dir = fs.mkdtempSync(path.join(__dirname,'.run-upgrade-'));
  const ext = path.join(dir,'unpacked'), profile=path.join(dir,'profile');
  const testPage = 'https://example.test/#d=d-guide';
  let original;
  try {
    const previous = process.env.UPGRADE_FROM || '1.2.1';
    const downloads = path.join(__dirname, '../downloads');
    const current = process.env.ZIP_DIR || downloads;
    const latest = fs.readdirSync(current).filter(n => /^xiaomuxiang-chromium-[\d.]+\.zip$/.test(n))
      .sort((a,b) => a.localeCompare(b, 'en', { numeric:true })).at(-1).slice('xiaomuxiang-chromium-'.length,-4);
    assert.notEqual(latest, previous);
    for(const version of [previous, latest]) {
      const zip = path.join(version === previous ? downloads : current, 'xiaomuxiang-chromium-'+version+'.zip');
      execFileSync('unzip',['-qo',zip,'-d',ext]);
      const ctx=await chromium.launchPersistentContext(profile,{
        executablePath:process.env.EXT_BROWSER||chromium.executablePath(),headless:true,
        ignoreDefaultArgs:['--disable-extensions'],
        args:['--enable-unsafe-extension-debugging','--disable-extensions-except='+ext,'--load-extension='+ext],
      });
      try {
        ctx.setDefaultTimeout(12000);
        ctx.on('page',p=>p.on('pageerror',e=>console.log('browser error',e.message)));
        await ctx.route('**/*',r=>!/^https?:/.test(r.request().url())?r.continue():r.request().url().startsWith('https://example.test/') && r.request().isNavigationRequest()
          ? r.fulfill({path:process.env.SITE_HTML||path.join(__dirname,'../offline-office.html'),contentType:'text/html; charset=utf-8'}):r.abort());
        const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
        const id=new URL(worker.url()).hostname;
        assert.equal(await worker.evaluate(()=>chrome.runtime.getManifest().version),version);
        if (version===previous) {
          original=id;
          const library=await ctx.newPage();
          await library.goto('chrome-extension://'+id+'/library.html');
          await library.locator('.library-nav').waitFor();
          await library.evaluate(async()=>{
            await enqueue({provider:'youdao',title:'原有笔记',notebook:'归档',url:'https://note.youdao.com/web/',html:'<p>升级前的资料</p>',tags:['以前'],missing:0,selection:false});
          });
          await library.reload();
          await library.waitForFunction(()=>window.Zen?.state.ws?.docs[0]?.name==='原有笔记'&&!Zen.state.dirty);
        } else {
          assert.equal(id,original);
          assert.ok(await worker.evaluate(() => typeof contactBox === 'function'));
          const tab=await ctx.newPage();await tab.goto(testPage);await tab.locator('.library-nav').waitFor();
          const cdp=await ctx.browser().newBrowserCDPSession();
          const {targetInfos}=await cdp.send('Target.getTargets',{filter:[{type:'tab'}]});
          const targetId=targetInfos.find(t=>t.url===testPage).targetId;
          const promise=ctx.waitForEvent('page');
          await cdp.send('Extensions.triggerAction',{id,targetId});
          const inbox=await promise;
          await inbox.getByRole('button',{name:'导入收件箱已有笔记'}).click();
          await inbox.locator('.delivery-status').filter({hasText:'目标页新增 1 篇'}).waitFor();
          await tab.reload();
          await tab.locator('.library-nav').waitFor();
          assert.equal(await tab.evaluate(()=>Zen.state.ws.docs[0].name),'原有笔记');
          assert.equal(tab.url(),testPage);
          console.log('PASS '+previous+' -> '+latest+' same-directory profile upgrade, extension ID unchanged, existing inbox to #d=d-guide, page reload');
        }
      }finally{await ctx.close();}
    }
  }finally{fs.rmSync(dir,{force:true,recursive:true});}
})().catch(e=>{console.error(e);process.exitCode=1});
