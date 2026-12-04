"""Fit the continuous auricle to the two registered portrait profiles."""
import numpy as np
from PIL import Image, ImageFilter

from bake_portrait import LEVELS, VIEWS
from stock_surface import (AXIS_Z, PORTRAIT_Y, STOCK_Y, chart_points,
                           sample_chart, smooth, smooth_normals)


# Source pixels on the two independent 1280 by 720 profiles. The outlines,
# bifurcation, and lobules can be seen here. The canal interior cannot.
EARS = {
    'left': dict(sign=1, column=1, centre=(616,300), tilt=-.26, radius=(32,52),
        rect=(560,227,676,373), tile_x=1352,
        helix=[(613,296),(604,288),(602,277),(604,265),(610,256),(620,253),(631,257),
               (639,268),(643,281),(641,295),(636,309),(628,324),(616,336),(609,339)],
        antihelix=[(601,326),(610,323),(618,318),(624,308),(627,297),(626,285),(623,273)],
        fork=[(626,296),(621,290),(616,286),(610,282),(608,277)],
        scapha=[(630,266),(636,277),(637,289),(633,302),(626,316)],
        bowl=(608,310,12,10), fossa=(613,273,8,10), tragus=(595,301,4.8,8.2),
        antitragus=(603,326,5.3,3.7), notch=(595,321,4.8,3.8), lobe=(600,340,13,11),
        under_lobe=[(591,350),(597,350),(605,346),(614,340),(619,335)]),
    'right': dict(sign=-1, column=3, centre=(625,312), tilt=.31, radius=(37,55),
        rect=(555,232,696,386), tile_x=1868,
        helix=[(628,298),(637,291),(636,280),(631,271),(622,264),(611,262),(600,267),
               (593,277),(589,290),(591,304),(599,320),(609,334),(625,345),(641,351)],
        antihelix=[(647,338),(637,334),(629,328),(622,321),(616,312),(614,300),(614,284)],
        fork=[(615,305),(621,300),(626,295),(633,291),(636,286)],
        scapha=[(604,274),(598,284),(598,297),(604,311),(613,324)],
        bowl=(640,318,12,11), fossa=(624,281,8,10), tragus=(650,310,5.1,8.3),
        antitragus=(643,337,5.3,4), notch=(654,332,5.2,4.1), lobe=(647,354,15,12),
        under_lobe=[(657,362),(651,365),(643,365),(634,361),(626,355)])
}
# Two small gutters beside the foot islands in the existing 2048-square atlas.
# Keep the stock ear unwrap, including the skin under the rolled rim.
TILE_W, TILE_H, TILE_Y = 160, 252, 1400


def profile(p, view):
    center, ppm, rows = VIEWS[view]
    chart_y = np.interp(p[:,1], STOCK_Y, PORTRAIT_Y)
    return np.column_stack((center-EARS[view]['sign']*(p[:,2]-AXIS_Z)*ppm,
                            np.interp(chart_y, LEVELS, rows)))


def radius(uv, ear):
    u, v = (uv - ear['centre']).T
    return np.hypot((u-ear['tilt']*v)/ear['radius'][0], v/ear['radius'][1])


def oval(uv, landmark):
    u, v, w, h = landmark
    return np.exp(-((uv[:,0]-u)/w)**2-((uv[:,1]-v)/h)**2)


def ridge(uv, knots, width):
    # Round the traced polyline before measuring distance to its centreline.
    line = np.asarray(knots, dtype=float)
    for _ in range(2):
        a, b = line[:-1], line[1:]
        pairs = np.stack((.75*a+.25*b, .25*a+.75*b),axis=1)
        line = np.vstack((line[0], pairs.reshape(-1,2), line[-1]))
    dist = np.full(len(uv), np.inf)
    for a, step in zip(line[:-1], np.diff(line, axis=0)):
        delta = uv-a
        t = np.clip((delta@step)/(step@step),0,1)
        dist = np.minimum(dist, np.sum((delta-t[:,None]*step)**2, axis=1))
    return np.exp(-dist/width**2)


