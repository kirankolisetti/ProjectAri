"""Dress and texture the purchased, continuous skin in its original bind space."""
from io import BytesIO
from math import pi

import numpy as np
from PIL import Image, ImageFilter

from bake_portrait import HAIR, LEVELS, VIEWS
from hand_surface import ARM_ROWS, TILE_WIDTH, bake_hand_plate, hand_charts, hand_plate, nail_pixels, plate_pixels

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


def nape_taper(x):
    # The reference's off-centre tuft spans just a few millimetres vertically.
    return .0048*np.exp(-((x-.024)/.013)**2)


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
    # Register the short undercut in both pigment and geometry. Otherwise the
    # dark ends painted on the neck extend well below the modeled hair edge.
    back_y = chart_y-nape_taper(x)*np.exp(-((chart_y-1.679)/.014)**2)
    back = sample_chart(atlas,2,hair,-x,back_y)
    w1 = smooth(.72,1.36,angle_abs)[:,None]
    w2 = smooth(1.96,2.62,angle_abs)[:,None]
    rgb = (front*(1-w1)+profile*w1)*(1-w2)+back*w2
    if not hair:
        # The rear portrait is lit more strongly than the two profiles at the
        # same exposed neck height. Reduce this bias before blending the collar.
        q, sy = np.meshgrid(np.linspace(-.018,.018,5),np.linspace(1.626,1.647,7))
        q, sy = q.ravel(), sy.ravel()
        side = (sample_chart(atlas,1,False,q,sy)+sample_chart(atlas,3,False,q,sy))*.5
        rear = sample_chart(atlas,2,False,q,sy)
        luma = np.array([.2126,.7152,.0722])
        excess = np.clip(1-np.median(side@luma)/max(1,np.median(rear@luma)),0,.25)
        nape = w2*(1-smooth(1.650,1.678,y))[:,None]
        rgb *= 1-.68*excess*nape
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
LIMB_PERIOD = 240
LIMB_START = (TILE_WIDTH-LIMB_PERIOD)//2
LIMB_PAD_V = 8


def limb_regions(p, faces):
    center=p[faces].mean(axis=1)
    arm=(np.abs(center[:,0])>.278)&(center[:,1]>.74)
    foot=center[:,1]<.145
    return np.where(arm, (center[:,0]>0).astype(int),
                    np.where(foot,2+(center[:,0]>0).astype(int),-1))


def sample_limb(tile, u, v):
    x=4+503*u
    y=6+(BODY_ROWS-13)*v
    a,b=x.astype(int),y.astype(int)
    dx,dy=(x-a)[...,None],(y-b)[...,None]
    return ((tile[b,a]*(1-dx)+tile[b,a+1]*dx)*(1-dy)
           +(tile[b+1,a]*(1-dx)+tile[b+1,a+1]*dx)*dy)


def limb_charts(photo, tone, attrs, faces, hand_frames):
    """Unwrap photographed forearms, hands and insteps in four padded tiles."""
    photo=np.asarray(photo.convert('RGB'),dtype=float)
    yy,xx=np.mgrid[:BODY_ROWS,:512]
    u=np.clip((xx-4)/503,0,1)
    t=np.clip((yy-6)/(BODY_ROWS-13),0,1)
    across=np.sin((u-.5)*2*pi)
    facing=(np.cos((u-.5)*2*pi)+1)*.5
    tiles=[]
    body_roughness=np.full((BODY_ROWS,4*TILE_WIDTH),171,np.uint8)
    kinds=limb_regions(attrs['POSITION'],faces)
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
        source=np.uint8(np.clip(tone*(1+(variation-1)*strength[:,:,None]),0,255))
        # Repeat the cylindrical strip into both gutters so adjacent mip levels
        # and triangles passing through U=0 have ordinary neighbouring texels.
        height=ARM_ROWS if slot<2 and hand_frames is not None else BODY_ROWS
        folded=(xx[:height]-LIMB_START)/LIMB_PERIOD
        v=np.clip((yy[:height]-LIMB_PAD_V)/(height-1-2*LIMB_PAD_V),0,1)
        tile=np.empty_like(source)
        tile[:height]=sample_limb(source,folded%1,v)
        if height==ARM_ROWS:
            hand=hand_frames[slot]
            arm=faces[kinds==slot]
            chart=hand_plate(attrs['POSITION'],arm,hand)
            def base_rgb(xyz):
                um,vm=limb_coordinates(xyz,slot).T
                return sample_limb(source,um,vm)
            for chart_id,x,y,digit in hand_charts(hand):
                plate=bake_hand_plate(attrs,arm[chart==chart_id],hand,base_rgb,tone,digit)
                h,w=plate.shape[:2]
                tile[y:y+h,x:x+w]=plate[:,:,:3]
                start=slot*TILE_WIDTH+x
                body_roughness[y:y+h,start:start+w]=plate[:,:,3]
        tiles.append(tile)
    return Image.fromarray(np.concatenate(tiles,axis=1)), Image.fromarray(body_roughness)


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


