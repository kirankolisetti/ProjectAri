import * as T from 'three';

const {smoothstep, lerp} = T.MathUtils;
const headParts = new Set(['AriHead','AriFeatures','AriHair','AriStrands']);

// All views use the original skinned mesh's bind coordinates, in metres.
// A shared projection keeps the lid, iris, lips and face aligned during morphs.
const referenceShader = `
uniform sampler2D ariAtlas;
uniform float ariBlink;
uniform vec2 ariGaze;
varying vec3 ariBind;
vec3 chart(float side, float q, float height, float hair) {
  vec2 uv = clamp(vec2(.5+q/.28, (1.92-height)/.42), vec2(.0015), vec2(.9985));
  return texture2D(ariAtlas, (uv+vec2(side,hair))/vec2(5.,2.)).rgb;
}
vec3 referenceAt(float side, vec3 p, float hair) {
  if (side < .5) {
    vec2 d = vec2(min(abs(p.x+.0337),abs(p.x-.0402)),p.y-1.760);
    float aperture = 1.-smoothstep(.45,1.,length(d/vec2(.021,.0075)));
    vec2 look = ariGaze * aperture * (1.-ariBlink) * vec2(.0025,.0016);
    vec3 open = chart(0.,p.x-look.x,p.y-look.y,hair);
    if (hair>.5 || d.x>.037 || abs(d.y)>.021) return open;
    return mix(open,chart(4.,p.x,p.y,0.),ariBlink);
  }
  if (side < 1.5) return chart(1.,-p.z,p.y,hair);
  if (side < 2.5) return chart(2.,-p.x,p.y,hair);
  return chart(3.,p.z,p.y,hair);
}
vec3 turnColour(vec3 p, float hair) {
  float sector = mod(atan(p.x,p.z-.002)/1.5707963268 + 4.,4.);
  float a=floor(sector);
  vec3 colour=mix(referenceAt(a,p,hair),referenceAt(mod(a+1.,4.),p,hair),
                  smoothstep(.22,.82,fract(sector)));
  if(hair<.5 && p.y<1.662)
    colour=mix(chart(0.,p.x*.35,p.y,0.),colour,smoothstep(1.632,1.662,p.y));
  // The colour captures include room illumination. Lift the baked midtones
  // before applying the apartment lights to avoid doubling the eye shadows.
  return pow(colour,vec3(mix(.89,.96,hair)));
}
float collarY(vec3 p) {
  float forward=(p.z-.006)/max(.001,length(vec2(p.x,p.z-.006)));
  return 1.586-.025*forward+(.024+.010*max(-forward,0.))*(1.-forward*forward);
}
float bridgeTop(vec3 p) {
  float forward=(p.z-.006)/max(.001,length(vec2(p.x,p.z-.006)));
  return 1.650+.0015*(1.-forward);
}
uniform sampler2D ariGarment;
uniform vec3 ariCotton;
vec3 collarCotton(vec3 p) {
  vec2 coord=vec2(1500.+clamp(p.x/.27,-1.,1.)*75.,184.+clamp((1.55-p.y)/.58,0.,1.)*231.);
  float luma=dot(texture2D(ariGarment,coord/vec2(1774.,887.)).rgb,vec3(.21,.72,.07));
  float fold=mix(1.,clamp(luma/.072,.49,1.62),.81);
  float edge=p.y-collarY(p);
  return ariCotton*fold*.94*mix(1.,.78,smoothstep(-.012,-.009,edge));
}
`;

function captureBind(shader) {
  shader.vertexShader = 'attribute vec3 ariReference; varying vec3 ariBind;\n' + shader.vertexShader;
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>',
    '#include <begin_vertex>\nariBind=ariReference;');
}

