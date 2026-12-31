// Run from repository root with playwright-core, pngjs and Chrome installed.
const {PNG}=require('pngjs');
const assert=require('node:assert/strict');
const {chromium}=require("playwright-core"),http=require("http"),fs=require("fs");
const server=http.createServer((req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html';
 if(!['index.html','storm.js','towns.json','alerts/active.json'].includes(name))return res.writeHead(404).end();
 res.setHeader('Content-Type',name.endsWith('js')?'application/javascript':name.endsWith('html')?'text/html':'application/json');
 res.end(fs.readFileSync(name));
});
server.listen(0,'127.0.0.1',async()=>{
 let browser;
 try{
 browser=await chromium.launch({channel:'chrome'});
 const p=await browser.newPage();
 p.on('pageerror',e=>{console.error(e.message);process.exitCode=1});
 p.on('response',r=>{if(/forecast|weather-maps|0_0.png/.test(r.url()))console.log(new URL(r.url()).host,r.status())});
 await p.route(/goatcounter|ntfy.sh/,r=>r.abort());
 await p.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'domcontentloaded'});
 await p.waitForFunction(()=>document.querySelectorAll('#cmpBody tr').length===6&&!document.querySelector('#cmpBody').innerText.includes('Loading'),null,{timeout:45000});
 console.log(await p.locator('#cmpBody').innerText());
 for(const [width,height] of [[1366,820],[390,844]]){
 await p.setViewportSize({width,height});
 await p.waitForTimeout(700);
 assert.equal(await p.locator('#signals span').count(),7);
 assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth));
 console.log(width,await p.evaluate(()=>[document.body.scrollWidth,document.querySelector('#signals').children.length,document.querySelector('.panel').scrollWidth,document.querySelector('.panel').clientWidth]));
 await p.locator('[data-mode=radar]:visible').first().click({timeout:5000});
 await p.waitForTimeout(1800);
 if(width<500&&await p.locator('#grab').getAttribute('aria-expanded')==='false')await p.locator('#grab').click();
 await p.locator('#tracking').check({timeout:5000});
 await p.waitForTimeout(4000);
 console.log(await p.locator('#tracks').textContent());
 await p.locator('#tracking').evaluate(el=>{if(el.checked)el.click()});
 await p.locator('[data-mode=forecast]:visible').first().click({timeout:5000});
 }
 // Replace only the three analysis tiles with synthetic moving pixels.
 let frame=0;
 await p.route('**/2/0_0.png',route=>{
   const img=new PNG({width:256,height:256});
   const x=80+10*frame++;
   for(let y=124;y<132;y++) for(let j=x;j<x+8;j++) img.data.writeUInt32BE(0xffaa00ff,4*(y*256+j));
   return route.fulfill({contentType:'image/png',body:PNG.sync.write(img)});
 });
 await p.route('**/weather-maps.json',route=>route.fulfill({json:{host:'https://tilecache.rainviewer.com',radar:{past:[2,1,0].map(k=>({time:Math.floor(Date.now()/1000)-600*k,path:'/test/'+k}))}}}));
 await p.route('**/test/**/1_1.png',route=>route.abort());
 await p.reload({waitUntil:'domcontentloaded'});
 await p.locator('[data-mode=radar]:visible').first().click();
 if(await p.locator('#grab').getAttribute('aria-expanded')==='false')await p.locator('#grab').click();
 await p.locator('#tracking').check();
 await p.waitForFunction(()=>document.querySelector('#tracks').textContent.includes('Approaching'),null,{timeout:8000});
 assert.ok(await p.locator('.leaflet-overlay-pane path').count()>=3);
 console.log('Synthetic overlay passed');
 }catch(e){console.error(e.message);process.exitCode=1}finally{await browser?.close();server.close()}
});