def apply_body_chart(attrs, faces, hand_frames=None):
    """Place each triangle inside its chart, preserving established skin indices."""
    p=attrs['POSITION']
    kinds=limb_regions(p,faces)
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
        height=ARM_ROWS if kind<2 and hand_frames is not None else BODY_ROWS
        uvs.append(np.column_stack(((kind*TILE_WIDTH+LIMB_START+.5+LIMB_PERIOD*local[:,0])/2048,
                                    (HEAD_ROWS+LIMB_PAD_V+.5+(height-1-2*LIMB_PAD_V)*local[:,1])/(HEAD_ROWS+BODY_ROWS))))
        result[rows]=count+indices.reshape(-1,3)
        count+=len(ids)
        sources.append(ids)
    ids=np.concatenate(sources)
    used,indices=np.unique(result,return_inverse=True)
    mapped={name:values[ids[used]] for name,values in attrs.items() if name!='TEXCOORD_0'}
    uv=np.concatenate(uvs)[used]
    triangles=indices.reshape(-1,3)
    # Keep the original index for its first chart. Append only vertices used
    # on a second chart, including wrapped cylinder coordinates (styles 3/4).
    styles=np.zeros_like(triangles)
    for kind in range(4):
        rows=np.flatnonzero(kinds==kind)
        us=(uv[triangles[rows],0]*2048-kind*TILE_WIDTH-LIMB_START-.5)/LIMB_PERIOD
        ordered=np.sort(us,axis=1)
        gaps=np.diff(np.column_stack((ordered,ordered[:,0]+1)),axis=1)
        start=ordered[np.arange(len(rows)),(np.argmax(gaps,axis=1)+1)%3]
        wrap=(us<start[:,None]).astype(int)
        turn=us+wrap
        wrap-=((turn.max(axis=1)+turn.min(axis=1))>2)[:,None]
        styles[rows]=np.where(wrap>0,4,np.where(wrap<0,3,0))
        if kind<2 and hand_frames is not None:
            chart=hand_plate(mapped['POSITION'],triangles[rows],hand_frames[kind])
            styles[rows[chart>0]]=chart[chart>0,None]

    pairs,inverse=np.unique(triangles*10+styles,return_inverse=True)
    original,style=np.divmod(pairs,10)
    appended=np.r_[False,original[1:]==original[:-1]]
    destination=original.copy()
    destination[appended]=len(uv)+np.arange(np.count_nonzero(appended))
    order=np.r_[np.arange(len(uv)),original[appended]]
    mapped={name:values[order] for name,values in mapped.items()}
    uv=uv[order]
    for sign,code in [(-1,3),(1,4)]:
        uv[destination[style==code],0]+=sign*LIMB_PERIOD/2048
    if hand_frames is not None:
        p=mapped['POSITION']
        for kind,hand in enumerate(hand_frames):
            for chart_id,x,y,digit in hand_charts(hand):
                indices=destination[(style==chart_id)&((p[original,0]>0)==bool(kind))]
                pix=nail_pixels(p[indices],digit) if digit is not None else plate_pixels(p[indices],hand)
                uv[indices,0]=(kind*TILE_WIDTH+x+pix[:,0]+.5)/2048
                uv[indices,1]=(HEAD_ROWS+y+pix[:,1]+.5)/(HEAD_ROWS+BODY_ROWS)
    mapped['TEXCOORD_0']=uv
    return mapped,destination[inverse].reshape(-1,3)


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


