// The six inward-facing wall directions, floor and ceiling use world-aligned
// charts so a single long wall can span several rooms without a UV seam.
const SIZE = 1024;
const BORDER = 4;
const DENSITY = 32;
const limits = [
  // normal axis/sign, sampling plane, horizontal coordinate range, vertical/depth range
  ['y', 1, .003, 0, 9.2, 0, 10], ['y', -1, 3.015, 0, 9.2, 0, 10],
  ['x', 1, .086, 0, 10, 0, 3.02], ['x', -1, 4.914, 0, 10, 0, 3.02],
  ['x', 1, 5.087, 0, 6.8, 0, 3.02], ['x', -1, 9.114, 0, 6.8, 0, 3.02],
  ['z', 1, .086, 0, 9.2, 0, 3.02], ['z', -1, 4.314, 5, 9.2, 0, 3.02],
  ['z', 1, 4.487, 5, 9.2, 0, 3.02], ['z', -1, 6.714, 0, 9.2, 0, 3.02],
  ['z', 1, 6.886, 0, 5, 0, 3.02], ['z', -1, 9.914, 0, 5, 0, 3.02]
];

// Used by the offline baker and by the runtime to identify the same texels.
export const charts = (() => {
  const list = limits.map(([axis, sign, plane, u0, u1, v0, v1]) => ({
    axis, sign, plane, u0, u1, v0, v1,
    w: Math.ceil((u1-u0)*DENSITY), h: Math.ceil((v1-v0)*DENSITY)
  }));
  let x=0, y=0, row=0;
  for (const c of list) {
    if (x + c.w + 2*BORDER > SIZE) { x=0; y+=row; row=0; }
    c.x=x+BORDER; c.y=y+BORDER;
    x+=c.w + 2*BORDER; row=Math.max(row,c.h+2*BORDER);
  }
  if (y+row > SIZE) throw new Error('Apartment lightmap atlas overflow');
  return list;
})();

const architecture = name => /^wall-\d+$/.test(name) || / floor$| ceiling$/.test(name) || name==='Slate shower tile';
const neutralU=(SIZE-.5)/SIZE, neutralV=.5/SIZE;

export function bakeIndirect(scene, simulation, T) {
  const mapped = scene.getObjectByName('Apartment envelope');
  if (!mapped || mapped.userData.hasBakedIndirect) return;
  const loader = new T.TextureLoader();
  function atlas(file) {
    const tex = loader.load(new URL('./lightmaps/' + file + '.jpg', import.meta.url).href);
    tex.channel=1;
    tex.generateMipmaps=false;
    tex.minFilter=tex.magFilter=T.LinearFilter;
    tex.colorSpace=T.NoColorSpace;
    return tex;
  }
  const ambient=atlas('occlusion'), bounce=atlas('bounce');
  const finishes = new Set();
  scene.traverse(mesh => {
    if (mesh.isMesh && architecture(mesh.name) && mesh.material.isMeshStandardMaterial)
      finishes.add(mesh.material);
  });
  const point=new T.Vector3(), n=new T.Vector3(), normalMatrix=new T.Matrix3();
  scene.updateMatrixWorld(true);
  scene.traverse(mesh => {
    if (!mesh.isMesh || !finishes.has(mesh.material)) return;
    const g=mesh.geometry.clone(), p=g.getAttribute('position'), normals=g.getAttribute('normal');
    const uv=new Float32Array(p.count*2);
    const applies=architecture(mesh.name);
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    for(let i=0;i<p.count;i++){
      let u=neutralU, v=neutralV;
      if(applies){
        point.fromBufferAttribute(p,i).applyMatrix4(mesh.matrixWorld);
        n.fromBufferAttribute(normals,i).applyMatrix3(normalMatrix).normalize();
        for(const c of charts){
          if(n[c.axis]*c.sign < .80 || Math.abs(point[c.axis]-c.plane)>.125) continue;
          const a=c.axis==='x'?point.z:point.x, b=c.axis==='y'?point.z:point.y;
          // Trim and pad edges are clamped to the last valid lighting texel.
          const s=T.MathUtils.clamp((a-c.u0)/(c.u1-c.u0),0,1);
          const t=T.MathUtils.clamp((b-c.v0)/(c.v1-c.v0),0,1);
          u=(c.x+.5+s*(c.w-1))/SIZE; v=1-(c.y+.5+t*(c.h-1))/SIZE;
          break;
        }
      }
      uv[2*i]=u; uv[2*i+1]=v;
    }
    g.setAttribute('uv1',new T.BufferAttribute(uv,2));
    mesh.geometry=g;
  });
  for (const m of finishes) {
    // Keep the original finish and its reflection shader extension.
    m.aoMap=ambient; m.aoMapIntensity=.92; m.lightMap=bounce; m.lightMapIntensity=.68;
    m.needsUpdate=true;
  }
  mapped.userData.hasBakedIndirect=true;
}
