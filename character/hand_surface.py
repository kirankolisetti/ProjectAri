"""Bake real-time hand details onto the purchased mesh in its bind pose."""
from dataclasses import dataclass

import numpy as np


# The arm keeps a cylindrical chart through the fingertips. Separate views
# of the palm and dorsum occupy the lower half of the same 512-pixel tile.
TILE_WIDTH = 512
ARM_ROWS = 400
PLATE_WIDTH = TILE_WIDTH // 2
PLATE_ROWS = 768 - ARM_ROWS
PADDING = 8
NAIL_SIZE = ARM_ROWS // 5
NAIL_X = 8


def unit(v):
    return v / np.linalg.norm(v)


def ramp(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


@dataclass
class Digit:
    joints: np.ndarray
    direction: np.ndarray
    across: np.ndarray
    back: np.ndarray
    length: float
    width: float
    middle: float


@dataclass
class Hand:
    wrist: np.ndarray
    across: np.ndarray
    along: np.ndarray
    back: np.ndarray
    digits: list


def hand_landmarks(stock):
    rig = stock.j['skins'][0]
    inverse = np.asarray(stock.values(rig['inverseBindMatrices'])).reshape(-1,4,4).transpose(0,2,1)
    joints = np.linalg.inv(inverse)[:,:3,3]
    by_name = {stock.j['nodes'][node]['name'].split(':')[-1]: i for i,node in enumerate(rig['joints'])}
    attributes = stock.j['meshes'][0]['primitives'][0]['attributes']
    p, bone, weight = (np.asarray(stock.values(attributes[key])) for key in ('POSITION','JOINTS_0','WEIGHTS_0'))
    frames = []
    for side, sign in [('Right',-1),('Left',1)]:
        prefix = side+'Hand'
        wrist = joints[by_name[prefix]]
        along = unit(joints[by_name[prefix+'Middle1']]-wrist)
        spread = joints[by_name[prefix+'Index1']]-joints[by_name[prefix+'Pinky1']]
        across = unit(spread-along*(spread@along))
        back = sign*unit(np.cross(across,along))
        digits = []
        for name in ['Thumb','Index','Middle','Ring','Pinky']:
            ids = [by_name[prefix+name+str(i)] for i in (1,2,3)]
            pts = joints[ids]
            axis = unit(pts[2]-pts[1])
            # The thumb is opposed at rest. Its nail turns toward the outer edge.
            outward = .42*back+.82*across if name=='Thumb' else back
            dorsal = unit(outward-axis*(outward@axis))
            lateral = unit(np.cross(axis,dorsal))
            distal = p[((bone==ids[2])*weight).sum(axis=1)>.5] - pts[2]
            axial = distal@axis
            length = axial.max()
            span = distal[(axial>.28*length)&(axial<.89*length)]@lateral
            lo,hi = np.quantile(span,[.07,.93])
            digits.append(Digit(pts,axis,lateral,dorsal,length,.38*(hi-lo),(hi+lo)*.5))
        frames.append(Hand(wrist,across,along,back,digits))
    return frames


def hand_plate(p, faces, hand):
    """Assign palm, dorsal hand and distal nail faces distinct UV charts."""
    tri = p[faces]
    centre = tri.mean(axis=1)
    along = (centre-hand.wrist)@hand.along
    normals = np.cross(tri[:,1]-tri[:,0], tri[:,2]-tri[:,0])
    normals /= np.maximum(np.linalg.norm(normals,axis=1,keepdims=True),1e-12)
    facing = normals@hand.back
    chart = np.where((along>=-.004)&(np.abs(facing)>.24), 1+(facing>0).astype(int), 0)
    for i,digit in enumerate(hand.digits):
        offset = centre-digit.joints[2]
        axis, side, depth = offset@digit.direction, offset@digit.across-digit.middle, offset@digit.back
        distal = ((axis>.11*digit.length)&(axis<1.12*digit.length)&(np.abs(side)<1.7*digit.width)
                  &(depth>-.0035)&(depth<.019)&((normals@digit.back)>.15))
        chart[distal] = 5+i
    return chart


def plate_pixels(p, hand):
    # Bound the complete actual hand silhouette in one frame for both sides.
    offset = p-hand.wrist
    x = (offset@hand.across+.080)/.187
    y = (offset@hand.along+.020)/.260
    return np.column_stack((PADDING+x*(PLATE_WIDTH-2*PADDING-1),
                            PADDING+y*(PLATE_ROWS-2*PADDING-1)))


def nail_pixels(p, digit):
    offset = p-digit.joints[2]
    x = .5+(offset@digit.across-digit.middle)/(4.8*digit.width)
    y = (offset@digit.direction/digit.length+.22)/1.52
    return PADDING+np.column_stack((x,y))*(NAIL_SIZE-2*PADDING-1)


def hand_charts(hand):
    yield 1, 0, ARM_ROWS, None
    yield 2, PLATE_WIDTH, ARM_ROWS, None
    for i,digit in enumerate(hand.digits):
        yield 5+i, NAIL_X, i*NAIL_SIZE, digit


def hand_finish(p, n, rgb, hand, nail_digit):
    offset = p-hand.wrist
    x, y = offset@hand.across, offset@hand.along
    palm = ramp(.28,.78,-(n@hand.back))
    centre = np.exp(-((x+.008)/.058)**4-((y-.071)/.057)**4)*palm
    rgb = rgb.copy()
    rgb += centre[:,None]*[5.,4.8,3.3]
    # Two flexion arcs taper into the thenar and hypothenar pads.
    creases = np.zeros(len(p))
    for height, tilt, curve, width in [(.100,.16,-4.2,.039),(.078,.09,2.7,.032)]:
        depth = y-(height+tilt*x+curve*x*x)
        creases += .048*np.exp(-(depth/.00135)**2-((x+.012)/width)**4)*palm
    thenar = x-(.013+.46*(y-.037)+6.*(y-.066)**2)
    creases += .042*np.exp(-(thenar/.00135)**2-((y-.057)/.030)**4)*palm
    roughness = np.full(len(p),171.)
    for digit in hand.digits:
        axis,lateral,dorsal = digit.direction,digit.across,digit.back
        for joint in digit.joints:
            q = p-joint
            a,b,c = q@axis,q@lateral,q@dorsal
            support = np.exp(-(b/(digit.width*1.4))**4-(c/.019)**6)
            palm_facing = ramp(.35,.8,-(n@dorsal))
            back_facing = ramp(.40,.85,n@dorsal)
            arc = a-.0018*(b/digit.width)**2
            creases += support*(.075*palm_facing*np.exp(-(arc/.0011)**2)
                               +.034*back_facing*np.exp(-((arc+.0015)/.0015)**2))
        if digit is not nail_digit:
            continue
        q = p-digit.joints[2]
        length = digit.length
        side = (q@lateral-digit.middle)/digit.width
        along = (q@axis-.64*length)/(.27*length)
        outline = np.abs(side)**2.8+np.abs(along)**2.8
        # Rounded fingertip bed with a soft cuticle and a short pale free edge.
        depth = q@dorsal
        dorsal_surface = ramp(.36,.74,n@dorsal)*ramp(-.001,.002,depth)*(1-ramp(.015,.020,depth))
        bed = (1-ramp(.76,1.18,outline))*dorsal_surface
        nail_tone = rgb*[.96,.91,.90]+[21.,22.,22.]
        nail_tone += (ramp(.67,.93,along)*9.)[:,None]
        rgb += bed[:,None]*(nail_tone-rgb)
        creases += .04*np.exp(-((outline-1)/.25)**2)*(1-ramp(-.5,.35,along))*dorsal_surface
        roughness -= bed*59.  # Nail keratin reflects a tighter highlight than the finger pad.
    return np.column_stack((np.clip(rgb*(1-np.minimum(creases,.15)[:,None]),0,255),roughness))


def bake_hand_plate(attrs, faces, hand, sample_base, background, digit=None):
    """Rasterize the projection from real triangle positions and skin normals."""
    p,n = attrs['POSITION'],attrs['NORMAL']
    if digit is None:
        uv, width, height, axis = plate_pixels(p,hand), PLATE_WIDTH, PLATE_ROWS, hand.back
    else:
        uv, width, height, axis = nail_pixels(p,digit), NAIL_SIZE, NAIL_SIZE, digit.back
    positions = np.zeros((height,width,3),np.float32)
    normals = np.zeros_like(positions)
    valid = np.zeros((height,width),bool)
    # Paint the exposed face last where the thumb overlaps the palm in projection.
    if len(faces):
        front = digit is not None or np.mean(n[faces]@axis) > 0
        depth = (p[faces].mean(axis=1)-hand.wrist)@axis
        faces = faces[np.argsort(depth if front else -depth)]
    for face in faces:
        a,b,c = uv[face]
        x0,y0 = np.maximum(0,np.ceil(uv[face].min(axis=0))).astype(int)
        x1,y1 = np.minimum([width-1,height-1],np.floor(uv[face].max(axis=0))).astype(int)
        if x1<x0 or y1<y0:
            continue
        u,v = b-a,c-a
        det = u[0]*v[1]-v[0]*u[1]
        if abs(det)<1e-8:
            continue
        yy,xx = np.mgrid[y0:y1+1,x0:x1+1]
        bx,by = xx-a[0], yy-a[1]
        s,t = (bx*v[1]-by*v[0])/det, (by*u[0]-bx*u[1])/det
        inside = (s>=-1e-6)&(t>=-1e-6)&(s+t<=1.000001)
        ix,iy = xx[inside],yy[inside]
        bary = np.column_stack((1-s[inside]-t[inside],s[inside],t[inside]))
        positions[iy,ix] = bary@p[face]
        normals[iy,ix] = bary@n[face]
        valid[iy,ix] = True
    image = np.empty((height,width,4),np.uint8)
    image[:,:,:3] = background
    image[:,:,3] = 171
    xyz, normal = positions[valid], normals[valid]
    normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-9)
    image[valid] = hand_finish(xyz,normal,sample_base(xyz),hand,digit)
    # Dilate through the silhouettes as well as the spaces between fingers.
    for _ in range(PADDING):
        previous=valid.copy()
        for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
            missing=~valid & np.roll(previous,(dy,dx),(0,1))
            image[missing]=np.roll(image,(dy,dx),(0,1))[missing]
            valid|=missing
    return image