function shape(mesh) {
  const geo=mesh.geometry, pos=geo.attributes.position;
  const reference=pos.clone();
  geo.setAttribute('ariReference',reference);
  const head=headParts.has(mesh.name);
  const tee=mesh.name==='Cotton_Tee'||mesh.name==='Sleeve_and_Hem';
  const trousers=mesh.name==='Cotton_Trousers'||mesh.name==='Trouser_Cuff';
  for(let i=0;i<pos.count;i++) {
    let x=pos.getX(i), y=pos.getY(i), z=pos.getZ(i);
    if(head || y>1.53) {
      // Taper the neck into the mandible and soften the flared ear silhouette.
      // Fade out at both ends so the original shoulder and garment seams meet.
      const neck=smoothstep(y,1.55,1.595)*(1-smoothstep(y,1.635,1.685))*
        (1-smoothstep(Math.abs(x),.090,.15));
      x*=1-.075*neck;
      z=.006+(z-.006)*(1-.045*neck);
      const outer=smoothstep(Math.abs(x),.053,.107)*smoothstep(y,1.63,1.70);
      x*=1-.039*outer;
    }
    if(head){
      const skull=smoothstep(y,1.642,1.686);
      x*=1+.064*skull;
      z=.006+(z-.006)*(1+.022*skull);
      y+=.056*Math.max(0,y-1.642);
    }
    const shoulder=smoothstep(Math.abs(x),.13,.20)*(1-smoothstep(Math.abs(x),.26,.34))
      *smoothstep(y,1.36,1.44)*(1-smoothstep(y,1.56,1.63));
    x*=1-.020*shoulder;
    if(tee) {
      const waist=(1-smoothstep(y,.99,1.19))*(1-smoothstep(Math.abs(x),.21,.27));
      y-=.029*waist;
      x*=1-.030*waist;
    }
    if(trousers) {
      // Draw the turned cuffs around each lower leg, preserving the bare ankle.
      const lower=1-smoothstep(y,.15,.44);
      const leg=Math.sign(x)*(.185-.065*y);
      x=leg+(x-leg)*(1-.15*lower);
      z=.010+(z-.010)*(1-.12*lower);
    }
    pos.setXYZ(i,x,y,z);
  }
  pos.needsUpdate=true;
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

// Bridge the two independently bound meshes between the shirt and jaw. The
// overlap at either end follows the original surface and its skin weights.
function addNeckline(root,skin,uniforms) {
  const triangles=[], point=new T.Vector3();
  for(const name of ['Skin','Cotton_Tee','Crew_Neck','AriHead']){
    const g=root.getObjectByName(name).geometry, pos=g.attributes.position;
    const idx=g.index;
    for(let i=0;i<idx.count;i+=3){
      const ids=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)];
      const ys=ids.map(id=>pos.getY(id));
      if(Math.min(...ys)>1.669 || Math.max(...ys)<1.526)continue;
      triangles.push({ids,g,pts:ids.map(id=>new T.Vector3().fromBufferAttribute(pos,id))});
    }
  }
  const slices=80, positions=[], weights=[], joints=[], indices=[], rows=[];
  const ray=new T.Ray(), bary=new T.Vector3();
  for(let i=0;i<slices;i++){
    const angle=2*Math.PI*i/slices,dx=Math.sin(angle),dz=Math.cos(angle);
    const collar=1.586-.025*dz+(.024+.010*Math.max(-dz,0))*(1-dz*dz);
    const top=1.650+.0015*(1-dz);
    const heights=[-.033,-.024,-.017,-.012,-.009,-.006,-.003,0,.003].map(offset=>collar+offset);
    for(const fraction of [.2,.4,.6,.8,1])heights.push(lerp(collar+.003,top,fraction));
    heights.push(top+.007);
    const row=[];
    for(const y of heights){
      ray.origin.set(0,y,.006);ray.direction.set(dx,0,dz);
      let radius=0, best;
      for(const tri of triangles){
        if(!ray.intersectTriangle(...tri.pts,false,point))continue;
        const hit=point.distanceTo(ray.origin);
        if(hit>.238 || hit<=radius)continue;
        radius=hit;best=tri;
      }
      const influence=new Map(), normal=new T.Vector3(dx,0,dz);
      if(best){
        ray.at(radius,point);T.Triangle.getBarycoord(point,...best.pts,bary);
        const {skinWeight,skinIndex}=best.g.attributes;
        normal.set(0,0,0);
        for(let k=0;k<3;k++){
          const id=best.ids[k];
          normal.addScaledVector(point.fromBufferAttribute(best.g.attributes.normal,id),bary.getComponent(k));
          for(let n=0;n<4;n++){
            const joint=skinIndex.getComponent(id,n);
            const w=skinWeight.getComponent(id,n)*bary.getComponent(k);
            influence.set(joint,(influence.get(joint)||0)+Math.max(0,w));
          }
        }
      }else{
        radius=.064+Math.max(0,collar-y)*.9;
        influence.set(skin.skeleton.bones.findIndex(b=>b.name.endsWith('Neck')),1);
      }
      row.push({y,radius,dx,dz,normal:normal.normalize()});
      const sorted=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const sum=sorted.reduce((s,x)=>s+x[1],0);
      for(let n=0;n<4;n++){joints.push(sorted[n]?.[0]||0);weights.push((sorted[n]?.[1]||0)/sum);}
    }
    rows.push(row);
  }
  const bands=rows[0].length;
  for(let i=0;i<slices;i++)for(let j=0;j<bands;j++){
    const {y,radius,dx,dz}=rows[i][j];
    const fit=rows[(i+1)%slices][j].radius+rows[(i+slices-1)%slices][j].radius;
    const middle=j>1 && j<bands-2;
    let r=middle?.62*radius+.19*fit:radius;
    if(middle){
      const lo=rows[i][j-1],hi=rows[i][j+1];
      r=lerp(r,lerp(lo.radius,hi.radius,(y-lo.y)/(hi.y-lo.y)),.48);
    }
    const rib=j>=4 && j<=6?.0017:0;
    const overlap=j===0 || j===bands-1?-.0025:.0008;
    positions.push(dx*(r+rib+overlap),y,.006+dz*(r+rib+overlap));
    if(j){
      const a=i*bands+j-1,b=((i+1)%slices)*bands+j-1;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setAttribute('ariReference',g.attributes.position);
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  g.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  g.setIndex(indices);g.computeVertexNormals();
  const normals=g.attributes.normal, blended=new T.Vector3();
  for(let i=0;i<slices;i++)for(let j=0;j<bands;j++){
    const index=i*bands+j, rim=Math.min(j,bands-1-j);
    blended.fromBufferAttribute(normals,index).lerp(rows[i][j].normal,1-smoothstep(rim,0,4)).normalize();
    normals.setXYZ(index,blended.x,blended.y,blended.z);
  }
  const material=new T.MeshStandardMaterial({color:0xffffff,roughness:.83,side:T.DoubleSide});
  material.onBeforeCompile=shader=>{
    captureBind(shader);Object.assign(shader.uniforms,uniforms);
    shader.fragmentShader=referenceShader+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float edge=ariBind.y-collarY(ariBind);
      diffuseColor.rgb=mix(collarCotton(ariBind),turnColour(ariBind,0.),smoothstep(-.0006,.0006,edge));`);
  };
  material.customProgramCacheKey=()=>'ari-neckline-1';
  const band=new T.SkinnedMesh(g,material);
  band.name='Ari neck and collar';band.bind(skin.skeleton,skin.bindMatrix);
  band.frustumCulled=false;band.castShadow=band.receiveShadow=true;skin.parent.add(band);
}

export function fitAppearance(root, atlas) {
  atlas.flipY=false;atlas.colorSpace=T.SRGBColorSpace;
  atlas.anisotropy=4;
  const blink={value:0},gaze={value:new T.Vector2()};
  const tee=root.getObjectByName('Cotton_Tee').material;
  const uniforms={ariAtlas:{value:atlas},ariBlink:blink,ariGaze:gaze,
    ariGarment:{value:tee.map},ariCotton:{value:tee.color}};
  root.traverse(mesh=>{
    if(!mesh.isSkinnedMesh)return;
    shape(mesh);
    const name=mesh.name, head=headParts.has(name),skin=name==='Skin';
    if(!head && !skin && !['Cotton_Tee','Crew_Neck'].includes(name))return;
    const hair=name==='AriHair'||name==='AriStrands',mat=mesh.material;
    const oldCompile=mat.onBeforeCompile.bind(mat), oldKey=mat.customProgramCacheKey();
    if(head) {
      mat.map=null;mat.vertexColors=false;mat.color.set(0xffffff);
      mat.roughness=hair?.71:.78;mat.metalness=0;
    }
    mat.onBeforeCompile=shader=>{
      if(!head)oldCompile(shader);
      captureBind(shader);
      Object.assign(shader.uniforms,uniforms);
      shader.fragmentShader=referenceShader+shader.fragmentShader;
      let coat;
      if(head){
        coat='diffuseColor.rgb=turnColour(ariBind,'+(hair?'1.':'0.')+');';
        if(name==='AriHead')coat+='float yarn=1.-smoothstep(-.001,.001,ariBind.y-collarY(ariBind)); diffuseColor.rgb=mix(diffuseColor.rgb,collarCotton(ariBind),yarn);';
      }else if(skin){
        coat='if(ariBind.y>1.53 && length(ariBind.xz-vec2(0.,.006))<.22){float skinEdge=smoothstep(-.001,.001,ariBind.y-collarY(ariBind)); diffuseColor.rgb=mix(collarCotton(ariBind),turnColour(ariBind,0.),skinEdge);}';
      }else{
        coat='float edge=ariBind.y-collarY(ariBind); if(edge>-.062 && abs(ariBind.x)<.22)diffuseColor.rgb=mix(diffuseColor.rgb,mix(collarCotton(ariBind),turnColour(ariBind,0.),smoothstep(.0,.002,edge)),smoothstep(-.062,-.034,edge));';
      }
      if(!head || name==='AriHead')
        coat+='if(length(ariBind.xz-vec2(0.,.006))<.238 && ariBind.y>collarY(ariBind)-.024 && ariBind.y<bridgeTop(ariBind))discard;';
      shader.fragmentShader=shader.fragmentShader.replace('#include <alphamap_fragment>',coat+'\n#include <alphamap_fragment>');
    };
    mat.customProgramCacheKey=()=>oldKey+'-ari-turn-'+name;mat.needsUpdate=true;
  });
  addNeckline(root,root.getObjectByName('Skin'),uniforms);
  return {blink,gaze};
}
