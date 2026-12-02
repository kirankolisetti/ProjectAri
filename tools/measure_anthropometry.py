"""Measure the shipped skin in metres. Run with the same Python environment as build_character."""
import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "character"))
from build_character import GLB
from bake_portrait import LEVELS, VIEWS
from stock_surface import PORTRAIT_Y, STOCK_Y

# Landmarks digitised on Ari's front reference, ordered by image x.
# Each column gives x, upper visible iris/sclera boundary, lower boundary.
EYES = (
    [(730,327,327),(741,317,332),(759,309,334),(773,310,332),(789,316,330),(804,324,324)],
    [(890,323,323),(907,313,329),(931,308,332),(943,309,332),(955,315,329),(966,325,325)],
)
PUPILS = [(760,317),(932,316)]


def from_portrait(px, py):
    center, ppm, rows = VIEWS['front']
    y = np.interp(py, rows[::-1], LEVELS[::-1])
    return ((px-center)/ppm-.0027)/.981, np.interp(y, PORTRAIT_Y, STOCK_Y)


class Surface:
    def __init__(self, model):
        g = GLB(model.read_bytes())
        skin = next(mesh for mesh in g.j['meshes'] if mesh['name']=='Skin')
        primitive = skin['primitives'][0]
        self.positions = np.array(g.values(primitive['attributes']['POSITION']))
        self.faces = np.array(g.values(primitive['indices'])).reshape(-1,3)
        self.weights = np.array(g.values(primitive['attributes']['WEIGHTS_0']))
        self.bones = np.array(g.values(primitive['attributes']['JOINTS_0']))
        self.parents = {child: n for n,node in enumerate(g.j['nodes']) for child in node.get('children',[])}
        self.node_ids = list(g.j['skins'][0]['joints'])
        self.anatomy = skin['extras']['anatomy']
        self.scale = self.anatomy['scale']
        a = g.j['accessors'][primitive['targets'][skin['extras']['targetNames'].index('Blink')]['POSITION']]
        sparse = a['sparse']
        ix = np.frombuffer(g.view_data(sparse['indices']['bufferView']),dtype='<u2')
        self.blink = np.zeros_like(self.positions)
        self.blink[ix] = np.frombuffer(g.view_data(sparse['values']['bufferView']),dtype='<f4').reshape(-1,3)
        rig = g.j['skins'][0]
        invbind = np.array(g.values(rig['inverseBindMatrices'])).reshape(-1,4,4).transpose(0,2,1)
        self.joints = {g.j['nodes'][idx]['name'].split(':')[-1].replace('Neutral_',''): m[:3,3]
                       for idx,m in zip(rig['joints'],np.linalg.inv(invbind))}

    def pose(self, directions):
        """Pose joints in model space and evaluate the exported linear blend weights."""
        names=list(self.joints)
        joint=np.array(list(self.joints.values()))
        posed=joint.copy()
        rotation=np.tile(np.eye(3),(len(names),1,1))
        for i,name in enumerate(names):
            parent_id=self.parents.get(self.node_ids[i])
            if parent_id in self.node_ids:
                parent=self.node_ids.index(parent_id)
                posed[i]=posed[parent]+rotation[parent]@(joint[i]-joint[parent])
                rotation[i]=rotation[parent]
            if name not in directions:
                continue
            child,axis=directions[name]
            if child is None:  # Plant the foot in its authored neutral orientation.
                rotation[i]=np.eye(3)
                continue
            initial=self.joints[child]-joint[i]
            initial/=np.linalg.norm(initial)
            axis=np.array(axis,dtype=float)
            axis/=np.linalg.norm(axis)
            x,y,z=np.cross(initial,axis)
            skew=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
            rotation[i]=np.eye(3)+skew+skew@skew/(1+initial@axis)
        per_bone=np.einsum('nkij,nkj->nki',rotation[self.bones],
                          self.positions[:,None,:]-joint[self.bones])+posed[self.bones]
        return (per_bone*self.weights[:,:,None]).sum(axis=1),dict(zip(names,posed))

    def marker(self, px, py):
        xy = np.array(from_portrait(px,py))*self.scale
        tri = self.positions[self.faces]
        a = tri[:,0,:2]
        ab, ac, ap = tri[:,1,:2]-a, tri[:,2,:2]-a, xy-a
        def cross(u,v):
            return u[:,0]*v[:,1]-u[:,1]*v[:,0]
        det = cross(ab,ac)
        det[np.abs(det)<1e-14] = np.nan
        u,v = cross(ap,ac)/det,cross(ab,ap)/det
        weights = np.column_stack((1-u-v,u,v))
        depth = (weights*tri[:,:,2]).sum(axis=1)
        valid = np.all(weights>=-1e-8,axis=1) & (depth>0)
        if not valid.any():
            raise ValueError(f'No front skin at portrait pixel {(px,py)}')
        face = np.argmax(np.where(valid,depth,-np.inf))
        return self.faces[face], weights[face]

    def point(self, px, py, blink=0.0):
        face, weights = self.marker(px,py)
        return weights @ (self.positions[face]+blink*self.blink[face])

    def section(self, center, normal=(0,1,0)):
        """Intersect actual triangles. Select the closed loop nearest this axis."""
        tri = self.positions[self.faces]
        d = (tri-center) @ normal
        take = (d.min(axis=1)<0) & (d.max(axis=1)>=0)
        tri,d = tri[take],d[take]
        links,points = {},{}
        for coords,dist in zip(tri,d):
            ends = []
            for i,j in ((0,1),(1,2),(2,0)):
                if (dist[i]<0) != (dist[j]<0):
                    t=dist[i]/(dist[i]-dist[j])
                    pt=coords[i]+t*(coords[j]-coords[i])
                    key=tuple(np.rint(pt*1e6).astype(int))
                    points[key]=pt
                    ends.append(key)
            if len(ends)==2 and ends[0]!=ends[1]:
                a,b=ends
                links.setdefault(a,set()).add(b)
                links.setdefault(b,set()).add(a)
        loops=[]
        remaining=set(links)
        while remaining:
            start=remaining.pop()
            stack=[start]
            group={start}
            while stack:
                for v in links[stack.pop()]:
                    if v not in group:
                        stack.append(v)
                        group.add(v)
                        remaining.discard(v)
            if not all(len(links[v])==2 for v in group):
                continue
            vertices=np.array([points[v] for v in group])
            length=sum(np.linalg.norm(points[a]-points[b]) for a in group for b in links[a] if a<b)
            loops.append((np.linalg.norm((vertices.min(0)+vertices.max(0))*.5-center),length,vertices))
        if not loops:
            raise ValueError(f'No closed surface at {center}')
        _, length, vertices=min(loops,key=lambda item:item[0])
        return length,vertices


