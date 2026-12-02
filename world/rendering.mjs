import * as T from 'three'
import {mergeGeometries} from '../vendor/addons/utils/BufferGeometryUtils.js'

// Combine stationary meshes after placement. Keep animation, contact decals,
// transparent sorting and per-object render callbacks intact.
export function batchRoomMeshes(scene) {
  const batches=new Map()
  scene.updateMatrixWorld(true)
  function gather(o){
    if(o.userData.dynamic || o.visible===false || o.isLight) return
    if(o.isMesh && !o.isSkinnedMesh && !Array.isArray(o.material) &&
       !o.material.transparent && !o.isInstancedMesh && o.onBeforeRender===T.Object3D.prototype.onBeforeRender){
      const world=new T.Vector3().setFromMatrixPosition(o.matrixWorld)
      const region=world.x>=5?(world.z>4.4?'bath':'bed'):(world.z>6.8?'kitchen':'hall')
      const key=[region,o.material.uuid,o.castShadow,o.receiveShadow,Object.keys(o.geometry.attributes).sort().join(','),o.layers.mask].join('/')
      if(!batches.has(key))batches.set(key,[])
      batches.get(key).push(o)
    }
    for(const child of o.children)gather(child)
  }
  gather(scene)
  for(const meshes of batches.values()){
    if(meshes.length<2)continue
    const geometries=meshes.map(mesh=>{
      const geo=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone()
      geo.clearGroups();geo.applyMatrix4(mesh.matrixWorld)
      return geo
    })
    const combined=mergeGeometries(geometries)
    geometries.forEach(g=>g.dispose())
    if(!combined)continue
    combined.computeBoundingSphere()
    const first=meshes[0],group=new T.Mesh(combined,first.material)
    group.name='Static '+first.name;group.layers.mask=first.layers.mask
    group.castShadow=first.castShadow;group.receiveShadow=first.receiveShadow
    meshes.forEach(mesh=>mesh.removeFromParent());scene.add(group)
  }
}

export function lightApartment(scene) {
  const environment=new T.TextureLoader().load('./assets/materials/apartment-probe.jpg')
  environment.mapping=T.EquirectangularReflectionMapping;environment.colorSpace=T.SRGBColorSpace
  scene.environment=environment
  scene.background=new T.Color(0xd9cdb2)
  scene.add(new T.HemisphereLight(0xfff6df,0xd6b898,1.05))
  const sun=new T.DirectionalLight(0xffe4b5,3.5)
  sun.position.set(-9,7.2,-2.4);sun.target.position.set(3,.1,3.8)
  sun.castShadow=true
  const sc=sun.shadow.camera
  Object.assign(sc,{left:-7.0,right:7.0,top:6.1,bottom:-5.2,near:.1,far:29})
  sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00022;sun.shadow.normalBias=.009
  scene.add(sun,sun.target)
  // Broad daylight reflected from each opening, with a warm bounce from tile.
  const sources=[
    [.42,2.03,2.4,0xffedcd,12.0,8.2],
    [8.75,2.09,2.65,0xfff3d8,9.5,6.1],
    [2.1,2.32,9.57,0xffedd0,10.0,6.1],
    [8.81,2.31,5.56,0xf5f6e8,5.5,5.3]
  ]
  for(const [x,y,z,color,intensity,range] of sources){
    const light=new T.PointLight(color,intensity,range,2);light.position.set(x,y,z);scene.add(light)
  }
}

// One short-range view-space ambient-occlusion pass. Depth comparisons occur in metres,
// so a pane across the room never casts a screen-space shadow onto Ari.
export function createRenderer(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',alpha:false})
  renderer.outputColorSpace=T.SRGBColorSpace
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.03
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap
  const webgl2=renderer.capabilities.isWebGL2
  const hdr=webgl2&&renderer.extensions.has('EXT_color_buffer_float')
  let samples=0
  if(webgl2){
    // The post-process draws from its own framebuffer. Canvas antialiasing
    // alone misses thin grille bars, grout and handles inside that texture.
    const gl=renderer.getContext()
    const supported=format=>Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER,format,gl.SAMPLES)||[])
    const depth=supported(gl.DEPTH_COMPONENT24)
    samples=Math.max(0,...supported(hdr?gl.RGBA16F:gl.RGBA8).filter(n=>n<=4&&depth.includes(n)))
  }
  const target=webgl2?new T.WebGLRenderTarget(1,1,{
    minFilter:T.LinearFilter,magFilter:T.LinearFilter,type:hdr?T.HalfFloatType:T.UnsignedByteType,
    depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),samples
  }):null
  const post=new T.Scene(), quadCamera=new T.OrthographicCamera(-1,1,1,-1,0,1)
  const uniforms={colour:{value:target?.texture},depthMap:{value:target?.depthTexture},reproject:{value:new T.Matrix4()},aspect:{value:1},heightPixels:{value:800}}
  const shader=new T.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      uniform sampler2D colour,depthMap; uniform mat4 reproject; uniform float aspect,heightPixels;
      varying vec2 coord;
      vec3 point(vec2 uv){vec4 h=reproject*vec4(uv*2.-1.,texture2D(depthMap,uv).x*2.-1.,1.);return h.xyz/h.w;}
      void main(){
        vec3 p=point(coord);
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float radius=min(.105,.23/max(.36,-p.z)); vec2 spread=vec2(radius/aspect,radius);
        float horizon=0.;
        for(int i=0;i<12;i++){
          float k=float(i), a=k*2.39996;
          vec2 offset=vec2(cos(a),sin(a))*spread*(.22+.78*(k+.5)/12.);
          vec2 uv=clamp(coord+offset,vec2(.001),vec2(.999)); vec3 ray=point(uv)-p;
          float len=length(ray);
          horizon+=max(0.,dot(n,ray)/max(.001,len)-.075)*(1.-smoothstep(.025,.38,len));
        }
        vec4 base=texture2D(colour,coord);
        // Sub-pixel edge antialiasing, avoiding softening nearly flat surfaces.
        vec2 texel=vec2(1./aspect,1.)/heightPixels;
        vec3 a=texture2D(colour,coord+texel*vec2(.5,.5)).rgb;
        vec3 b=texture2D(colour,coord-texel*vec2(.5,.5)).rgb;
        base.rgb=mix(base.rgb,(a+b)*.5,.16);
        base.rgb*=1.-clamp(horizon*.20,0.,.43);
        gl_FragColor=base;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`})
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),shader);post.add(quad)
  let lastWidth,lastHeight,lastScale
  let requestedScale=Math.min(1.35,window.devicePixelRatio||1)
  function resize(){
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
    const scale=Math.min(requestedScale,1720/w,1080/h)
    if(w!==lastWidth||h!==lastHeight||scale!==lastScale){
      renderer.setPixelRatio(scale);renderer.setSize(w,h,false)
      if(target){
        const quality=requestedScale>=1?samples:0
        if(target.samples!==quality){target.dispose();target.samples=quality}
        target.setSize(Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)))
      }
      uniforms.aspect.value=w/h; uniforms.heightPixels.value=h*scale
      lastWidth=w;lastHeight=h;lastScale=scale
    }
    return w/h
  }
  return {renderer,resize,setScale(v){requestedScale=v},render(scene,camera){
    if(!webgl2){renderer.render(scene,camera);return}
    uniforms.reproject.value.copy(camera.projectionMatrixInverse)
    renderer.setRenderTarget(target);renderer.render(scene,camera)
    renderer.setRenderTarget(null);renderer.render(post,quadCamera)
  }}
}
