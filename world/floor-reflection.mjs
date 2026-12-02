// A single low-resolution planar reflection serves the polished tile in the
// hall, bedroom and kitchen. The matte bathroom floor keeps its own finish.
export function createFloorReflection(T, scene, glossyMaterial) {
  const target=new T.WebGLRenderTarget(512,320,{minFilter:T.LinearFilter,magFilter:T.LinearFilter})
  const plane=new T.Plane(new T.Vector3(0,1,0),-.012)
  const reflected=new T.PerspectiveCamera(), forward=new T.Vector3(), up=new T.Vector3()
  reflected.userData.reflectionPass=true
  const projection=new T.Matrix4(), clipPlane=new T.Plane(),clip=new T.Vector4(),q=new T.Vector4()
  let ready=0,last=-Infinity
  const strength={value:0},map={value:target.texture},matrix={value:projection}
  glossyMaterial.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{apartmentMirror:map,apartmentProjection:matrix,apartmentReflectionReady:strength})
    shader.vertexShader='uniform mat4 apartmentProjection; varying vec4 apartmentUV; varying vec3 apartmentWorld;\n'+shader.vertexShader
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      apartmentWorld=(modelMatrix*vec4(transformed,1.)).xyz;
      apartmentUV=apartmentProjection*vec4(apartmentWorld,1.);
    `)
    shader.fragmentShader='uniform sampler2D apartmentMirror; uniform float apartmentReflectionReady; varying vec4 apartmentUV; varying vec3 apartmentWorld;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 floorUV=apartmentUV.xy/apartmentUV.w*.5+.5;
      if(apartmentReflectionReady>.5 && apartmentWorld.y>-.005 && all(greaterThan(floorUV,vec2(.01))) && all(lessThan(floorUV,vec2(.99)))){
        vec2 blur=vec2(.0045,.007);
        vec3 reflection=texture2D(apartmentMirror,floorUV).rgb*.28;
        reflection+=texture2D(apartmentMirror,floorUV+blur).rgb*.18;
        reflection+=texture2D(apartmentMirror,floorUV-blur).rgb*.18;
        reflection+=texture2D(apartmentMirror,floorUV+vec2(-blur.x,blur.y)).rgb*.18;
        reflection+=texture2D(apartmentMirror,floorUV+vec2(blur.x,-blur.y)).rgb*.18;
        float incidence=abs(normalize(cameraPosition-apartmentWorld).y);
        float amount=.045+.24*pow(1.-incidence,2.7);
        outgoingLight=mix(outgoingLight,reflection,amount);
      }
      #include <opaque_fragment>
    `)
  }
  glossyMaterial.customProgramCacheKey=()=> 'polished-apartment-tile-v1'
  glossyMaterial.needsUpdate=true
  return {
    before(renderer,camera,now){
      if(camera.position.x>5.02&&camera.position.z>4.45 && camera.position.z<6.77)return
      if(now-last<95&&ready)return
      last=now;camera.updateMatrixWorld()
      const h=Math.max(140,Math.min(450,Math.round(512/camera.aspect)))
      if(target.height!==h)target.setSize(512,h)
      camera.getWorldDirection(forward);forward.y*=-1
      up.set(0,1,0).transformDirection(camera.matrixWorld);up.y*=-1
      reflected.position.copy(camera.position);reflected.position.y*=-1
      reflected.up.copy(up);reflected.lookAt(forward.add(reflected.position));reflected.updateMatrixWorld()
      reflected.layers.enable(1);reflected.projectionMatrix.copy(camera.projectionMatrix)
      projection.multiplyMatrices(reflected.projectionMatrix,reflected.matrixWorldInverse)
      clipPlane.copy(plane).applyMatrix4(reflected.matrixWorldInverse)
      clip.set(clipPlane.normal.x,clipPlane.normal.y,clipPlane.normal.z,clipPlane.constant)
      const e=reflected.projectionMatrix.elements
      q.set((Math.sign(clip.x)+e[8])/e[0],(Math.sign(clip.y)+e[9])/e[5],-1,(1+e[10])/e[14])
      const divisor=clip.dot(q);if(Math.abs(divisor)<.0001)return
      clip.multiplyScalar(2/divisor);e[2]=clip.x;e[6]=clip.y;e[10]=clip.z+1;e[14]=clip.w
      reflected.projectionMatrixInverse.copy(reflected.projectionMatrix).invert()
      const prev=renderer.getRenderTarget(),auto=renderer.shadowMap.autoUpdate
      // The reflective material must not sample its own active render target.
      map.value=null;strength.value=0;renderer.shadowMap.autoUpdate=false
      try{renderer.setRenderTarget(target);renderer.render(scene,reflected);ready=1}
      finally{renderer.setRenderTarget(prev);renderer.shadowMap.autoUpdate=auto;map.value=target.texture;strength.value=ready}
    }
  }
}
