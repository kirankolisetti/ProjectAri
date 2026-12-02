"""Rebuild the clothed playable asset from the original licensed rig and fitted Ari head.

python3 character/build_character.py --stock /path/to/MaleBasemesh.zip --head /path/to/ari-face-hair.glb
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


def add_clothes(out, stock):
    primitive=stock.j["meshes"][0]["primitives"][0]
    attrs={k:stock.values(v) for k,v in primitive["attributes"].items()}
    points=[(p,n,{j:w for j,w in zip(ji,wt) if w>0}) for p,n,ji,wt in
            zip(*[attrs[k] for k in ("POSITION","NORMAL","JOINTS_0","WEIGHTS_0")])]
    inds=[r[0] for r in stock.values(primitive["indices"])]
    regions={name:[] for name in ("Skin","Cotton_Tee","Crew_Neck","Sleeve_and_Hem","Cotton_Trousers","Trouser_Cuff")}
    def hem(v):
        x,y,z=v[0]
        return y-(.969+.007*cos(15*x)+.003*sin(30*z))
    def neckline(v):
        x,y,z=v[0]
        return 1.559+.059*smooth(abs(x)/.111)+.031*smooth((.04-z)/.095)-y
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
        if max(p[0][1] for p in tri)>1.612:
            continue  # The fitted head attachment includes exact stock triangles across this cut.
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
        regions["Skin"].extend(pieces)
    # Collect exposed cloth boundaries before splitting the garment by material.
    edge_use=defaultdict(int)
    def garment_group(label):
        return "trousers" if label in ("Cotton_Trousers","Trouser_Cuff") else "tee"
    def edge_key(a,b):
        return tuple(sorted(tuple(round(t,5) for t in v[0]) for v in (a,b)))
    for name,polygons in regions.items():
        if name=="Skin": continue
        for poly in polygons:
            for a,b in zip(poly,poly[1:]+poly[:1]):
                edge_use[garment_group(name),edge_key(a,b)]+=1
    for material,(name,polygons) in enumerate(regions.items()):
        attrs={k:[] for k in ("POSITION","NORMAL","JOINTS_0","WEIGHTS_0","TEXCOORD_0","COLOR_0","TEXCOORD_1")}
        index=[]; unique={}
        for polygon in polygons:
            poly=[]
            for v in polygon:
                p,n,w=v; x,y,z=p
                # Weld clipped edges so soft normals and cloth bands stay continuous.
                key=tuple(round(a,6) for a in p+n)
                if key in unique:
                    poly.append(unique[key]); continue
                slot=len(attrs["POSITION"]); unique[key]=slot; poly.append(slot)
                norm=sqrt(sum(t*t for t in n)) or 1
                n=tuple(v/norm for v in n)
                angle=atan2(x,z-.015)
                if name=="Skin":
                    shift=0; shadow=1
                elif name.startswith("Cotton_Trou") or name=="Trouser_Cuff":
                    side=1 if x>=0 else -1
                    angle=atan2(x-side*(.1+.065*(1-clamp(y))),z)
                    drape=.022+.012*smooth((.70-y)/.4)
                    knee=exp(-((y-.46)/.105)**2)
                    gather=exp(-((y-.20)/.085)**2)
                    wave=(.003+.006*gather+.005*knee)*sin(y*82+2.3*cos(angle)+4*x)
                    shift=drape+wave
                    shadow=.925+.043*sin(4*angle+3*y)+.032*sin(y*82+2.3*cos(angle)+4*x)*(gather+knee)
                else:
                    lower=smooth((1.39-y)/.38)
                    side=exp(-((abs(x)-.15)/.09)**2)
                    fold=sin(7*angle+11*y)+.44*sin(11*angle-6*y)
                    shift=.012+.014*lower+.005*fold*lower+.002*side*sin(y*64+angle*2)
                    shadow=.935+.032*fold*lower+.015*side*sin(y*64+angle*2)
                attrs["POSITION"].append(tuple(a+b*shift for a,b in zip(p,n)))
                attrs["NORMAL"].append(n)
                confidence=.38+.60*smooth((n[2]+.3)/1.1)
                attrs["COLOR_0"].append((shadow,confidence if name!="Skin" else 1,shadow))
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
            if name!="Skin":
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


def add_head(out, head):
    mats=deepcopy(head.j["materials"]); mats[0]=mat("Ari_skin_portrait",(255,255,255),.69)
    offset=len(out.j["materials"])
    out.j["materials"]+=mats
    out.j["textures"]=deepcopy(head.j["textures"])
    out.j["samplers"]=deepcopy(head.j["samplers"])
    for img in head.j["images"]:
        out.j["images"].append({**img,"bufferView":out.view(head.view_data(img["bufferView"]))})
    for m in head.j["meshes"]:
        src=m["primitives"][0]; mesh=deepcopy(src)
        mesh["attributes"]={k:out.copy_accessor(head,idx) for k,idx in src["attributes"].items()}
        mesh["indices"]=out.copy_accessor(head,src["indices"])
        mesh["material"]+=offset
        if "targets" in src:
            mesh["targets"]=[{k:out.copy_accessor(head,i) for k,i in t.items()} for t in src["targets"]]
        if m["name"] in ("AriHead","AriFeatures"):
            uv=[]; blend=[]
            for x,y,z in head.values(src["attributes"]["POSITION"]):
                # Register the new portrait to the eye line, nose base, lip seam and jaw of the fitted sculpt.
                old_x=645+x/(.98*.000277)
                old_y=518+(1.586-((y-1.631)/.934+1.448))/.000277
                knots=[(0,4),(250,158),(445,262),(518,309),(690,401),(805,465),(1008,569),(1254,678)]
                px=(old_x-656)*.55+332.5
                for (a,b),(c,d) in zip(knots,knots[1:]):
                    if old_y<=c: break
                py=b+(d-b)*clamp((old_y-a)/(c-a))
                # The JPEG is a complete sheet. The front portrait occupies its left panel.
                uv.append((px/1774,py/887))
                influence=smooth((z-.018)/.069)*smooth((y-1.627)/.041)*smooth((.106-abs(x))/.029)
                blend.append((influence if m["name"]=="AriHead" else 1.,)*3)
            mesh["attributes"]["TEXCOORD_0"]=out.accessor(uv,"VEC2")
            mesh["attributes"]["COLOR_0"]=out.accessor(blend,"VEC3")
        if m["name"] in ("AriHair","AriStrands"):
            # Add subtle volume to the existing parted hair at its crown.
            positions=head.values(src["attributes"]["POSITION"])
            normals=head.values(src["attributes"]["NORMAL"])
            shaped=[]
            for (x,y,z),n in zip(positions,normals):
                angle=atan2(x,z)
                crown=smooth((y-1.74)/.115)
                wave=(sin(12*angle+35*y)+.5*sin(18*angle-65*z)+.3*cos(7*angle-68*y))
                d=crown*(.004+.0045*wave)
                shaped.append((x+d*n[0],y+d*n[1],z+d*n[2]))
            mesh["attributes"]["POSITION"]=out.accessor(shaped,"VEC3",5126,True)
        out.mesh(m["name"],mesh,**{k:m[k] for k in ("extras","weights") if k in m})


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stock",type=Path,required=True)
    parser.add_argument("--head",type=Path,required=True)
    args=parser.parse_args()
    data=ZipFile(args.stock).read("MaleBasemesh/MaleBasemesh.glb") if args.stock.suffix==".zip" else args.stock.read_bytes()
    if sha256(data).hexdigest()!=STOCK_SHA: raise ValueError("Purchased GLB fingerprint differs")
    stock,head,out=GLB(data),GLB(args.head.read_bytes()),GLB()
    if head.j["scenes"][0]["extras"]["ariHeadFit"]["stockSha256"]!=STOCK_SHA:
        raise ValueError("Head was bound to a different source rig")
    out.j["nodes"]=deepcopy(stock.j["nodes"])
    out.j["nodes"][52]={"name":"AriWardrobe","children":[]}
    out.j["skins"]=deepcopy(stock.j["skins"])
    out.j["skins"][0]["inverseBindMatrices"]=out.copy_accessor(stock,stock.j["skins"][0]["inverseBindMatrices"])
    out.j["scenes"]=[{"nodes":[53],"name":"Ari","extras":{"sourceRigSha256":STOCK_SHA,"joints":52}}]
    out.j["materials"]=[mat(*v) for v in [("Brown skin",(170,116,85),.71),("Washed petrol cotton",(50,84,92),.95),
        ("Ribbed crew neck",(39,66,70),.97),("Double-stitched hems",(48,77,82),.96),
        ("Charcoal cotton twill",(64,63,63),.92),("Turned trouser hems",(56,56,56),.94)]]
    add_clothes(out,stock); add_head(out,head)
    output=Path(__file__).with_name("ari.glb")
    out.save(output)
    print(output,len(out.j["meshes"]),"meshes,",len(out.j["skins"][0]["joints"]),"deform joints")
if __name__=="__main__": main()