def triangulate(attrs, faces):
    """Split each selected shared edge on every incident face, including UV seams."""
    # Codes are AB=1, BC=2 and CA=4. Winding is retained on the transition ring.
    patterns = (((0,1,2),), ((0,3,2),(3,1,2)), ((0,1,4),(0,4,2)),
                ((1,4,3),(0,3,2),(3,4,2)), ((0,1,5),(5,1,2)),
                ((0,3,5),(3,1,2),(3,2,5)), ((2,5,4),(0,1,4),(0,4,5)),
                ((0,3,5),(3,1,4),(5,4,2),(3,4,5)))
    for _ in range(5):
        p = attrs['POSITION']
        pairs = np.stack((faces, np.roll(faces,-1,axis=1)),axis=2)
        edges, inv = np.unique(np.sort(pairs.reshape(-1,2),axis=1),axis=0,return_inverse=True)
        a,b = edges.T
        mid = (p[a]+p[b])*.5
        length = np.linalg.norm(p[a]-p[b],axis=1)
        split = np.zeros(len(mid),dtype=bool)
        for name,ear in EARS.items():
            side = (mid[:,0]*ear['sign']>.060)&(mid[:,1]>1.669)&(mid[:,1]<1.800)
            r = radius(profile(mid[side],name),ear)
            # Fine enough to resolve the tragus and the narrow trough beneath the rim.
            split[side] |= (r<1.31)&(length[side]>.0017+.0054*smooth(.82,1.31,r))
        if not np.any(split):
            break
        added = np.flatnonzero(split)
        va, vb = a[added], b[added]
        n = attrs['NORMAL']
        na, nb = n[va], n[vb]
        chord = p[vb]-p[va]
        along = lambda vec, normal: np.sum(vec*normal,axis=1,keepdims=True)*normal
        # Use the endpoint tangent planes, as on the rest of the stock skin.
        # Bounding the offset keeps the two sides of a rolled edge apart.
        correction = .20*(along(chord,nb)-along(chord,na))
        correction *= np.minimum(1, .10*length[added]/np.maximum(1e-12,np.linalg.norm(correction,axis=1)))[:,None]
        mid_normals = na+nb
        mid_normals /= np.maximum(1e-12,np.linalg.norm(mid_normals,axis=1,keepdims=True))
        mid_id = np.full(len(edges),-1)
        mid_id[added] = len(p)+np.arange(len(added))
        ids = mid_id[inv].reshape(-1,3)
        joint, weight = attrs['JOINTS_0'], attrs['WEIGHTS_0']
        bone_mid = np.zeros((len(added),4),dtype=joint.dtype)
        wt_mid = np.zeros((len(added),4),dtype=weight.dtype)
        for i,(va,vb) in enumerate(edges[added]):
            totals = {}
            for bone,w in zip(joint[[va,vb]].flat,weight[[va,vb]].flat):
                if w: totals[bone]=totals.get(bone,0)+w
            top=sorted(totals.items(),key=lambda it:(-it[1],it[0]))[:4]
            bones,weights=zip(*top)
            bone_mid[i,:len(top)]=bones
            wt_mid[i,:len(top)]=np.asarray(weights)/sum(weights)
        for attr, values in tuple(attrs.items()):
            if attr=='POSITION': extra=mid[added]+correction
            elif attr=='NORMAL': extra=mid_normals
            elif attr=='JOINTS_0': extra=bone_mid
            elif attr=='WEIGHTS_0': extra=wt_mid
            else: extra=(values[a[added]]+values[b[added]])*.5
            attrs[attr]=np.concatenate((values,extra))
        vertices=np.column_stack((faces,ids))
        codes=(ids>=0)@[1,2,4]
        faces=np.concatenate([vertices[codes==i][:,template].reshape(-1,3)
                              for i,template in enumerate(patterns)])
    return attrs,faces


