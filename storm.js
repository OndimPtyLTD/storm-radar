const Storm = (() => {
  // Universal Blue, rain only. White saturates at 65 dBZ.
  const colors = new Map('005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff ff9fff ff95ff ff8bff ff81ff ff77ff ff6cff ff62ff ff58ff ff4eff ffffff'.split(' ').map((hex,i)=>[parseInt(hex,16),30+i]));
  function detect(data,k) {
    const z=new Uint8Array(256*256), cells=[];
    for(let i=0;i<z.length;i++){
      const j=i*4;
      if(data[j+3]===255) z[i]=colors.get(data[j]*65536+data[j+1]*256+data[j+2])||0;
    }
    for(let i=0;i<z.length;i++){
      if(!z[i]) continue;
      let x=0,y=0,peak=z[i],edge=false;
      const q=[i]; z[i]=0;
      for(const p of q){
        const a=p%256,b=p>>8;
        x+=a; y+=b;
        if(!a||!b||a===255||b===255){edge=true;continue}
        for(const d of [-257,-256,-255,-1,1,255,256,257]){
          if(z[p+d]){peak=Math.max(peak,z[p+d]);q.push(p+d);z[p+d]=0}
        }
      }
      if(q.length>=6&&!edge) cells.push({x:(x/q.length-127.5)*k,y:(127.5-y/q.length)*k,r:k*Math.sqrt(q.length/Math.PI),peak});
    }
    return cells;
  }

  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  function track(frames){
    if(frames.length!==3) return null;
    const [a,b,c]=frames;
    const dt=(c.time-b.time)/3600,prev=(b.time-a.time)/3600;
    if(![dt,prev].every(h=>h>=1/12&&h<=.34)) return null;
    const near=(p,list,h)=>list.filter(q=>dist(p,q)<=120*h+2);
    const lost=b.cells.filter(p=>!near(p,c.cells,dt).length).length;
    const tracks=c.cells.map(p=>{
      const candidates=near(p,b.cells,dt);
      const base={...p,d:Math.hypot(p.x,p.y)};
      if(!candidates.length) return {...base,status:'New or unmatched'};
      if(candidates.length>1) return {...base,status:'Possible merge or ambiguous match'};
      const q=candidates[0];
      if(near(q,c.cells,dt).length>1) return {...base,status:'Possible split or ambiguous match'};
      const old=near(q,a.cells,prev);
      if(old.length!==1||near(old[0],b.cells,prev).length!==1)
        return {...base,status:'Uncertain track'};
      const u=(p.x-q.x)/dt,v=(p.y-q.y)/dt,speed=Math.hypot(u,v);
      const error=Math.hypot(u-(q.x-old[0].x)/prev,v-(q.y-old[0].y)/prev);
      if(error>35||speed>120) return {...base,status:'Inconsistent motion'};
      const trend=p.peak-q.peak>=5?'strengthening':q.peak-p.peak>=5?'weakening':'little change';
      if(speed<8) return {...base,status:'Nearly stationary',trend,speed};
      const bearing=(Math.atan2(u,v)*180/Math.PI+360)%360;
      const t=-(p.x*u+p.y*v)/speed**2;
      const closest=Math.min(1,Math.max(0,t));
      const miss=Math.hypot(p.x+u*closest,p.y+v*closest);
      const width=p.r+3+Math.max(10,error);
      // Intersect path with an illustrative envelope widening over one hour.
      const minutes=[];
      for(let m=0;m<=60;m++){
        const h=m/60;
        if(Math.hypot(p.x+u*h,p.y+v*h)<=p.r+3+h*(width-p.r-3)) minutes.push(m);
      }
      const window=t>0&&minutes.length?[minutes[0],minutes.at(-1)]:null;
      return {...base,u,v,speed,trend,bearing,closest,miss,width,window,
        status:t<=0?'Departing':window?'Approaching · could pass nearby':'Closing · may miss within 1 h'};
    });
    return {lost,tracks:tracks.sort((p,q)=>Number(!!q.window)-Number(!!p.window)||p.d-q.d)};
  }

  const cache=new Map();
  async function read(host,f,c){
    const lat=c.lat.toFixed(3),lon=c.lon.toFixed(3);
    const url=host+f.path+'/256/7/'+lat+'/'+lon+'/2/0_0.png';
    if(cache.has(url)) return cache.get(url);
    const r=await fetch(url,{signal:AbortSignal.timeout(12000)});
    if(!r.ok) throw Error('tile');
    const img=await createImageBitmap(await r.blob());
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,0); img.close();
    const cells=detect(ctx.getImageData(0,0,256,256).data,40075*Math.cos(c.lat*Math.PI/180)/32768);
    if(cache.size>=12) cache.delete(cache.keys().next().value);
    cache.set(url,cells);
    return cells;
  }

  function hazards(H,i,rain,gust){
    const get=k=>H[k]?.[i]??null;
    const cape=get('cape'),cin=get('convective_inhibition'),li=get('lifted_index'),dew=get('dew_point_2m');
    const a=get('wind_speed_10m'),b=get('wind_speed_500hPa'),d=get('wind_direction_10m'),e=get('wind_direction_500hPa');
    const shear=[a,b,d,e].every(Number.isFinite)?Math.sqrt(Math.max(0,a*a+b*b-2*a*b*Math.cos((d-e)*Math.PI/180))):null;
    const unstable=cape>=1000&&li!=null&&li<0;
    const code=get('weather_code'),storm=[95,96,99].includes(code);
    const flag=(yes,known)=>yes?'flagged':known?'below screen':'unknown';
    const organised=unstable&&shear>=55;
    const summary=[
      'Initiation '+(Math.abs(cin)>=100?'inhibited':flag(unstable&&dew>=15&&cin!==null,[cape,li,dew,cin].every(Number.isFinite))),
      'Lightning potential '+flag(storm||unstable,code!==null&&cape!==null&&li!==null),
      'Hail '+([96,99].includes(code)?'model signal':'unknown'),
      'Damaging gusts '+flag(gust>=90,gust!==null),
      'Heavy rain '+flag(rain>=10,rain!==null),
      'Flash flood '+(rain>=25?'rainfall trigger only':'unknown'),
      'Severe storms '+flag(organised||[96,99].includes(code)||storm&&gust>=90,[cape,li,shear,code,gust].every(Number.isFinite))
    ];
    const details=[['CAPE',cape,'J/kg'],['CIN',cin,'J/kg'],['LI',li,'°C'],['Dew point',dew,'°C'],['10 m–500 hPa shear',shear,'km/h'],['Freezing level',get('freezing_level_height'),'m MSL']];
    return {summary,details:details.map(([k,v,u])=>k+' '+(v==null?'—':Math.round(v)+' '+u)).join(' · ')};
  }
  return {track,detect,read,hazards};
})();
if(typeof module!=='undefined') module.exports=Storm;
