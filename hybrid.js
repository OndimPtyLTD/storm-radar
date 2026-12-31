// Keep radar reflectivity separate from satellite rain estimates.
const Hybrid = (() => {
  const wms='https://view.eumetsat.int/geoserver/wms?';
  const memory=new Map();
  function cached(key,ms,read){
    const prior=memory.get(key);
    if(prior && prior.until>Date.now()) return prior.promise;
    if(memory.size>=18) memory.delete(memory.keys().next().value);
    const item={until:Date.now()+ms,promise:read()};
    memory.set(key,item);
    item.promise.catch(()=>{if(memory.get(key)===item) memory.delete(key)});
    return item.promise;
  }
  async function request(url,timeout){
    const response=await fetch(url,{signal:AbortSignal.timeout(timeout)});
    if(!response.ok) throw Error('Provider unavailable');
    return response;
  }
  function image(url,ms,w,h){
    return cached(url,ms,async()=>{
      const blob=await (await request(url,w>256?22000:9000)).blob();
      if(!blob.type.startsWith('image/')) throw Error('Image unavailable');
      const bitmap=await createImageBitmap(blob);
      try{
        if(bitmap.width!==w||bitmap.height!==h) throw Error('Invalid dimensions');
        const canvas=document.createElement('canvas');
        canvas.width=w;canvas.height=h;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(bitmap,0,0);
        return {blob,pixels:ctx.getImageData(0,0,w,h).data};
      }finally{bitmap.close()}
    });
  }
  async function coverage(c){
    const url='https://tilecache.rainviewer.com/v2/coverage/0/256/7/'+c.lat.toFixed(3)+'/'+c.lon.toFixed(3)+'/0/0_0.png';
    const {pixels}=await image(url,900000,256,256);
    // Masks are transparent over coverage and black outside. Require a small neighbourhood.
    for(let y=126;y<=129;y++) for(let x=126;x<=129;x++)
      if(pixels[(y*256+x)*4+3]>0) return false;
    return true;
  }
  async function radar(c){
    if(!await coverage(c)) throw Error('No local radar coverage reported.');
    const j=await cached('radar',240000,async()=>
      (await request('https://api.rainviewer.com/public/weather-maps.json',9000)).json());
    const frames=(j.radar?.past||[]).filter(f=>Number.isFinite(f.time)&&f.path?.startsWith('/')).sort((a,b)=>a.time-b.time);
    const latest=frames.at(-1);
    if(!latest||j.host!=='https://tilecache.rainviewer.com') throw Error('Radar unavailable.');
    const age=Date.now()/1000-latest.time;
    if(age< -60||age>1200) throw Error('Radar timestamp outside the 20-minute window.');
    // A decoded transparent precipitation tile is valid inside provider-reported coverage.
    await image(j.host+latest.path+'/256/7/'+c.lat.toFixed(3)+'/'+c.lon.toFixed(3)+'/2/1_1.png',300000,256,256);
    return {frames,host:j.host};
  }
  async function catalogue(){
    return cached('wms',240000,async()=>{
      const xml=await (await request(wms+'service=WMS&request=GetCapabilities',12000)).text();
      const doc=new DOMParser().parseFromString(xml,'application/xml');
      const times={};
      for(const name of doc.querySelectorAll('Layer > Name')){
        const dim=name.parentNode.querySelector('Dimension[name="time"]');
        if(dim) times[name.textContent.trim()]=Date.parse(dim.getAttribute('default'))/1000;
      }
      return times;
    });
  }
  async function satellite(c,cloud=false,minutesBack=0,anchor){
    const bounds=L.latLngBounds([[-37,14],[-20,36]]);
    if(!bounds.contains([c.lat,c.lon])) throw Error('Outside satellite region');
    const layer=cloud?'msg_fes:ir108':'msg_fes:h60b';
    const time=(anchor??(await catalogue())[layer])-minutesBack*60, age=Date.now()/1000-time;
    if(!Number.isFinite(age)||age<0||age>4500+minutesBack*60) throw Error('No fresh satellite image');
    const project=p=>L.CRS.EPSG3857.project(p);
    const a=project(bounds.getSouthWest()),b=project(bounds.getNorthEast());
    const url=wms+new URLSearchParams({service:'WMS',version:'1.1.1',request:'GetMap',
      layers:layer,styles:'',srs:'EPSG:3857',bbox:[a.x,a.y,b.x,b.y].map(Math.round).join(','),
      width:768,height:680,format:'image/png',transparent:'true',time:new Date(time*1000).toISOString()});
    const {blob,pixels}=await image(url,900000,768,680);
    if(!pixels.some((v,i)=>i%4===3&&v>0)) throw Error('Empty satellite image');
    return {time,bounds,blob,cloud,pixels};
  }
  return {radar,satellite};
})();
