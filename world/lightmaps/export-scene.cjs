// Authoring utility. Export the exact fixed triangle geometry used by the game.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
(async () => {
  const root = path.resolve(__dirname,'../..'), output=process.argv[2];
  const load=name=>import(pathToFileURL(path.join(root,name)));
  const Three=await load('vendor/three.module.js');
  class Loader { load(url){const t=new Three.Texture();t.userData.source=url;return t;} }
  const T={...Three,TextureLoader:Loader};
  const ink=new Proxy({createLinearGradient:()=>({addColorStop(){}})}, {get:(o,k)=>o[k]||(()=>{})});
  globalThis.document={createElement:()=>({getContext:()=>ink})};
  const {createKit}=await load('world/kit.mjs');
  const {charts}=await load('world/indirect.mjs');
  const scene=new T.Scene(),ctx={THREE:T,scene,kit:createKit(T),updates:[],solid:()=>({}),action(){},simulation:{addBox:b=>b,player:{x:3,z:3}}};
  (await load('world/apartment.mjs')).buildApartment(ctx);
  (await load('world/living.mjs')).buildLiving(ctx);
  (await load('world/wetrooms.mjs')).buildWetrooms(ctx);
  scene.updateMatrixWorld(true);
  const fd=fs.openSync(path.join(output,'triangles.bin'),'w'), v=new T.Vector3();
  const sampled={
    'walnut':[.12,.058,.025], 'wardrobe':[.4,.27,.15], 'sofa-weave':[.12,.15,.19],
    'printed-cotton':[.37,.39,.28], 'pillow-linen':[.40,.37,.30], 'basket':[.25,.14,.055]
  };
  function visit(o){
    if(!o.visible || o.userData.dynamic || o.name.startsWith('Colony beyond '))return;
    if(o.isMesh && o.material && !o.material.transparent && !Array.isArray(o.material)){
      const g=o.geometry,p=g.attributes.position,index=g.index;
      const count=index?index.count:p.count, data=new Float32Array(count/3*12);
      const color=o.material.color?.toArray()||[.55,.55,.55];
      const sample=path.basename(o.material.map?.userData.source||'','.jpg');
      const tint=sampled[sample]||[1,1,1];
      for(let j=0,k=0;j<count;j+=3){
        for(let i=0;i<3;i++){
          v.fromBufferAttribute(p,index?index.getX(j+i):j+i).applyMatrix4(o.matrixWorld);
          data[k++]=v.x;data[k++]=v.y;data[k++]=v.z;
        }
        for(let i=0;i<3;i++)data[k++]=color[i]*tint[i];
      }
      fs.writeSync(fd,Buffer.from(data.buffer));
    }
    for(const ch of o.children)visit(ch);
  }
  visit(scene);fs.closeSync(fd);
  fs.writeFileSync(path.join(output,'charts.txt'),charts.map(c=>
    [c.axis,c.sign,c.plane,c.u0,c.u1,c.v0,c.v1,c.x,c.y,c.w,c.h].join(' ')).join('\n'));
})().catch(err=>{console.error(err);process.exitCode=1;});