def fit_ears(attrs, faces):
    attrs,faces=triangulate(attrs,faces)
    p=attrs['POSITION']
    bind_normals=smooth_normals(p,faces,attrs['NORMAL'])
    active=np.zeros(len(p),dtype=bool)
    for view,ear in EARS.items():
        sign=ear['sign']
        ids=np.flatnonzero((p[:,0]*sign>.051)&(p[:,1]>1.665)&(p[:,1]<1.800))
        ids=ids[radius(profile(p[ids],view),ear)<1.43]
        uv=profile(p[ids],view)
        blend=1-smooth(.93,1.33,radius(uv,ear))
        # The stock lower cartilage ends above the photographed lobule.
        # Ease its lower half down into the root while retaining the free edge.
        outward=smooth(.070,.085,p[ids,0]*sign)
        height=uv[:,1]-ear['centre'][1]
        drop=(.0055 if sign==1 else .0071)*smooth(-26,14,height)
        p[ids,1]-=drop*outward*blend
        if sign<0:
            p[ids,2]+=(.0035*smooth(-12,38,height)-.0035)*outward*blend
        uv=profile(p[ids],view)
        blend=1-smooth(.81,1.12,radius(uv,ear))
        # Measure the existing outer sheet at the same profile coordinate. The
        # head, the back of the pinna and its visible face can overlap in profile.
        x0,y0,x1,y1=ear['rect']
        size=np.array([x1-x0+1,y1-y0+1])
        chart=profile(p,view)-[x0,y0]
        local=(sign*p[:,0]>.05)&np.all((chart>=0)&(chart<size),axis=1)
        patch=faces[np.all(local[faces],axis=1)]
        lateral=sign*p[:,0]
        order=np.argsort(lateral[patch].mean(axis=1))
        depth,_=chart_points({'POSITION':p,'TEXCOORD_0':(chart+.5)/size},
                             patch[order],*size,lateral[:,None])
        # At an overhang the first ray hit can jump from the scalp to the
        # rim within a single texel. Filter that field before deforming a
        # continuous mesh, including where the profile has no coverage.
        kernel=np.exp(-.5*(np.arange(-8,9)/2.8)**2)
        kernel/=kernel.sum()
        image=np.dstack((depth[:,:,0],depth[:,:,0]>0))
        for axis in (0,1):
            image=np.apply_along_axis(lambda row: np.convolve(row,kernel,'same'),axis,image)
        depth=(image[:,:,:1]/np.maximum(image[:,:,1:],.001))
        surface=sample_image(depth,uv-[x0,y0])[:,0]
        behind=np.maximum(0,surface-lateral[ids])
        front=1-smooth(.001,.005,behind)
        posterior=sign*(uv[:,0]-ear['centre'][0])
        level=uv[:,1]-ear['centre'][1]
        rim=ridge(uv,ear['helix'],5.6)
        stem=ridge(uv,ear['antihelix'],4.4)
        branch=ridge(uv,ear['fork'],3.9)
        # The crura meet as a Y. Taking the envelope avoids a lump at their
        # junction. The narrow trough between them opens towards the helix.
        fork_hollow=[(620,279),(621,284),(624,291)] if sign>0 else [(625,283),(621,290),(618,297)]
        folds=(.0055*rim+.0054*np.maximum(stem,.91*branch)
               -.0025*ridge(uv,ear['scapha'],3.7)-.0023*ridge(uv,fork_hollow,3.1)
               -.0052*oval(uv,ear['bowl'])+.0054*oval(uv,ear['tragus'])
               +.0030*oval(uv,ear['antitragus'])-.0024*oval(uv,ear['notch']))
        lobe=oval(uv,ear['lobe'])
        bed=.0816+.00020*posterior-.000060*level
        target=bed+folds+.0047*lobe
        # Re-form the outward surface over the stock relief. Translate the
        # folded sheet together, then round its free lip on opposite sides.
        outer_face=smooth(-.45,.42,sign*bind_normals[ids,0])
        fit=(blend*smooth(.064,.078,lateral[ids])*(.14+.86*outer_face)
             *(1-smooth(.003,.011,behind))*(surface>.052))
        p[ids,0]+=sign*fit*(.76*np.clip(target-surface,-.011,.011)
                            +.0014*(2*front-1)*(rim+.57*lobe))
        p[ids,1]-=fit*lobe*(.0011+.0008*(1-front))
        p[ids,2]-=fit*rim*(1-front)*.0011
        active[ids]=True
    poly=faces[active[faces].any(axis=1)]
    # Relax narrow triangles on the lower rim across the original UV seams.
    # Two small passes round the lip while retaining the larger cartilage folds.
    _, first, weld = np.unique(p.round(7),axis=0,return_index=True,return_inverse=True)
    edges = np.unique(np.sort(np.stack((weld[poly],np.roll(weld[poly],-1,axis=1)),axis=2).reshape(-1,2),axis=1),axis=0)
    local = p[first].copy()
    enabled = np.zeros(len(first),dtype=bool)
    enabled[weld[active]] = True
    counts = np.bincount(edges.ravel(),minlength=len(first))
    for _ in range(2):
        total = np.zeros_like(local)
        np.add.at(total,edges[:,0],local[edges[:,1]])
        np.add.at(total,edges[:,1],local[edges[:,0]])
        local[enabled] += .30*(total[enabled]/counts[enabled,None]-local[enabled])
    p[active] = local[weld[active]]
    normals=smooth_normals(p,faces,attrs['NORMAL'])
    neighbors=np.unique(poly)
    attrs['NORMAL'][neighbors]=normals[neighbors]
    return ear_uvs(attrs,faces)


