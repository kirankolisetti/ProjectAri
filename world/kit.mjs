// Apartment finishes are sampled from the supplied apartment photographs. Dimensions are in metres.
export function createKit(T) {
  const textures = new Map()
  const materials = new Map()
  const geometry = new Map()
  const loader = typeof document !== 'undefined' ? new T.TextureLoader() : null

  function texture(name, colour) {
    if (!textures.has(name)) {
      const url = new URL('../assets/materials/' + name + '.jpg', import.meta.url).href
      const tex = loader ? loader.load(url) : new T.Texture()
      tex.name = name
      tex.wrapS = tex.wrapT = T.RepeatWrapping
      tex.anisotropy = 4
      if (colour) tex.colorSpace = T.SRGBColorSpace
      textures.set(name, tex)
    }
    return textures.get(name)
  }

  function cached(key, make) {
    if (!materials.has(key)) materials.set(key, make())
    return materials.get(key)
  }

  function mat(color, roughness = .7, metalness = 0) {
    return cached([color, roughness, metalness].join('|'), () =>
      new T.MeshStandardMaterial({ color, roughness, metalness }))
  }

  function finish(name, color, roughness, bumpScale, u, v, direction, options = {}) {
    return cached([name,color,roughness,bumpScale,u,v].join('|'), () => {
      const material = new T.MeshStandardMaterial({
        color, roughness, bumpScale, metalness: 0,
        map: texture(name, true), bumpMap: texture(name+'-relief', false), ...options
      })
      material.name = name
      material.userData.surfaceUV = {u,v,direction}
      return material
    })
  }

  const wood = (color = 0x8c5b37) => finish('timber',color,.44,.0015,.78,.19,'grain')
  const fabric = (color = 0xa18c71) => finish('woven',color,.92,.0019,.18,.18)
  const plaster = (color = 0xe9d7bc) => finish('plaster',color,.9,.0011,.35,.35)
  const tile = (color = 0xe4d7c2, tileWidth = .60, tileHeight = tileWidth) =>
    finish('glazed-tile',color,.25,.0018,tileWidth,tileHeight)
  const granite = (color = 0x655b51) => finish('granite',color,.21,.0007,.34,.34)
  const m = {
    wood: wood(0x906440), oak: wood(0xc49b6d), walnut: wood(0x775035),
    cream: mat(0xf0e2cb), plaster: plaster(), tile: tile(), granite: granite(0x665d54),
    fabric: fabric(), blueFabric: fabric(0x778695), sageFabric: fabric(0x9ca38a),
    linen: fabric(0xe9dbc3), steel: mat(0xa9a8a2,.31,.78), chrome: mat(0xd7d9d8,.16,.94),
    brass: mat(0xb99b58,.31,.78), black: mat(0x242322,.5), white: mat(0xf1eee6,.53),
    ceramic: mat(0xf7f3ea,.21,.02), leaf: mat(0x567132,.53), soil: mat(0x40352a,1),
    glass: new T.MeshPhysicalMaterial({color:0xcbd5d0, roughness:.085,metalness:0,transparent:true,
      opacity:.15,side:T.DoubleSide,depthWrite:false})
  }

  function group(parent, name, x=0, y=0, z=0) {
    const g = new T.Group()
    g.name = name
    g.position.set(x,y,z)
    parent.add(g)
    return g
  }

  function mesh(parent,name,x,y,z,shape,material) {
    const obj = new T.Mesh(shape,material)
    obj.name = name
    obj.position.set(x,y,z)
    obj.castShadow = obj.receiveShadow = !material?.transparent
    parent.add(obj)
    return obj
  }

  // Keep long flat faces and spend extra vertices only at the radius of each eased edge.
  function boxGeometry(w,h,d,r,uvMetric) {
    r = Math.max(0, Math.min(r, .499*w, .499*h, .499*d))
    const {u=1, v=1, direction=''} = uvMetric || {}
    const key = [w,h,d,r,u,v,direction,Boolean(uvMetric)].join('|')
    if (geometry.has(key)) return geometry.get(key)
    const steps = r > .045 ? 7 : r > .0005 ? 5 : 1
    const g = new T.BoxGeometry(w,h,d,steps,steps,steps)
    g.clearGroups()
    const p=g.attributes.position, n=g.attributes.normal, uv=g.attributes.uv
    const dims=[w,h,d]
    const arc = steps===7 ? [0,.23,.56,1] : [0,.45,1]
    function spaced(value,dim) {
      if (steps===1) return value
      const index=Math.round((value/dim+.5)*steps)
      return index<arc.length ? -dim*.5+arc[index]*r : dim*.5-arc[steps-index]*r
    }
    for(let i=0;i<p.count;i++) {
      const face=n.getX(i)!==0 ? 0 : n.getY(i)!==0 ? 1 : 2
      const vtx=[spaced(p.getX(i),w),spaced(p.getY(i),h),spaced(p.getZ(i),d)]
      if(steps>1) {
        const inner=vtx.map((value,axis)=>Math.min(dims[axis]*.5-r,Math.max(-dims[axis]*.5+r,value)))
        const offset=vtx.map((value,j)=>value-inner[j])
        const scale=Math.hypot(...offset)
        if(scale>0) {
          const normal=offset.map(value=>value/scale)
          n.setXYZ(i,...normal)
          for(let j=0;j<3;j++) vtx[j]=inner[j]+normal[j]*r
          p.setXYZ(i,...vtx)
        }
      }
      let a=face===0?2:0, b=face===1?2:1
      if(uvMetric && direction==='grain' && dims[b]>dims[a]) [a,b]=[b,a]
      if(uvMetric) {
        uv.setXY(i,(vtx[a]+dims[a]/2)/u,(vtx[b]+dims[b]/2)/v)
      } else if(steps>1) {
        const au=(vtx[a]/dims[a]+.5), bv=(vtx[b]/dims[b]+.5)
        // Recover the original BoxGeometry face convention for externally supplied artwork.
        const flipU=face===0 ? n.getX(i)>0 : face===2 && n.getZ(i)<0
        const flipV=face===1 && n.getY(i)>0
        uv.setXY(i,flipU ? 1-au : au,flipV ? 1-bv : bv)
      }
    }
    geometry.set(key,g)
    return g
  }

  function box(parent,name,x,y,z,w,h,d,material,bevel=0) {
    return mesh(parent,name,x,y,z,boxGeometry(w,h,d,bevel,material?.userData?.surfaceUV),material)
  }

  function cachedGeometry(key, build) {
    if (!geometry.has(key)) geometry.set(key,build())
    return geometry.get(key)
  }

  function cyl(parent,name,x,y,z,rt,rb,h,material,segments=32) {
    const key=['c',rt,rb,h,segments].join('|')
    const shape=cachedGeometry(key,()=>{const g=new T.CylinderGeometry(rt,rb,h,segments);g.clearGroups();return g})
    return mesh(parent,name,x,y,z,shape,material)
  }

  function ellipsoid(parent,name,x,y,z,rx,ry,rz,material) {
    const shape=cachedGeometry('ball',()=>new T.SphereGeometry(1,24,16))
    const obj=mesh(parent,name,x,y,z,shape,material)
    obj.scale.set(rx,ry,rz)
    return obj
  }

  const up=new T.Vector3(0,1,0)
  function rod(parent,name,a,b,r,material) {
    const from=a.isVector3?a:new T.Vector3(...a), to=b.isVector3?b:new T.Vector3(...b)
    const delta=new T.Vector3().subVectors(to,from)
    const obj=cyl(parent,name,(from.x+to.x)*.5,(from.y+to.y)*.5,(from.z+to.z)*.5,r,r,delta.length(),material,12)
    if(delta.lengthSq()>0) obj.quaternion.setFromUnitVectors(up,delta.normalize())
    return obj
  }

  let contactMap
  function shadow(parent,x,z,w,d,y=.009,opacity=.18) {
    if(!contactMap) {
      const size=64,data=new Uint8Array(size*size*4)
      for(let row=0;row<size;row++) for(let col=0;col<size;col++) {
        const dx=(col+.5)*2/size-1,dz=(row+.5)*2/size-1
        const t=Math.max(0,1-(dx*dx+dz*dz))
        data[(row*size+col)*4+3]=Math.round(255*t*t)
      }
      contactMap=new T.DataTexture(data,size,size,T.RGBAFormat)
      contactMap.magFilter=T.LinearFilter
      contactMap.minFilter=T.LinearFilter
      contactMap.needsUpdate=true
    }
    const material=cached('contact'+opacity,()=>new T.MeshBasicMaterial({map:contactMap,color:0x000000,
      transparent:true,opacity,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}))
    const g=cachedGeometry('plane',()=>new T.PlaneGeometry(1,1))
    const obj=mesh(parent,'Contact shadow',x,y,z,g,material)
    obj.rotation.x=-Math.PI/2
    obj.scale.set(w,d,1)
    obj.renderOrder=1
    return obj
  }

  return {m,box,cyl,ellipsoid,group,rod,shadow,mat,wood,fabric,tile,plaster,granite}
}
