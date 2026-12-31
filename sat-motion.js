// H SAF H60B rendered rain patterns. No conversion to dBZ or strike probability.
const SatMotion=(()=>{
  const W=768,H=680, D=Math.PI/180;
  const merc=lat=>Math.asinh(Math.tan(lat*D));
  const top=merc(-20), span=top-merc(-37);
  function locate(c){
    const scale=6371*Math.cos(c.lat*D);
    return {x:(c.lon-14)*W/22-.5,y:(top-merc(c.lat))*H/span-.5,
      kx:scale*22*D/W,ky:scale*span/H};
  }
  function detect(pixels,c){
    const {x,y,kx,ky}=locate(c);
    const mask=new Uint8Array(W*H),cells=[];
    for(let i=0;i<mask.length;i++){
      const j=i*4,r=pixels[j],g=pixels[j+1],b=pixels[j+2];
      if(pixels[j+3]>=220&&b-r>108&&b>115&&g<130&&g>=35) mask[i]=1;
    }
    for(let i=0;i<mask.length;i++){
      if(!mask[i]) continue;
      const q=[i];mask[i]=0;
      let sx=0,sy=0,edge=false;
      for(const p of q){
        const col=p%W,row=Math.floor(p/W);
        sx+=col;sy+=row;
        if(!col||!row||col===W-1||row===H-1){edge=true;continue}
        for(const n of [p-1,p+1,p-W,p+W,p-W-1,p-W+1,p+W-1,p+W+1]){
          if(mask[n]){mask[n]=0;q.push(n)}
        }
      }
      if(edge||q.length<6) continue;
      const east=(sx/q.length-x)*kx,north=(y-sy/q.length)*ky;
      const d=Math.hypot(east,north);
      if(d>235) continue;
      const r=Math.sqrt(q.length*kx*ky/Math.PI);
      const shape=q.map(p=>[(p%W-x)*kx-east,(y-Math.floor(p/W))*ky-north]);
      const extent=shape.reduce((m,[a,b])=>Math.max(m,Math.hypot(a,b)),0);
      cells.push({x:east,y:north,d,r,shape,extent});
    }
    return cells;
  }
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  function match(p,older,newer){
    const near=(a,list)=>list.filter(b=>dist(a,b)<=31&&Math.max(a.r,b.r)<=1.6*Math.min(a.r,b.r));
    const candidates=near(p,older);
    if(candidates.length!==1||near(candidates[0],newer).length!==1) return null;
    const q=candidates[0];
    if(q.extent>2.4*q.r||q.r>60) return null;
    return q;
  }
  function project(p,q,a,age){
    const u=2*(p.x-a.x),v=2*(p.y-a.y),speed=Math.hypot(u,v);
    const change=4*Math.hypot(p.x-2*q.x+a.x,p.y-2*q.y+a.y);
    if(change>32||speed>120||change>Math.max(18,speed)) return null;
    const bearing=(Math.atan2(u,v)/D+360)%360;
    const position=h=>[p.x+h*u,p.y+h*v];
    const now=age/60, end=1.5;
    const distance=h=>Math.hypot(...position(h));
    const margin=h=>4+h*Math.max(12,change/2);
    const width=h=>p.extent+margin(h);
    function edge(h){
      const [x,y]=position(h);
      let min=Infinity;
      for(const [i,j] of p.shape) min=Math.min(min,(x+i)**2+(y+j)**2);
      return Math.sqrt(min);
    }
    const common={...p,u,v,speed,bearing,now,end,width,position,current:distance(now)};
    if(speed<10) return {...common,status:'Little movement'};
    const closest=Math.max(now,Math.min(end,-(p.x*u+p.y*v)/speed**2));
    const miss=distance(closest);
    const minutes=[];
    for(let m=Math.ceil(age);m<=90;m++) if(edge(m/60)<=margin(m/60)) minutes.push(m);
    const already=edge(now)<=margin(now);
    const closing=closest>now;
    const status=already?'May already be nearby':!closing?'Moving away':
      minutes.length?'Heading your way · possible pass':'Closing, may miss';
    const window=!already&&closing&&minutes.length?[minutes[0],minutes.at(-1)]:null;
    return {...common,status,miss,closest,window,already};
  }
  function analyse(frames,c,now){
    if(frames.length!==3||frames.some((f,i)=>f.cloud||f.pixels?.length!==4*W*H||
      !Number.isFinite(f.time)||(i&&f.time-frames[i-1].time!==900))) return null;
    const age=(now-frames[2].time)/60;
    if(age<0||age>=60) return null;
    for(let i=1;i<3;i++) if(frames[i].pixels.every((v,j)=>v===frames[i-1].pixels[j])) return null;
    const [a,b,d]=frames.map(f=>detect(f.pixels,c));
    const tracks=[];
    for(const p of d){
      if(p.d>180||p.extent>2.4*p.r||p.r>60) continue;
      const q=match(p,b,d),old=q&&match(q,a,b);
      const track=old&&project(p,q,old,age);
      if(track) tracks.push(track);
    }
    const priority=t=>t.already?0:t.window?1:2;
    return tracks.sort((x,y)=>priority(x)-priority(y)||x.current-y.current).slice(0,4);
  }
  return {analyse,locate,detect};
})();
if(typeof module!=='undefined') module.exports=SatMotion;