def ear_uvs(attrs, faces):
    p = attrs['POSITION']
    native = attrs.pop('STOCK_UV')
    styles = np.zeros(len(faces), dtype=int)
    cent = p[faces].mean(axis=1)
    patches = []
    for side, (view, ear) in enumerate(EARS.items(), start=1):
        idx = np.flatnonzero((cent[:,0]*ear['sign']>.052) & (cent[:,1]>1.67) & (cent[:,1]<1.80))
        idx = idx[radius(profile(cent[idx],view),ear)<1.24]
        styles[idx] = side
        ids, inverse = np.unique(faces[idx],return_inverse=True)
        uv = native[ids]
        # The native chart separates the cheek, the rear and the front of the
        # pinna. Packing that unwrap retains pigment continuity on the free rim.
        xy = 7 + (uv-uv.min(axis=0))/np.ptp(uv,axis=0)*[TILE_W-15,TILE_H-15]
        patches.append((view, p[ids], attrs['NORMAL'][ids], attrs['TEXCOORD_0'][ids],
                        xy, inverse.reshape(-1,3)))

    pairs, inv = np.unique(faces*3+styles[:,None],return_inverse=True)
    vertex, style = np.divmod(pairs,3)
    duplicate = np.r_[False,vertex[1:]==vertex[:-1]]
    dst = vertex.copy()
    dst[duplicate] = len(p)+np.arange(duplicate.sum())
    order = np.r_[np.arange(len(p)),vertex[duplicate]]
    mapped = {key:values[order] for key,values in attrs.items()}
    for side,(view,_,_,_,xy,_) in enumerate(patches,start=1):
        rows = np.flatnonzero(style==side)
        mapped['TEXCOORD_0'][dst[rows]] = (xy+[EARS[view]['tile_x']+.5,TILE_Y+.5])/2048
    return mapped, dst[inv].reshape(-1,3), patches


def sample_image(image, xy):
    """Bilinear samples in pixel coordinates at texel centres."""
    x, y = np.clip(xy,0,[image.shape[1]-1.001,image.shape[0]-1.001]).T
    i, j = x.astype(int), y.astype(int)
    dx, dy = (x-i)[:,None], (y-j)[:,None]
    return ((1-dx)*image[j,i]+dx*image[j,i+1])*(1-dy) + ((1-dx)*image[j+1,i]+dx*image[j+1,i+1])*dy


