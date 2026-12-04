"""Build the 5 ft 8 in Ari from the original continuous purchased skin.

python3 character/build_character.py --stock /path/to/MaleBasemesh.zip
"""
import argparse
from collections import defaultdict
from copy import deepcopy
from hashlib import sha256
from math import atan2, cos, exp, pi, sin, sqrt
from pathlib import Path
import json
import struct
from zipfile import ZipFile

import numpy as np
from PIL import Image
from stock_surface import (add_wisps, apply_body_chart, embed_image, facial_shapes, fit_finger_weights,
                           fit_jaw, fit_neck_and_shoulders, portrait_chart, refine_facial_planes,
                           scalp_hair, surface_material, tessellate)
from portrait_eyes import add_eyes
from ear_surface import finish_ear_material, fit_ears
from hand_surface import hand_landmarks

COMP = {5121: "B", 5123: "H", 5125: "I", 5126: "f"}
SIZE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
STOCK_SHA = "5ac91d2f181b5dd12817cd3011ac773542c8e791b4e32007ebc19dc2dde216dd"


class GLB:
    def __init__(self, data=None):
        self.bin = bytearray()
        self.j = dict(asset=dict(version="2.0", generator="Ari Apartment wardrobe"), scene=0,
                      scenes=[], nodes=[], meshes=[], skins=[], materials=[], textures=[],
                      images=[], samplers=[], bufferViews=[], accessors=[])
        if data:
            size = struct.unpack_from("<I", data, 12)[0]
            self.j = json.loads(data[20:20+size])
            self.bin = bytearray(data[28+size:])

    def view_data(self, i):
        v = self.j["bufferViews"][i]
        start = v.get("byteOffset", 0)
        return self.bin[start:start+v["byteLength"]]

    def values(self, i):
        a = self.j["accessors"][i]
        v = self.j["bufferViews"][a["bufferView"]]
        fmt = struct.Struct("<"+COMP[a["componentType"]]*SIZE[a["type"]])
        begin = v.get("byteOffset", 0)+a.get("byteOffset", 0)
        return [fmt.unpack_from(self.bin, begin+n*v.get("byteStride", fmt.size)) for n in range(a["count"])]

    def view(self, data):
        self.bin.extend(bytes(-len(self.bin) % 4))
        views = self.j["bufferViews"]
        views.append(dict(buffer=0, byteOffset=len(self.bin), byteLength=len(data)))
        self.bin.extend(data)
        return len(views)-1

    def accessor(self, rows, form, component=5126, bounds=False):
        fmt = struct.Struct("<"+COMP[component]*SIZE[form])
        a = dict(type=form, componentType=component, count=len(rows),
                 bufferView=self.view(b"".join(fmt.pack(*r) for r in rows)))
        if bounds:
            a.update(min=list(map(min, zip(*rows))), max=list(map(max, zip(*rows))))
        self.j["accessors"].append(a)
        return len(self.j["accessors"])-1

    def copy_accessor(self, source, i):
        a = deepcopy(source.j["accessors"][i])
        a["bufferView"] = self.view(source.view_data(a["bufferView"]))
        self.j["accessors"].append(a)
        return len(self.j["accessors"])-1

    def mesh(self, name, primitive, **extra):
        mesh = len(self.j["meshes"])
        self.j["meshes"].append(dict(name=name, primitives=[primitive], **extra))
        node = len(self.j["nodes"])
        self.j["nodes"].append(dict(name=name, mesh=mesh, skin=0))
        self.j["nodes"][52]["children"].append(node)

    def save(self, output):
        self.bin.extend(bytes(-len(self.bin)%4))
        self.j["buffers"] = [dict(byteLength=len(self.bin))]
        metadata = json.dumps(self.j,separators=(",",":")).encode()
        metadata += b" "*(-len(metadata)%4)
        output.write_bytes(struct.pack("<4sII", b"glTF",2,28+len(metadata)+len(self.bin))+
                           struct.pack("<I4s",len(metadata),b"JSON")+metadata+
                           struct.pack("<I4s",len(self.bin),b"BIN\0")+self.bin)