def skin_finish(out, canvas, xyz):
    """Recover local pigment and bake separate roughness and fine surface relief."""
    h, w = canvas.shape[:2]
    x, y, z = xyz.transpose(2, 0, 1)
    front = smooth(.080, .124, z)
    horizontal = np.abs(x)
    cheeks = front * np.exp(-((horizontal-.047)/.029)**2 - ((y-1.723)/.028)**2)
    forehead = front * np.exp(-(x/.063)**2 - ((y-1.801)/.022)**2)
    bridge = front * np.exp(-(x/.0105)**2 - ((y-1.735)/.025)**2) * smooth(1.711, 1.722, y)
    sockets = front * np.exp(-((horizontal-.035)/.021)**2 - ((y-1.742)/.008)**2)
    nape = (1-smooth(.008, .053, z)) * smooth(1.540, 1.589, y) * (1-smooth(1.680, 1.714, y))
    eyes = front * np.clip(1-((horizontal-.036)/.020)**2-((y-1.756)/.008)**2, 0, 1)
    lips = front * np.exp(-((x/.027)**2+((y-1.686)/.008)**2))
    moustache = front * np.exp(-(x/.029)**4 - ((y-1.695)/.0075)**2)
    beard = front * np.exp(-(x/.053)**4 - ((y-1.663)/.019)**2)

    base = Image.fromarray(canvas)
    small = base.resize((w//8, h//8), Image.Resampling.BICUBIC)
    broad = small.filter(ImageFilter.GaussianBlur(4)).resize((w,h), Image.Resampling.BILINEAR)
    luminance = np.asarray(broad, dtype=np.float32) @ np.array([.2126,.7152,.0722],dtype=np.float32)
    gain = np.clip((143/np.maximum(20,luminance))**.28, .91, 1.24)
    # Sample exposed cheek tissue to attenuate the fixed ridge highlight and
    # under-eye shadow. Clothing, eyelash pigment and the actual eye stay out.
    cheek_value = np.median(luminance[cheeks>.78])
    ridge_light = np.clip(1-cheek_value/np.maximum(1,luminance), 0, .22)
    socket_shadow = np.clip(cheek_value/np.maximum(1,luminance)-1, 0, .28)
    gain *= 1 - .80*bridge*ridge_light + .54*sockets*socket_shadow*(1-eyes)
    # Enhance only existing photographed whiskers around the mouth and chin.
    gray = base.convert('L')
    strands = np.asarray(gray,dtype=np.float32)-np.asarray(gray.filter(ImageFilter.GaussianBlur(2.2)))
    gain *= 1 + np.maximum(moustache, beard*.65)*(1-lips)*np.clip(.48*strands/np.maximum(35,luminance), -.065, .045)
    colour = Image.fromarray(np.uint8(np.clip(canvas*gain[:,:,None], 0, 255)))

    # glTF stores roughness in G. Wet eye/lip surfaces keep their own range.
    r = .68 + .035*cheeks + .080*nape - .055*forehead - .105*bridge
    rough = np.clip(r-.34*eyes-.14*lips + .045*np.maximum(moustache,beard), .31, .80)
    orm = Image.new('RGB',(w,HEAD_ROWS+BODY_ROWS),(255,171,0))
    rough_image = Image.fromarray(np.uint8(255*rough))
    orm.paste(Image.merge('RGB',(Image.new('L',(w,h),255),rough_image,Image.new('L',(w,h)))),(0,0))

    # Resolve only the fine photographed variation on bare skin at half atlas
    # resolution. Strong pigment edges, eyelids and uncovered UVs stay planar.
    nw, nh = w//2, h//2
    fine = gray.resize((nw,nh),Image.Resampling.LANCZOS)
    relief = (np.asarray(fine.filter(ImageFilter.GaussianBlur(.6)),dtype=np.float32)
              - np.asarray(fine.filter(ImageFilter.GaussianBlur(2.0)),dtype=np.float32))
    weight = np.maximum.reduce((cheeks,forehead,bridge*.72,nape*.30)) * (1-eyes)*(1-lips)*(1-moustache)
    relief *= np.asarray(Image.fromarray(weight.astype(np.float32)).resize((nw,nh),Image.Resampling.BILINEAR))
    dy, dx = np.gradient(relief)
    normal = np.stack((-np.clip(.105*dx,-.33,.33),-np.clip(.105*dy,-.33,.33),np.ones_like(dx)),axis=-1)
    normal /= np.linalg.norm(normal,axis=-1,keepdims=True)
    normal_image = Image.new('RGB',(nw,(HEAD_ROWS+BODY_ROWS)//2),(128,128,255))
    normal_image.paste(Image.fromarray(np.uint8(np.rint(127.5+127.5*normal))),(0,0))
    normal_map = embed_image(out,normal_image,'Skin fine normals',quality=96)
    return colour, gain, orm, normal_map


def surface_material(out, atlas, attrs, faces, hair, body_photo=None, hand_frames=None):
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
            strand=(.22+.78*smooth(.001,.014,p[:,1]-hairline(p)))[:,None]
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
        image, gain, orm, normal_map = skin_finish(out,canvas,xyz)
        combined=Image.new('RGB',(w,HEAD_ROWS+BODY_ROWS))
        combined.paste(image,(0,0))
        tone=np.array(image.getpixel((w//2,h-1)))
        limbs, body_roughness=limb_charts(body_photo,tone,attrs,faces,hand_frames)
        combined.paste(limbs,(0,HEAD_ROWS))
        orm.paste(Image.merge('RGB',(Image.new('L',limbs.size,255),body_roughness,Image.new('L',limbs.size))),(0,HEAD_ROWS))
        rough_map=embed_image(out,orm.resize((512,512),Image.Resampling.LANCZOS),'Skin roughness')
        image=combined
    label = 'Parted hair' if hair else 'Ari skin'
    base = embed_image(out,image,label+' base colour')
    pbr = dict(baseColorTexture=dict(index=base),roughnessFactor=1.,metallicFactor=0.)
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
        # The swept forelock has broad highlights; the cropped nape scatters
        # the bright window more evenly. Keep this response out of base color.
        x,y,z = xyz.transpose(2,0,1)
        forelock = smooth(.050,.115,z) * smooth(1.76,1.84,y)
        rough = .73 - .105*forelock - .025*np.clip((gray-broad)*9,-1,1)
        rough_image = Image.fromarray(np.uint8(255*rough)).resize((384,224),Image.Resampling.LANCZOS)
        orm = Image.merge('RGB',(Image.new('L',rough_image.size,255),rough_image,Image.new('L',rough_image.size)))
        pbr['metallicRoughnessTexture']=dict(index=embed_image(out,orm,'Hair roughness'))

    if not hair:
        pbr['metallicRoughnessTexture']=dict(index=rough_map)
        material['normalTexture']=dict(index=normal_map,scale=.55)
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


def refine_facial_planes(attrs, faces):
    """Shape small changes of plane visible in Ari's original portrait and turn."""
    p = attrs['POSITION']
    x, y, z = p.T.copy()
    side = np.abs(x)
    front = smooth(.092, .126, z)

    # The cheek rolls forward under the lower lid and back toward the jaw.
    # Taper before the lash margins, nostrils and lip-contact landmark.
    cheek_y = 1.734 + .11*(side-.038)
    cheek = np.exp(-((side-.046)/.021)**2 - ((y-cheek_y)/.012)**2)
    cheek *= front * (1-smooth(1.744, 1.750, y))
    p[:, 2] += .0021*cheek

    # Preserve the photographed wing span and mouth corners. Give the two
    # philtral columns and lateral nostril rims their own response to side light.
    groove = np.exp(-(x/.0034)**2) - .70*np.exp(-((side-.0052)/.0028)**2)
    philtrum = front * np.exp(-((y-1.697)/.0060)**2) * groove
    wing = front * np.exp(-((side-.017)/.0042)**2 - ((y-1.708)/.0045)**2)
    p[:, 2] += .0009*wing - .00075*philtrum

    # Blend the chin into the underside along the oblique contour. The
    # central chin, jaw width and registered neck sections are kept in place.
    corner = np.exp(-((side-.037)/.016)**2 - ((y-1.635)/.013)**2)
    corner *= smooth(.075, .109, z) * (1-smooth(.125, .141, z))
    p[:, 1] += .00145*corner
    p[:, 2] += .0010*corner

    # Digitized separately on the unwarped 8.20 s and 2.68 s profiles. Moving
    # only the bowl and inner ridge leaves the outer rim and lobe silhouette.
    ref_y = np.interp(y, STOCK_Y, PORTRAIT_Y)
    ear_displacement = np.zeros_like(x)
    for view, sign, bowl, ridge, fold in (
            ('left', 1, (605, 308), (624, 307), (616, 291)),
            ('right', -1, (640, 317), (614, 312), (626, 294))):
        center, px_per_metre, rows = VIEWS[view]
        u = center - sign*(z-AXIS_Z)*px_per_metre
        v = np.interp(ref_y, LEVELS, rows)
        def oval(center_uv, radius_u, radius_v):
            return np.exp(-((u-center_uv[0])/radius_u)**2 - ((v-center_uv[1])/radius_v)**2)
        relief = .00165*oval(ridge, 7, 19) + .00095*oval(fold, 9, 6) - .00185*oval(bowl, 12, 14)
        ear_displacement += sign * smooth(.070, .083, sign*x) * relief
    p[:, 0] += ear_displacement

    moved = (cheek + np.abs(philtrum) + wing + corner > .001) | (np.abs(ear_displacement) > 1e-6)
    neighbors = np.unique(faces[moved[faces].any(axis=1)])
    attrs['NORMAL'][neighbors] = smooth_normals(p, faces, attrs['NORMAL'])[neighbors]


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
    # The low points of the swept fringe are uneven in the front portrait.
    fringe = .0058*np.exp(-((x+.047)/.014)**2) + .0038*np.exp(-((x+.011)/.012)**2)
    nape = nape_taper(x) + .0017*np.sin(116*x+.5)
    return edge-(1-w1)*fringe+w2*nape+.0007*np.sin(25*theta)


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
    # The front reference has three overlapping waves that sweep down toward
    # Ari's temple. Model the broad ridges so their outline also reads in profile.
    sweep=y-1.820-.37*x-.007*np.sin(66*x+18*(z-.09))
    ridges=(np.exp(-(sweep/.008)**2)+.97*np.exp(-((sweep-.027)/.009)**2)
            +.78*np.exp(-((sweep-.053)/.011)**2))
    fringe=smooth(.048,.108,z)*(1-smooth(.028,.066,x))
    volume=.006+.011*crown+.015*left_wave+.0023*wave-.005*part+fringe*(.002+.0135*ridges)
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
    density=area*smooth(.003,.012,depth)*(.22+1.2*np.exp(-((depth-.018)/.015)**2))
    fringe=density*smooth(.077,.117,centre[:,2])*(1-smooth(.030,.073,centre[:,0]))
    fringe*=np.exp(-((depth-.015)/.017)**2)
    broad_locks=rng.choice(len(faces),size=26,replace=False,p=fringe/fringe.sum())
    fine_locks=rng.choice(len(faces),size=176,replace=True,p=density/density.sum())
    extra={k:[] for k in attrs}
    indices=[]
    for lock,index in enumerate(np.concatenate((broad_locks,fine_locks))):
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
        broad=lock<len(broad_locks)
        length=rng.uniform(.023,.039) if broad else rng.uniform(.010,.025)
        wave=rng.uniform(-.004,.004)
        lift=rng.uniform(.0038,.0072) if broad else rng.uniform(.0016,.0038)
        width=rng.uniform(.0015,.0031) if broad else rng.uniform(.00022,.00056)
        root_angle=np.arctan2(root[0],root[2]-AXIS_Z)
        start=len(attrs['POSITION'])+len(extra['POSITION'])
        # The root's weights keep each fine strand following its scalp triangle.
        vertex=face[np.argmax(bary)]
        for k in range(7):
            s=k/6
            arc=t*(length*s)+b*(wave*np.sin(pi*s))
            pos=root+arc+n*(lift*np.sin(pi*s)-.0006-.5*(length*s)**2/.105)
            radius=width*(1-.97*s)
            for flank in (-1,0,1):
                extra['POSITION'].append(pos+flank*b*radius+n*(1-abs(flank))*.38*radius)
                normal=n+flank*.38*b
                extra['NORMAL'].append(normal/np.linalg.norm(normal))
                # Sample a strand of the source photo along the lock. A
                # constant UV collapses the tangent frame for its normal map.
                sample=root+arc*.42+flank*b*radius
                angle=np.arctan2(sample[0],sample[2]-AXIS_Z)
                du=((angle-root_angle+pi)%(2*pi)-pi)/(2*pi)
                extra['TEXCOORD_0'].append(uv+[du,(root[1]-sample[1])/(TOP-BOTTOM)])
                for attr in ('JOINTS_0','WEIGHTS_0'):
                    extra[attr].append(attrs[attr][vertex])
            if k:
                for j in range(2):
                    a=start+3*(k-1)+j
                    indices.extend(((a,a+3,a+1),(a+1,a+3,a+4)))
    return {k:np.concatenate((v,extra[k])) for k,v in attrs.items()},np.concatenate((faces,indices))