def finish_ear_material(atlas, patches, colour, orm):
    """Separate photographed pigment from light and shield the obscured side of the ear."""
    head_colour, head_orm = np.asarray(colour), np.asarray(orm)
    for view, p, n, base_uv, xy, faces in patches:
        ear = EARS[view]
        x0,y0,x1,y1 = ear['rect']
        width, height = x1-x0+1, y1-y0+1
        projected = profile(p,view)-[x0,y0]
        lateral = ear['sign']*p[:,0]
        # Paint the nearest triangles last to estimate how far each texel is
        # behind the photographed surface. Back-facing folds grade into local skin.
        by_depth = np.argsort(lateral[faces].mean(axis=1))
        photo_attrs = {'POSITION':p,'TEXCOORD_0':(projected+.5)/[width,height]}
        depth, _ = chart_points(photo_attrs,faces[by_depth],width,height,lateral[:,None])

        native_attrs = {'POSITION':p,'TEXCOORD_0':(xy+.5)/[TILE_W,TILE_H]}
        data,valid = chart_points(native_attrs,faces,TILE_W,TILE_H,np.column_stack((p,n,base_uv)))
        xyz,normal,base = np.split(data[valid],[3,6],axis=1)
        uv = profile(xyz,view)
        ahead = sample_image(depth,uv-[x0,y0])[:,0]-ear['sign']*xyz[:,0]
        visibility = (1-smooth(.001,.007,ahead))*smooth(-.42,.48,ear['sign']*normal[:,0])
        # Use the same registered crop as the visible shape. Remove fixed
        # lighting from its low frequencies and retain the fine skin colour.
        mid, ppm, rows = VIEWS[view]
        yy, xx = np.mgrid[y0:y1+1,x0:x1+1]
        heights = np.interp(yy.ravel(),rows[::-1],LEVELS[::-1])
        pixels = sample_chart(atlas,ear['column'],False,(xx.ravel()-mid)/ppm,heights)
        crop = np.uint8(pixels.reshape(height,width,3))
        broad = np.asarray(Image.fromarray(crop).filter(ImageFilter.GaussianBlur(3.4)))
        lobe = ear['lobe']
        pad = np.median(crop[((xx-lobe[0])/7)**2+((yy-lobe[1])/6)**2<1],axis=0)
        inner = radius(np.column_stack((xx.ravel(),yy.ravel())),ear).reshape(height,width)
        tone = .75*pad + .25*np.percentile(crop[inner<.86],75,axis=0)
        low = sample_image(broad,uv-[x0,y0])
        fine = np.clip(sample_image(crop,uv-[x0,y0])-low,-25,25)
        tissue = tone+(.14+.38*visibility[:,None])*(low-tone)+(.20+.36*visibility[:,None])*fine
        original = sample_image(head_colour,base*2048-.5)
        roughness = sample_image(head_orm,base*2048-.5)[:,1]
        r = radius(uv,ear)
        mix = 1-smooth(.84,1.13,r)
        image = np.empty((TILE_H,TILE_W,4),dtype=np.uint8)
        image[:,:,:3] = tone
        image[:,:,3] = 171
        image[valid,:3] = np.clip(original+mix[:,None]*(tissue-original),0,255)
        sheen = .67-.07*np.exp(-((r-.81)/.18)**2)
        image[valid,3] = roughness + mix*(255*sheen-roughness)
        for _ in range(7):
            prior = valid.copy()
            for axis, step in ((0,-1),(0,1),(1,-1),(1,1)):
                pad = ~valid & np.roll(prior,step,axis)
                image[pad] = np.roll(image,step,axis)[pad]
                valid |= pad
        offset = (ear['tile_x'],TILE_Y)
        colour.paste(Image.fromarray(image[:,:,:3]),offset)
        packed = np.zeros((TILE_H,TILE_W,3),dtype=np.uint8)
        packed[:,:,0], packed[:,:,1] = 255, image[:,:,3]
        orm.paste(Image.fromarray(packed),offset)