def clamp(x):
    return max(0.,min(1.,x))


def smooth(x):
    x=clamp(x)
    return x*x*(3-2*x)


def linear_rgb(rgb):
    return [((v/255+.055)/1.055)**2.4 for v in rgb]


def mat(name, rgb, roughness):
    return dict(name=name, pbrMetallicRoughness=dict(baseColorFactor=linear_rgb(rgb)+[1],
                                                     metallicFactor=0, roughnessFactor=roughness))


def split(poly, f):
    """Keep the positive side of a signed cloth boundary and interpolate its skinning."""
    out=[]
    for a,b in zip(poly[-1:]+poly[:-1],poly):
        fa,fb=f(a),f(b)
        if (fa>=0)!=(fb>=0):
            t=fa/(fa-fb)
            weights=defaultdict(float)
            for v,k in ((a,1-t),(b,t)):
                for j,w in v[2].items(): weights[j]+=w*k
            out.append((tuple(x+(y-x)*t for x,y in zip(a[0],b[0])),
                        tuple(x+(y-x)*t for x,y in zip(a[1],b[1])),dict(weights)))
        if fb>=0: out.append(b)
    return out


def add_clothes(out, attrs, faces):
    points=[(p,n,{j:w for j,w in zip(ji,wt) if w>0}) for p,n,ji,wt in
            zip(*[attrs[k].tolist() for k in ("POSITION","NORMAL","JOINTS_0","WEIGHTS_0")])]
    inds=faces.ravel()
    regions={name:[] for name in ("Cotton_Tee","Crew_Neck","Sleeve_and_Hem","Cotton_Trousers","Trouser_Cuff")}
    def hem(v):
        x,y,z=v[0]
        return y-(.969+.007*cos(15*x)+.003*sin(30*z))
    def neckline(v):
        x,y,z=v[0]
        forward=(z-.014)/max(.0001,(x*x+(z-.014)**2)**.5)
        return 1.587-.027*forward+.015*(1-forward*forward)-y
    def sleeve(v):
        x,y,_=v[0]
        return max((.211-abs(x))*1.4, .171-(abs(x)-.193)*.61-(1.472-y)*.79)
    def ankle(v):
        x,y,z=v[0]
        return y-(.121+.007*sin(26*x)+.004*cos(45*z))
    def trousers_waist(v): return 1.029-v[0][1]
    def leg(v): return .256-abs(v[0][0])
    for i in range(0,len(inds),3):
        tri=[points[k] for k in inds[i:i+3]]
        if min(p[0][1] for p in tri)>1.625:
            continue
        pieces=[tri]
        for cuts, cloth_name in (((hem,sleeve,neckline),"Cotton_Tee"),
                                 ((ankle,trousers_waist,leg),"Cotton_Trousers")):
            remaining=[]
            for part in pieces:
                garment=part
                for rule in cuts:
                    if len(garment)<3: break
                    outside=split(garment,lambda p:-rule(p)-1e-9)
                    if len(outside)>=3: remaining.append(outside)
                    garment=split(garment,rule)
                if len(garment)<3: continue
                trim_rules=((neckline,.011,"Crew_Neck"),(hem,.012,"Sleeve_and_Hem"),(sleeve,.012,"Sleeve_and_Hem")) if cloth_name=="Cotton_Tee" else ((ankle,.018,"Trouser_Cuff"),)
                for rule,width,name in trim_rules:
                    trim=split(garment,lambda p:width-rule(p))
                    if len(trim)>=3: regions[name].append(trim)
                    garment=split(garment,lambda p:rule(p)-width)
                    if len(garment)<3: break
                if len(garment)>=3: regions[cloth_name].append(garment)
            pieces=remaining
    # Collect exposed cloth boundaries before splitting the garment by material.
    edge_use=defaultdict(int)
    def garment_group(label):
        return "trousers" if label in ("Cotton_Trousers","Trouser_Cuff") else "tee"
    def edge_key(a,b):
        return tuple(sorted(tuple(round(t,5) for t in v[0]) for v in (a,b)))
    for name,polygons in regions.items():
        for poly in polygons:
            for a,b in zip(poly,poly[1:]+poly[:1]):
                edge_use[garment_group(name),edge_key(a,b)]+=1
    for material,(name,polygons) in enumerate(regions.items(),start=0):
        attrs={k:[] for k in ("POSITION","NORMAL","JOINTS_0","WEIGHTS_0","TEXCOORD_0","COLOR_0","TEXCOORD_1")}
        index=[]; unique={}
        for polygon in polygons:
            poly=[]
            for v in polygon:
                p,n,w=v; x,y,z=p
                # Weld clipped edges so soft normals and cloth bands stay continuous.
                key=tuple(round(a,6) for a in tuple(p)+tuple(n))
                if key in unique:
                    poly.append(unique[key]); continue
                slot=len(attrs["POSITION"]); unique[key]=slot; poly.append(slot)
                norm=sqrt(sum(t*t for t in n)) or 1
                n=tuple(v/norm for v in n)
                angle=atan2(x,z-.015)
                if garment_group(name)=="trousers":
                    side=1 if x>=0 else -1
                    angle=atan2(x-side*(.1+.065*(1-clamp(y))),z)
                    drape=.019+.009*smooth((.70-y)/.4)
                    knee=exp(-((y-.46)/.105)**2)
                    gather=exp(-((y-.20)/.085)**2)
                    crease=sin(y*51+2.1*cos(angle)+5.7*x)
                    wave=(.0015+.0035*gather+.003*knee)*crease
                    shift=drape+wave
                    shadow=.925+.035*sin(4*angle+3*y)+.027*crease*(gather+knee)
                else:
                    lower=smooth((1.39-y)/.38)
                    side=exp(-((abs(x)-.15)/.09)**2)
                    fold=sin(7*angle+11*y)+.44*sin(11*angle-6*y)
                    shift=.012+.014*lower+.005*fold*lower+.002*side*sin(y*64+angle*2)
                    shift=.003+(shift-.003)*smooth(neckline(v)/.068)
                    shadow=.935+.032*fold*lower+.015*side*sin(y*64+angle*2)
                attrs["POSITION"].append(tuple(a+b*shift for a,b in zip(p,n)))
                attrs["NORMAL"].append(n)
                attrs["COLOR_0"].append((shadow,shadow,shadow))
                if garment_group(name)=="trousers":
                    # Sample the matching trouser leg, well within its outline.
                    cloth_x=1501+(1 if x>=0 else -1)*(37+clamp((abs(x)-.08)/.13)*15)
                    cloth_y=440+clamp((1.-y)/.89)*352
                else:
                    cloth_x=1500+max(-1,min(1,x/.27))*75
                    cloth_y=184+clamp((1.55-y)/.58)*231
                attrs["TEXCOORD_1"].append((cloth_x/1774,cloth_y/887))
                # Stable physical-space garment weave. No color pattern across the skin.
                attrs["TEXCOORD_0"].append((angle/(2*pi)+.5,y))
                influences=sorted(w.items(),key=lambda item:-item[1])[:4]
                total=sum(t[1] for t in influences)
                influences+= [(0,0)]*(4-len(influences))
                attrs["JOINTS_0"].append(tuple(t[0] for t in influences))
                attrs["WEIGHTS_0"].append(tuple(t[1]/total for t in influences))
            for j in range(1,len(poly)-1): index.extend((poly[0],poly[j],poly[j+1]))
            for j,(a,b) in enumerate(zip(polygon,polygon[1:]+polygon[:1])):
                if edge_use[garment_group(name),edge_key(a,b)]!=1: continue
                outer=(poly[j],poly[(j+1)%len(poly)])
                inside=[]
                for v,slot in zip((a,b),outer):
                    inside.append(len(attrs["POSITION"]))
                    for k in attrs:
                        if k=="POSITION": attrs[k].append(tuple(pos-.001*normal for pos,normal in zip(v[0],v[1])))
                        else: attrs[k].append(attrs[k][slot])
                index.extend((outer[0],outer[1],inside[1],outer[0],inside[1],inside[0]))
        if not index: raise ValueError(f"Missing garment {name}")
        forms=("VEC3","VEC3","VEC4","VEC4","VEC2","VEC3","VEC2")
        a={k:out.accessor(vals,form,5121 if k=="JOINTS_0" else 5126,k=="POSITION") for (k,vals),form in zip(attrs.items(),forms)}
        out.mesh(name,dict(attributes=a,indices=out.accessor([(i,) for i in index],"SCALAR",5123),material=material))


