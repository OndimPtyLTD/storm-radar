const {test}=require('node:test'),assert=require('node:assert/strict');
const {locate,analyse}=require('./sat-motion');
const c={lat:-29.87,lon:30.89},geo=locate(c);
function frames(dx=5,dy=0,offset=-15,north=0){
  return [0,1,2].map(i=>{
    const pixels=new Uint8ClampedArray(768*680*4);
    const x=Math.round(geo.x)+offset+(i-2)*dx,y=Math.round(geo.y)-north-(i-2)*dy;
    for(let j=-2;j<=2;j++) for(let k=-2;k<=2;k++)
      pixels.set([33,112,170,255],4*((y+j)*768+x+k));
    pixels[i]=i;
    return {time:900*i,pixels};
  });
}
const run=(f,age=10)=>analyse(f,c,1800+age*60);
test('eastbound rain gives future window',()=>{
 const p=run(frames())[0];
 assert.equal(p.bearing,90);
 assert.ok(p.window[0]>=10&&p.window[0]<45&&p.window[1]>=45);
});
test('northbound track respects Mercator y',()=>assert.equal(run(frames(0,5,0,-17))[0].bearing,0));
test('parallel offset misses',()=>assert.equal(run(frames(5,0,-15,22))[0].window,null));
test('departing rain has no arrival',()=>assert.equal(run(frames(5,0,10))[0].window,null));
test('expired approach is never a new arrival',()=>assert.equal(run(frames(5,0,-10),55)[0].window,null));
test('nearby arrival suppressed',()=>assert.ok(run(frames(5,0,-5),15)[0].already));
test('stationary pattern',()=>assert.equal(run(frames(0))[0].status,'Little movement'));
test('stale frame rejected',()=>assert.equal(run(frames(),60),null));
test('duplicate imagery rejected',()=>{const f=frames();f[1].pixels=f[0].pixels;assert.equal(run(f),null)});
test('incorrect spacing rejected',()=>{const f=frames();f[1].time++;assert.equal(run(f),null)});
test('cloud imagery cannot produce tracks',()=>{const f=frames();f[0].cloud=true;assert.equal(run(f),null)});
test('unmatched jump rejected',()=>assert.deepEqual(run(frames(15)),[]));
test('missing preceding image',()=>assert.equal(run(frames().slice(1)),null));
test('ambiguous match suppressed',()=>{
 const f=frames(),g=frames(5,0,-15,8);
 g[1].pixels.forEach((v,i)=>{if(v) f[1].pixels[i]=v});
 assert.deepEqual(run(f),[]);
});