def measurements(surface):
    s=surface
    mm=lambda a,b: round(float(np.linalg.norm(a-b))*1000,2)
    eyes=[]
    for side,eye in enumerate(EYES):
        open_y,closed_y,closed_3d=[],[],[]
        for px,top,bottom in eye[1:-1]:
            for weight,store in [(0,open_y),(1,closed_y)]:
                hi,lo=s.point(px,top,weight),s.point(px,bottom,weight)
                store.append(round(abs(float(hi[1]-lo[1]))*1000,2))
                if weight:
                    closed_3d.append(mm(hi,lo))
        corners=[s.point(*c[:2]) for c in (eye[0],eye[-1])]
        outer,inner=corners if side==0 else corners[::-1]
        angle=np.degrees(np.arctan2(outer[1]-inner[1],abs(outer[0]-inner[0])))
        eyes.append(dict(outer_corner_inclination_deg=round(angle,2),width_frontal_mm=round(abs(s.point(*eye[-1][:2])[0]-s.point(*eye[0][:2])[0])*1000,2),
                         open_height_mm=max(open_y),closed_vertical_gap_mm=max(closed_y),
                         closed_surface_gap_mm=max(closed_3d)))
    sole = s.positions[:,1].min()
    stats={}
    for key,height in [('upper_neck',1.50),('chest',1.23),('waist',1.02),('seat',.88)]:
        length,verts=s.section(np.array([0.,height+sole,.01]))
        stats[key]={'height_cm':height*100,'girth_cm':round(length*100,2),
                    'breadth_cm':round(np.ptp(verts[:,0])*100,2),'depth_cm':round(np.ptp(verts[:,2])*100,2)}
    feet={}
    for key,sign in [('right',-1),('left',1)]:
        ft=s.positions[(s.positions[:,1]<sole+.07)&(s.positions[:,0]*sign>0)]
        feet[key]=round(np.ptp(ft[:,2])*100,2)
    pupils=[s.point(*p) for p in PUPILS]
    # Independent registered widths on ten rows with both neck edges exposed.
    rows=[(580,708,979),(590,707,980),(600,707,979),(610,703,980),(615,696,982),
          (620,688,987),(625,680,993),(630,670,1001),(635,661,1009),(640,653,1017)]
    errors=[]
    for py,left,right in rows:
        x0,y=from_portrait(left,py)
        x1,_=from_portrait(right,py)
        _,v=s.section(np.array([0.,y*s.scale,.01]))
        errors.append((np.ptp(v[:,0])-(x1-x0)*s.scale)*1000)
    # Visible reference prominence with a 5 mm inferior offset along the neck.
    axis=s.joints['Head']-s.joints['Neck']
    axis/=np.linalg.norm(axis)
    tape=s.point(853,654)-.005*axis
    center=np.array([0.,tape[1]+(tape[2]-.017)*axis[2]/axis[1],.017])
    girth,_=s.section(center,axis)
    segments={}
    for label,start,end,t in [('upper_arm','Arm','ForeArm',.5),('forearm','ForeArm','Hand',.5),
                               ('wrist','ForeArm','Hand',.95),('thigh','UpLeg','Leg',.5),('calf','Leg','Foot',1/3)]:
        a,b=s.joints['Left'+start],s.joints['Left'+end]
        d=b-a
        length,verts=s.section(a+t*d,d/np.linalg.norm(d))
        segments[label]=dict(joint_segment_cm=round(np.linalg.norm(d)*100,2),girth_cm=round(length*100,2))
    # Bench diagnostic, upright torso, thighs level and shanks vertical. Fit the
    # plane from underneath to the posterior bare skin over the supported area.
    right_angle={}
    for side in ['Left','Right']:
        right_angle[side+'UpLeg']=(side+'Leg',[0,0,1])
        right_angle[side+'Leg']=(side+'Foot',[0,-1,0])
        right_angle[side+'Foot']=(None,None)
    seated,joints=s.pose(right_angle)
    p=s.positions
    hip=s.joints['LeftUpLeg'][1]
    posterior=(np.abs(p[:,0])<.20)&(p[:,1]>hip-.32)&(p[:,1]<hip+.12)
    support=posterior&(seated[:,2]<joints['LeftLeg'][2]-.045)
    rest_y=seated[support,1].min()
    foot=seated[(p[:,1]-sole)<.07,1].min()
    seated_metrics=dict(scalp_to_support_cm=round((seated[:,1].max()-rest_y)*100,2),
                        floor_to_support_cm=round((rest_y-foot)*100,2))
    # Arms hang vertically; select only the upper half of the humerus for outer deltoids.
    down={side+arm:(side+end,[0,-1,0]) for side in ('Left','Right')
          for arm,end in [('Arm','ForeArm'),('ForeArm','Hand')]}
    relaxed,joints=s.pose(down)
    shoulder=s.joints['LeftArm']
    axis=s.joints['LeftForeArm']-shoulder
    mirrored=p.copy()
    mirrored[:,0]=np.abs(mirrored[:,0])
    along=(mirrored-shoulder)@axis/(axis@axis)
    cap=(along>-.27)&(along<.48)&(np.linalg.norm(mirrored-shoulder,axis=1)<.17)
    shoulder_breadth=np.ptp(relaxed[cap,0])
    # Surface points lateral to the rig centers; these are repeatable suit markers.
    # The purchased surface does not independently identify the bony tips.
    lateral=[]
    for joint_name in ['LeftLeg','LeftFoot']:
        anchor=s.joints[joint_name]
        band=p[(np.abs(p[:,1]-anchor[1])<.004)&(np.abs(p[:,2]-anchor[2])<.019)]
        lateral.append(band[np.argmax(band[:,0])])
    # External scalp envelopes, without the hair material or the pinnae.
    pupil_y=np.mean([pupil[1] for pupil in pupils])
    upper_scalp=p[p[:,1]>pupil_y+.025]
    rear=p[(np.abs(p[:,0])<.015)&(p[:,1]>pupil_y-.025)]
    brow=s.point(850,281)
    scalp_width=np.ptp(upper_scalp[:,0])*1000
    scalp_depth=(brow[2]-rear[:,2].min())*1000
    # Visible ear extents on each registered profile. The horizontal camera
    # coordinate is bind-space depth in these side views. Height passes through
    # the same piecewise registration used to paint the model.
    ears={}
    for view,px0,px1,top,bottom in [('left',584,652,249,352),('right',582,670,257,367)]:
        center,ppm,rows=VIEWS[view]
        chart_y=np.interp([top,bottom],rows[::-1],LEVELS[::-1])
        y=np.interp(chart_y,PORTRAIT_Y,STOCK_Y)
        ears[view]=dict(visible_height_mm=round(abs(y[0]-y[1])*s.scale*1000,2),
                        visible_width_mm=round((px1-px0)/ppm*s.scale*1000,2))
    return dict(outer_scalp_envelope_mm={'breadth':round(scalp_width,2),'brow_to_occiput':round(scalp_depth,2)},
                registered_visible_ear_extents_mm=ears,neck_reference_width_rms_mm=round(float(np.sqrt(np.mean(np.square(errors)))),2),
                estimated_larynx_below_oblique_girth_cm=round(girth*100,2),segments=segments,
                shoulder_joint_breadth_cm=round((shoulder[0]-s.joints['RightArm'][0])*100,2),
                relaxed_outer_deltoid_breadth_cm=round(shoulder_breadth*100,2),
                lateral_knee_to_ankle_surface_proxy_cm=round(np.linalg.norm(lateral[0]-lateral[1])*100,2),
                knee_ankle_joint_heights_cm=[round((s.joints['Left'+bone][1]-sole)*100,2) for bone in ('Leg','Foot')],
                hard_seat_right_angle=seated_metrics,
                facial_widths_frontal_mm={label:round(abs(s.point(*a)[0]-s.point(*b)[0])*1000,2)
                  for label,a,b in [('mouth',(784,487),(924,487)),('alar',(798,416),(904,416)),
                                    ('inner_canthi',(804,324),(890,323)),('outer_canthi',(730,327),(966,325))]},
                stature_cm=round(np.ptp(s.positions[:,1])*100,3),sections=stats,
                feet_length_cm=feet,eyes_image_order=eyes,
                pupil_separation_frontal_mm=round(abs(pupils[0][0]-pupils[1][0])*1000,2),
                pupil_height_cm=round(((pupils[0][1]+pupils[1][1])/2-sole)*100,2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model',type=Path)
    parser.add_argument('--check',action='store_true',help='Check the personal portrait fit and full-blink performance')
    args=parser.parse_args()
    metrics=measurements(Surface(args.model))
    print(json.dumps(metrics,indent=2))
    if args.check:
        assert abs(metrics['stature_cm']-172.72)<.01,'Barefoot target changed'
        assert metrics['neck_reference_width_rms_mm']<3,'Registered neck silhouette exceeds 3 mm RMS'
        assert all(e['closed_surface_gap_mm']<.5 and e['open_height_mm']>8
                   for e in metrics['eyes_image_order']),'Painted lid margin closure or open aperture regressed'