def add_fabric_maps(out, source):
    # Use the same shirt and trouser samples in GLB viewers and in the game.
    # UV1 registers sleeves, waist and cuffs to the body reference.
    photo=np.asarray(Image.open(source).convert('RGB'),dtype=float)/255.
    linear=np.where(photo<.04045,photo/12.92,((photo+.055)/1.055)**2.4)
    luma=linear @ [.21,.72,.07]
    for reference,materials in [(.072,[0,1,2]),(.045,[3,4])]:
        fold=(.20+.80*np.clip(luma/reference,.49,1.62))/1.5
        gray=np.uint8(255*np.clip(1.055*fold**(1/2.4)-.055,0,1))
        texture=embed_image(out,Image.fromarray(gray).convert('RGB'),'Cotton folds')
        for index in materials:
            pbr=out.j['materials'][index]['pbrMetallicRoughness']
            pbr['baseColorFactor'][:3]=[min(1,c*1.5) for c in pbr['baseColorFactor'][:3]]
            pbr['baseColorTexture']=dict(index=texture,texCoord=1)


def add_surface(out, attrs, faces, name, material, **extras):
    forms={'POSITION':'VEC3','NORMAL':'VEC3','TEXCOORD_0':'VEC2','JOINTS_0':'VEC4','WEIGHTS_0':'VEC4'}
    indices={k:out.accessor(v,forms[k],5121 if k=='JOINTS_0' else 5126,k=='POSITION') for k,v in attrs.items()}
    primitive=dict(attributes=indices,indices=out.accessor(faces.reshape(-1,1),'SCALAR',5123),material=material)
    if name=='Skin':
        shapes=facial_shapes(attrs['POSITION'], faces)
        extras['targetNames']=list(shapes)
        primitive['targets']=[]
        for delta in shapes.values():
            # Store only the affected facial vertices in glTF's sparse morph format.
            sel=np.where(np.max(np.abs(delta),axis=1)>1e-7)[0]
            i=len(out.j['accessors'])
            out.j['accessors'].append(dict(componentType=5126,count=len(delta),type='VEC3',
                min=np.minimum(0,delta[sel].min(0)).tolist(),max=np.maximum(0,delta[sel].max(0)).tolist(),
                sparse=dict(count=len(sel),indices=dict(bufferView=out.view(sel.astype('<u2').tobytes()),componentType=5123),
                            values=dict(bufferView=out.view(delta[sel].astype('<f4').tobytes())))))
            primitive['targets'].append(dict(POSITION=i))
    out.mesh(name,primitive,extras=extras)


