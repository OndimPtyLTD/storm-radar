// Run from repository root with playwright-core, pngjs and Chrome installed.
const {PNG}=require('pngjs');
const assert=require('node:assert/strict');
const {chromium}=require("playwright-core"),http=require("http"),fs=require("fs");
const server=http.createServer((req,res)=>{
 const name=req.url.split('?')[0].slice(1)||'index.html';
 if(!['index.html','hybrid.js','sat-motion.js','storm.js','towns.json','alerts/active.json'].includes(name))return res.writeHead(404).end();
 res.setHeader('Content-Type',name.endsWith('js')?'application/javascript':name.endsWith('html')?'text/html':'application/json');
 res.end(fs.readFileSync(name));
});
server.listen(0,'127.0.0.1',async()=>{
 let browser;
 try{
 browser=await chromium.launch({channel:'chrome'});
 const p=await browser.newPage();
 p.on('requestfailed',r=>{if(r.url().includes('eumetsat')) console.log(r.failure())});
 await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
   const el=document.querySelector('#feed');
   new MutationObserver(()=>console.log('Source',el.dataset.source,document.querySelector('#radarNote').innerText)).observe(el,{attributes:true});
 }));
 p.on('console',m=>{if(m.text().startsWith('Source')) console.log(m.text())});
 p.on('pageerror',e=>{console.error(e.message);process.exitCode=1});
 p.on('response',r=>{if(/forecast|eumetsat|weather-maps|0_0.png/.test(r.url()))console.log(new URL(r.url()).host,r.status())});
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
 const waitFeed=async mode=>{console.log('Check',mode);await p.waitForFunction(m=>document.querySelector('#feed').dataset.source===m,mode,{timeout:40000})};
 await p.waitForFunction(()=>['satellite','cloud','radar','forecast'].includes(document.querySelector('#feed').dataset.source),null,{timeout:60000});
 console.log('Auto',await p.locator('#feed').innerText(),await p.locator('#radarNote').innerText());
 assert.ok(await p.evaluate(()=>document.body.scrollWidth<=innerWidth&&document.querySelector('.panel').scrollWidth<=document.querySelector('.panel').clientWidth));
 await p.selectOption('#feedChoice','satellite');
 await waitFeed('satellite');
 await p.waitForFunction(()=>document.querySelector('#satResult').textContent&&!document.querySelector('#satResult').textContent.includes('Comparing'),null,{timeout:30000});
 console.log('Satellite motion',await p.locator('#satResult').innerText());
 assert.ok(await p.locator('#satTrack').isChecked());
 await p.waitForFunction(()=>document.querySelector('.leaflet-image-layer')?.naturalWidth===768);
 await p.selectOption('#feedChoice','cloud');
 await waitFeed('cloud');
 assert.equal(await p.locator('#satTrack').isVisible(),false);
 await p.selectOption('#feedChoice','forecast');
 await waitFeed('forecast');
 assert.equal(await p.locator('.leaflet-image-layer').count(),0);
 await p.selectOption('#feedChoice','auto');
 await p.locator('[data-mode=forecast]:visible').first().click({timeout:5000});
 }
 // A direct approach at Queensburgh, using the same projected image grid.
 const stamp=Math.floor(Date.now()/900000)*900-900;
 const iso=new Date(stamp*1000).toISOString();
 const origin=require('../sat-motion').locate({lat:-29.87,lon:30.89});
 const satRoute='**/geoserver/wms*',maskRoute='**/coverage/**';
 await p.route(maskRoute,route=>route.abort());
 await p.route(satRoute,route=>{
   const time=new URL(route.request().url()).searchParams.get('time');
   if(!time)return route.fulfill({contentType:'application/xml',body:'<WMS><Layer><Name>msg_fes:h60b</Name><Dimension name="time" default="'+iso+'"/></Layer></WMS>'});
   const back=(stamp-Date.parse(time)/1000)/900;
   const img=new PNG({width:768,height:680});
   for(let j=-2;j<=2;j++) for(let k=-2;k<=2;k++)
     img.data.writeUInt32BE(0x2170aaff,4*((Math.round(origin.y)+j)*768+Math.round(origin.x)-21-5*back+k));
   return route.fulfill({contentType:'image/png',body:PNG.sync.write(img)});
 });
 await p.reload({waitUntil:'domcontentloaded'});
 await p.locator('[data-mode=radar]:visible').first().click();
 await p.waitForFunction(()=>document.querySelector('#satResult').textContent.includes('Possible arrival'));
 assert.ok(await p.locator('.leaflet-overlay-pane path').count()>=4);
 console.log('Synthetic satellite ETA passed',await p.locator('#satResult').textContent());
 await p.unroute(satRoute);await p.unroute(maskRoute);
 // Replace only the three analysis tiles with synthetic moving pixels.
 const mask=new PNG({width:256,height:256});
 await p.route('**/coverage/**',route=>route.fulfill({contentType:'image/png',body:PNG.sync.write(mask)}));
 await p.route('**/2/1_1.png',route=>route.fulfill({contentType:'image/png',body:PNG.sync.write(mask)}));
 let frame=0;
 await p.route('**/2/0_0.png',route=>{
   const img=new PNG({width:256,height:256});
   const x=80+10*frame++;
   for(let y=124;y<132;y++) for(let j=x;j<x+8;j++) img.data.writeUInt32BE(0xffaa00ff,4*(y*256+j));
   return route.fulfill({contentType:'image/png',body:PNG.sync.write(img)});
 });
 await p.route('**/weather-maps.json',route=>route.fulfill({json:{host:'https://tilecache.rainviewer.com',radar:{past:[2,1,0].map(k=>({time:Math.floor(Date.now()/1000)-600*k,path:'/test/'+k}))}}}));

 await p.reload({waitUntil:'domcontentloaded'});
 await p.locator('[data-mode=radar]:visible').first().click();
 if(await p.locator('#grab').getAttribute('aria-expanded')==='false')await p.locator('#grab').click();
 await p.locator('#tracking').check();
 await p.waitForFunction(()=>document.querySelector('#tracks').textContent.includes('Approaching'),null,{timeout:8000});
 assert.ok(await p.locator('.leaflet-overlay-pane path').count()>=3);
 console.log('Synthetic overlay passed');
 await p.route('**/coverage/**',route=>route.abort());
 await p.route('**/geoserver/wms*',route=>route.fulfill({contentType:'application/xml',body:'<WMS><Layer><Name>msg_fes:h60b</Name><Dimension name="time" default="2001-01-01T00:00:00Z"/></Layer></WMS>'}));
 await p.reload({waitUntil:'domcontentloaded'});
 await p.waitForSelector('#signals span',{state:'attached'});
 await p.locator('[data-mode=radar]:visible').first().click();
 await p.waitForFunction(()=>document.querySelector('#feed').dataset.source==='forecast');
 assert.equal(await p.locator('#tracking').isVisible(),false);
 console.log('Missing coverage and stale satellite fallback passed');
 await p.route('**/geoserver/wms*',route=>route.abort());
 await p.route('**/v1/forecast?*',route=>route.fulfill({status:429,body:'rate'}));
 await p.reload({waitUntil:'domcontentloaded'});
 await p.locator('[data-mode=radar]:visible').first().click();
 await p.waitForFunction(()=>document.querySelector('#feed').dataset.source==='none');
 assert.match(await p.locator('#radarNote').textContent(),/Conditions unknown/);
 assert.equal(await p.locator('.leaflet-image-layer').count(),0);
 console.log('All feeds unavailable passed');
 }catch(e){console.error(e.message);process.exitCode=1}finally{await browser?.close();server.close()}
});
