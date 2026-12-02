"""Dress and texture the purchased, continuous skin in its original bind space."""
from io import BytesIO
from math import pi

import numpy as np
from PIL import Image, ImageFilter

from bake_portrait import HAIR, LEVELS, VIEWS

# Bind-space coordinates, before the common stature scale, in metres.
AXIS_Z = .041
TOP = 1.925
BOTTOM = 1.495
# Chin, lower lip, lip seam, nose base, pupil, brow, crown.
STOCK_Y = [1.495, 1.558, 1.605, 1.632, 1.678, 1.685, 1.708, 1.756, 1.780, 1.895, 1.925]
PORTRAIT_Y = [1.495, 1.560, 1.620, 1.653, 1.681, 1.6874, 1.721, 1.760, 1.780, 1.895, 1.925]


def smooth(a, b, value):
    t = np.clip((value-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def tessellate(g, primitive):
    """One curved subdivision. Keep vendor vertices and weights at their knots."""
    src = {k: np.array(g.values(i)) for k, i in primitive['attributes'].items()
           if k in ('POSITION','NORMAL','JOINTS_0','WEIGHTS_0')}
    tri = np.array(g.values(primitive['indices']), dtype=int).reshape(-1, 3)
    return subdivide(src,tri)


def subdivide(src, tri):
    p, n = src['POSITION'], src['NORMAL']
    edges, faces = {}, []
    new_p, new_n, new_j, new_w = [], [], [], []
    joints, weights = src['JOINTS_0'], src['WEIGHTS_0']

    def mid(i, j):
        key = (min(i,j), max(i,j))
        if key in edges:
            return edges[key]
        k = edges[key] = len(p) + len(new_p)
        chord = p[j] - p[i]
        correction = .20 * (chord.dot(n[j])*n[j] - chord.dot(n[i])*n[i])
        # Tightly folded surfaces such as the ear and lips must keep their volume.
        correction *= min(1., .10*np.linalg.norm(chord)/max(1e-12,np.linalg.norm(correction)))
        new_p.append((p[i]+p[j])*.5 + correction)
        normal = n[i] + n[j]
        new_n.append(normal / max(1e-12,np.linalg.norm(normal)))
        merged = {}
        for v in (i,j):
            for bone, weight in zip(joints[v],weights[v]):
                if weight:
                    merged[bone] = merged.get(bone,0.) + weight
        influence = sorted(merged.items(), key=lambda pair: (-pair[1],pair[0]))[:4]
        total = sum(w for _,w in influence)
        influence += [(0,0.)]*(4-len(influence))
        new_j.append([b for b,_ in influence])
        new_w.append([w/total for _,w in influence])
        return k

    for i,j,k in tri:
        a,b,c = mid(i,j),mid(j,k),mid(k,i)
        faces.extend(((i,a,c),(a,j,b),(c,b,k),(a,b,c)))
    for name, extra in [('POSITION',new_p),('NORMAL',new_n),('JOINTS_0',new_j),('WEIGHTS_0',new_w)]:
        src[name] = np.concatenate((src[name],extra))
    return src, np.asarray(faces)


def fit_finger_weights(attrs, stock):
    """Keep the shafts of the digits full while their shared joint rings still bend."""
    names = [stock.j['nodes'][i]['name'] for i in stock.j['skins'][0]['joints']]
    finger = np.array([any('Hand' + d in name for d in ('Thumb','Index','Middle','Ring','Pinky'))
                       for name in names])
    weights = attrs['WEIGHTS_0']
    influence = (finger[attrs['JOINTS_0']] * weights).sum(axis=1)
    selected = influence > 0
    # The exponent fades to one at the wrist and thumb web. Identical vertices
    # across the UV seam get exactly the same blend, including at partial grasps.
    power = 1 + 1.8 * smooth(.10, .90, influence[selected, None])
    fitted = weights[selected] ** power
    weights[selected] = fitted / fitted.sum(axis=1, keepdims=True)


def portrait_chart(attrs, faces):
    """A single cylindrical face chart with matching weights at its rear UV seam."""
    p = attrs['POSITION']
    u = .5 + np.arctan2(p[:,0], p[:,2]-AXIS_Z)/(2*pi)
    v = np.clip((TOP-p[:,1])/(TOP-BOTTOM), .001, .997)
    uv = np.column_stack((u,v))
    faces = faces.copy()
    duplicates = {}
    for idx in np.where(np.ptp(u[faces],axis=1)>.5)[0]:
        for col, vertex in enumerate(faces[idx]):
            if u[vertex]<.5:
                if vertex not in duplicates:
                    duplicates[vertex] = len(p)+len(duplicates)
                faces[idx,col] = duplicates[vertex]
    ids = list(duplicates)
    attrs = {k: np.concatenate((vals,vals[ids])) for k,vals in attrs.items()}
    attrs['TEXCOORD_0'] = np.concatenate((uv, uv[ids]+[1,0]))
    return attrs, faces


def chart_points(attrs, faces, width, height):
    """Rasterize the bind position of each painted texel, including the UV wrap."""
    p = attrs['POSITION']
    uv = attrs['TEXCOORD_0']*[width,height]-.5
    xyz = np.zeros((height,width,3), dtype=np.float32)
    coverage = np.zeros((height,width), dtype=bool)
    for f in faces:
        if p[f,1].max() < BOTTOM:
            continue
        a,b,c = uv[f]
        lo = np.ceil(np.minimum(np.minimum(a,b),c)).astype(int)
        hi = np.floor(np.maximum(np.maximum(a,b),c)).astype(int)
        lo[1] = max(lo[1],0)
        hi[1] = min(hi[1], height-1)
        if np.any(hi<lo):
            continue
        ba,ca = b-a,c-a
        det = ba[0]*ca[1]-ba[1]*ca[0]
        if abs(det)<1e-9:
            continue
        yy,xx = np.mgrid[lo[1]:hi[1]+1,lo[0]:hi[0]+1]
        x,y = xx-a[0],yy-a[1]
        t = (x*ca[1]-y*ca[0])/det
        s = (ba[0]*y-ba[1]*x)/det
        inside = (s>=-1e-6)&(t>=-1e-6)&(s+t<=1.000001)
        iy,ix = yy[inside],xx[inside]%width
        xyz[iy,ix] = p[f[0]]+t[inside,None]*(p[f[1]]-p[f[0]])+s[inside,None]*(p[f[2]]-p[f[0]])
        coverage[iy,ix] = True
    return xyz, coverage


def sample_chart(atlas, col, hair, q, y):
    h,w = atlas.shape[:2]
    x = np.clip(.5+q/.28,.001,.999)*((w//5)-1)+(w//5)*col
    y = np.clip((1.92-y)/.42,.001,.999)*((h//2)-1)+(h//2)*int(hair)
    a,b = x.astype(int),y.astype(int)
    fx,fy = (x-a)[:,None],(y-b)[:,None]
    return ((atlas[b,a]*(1-fx)+atlas[b,a+1]*fx)*(1-fy)
            +(atlas[b+1,a]*(1-fx)+atlas[b+1,a+1]*fx)*fy)


def reference_colour(atlas, positions, hair):
    x,y,z = positions.T
    z = z-AXIS_Z
    chart_y = np.interp(y,STOCK_Y,PORTRAIT_Y)
    angle = np.arctan2(x,z)
    angle_abs = np.abs(angle)
    front_x = .981*x+.0027
    front = sample_chart(atlas,0,hair,front_x,chart_y)
    left = angle>=0
    profile = np.empty_like(front)
    for side,mask,q in [(1,left,-z),(3,~left,z)]:
        profile[mask] = sample_chart(atlas,side,hair,q[mask],chart_y[mask])
    back = sample_chart(atlas,2,hair,-x,chart_y)
    w1 = smooth(.72,1.36,angle_abs)[:,None]
    w2 = smooth(1.96,2.62,angle_abs)[:,None]
    rgb = (front*(1-w1)+profile*w1)*(1-w2)+back*w2
    if not hair:
        # Remove the broad lighting gradient where neck photography meets the
        # unphotographed shoulders. Keep local pores and beard along the jaw.
        neck = sample_chart(atlas,0,False,.035*np.tanh(x/.04),np.minimum(chart_y,1.634))
        transition = smooth(1.587,1.638,y)[:,None]
        rgb = neck*(1-transition)+rgb*transition
    return rgb


def embed_image(g, image, name, quality=94):
    stream = BytesIO()
    image.save(stream,format='JPEG',quality=quality,subsampling=0)
    idx = len(g.j['images'])
    g.j['images'].append(dict(name=name,mimeType='image/jpeg',bufferView=g.view(stream.getvalue())))
    g.j['textures'].append(dict(source=idx,sampler=0))
    return len(g.j['textures'])-1


HEAD_ROWS, BODY_ROWS = 1280, 768


def limb_charts(photo, tone):
    """Unwrap photographed forearms, hands and insteps in four padded tiles."""
    photo=np.asarray(photo.convert('RGB'),dtype=float)
    yy,xx=np.mgrid[:BODY_ROWS,:512]
    u=np.clip((xx-4)/503,0,1)
    t=np.clip((yy-6)/(BODY_ROWS-13),0,1)
    across=np.sin((u-.5)*2*pi)
    facing=(np.cos((u-.5)*2*pi)+1)*.5
    tiles=[]
    for slot in range(4):
        if slot<2:
            levels=[0,.25,.52,.71,.81,.90,1]
            rows=[120,142,173,189,199,209,217]
            centers=([602,600,598,598,599,598,599] if slot==0 else
                     [683,685,687,688,687,688,687])
            widths=[5.4,6.0,4.0,3.6,4.3,2.7,1.6]
        else:
            levels=[0,.30,.57,.80,1]
            rows=[351,354,358,363,366]
            centers=([623,622,620,618,616] if slot==2 else [663,664,666,669,670])
            widths=[4.3,5.5,6.4,8.1,6.0]
        # Coordinates are registered to the standing figure in the contact sheet.
        px=(np.interp(t,levels,centers)+across*np.interp(t,levels,widths))*photo.shape[1]/760
        py=np.interp(t,levels,rows)*photo.shape[0]/380
        a,b=px.astype(int),py.astype(int)
        fx,fy=(px-a)[:,:,None],(py-b)[:,:,None]
        sampled=((photo[b,a]*(1-fx)+photo[b,a+1]*fx)*(1-fy)+
                 (photo[b+1,a]*(1-fx)+photo[b+1,a+1]*fx)*fy)
        median=np.median(sampled[::8,::8],axis=(0,1))
        variation=np.clip(sampled/median,.61,1.43)
        strength=(.36+.49*facing)*smooth(0,.12,t)
        tiles.append(np.uint8(np.clip(tone*(1+(variation-1)*strength[:,:,None]),0,255)))
    return Image.fromarray(np.concatenate(tiles,axis=1))


def limb_coordinates(p, kind):
    x,y,z=p.T
    side=-1 if kind%2==0 else 1
    if kind<2:
        # Original bind-space arm bends at the elbow, wrist and knuckles.
        anchors=np.array([[.267,1.371,-.017],[.377,1.232,-.019],[.557,1.031,.081],
                          [.602,.931,.129],[.613,.849,.143]])
        levels=[0,.25,.71,.85,1]
        local=p.copy()
        local[:,0]*=side
        nearest=np.full(len(p),np.inf)
        v=np.zeros(len(p))
        angle=np.zeros(len(p))
        for j,(start,end) in enumerate(zip(anchors,anchors[1:])):
            axis=end-start
            along=np.clip((local-start)@axis/axis.dot(axis),0,1)
            radial=local-start-along[:,None]*axis
            dist=np.sum(radial*radial,axis=1)
            choose=dist<nearest
            across=np.cross([0,0,1],axis)
            across/=np.linalg.norm(across)
            front=np.cross(axis,across)/np.linalg.norm(axis)
            v[choose]=levels[j]+(levels[j+1]-levels[j])*along[choose]
            angle[choose]=side*np.arctan2(radial[choose]@across,radial[choose]@front)
            nearest[choose]=dist[choose]
    else:
        v=np.maximum(np.clip((.130-y)/.135,0,.46),np.clip((z+.038)/.211,0,1))
        centre=.173+.018*v
        angle=np.arctan2(x-side*centre,np.maximum(.009,y-.012))
    return np.column_stack((.5+angle/(2*pi),np.clip(v,0,1)))


def apply_body_chart(attrs, faces):
    """Keep each triangle inside one chart and duplicate only its UV boundary."""
    p=attrs['POSITION']
    center=p[faces].mean(axis=1)
    arm=(np.abs(center[:,0])>.278)&(center[:,1]>.74)
    foot=center[:,1]<.145
    kinds=np.where(arm, (center[:,0]>0).astype(int),
                   np.where(foot,2+(center[:,0]>0).astype(int),-1))
    coords=attrs['TEXCOORD_0'].copy()
    coords[:,1]*=HEAD_ROWS/(HEAD_ROWS+BODY_ROWS)
    result=faces.copy()
    sources=[np.arange(len(p))]
    uvs=[coords]
    count=len(p)
    for kind in range(4):
        rows=np.flatnonzero(kinds==kind)
        ids,indices=np.unique(faces[rows],return_inverse=True)
        local=limb_coordinates(p[ids],kind)
        uvs.append(np.column_stack(((kind*512+4+503*local[:,0])/2048,
                                    (HEAD_ROWS+6+(BODY_ROWS-13)*local[:,1])/(HEAD_ROWS+BODY_ROWS))))
        result[rows]=count+indices.reshape(-1,3)
        count+=len(ids)
        sources.append(ids)
    ids=np.concatenate(sources)
    used,indices=np.unique(result,return_inverse=True)
    mapped={name:values[ids[used]] for name,values in attrs.items() if name!='TEXCOORD_0'}
    mapped['TEXCOORD_0']=np.concatenate(uvs)[used]
    return mapped,indices.reshape(-1,3)


def closed_lid_reference(out, atlas, attrs, faces, xyz, gain):
    """Paint the closed reference on the final shape; keep just the two-eye UV rectangle."""
    h,w=xyz.shape[:2]
    p=attrs['POSITION']
    region=(np.abs(p[:,0])<.087)&(p[:,1]>1.716)&(p[:,1]<1.797)&(p[:,2]>.085)
    delta=facial_shapes(p,faces)['Blink']
    closed,covered=chart_points(dict(attrs,POSITION=p+delta),faces[region[faces].any(axis=1)],w,h)
    x,y,z=xyz.transpose(2,0,1)
    oval=((np.abs(x)-.035)/.029)**2+((y-1.755)/.022)**2
    alpha=(1-smooth(.66,1.4,oval))*smooth(.092,.112,z)*covered
    rows,cols=np.where(alpha>.001)
    xy=closed[rows,cols]
    rgb=sample_chart(atlas,4,False,.981*xy[:,0]+.0027,np.interp(xy[:,1],STOCK_Y,PORTRAIT_Y))
    left,right=cols.min()-3,cols.max()+4
    top,bottom=rows.min()-3,rows.max()+4
    tile=np.zeros((bottom-top,right-left,4),dtype=np.uint8)
    tile[rows-top,cols-left,:3]=np.uint8(np.clip(rgb*gain[rows,cols,None],0,255))
    tile[rows-top,cols-left,3]=np.uint8(255*alpha[rows,cols])
    stream=BytesIO()
    Image.fromarray(tile).save(stream,format='PNG')
    source=len(out.j['images'])
    out.j['images'].append(dict(name='Closed eyelid colour',mimeType='image/png',bufferView=out.view(stream.getvalue())))
    out.j['textures'].append(dict(source=source,sampler=0))
    return dict(texture=len(out.j['textures'])-1,uvRect=[left/w,top/(HEAD_ROWS+BODY_ROWS),
                (right-left)/w,(bottom-top)/(HEAD_ROWS+BODY_ROWS)])


def surface_material(out, atlas, attrs, faces, hair, body_photo=None):
    w,h = (1536,896) if hair else (2048,1280)
    xyz, mask = chart_points(attrs,faces,w,h)
    # This sample is inside the lower neck of the supplied frontal portrait.
    skin_tone = sample_chart(atlas,0,False,np.array([0.]),np.array([1.62]))[0]
    canvas = np.empty((h,w,3),dtype=np.uint8)
    canvas[:] = [37,30,26] if hair else skin_tone
    rows,cols = np.nonzero(mask)
    for start in range(0,len(rows),80000):
        yy,xx = rows[start:start+80000],cols[start:start+80000]
        p = xyz[yy,xx]
        rgb = reference_colour(atlas,p,hair)
        if hair:
            root_colour=reference_colour(atlas,p,False)
            strand=smooth(.000,.022,p[:,1]-hairline(p))[:,None]
            rgb=root_colour*(1-strand)+rgb*strand
        if not hair:
            blend = smooth(1.505,1.612,p[:,1])[:,None]
            rgb = skin_tone*(1-blend)+rgb*blend
        canvas[yy,xx] = np.clip(rgb,0,255)
    # Extend the edge colour through multiple mip levels. Alpha remains opaque.
    for _ in range(12):
        old = mask.copy()
        for axis, amount in [(0,-1),(1,1),(0,1),(1,-1)]:
            exposed = ~mask & np.roll(old,amount,axis=axis)
            canvas[exposed] = np.roll(canvas,amount,axis=axis)[exposed]
            mask |= exposed
    image = Image.fromarray(canvas)
    if not hair:
        # Moderate low-frequency contrast in the diffuse channel. Pores, lips
        # and eyebrows retain the high-frequency detail of the reference.
        broad = np.asarray(image.resize((w//8,h//8)).filter(ImageFilter.GaussianBlur(4)).resize((w,h),Image.Resampling.BILINEAR), dtype=np.float32)
        luma = broad @ np.array([.2126,.7152,.0722],dtype=np.float32)
        gain = np.clip((143/np.maximum(20,luma))**.28,.91,1.24)
        image = Image.fromarray(np.uint8(np.clip(canvas*gain[:,:,None],0,255)))
        combined=Image.new('RGB',(w,HEAD_ROWS+BODY_ROWS))
        combined.paste(image,(0,0))
        tone=np.array(image.getpixel((w//2,h-1)))
        combined.paste(limb_charts(body_photo,tone),(0,HEAD_ROWS))
        image=combined
    label = 'Parted hair' if hair else 'Ari skin'
    base = embed_image(out,image,label+' base colour')
    pbr = dict(baseColorTexture=dict(index=base),roughnessFactor=.64 if hair else 1.,metallicFactor=0.)
    material=dict(name=label,pbrMetallicRoughness=pbr)
    if hair:
        # The photographed waves drive fine tangent relief. The dome and fringe
        # carry the longer wavelengths in their actual geometry.
        gray=np.asarray(image.convert('L'),dtype=float)/255
        broad=np.asarray(image.convert('L').filter(ImageFilter.GaussianBlur(2)),dtype=float)/255
        gy,gx=np.gradient(gray-broad)
        normal=np.stack((-2.0*gx,1.2*gy,np.ones_like(gx)),axis=2)
        normal/=np.linalg.norm(normal,axis=2,keepdims=True)
        tex=embed_image(out,Image.fromarray(np.uint8(127.5+127.5*normal)),'Hair strand normals')
        material['normalTexture']=dict(index=tex,scale=.56)

    if not hair:
        x,y,z = xyz.transpose(2,0,1)
        dx=(np.abs(x)-.036)/.020
        dy=(y-1.756)/.008
        eyes=np.clip(1-dx*dx-dy*dy,0,1)*smooth(.085,.122,z)
        lips=np.exp(-((x/.027)**2+((y-1.686)/.008)**2))*smooth(.11,.14,z)
        orm=np.zeros_like(canvas)
        orm[:,:,0]=255
        orm[:,:,1]=np.uint8(255*(.67-.33*eyes-.13*lips))
        roughness=Image.new('RGB',(w,HEAD_ROWS+BODY_ROWS),(255,171,0))
        roughness.paste(Image.fromarray(orm),(0,0))
        tex=embed_image(out,roughness.resize((512,512),Image.Resampling.LANCZOS),'Skin roughness')
        pbr['metallicRoughnessTexture']=dict(index=tex)
        material['extras']={'closedLids':closed_lid_reference(out,atlas,attrs,faces,xyz,gain)}
    out.j['materials'].append(material)
    return len(out.j['materials'])-1


# Skin landmarks on the original 1672 by 941 frontal portrait. Columns are
# image x and the two visible lid margins. Preserve the individual asymmetry.
EYE_MARGINS = (
    [(730,327,327),(741,317,332),(759,309,334),(773,310,332),(789,316,330),(804,324,324)],
    [(890,323,323),(907,313,329),(931,308,332),(943,309,332),(955,315,329),(966,325,325)],
)


def portrait_to_bind(px, py):
    center, ppm, rows = VIEWS['front']
    registered = np.interp(py,rows[::-1],LEVELS[::-1])
    return ((np.asarray(px)-center)/ppm-.0027)/.981, np.interp(registered,PORTRAIT_Y,STOCK_Y)


def front_depth(triangles, x, y):
    """Frontmost skin at a registered point, interpolated on the real triangles."""
    a,b,c = triangles.transpose(1,0,2)
    u,v = b-a,c-a
    det = u[:,0]*v[:,1]-u[:,1]*v[:,0]
    det[np.abs(det)<1e-12]=np.nan
    beta = ((x-a[:,0])*v[:,1]-(y-a[:,1])*v[:,0])/det
    gamma = (u[:,0]*(y-a[:,1])-u[:,1]*(x-a[:,0]))/det
    valid = (beta>=-1e-7)&(gamma>=-1e-7)&(beta+gamma<=1.0000001)
    return (a[:,2]+beta*u[:,2]+gamma*v[:,2])[valid].max()


def facial_shapes(p, faces):
    """Roll the painted aperture onto one 3D lash line on the continuous skin."""
    x,y,z = p.T
    front = smooth(.095,.115,z)
    blink = np.zeros_like(p)
    iris = np.zeros(len(p))
    for margins,pupil in zip(EYE_MARGINS,[(760,317),(932,316)]):
        columns,upper_px,lower_px = np.array(margins).T
        knots,top = portrait_to_bind(columns,upper_px)
        _,bottom = portrait_to_bind(columns,lower_px)
        upper = np.interp(x,knots,top)
        lower = np.interp(x,knots,bottom)
        line = lower+.23*(upper-lower)
        # Sample depth as well as height. Otherwise a slit survives in profile.
        samples = np.linspace(knots[0],knots[-1],41)
        lash_y = np.interp(samples,knots,bottom+.23*(top-bottom))
        relevant = (x>knots[0]-.015)&(x<knots[-1]+.015)&(y>bottom.min()-.012)&(y<top.max()+.012)&(z>.105)
        triangles = p[faces[relevant[faces].any(axis=1)]]
        depths = np.array([front_depth(triangles,xx,yy) for xx,yy in zip(samples,lash_y)])
        edge = smooth(knots[0]-.001,knots[0]+.0035,x)*(1-smooth(knots[-1]-.0035,knots[-1]+.001,x))
        outside = np.maximum.reduce((lower-y,y-upper,np.zeros_like(y)))
        weight = edge*front*(1-smooth(.0025,.016,outside))
        # Beyond the visible aperture the upper/lower lid follows its own margin.
        # This keeps the brow, cheek and the two canthi stationary.
        reach = np.clip(line-y,line-upper-.0025,line-lower+.0025)
        blink[:,1] += reach*weight
        blink[:,2] += (np.interp(x,samples,depths)-z)*weight
        cx,cy = portrait_to_bind(*pupil)
        iris += np.exp(-((x-cx)/.010)**2-((y-cy)/.0055)**2)*front
    focus = np.zeros_like(p)
    focus[:,1] = -.003*np.exp(-((np.abs(x)-.028)/.022)**2-((y-1.777)/.010)**2)*front
    smile = np.zeros_like(p)
    corners = np.exp(-((np.abs(x)-.024)/.016)**2-((y-1.687)/.012)**2)*front
    smile[:,0],smile[:,1] = np.sign(x)*.003*corners,.004*corners
    # Move the iris surface with a small gaze, easing to zero at the lash line.
    look = np.zeros_like(p)
    look[:,0] = .0026*iris
    down = np.zeros_like(p)
    down[:,1] = -.0016*iris
    return {'Blink':blink,'Focus':focus,'Warmth':smile,'LookLeft':look,'LookRight':-look,'LookDown':down}

def smooth_normals(p, faces, fallback):
    # Average across coincident vendor UV splits while retaining one skin.
    _, weld = np.unique(p.round(7),axis=0,return_inverse=True)
    normals = np.zeros((weld.max()+1,3))
    tri = p[faces]
    areas = np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])
    for col in range(3):
        np.add.at(normals,weld[faces[:,col]],areas)
    normals = normals[weld]
    lengths = np.linalg.norm(normals,axis=1,keepdims=True)
    return np.where(lengths>1e-10,normals/np.maximum(lengths,1e-10),fallback)


def fit_jaw(attrs, faces):
    p=attrs['POSITION']
    x,y,z=p.T
    # In the front portrait the jaw narrows beneath the corners of the mouth.
    # Limit the change to the forward mandible and pin the neck, ears and eyes.
    jaw=np.exp(-((y-1.650)/.021)**2)*smooth(.037,.082,z)*smooth(.017,.056,np.abs(x))
    x-=np.sign(x)*.0042*jaw
    affected=(jaw>.001)
    normals=smooth_normals(p,faces,attrs['NORMAL'])
    attrs['NORMAL'][affected]=normals[affected]



def fit_neck_and_shoulders(attrs, faces):
    """Fit the exposed neck and deltoid contour before constructing the outfit."""
    p=attrs['POSITION']
    x,y,_=p.T
    # Side offsets in the original bind frame. Rows 580--640 of the
    # registered portrait show both exposed neck edges. Ease out into the
    # trapezius below and mandibular angle above the photographed interval.
    levels=[1.548,1.578,1.600,1.608,1.617,1.625,1.636,1.648,1.659]
    offsets=[0,.005,.0142,.0144,.0140,.0116,.0080,.0025,0]
    width=np.interp(y,levels,offsets)
    lateral=smooth(.015,.057,np.abs(x))*(1-smooth(.135,.218,np.abs(x)))
    shift=width*lateral
    x-=np.sign(x)*shift
    # In the standing reference the sleeve over each deltoid sits closer to
    # the arm. Move its outer skin across the humerus, tapering to zero before
    # the elbow. The clavicle and the shoulder-to-elbow distance stay fixed.
    sign=np.sign(x)
    relative=p.copy()
    relative[:,0]=np.abs(x)
    relative-=np.array([.1934,1.4722,-.0184])
    upper=np.array([.1835,-.2400,-.0010])
    upper/=np.linalg.norm(upper)
    outward=np.array([-upper[1],upper[0],0.])
    outward/=np.linalg.norm(outward)
    along=relative@upper
    side=relative@outward
    taper=smooth(-.14,-.04,along)*(1-smooth(.035,.27,along))
    correction=.0285*taper*smooth(.004,.076,side)*(1-smooth(.10,.17,np.abs(relative[:,2])))
    p[:,0]-=sign*outward[0]*correction
    p[:,1]-=outward[1]*correction
    # Smooth normals on incident triangles, including both transition rings.
    changed=np.unique(faces[((shift+correction)[faces]>0).any(axis=1)])
    attrs['NORMAL'][changed]=smooth_normals(p,faces,attrs['NORMAL'])[changed]


def hairline(p):
    # Map the actual lower edge of the photographed haircut back to the scalp.
    # The frontal swath can overlap the forehead; ear and nape edges come from
    # their respective turntable views instead of extending that projection.
    x,_,z=p.T
    z=z-AXIS_Z
    theta=np.arctan2(x,z)
    angle=np.abs(theta)
    def lower(view,q):
        center,scale,rows=VIEWS[view]
        guides=np.asarray(HAIR[view])
        py=np.interp(center+q*scale,guides[:,0],guides[:,2])
        registered=np.interp(py,rows[::-1],LEVELS[::-1])
        return np.interp(registered,PORTRAIT_Y,STOCK_Y)
    front=lower('front',.981*x+.0027)
    side=np.where(theta>=0,lower('left',-z),lower('right',z))
    back=lower('back',-x)
    w1=smooth(.72,1.36,angle)
    w2=smooth(1.96,2.62,angle)
    edge=(front*(1-w1)+side*w1)*(1-w2)+back*w2
    # Keep the helix exposed as the hair passes behind the temple.
    ear_arch=1.763-.4*np.abs(z+.012)
    edge=np.maximum(edge,ear_arch-.12*(1-smooth(1.27,1.58,angle)*(1-smooth(1.92,2.22,angle))))
    return edge+.0008*np.sin(25*theta)


def scalp_hair(stock, faces):
    p=stock['POSITION']
    subset=faces[p[faces,1].max(axis=1)>1.677]
    source,index=np.unique(subset,return_inverse=True)
    attrs,f=subdivide({key:val[source].copy() for key,val in stock.items()},index.reshape(-1,3))
    p=attrs['POSITION']
    field=p[:,1]-hairline(p)
    # Clip directly on the smoothed scalp, with a shared vertex on each cut edge.
    extra={key:[] for key in attrs}
    cuts={}
    def intersection(i,j):
        key=tuple(sorted((i,j)))
        if key in cuts:
            return cuts[key]
        t=field[i]/(field[i]-field[j])
        idx=cuts[key]=len(p)+len(cuts)
        for key in ('POSITION','NORMAL'):
            extra[key].append(attrs[key][i]*(1-t)+attrs[key][j]*t)
        influence={}
        for v,w in [(i,1-t),(j,t)]:
            for joint,weight in zip(attrs['JOINTS_0'][v],attrs['WEIGHTS_0'][v]):
                influence[joint]=influence.get(joint,0.)+w*weight
        chosen=sorted(influence.items(),key=lambda item:-item[1])[:4]
        chosen += [(0,0.)]*(4-len(chosen))
        total=sum(w for _,w in chosen)
        extra['JOINTS_0'].append([bone for bone,_ in chosen])
        extra['WEIGHTS_0'].append([w/total for _,w in chosen])
        return idx
    result=[]
    for tri in f:
        ring=[]
        for i,j in zip(tri,np.roll(tri,-1)):
            if field[i]>=0: ring.append(i)
            if (field[i]>=0)!=(field[j]>=0): ring.append(intersection(i,j))
        result.extend((ring[0],ring[n],ring[n+1]) for n in range(1,len(ring)-1))
    ids,indices=np.unique(result,return_inverse=True)
    f=indices.reshape(-1,3)
    attrs={k:np.concatenate((val,extra[k]))[ids] for k,val in attrs.items()}
    p=attrs['POSITION']
    x,y,z=p.T
    depth=y-hairline(p)
    root=smooth(0,.026,depth)
    crown=smooth(1.80,1.874,y)
    wave=np.sin(74*x+43*y-26*z+2*np.sin(20*z))
    left_wave=np.exp(-((x+.040)/.047)**2-((z-.105)/.061)**2)
    part=np.exp(-((x-.037+(z-.06)*.22)/.006)**2)*smooth(.035,.11,z)
    volume=.006+.011*crown+.014*left_wave+.0023*wave-.004*part
    n=attrs['NORMAL']
    n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-9)
    p+=n*(root*volume-.00045*(1-root))[:,None]
    attrs['NORMAL']=smooth_normals(p,f,n)
    return attrs,f


def add_wisps(attrs, faces):
    """Taper a small set of loose locks out of the photographed scalp surface."""
    rng=np.random.default_rng(3528)
    tri=attrs['POSITION'][faces]
    centre=tri.mean(axis=1)
    depth=centre[:,1]-hairline(centre)
    area=np.linalg.norm(np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0]),axis=1)
    density=area*smooth(.006,.017,depth)*(.42+1.2*np.exp(-((depth-.021)/.015)**2))
    locks=rng.choice(len(faces),size=440,replace=True,p=density/density.sum())
    extra={k:[] for k in attrs}
    indices=[]
    for index in locks:
        face=faces[index]
        bary=rng.dirichlet([1.,1.,1.])
        root=bary@attrs['POSITION'][face]
        n=bary@attrs['NORMAL'][face]
        n/=np.linalg.norm(n)
        # Sweep away from the part at the front and down toward the nape.
        forward=smooth(-.01,.08,root[2]-AXIS_Z)
        side=-1 if root[0]<.030 else 1
        flow=np.array([side*(.15+.85*forward),-.75,-.48+.37*forward])
        t=flow-n*n.dot(flow)
        t/=max(1e-6,np.linalg.norm(t))
        b=np.cross(n,t)
        uv=bary@attrs['TEXCOORD_0'][face]
        length=rng.uniform(.011,.029)
        wave=rng.uniform(-.003,.003)
        lift=rng.uniform(.0009,.0031)
        width=rng.uniform(.00018,.00054)
        start=len(attrs['POSITION'])+len(extra['POSITION'])
        # The root's weights keep each fine strand following its scalp triangle.
        vertex=face[np.argmax(bary)]
        for k in range(7):
            s=k/6
            pos=root+t*(length*s)+b*(wave*np.sin(pi*s))+n*(lift*np.sin(pi*s)-.00035-.5*(length*s)**2/.10)
            for sign in (-1,1):
                extra['POSITION'].append(pos+sign*b*width*(1-.97*s))
                extra['NORMAL'].append((n+sign*.36*b)/np.sqrt(1+.36**2))
                extra['TEXCOORD_0'].append(uv)
                for attr in ('JOINTS_0','WEIGHTS_0'):
                    extra[attr].append(attrs[attr][vertex])
            if k:
                a=start+2*k-2
                indices.extend(((a,a+2,a+1),(a+1,a+2,a+3)))
    return {k:np.concatenate((v,extra[k])) for k,v in attrs.items()},np.concatenate((faces,indices))