def rescale(out, scale):
    """Apply one physical scale to skin, wardrobe, morphs and all 52 rest joints."""
    for node in out.j['nodes']:
        if 'translation' in node:
            node['translation']=[v*scale for v in node['translation']]
    def array(view):
        v=out.j['bufferViews'][view]
        return np.frombuffer(out.bin,dtype='<f4',count=v['byteLength']//4,offset=v['byteOffset'])
    bind=out.j['accessors'][out.j['skins'][0]['inverseBindMatrices']]
    array(bind['bufferView']).reshape(-1,16)[:,12:15]*=scale
    for mesh in out.j['meshes']:
        primitive=mesh['primitives'][0]
        for attrib in [primitive['attributes'],*primitive.get('targets',[])]:
            a=out.j['accessors'][attrib['POSITION']]
            view=a['sparse']['values']['bufferView'] if 'sparse' in a else a['bufferView']
            array(view)[:]*=scale
            for key in ('min','max'):
                a[key]=[float(value*scale) for value in a[key]]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stock',type=Path,required=True)
    parser.add_argument('--output',type=Path,default=Path(__file__).with_name('ari.glb'))
    args=parser.parse_args()
    data=ZipFile(args.stock).read('MaleBasemesh/MaleBasemesh.glb') if args.stock.suffix=='.zip' else args.stock.read_bytes()
    if sha256(data).hexdigest()!=STOCK_SHA: raise ValueError('Purchased GLB fingerprint differs')
    stock,out=GLB(data),GLB()
    out.j['nodes']=deepcopy(stock.j['nodes'])
    out.j['nodes'][52]={'name':'AriWardrobe','children':[]}
    out.j['skins']=deepcopy(stock.j['skins'])
    out.j['skins'][0]['inverseBindMatrices']=out.copy_accessor(stock,stock.j['skins'][0]['inverseBindMatrices'])
    assets=Path(__file__).resolve().parents[1]/'assets'
    atlas=np.array(Image.open(assets/'ari-portrait-turn.jpg').convert('RGB'),dtype=np.float32)
    out.j['samplers']=[dict(magFilter=9729,minFilter=9987,wrapS=10497,wrapT=33071)]
    out.j['materials']=[mat(*v) for v in [('Washed petrol cotton',(50,84,86),.91),
        ('Ribbed crew neck',(46,75,77),.94),('Double-stitched hems',(48,80,81),.94),
        ('Charcoal cotton twill',(64,63,63),.88),('Turned trouser hems',(56,56,56),.94)]]
    add_fabric_maps(out,assets/'ari-reference.jpg')
    attrs,faces=tessellate(stock,stock.j['meshes'][0]['primitives'][0])
    fit_finger_weights(attrs,stock)
    fit_jaw(attrs,faces)
    fit_neck_and_shoulders(attrs,faces)
    refine_facial_planes(attrs,faces)
    p=attrs['POSITION']
    height=68*.0254
    scale=height/np.ptp(p[:,1])
    out.j['scenes']=[dict(nodes=[53],name='Ari',extras=dict(sourceRigSha256=STOCK_SHA,joints=52))]
    portrait,portrait_faces=portrait_chart(attrs,faces)
    del attrs['STOCK_UV']
    hand_frames = hand_landmarks(stock)
    skin,skin_faces=apply_body_chart(portrait,portrait_faces,hand_frames)
    skin,skin_faces,ear_patches=fit_ears(skin,skin_faces)
    with Image.open(assets/'ari-reference.jpg') as body_photo:
        skin_mat=surface_material(out,atlas,portrait,portrait_faces,False,body_photo,hand_frames,
                                  lambda colour,orm: finish_ear_material(atlas,ear_patches,colour,orm))
    # Pick anchors on the final indexed skin that the game actually deforms.
    p=skin['POSITION']
    def marker(x,y,z):
        return int(np.argmin(np.sum((p-[x,y,z])**2,axis=1)))
    anatomy=dict(stature=height,scale=float(scale),sole=float(p[:,1].min()*scale),
                 scalp=int(np.argmax(p[:,1])),eyes=[marker(-.0375,1.7556,.1251),marker(.0375,1.7556,.1251)],
                 lowerLip=marker(0,1.678,.151),neckRange=[float(v*scale) for v in (1.53,1.65)])
    add_surface(out,skin,skin_faces,'Skin',skin_mat,anatomy=anatomy)
    add_eyes(out, skin, skin_faces, atlas)
    add_clothes(out,attrs,faces)

    a,f=scalp_hair(attrs,faces)
    a,f=portrait_chart(a,f)
    hair_mat=surface_material(out,atlas,a,f,True)
    a,f=add_wisps(a,f)
    add_surface(out,a,f,'AriHair',hair_mat)
    rescale(out,scale)
    out.save(args.output)
    print(args.output, 'barefoot stature', height, 'scale',scale,'skin vertices',len(skin['POSITION']),'skin triangles',len(skin_faces))

if __name__=='__main__': main()
