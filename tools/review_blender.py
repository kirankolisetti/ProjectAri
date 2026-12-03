"""Run from Blender's Python with -- <animated.glb> <pose.json> <review.json>."""
import json
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

model_file, sample_file, report_file = map(Path, sys.argv[sys.argv.index('--')+1:])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.render.fps = 30
bpy.ops.import_scene.gltf(filepath=str(model_file))
scene = bpy.context.scene
arm = next(o for o in scene.objects if o.type == 'ARMATURE')
skin = bpy.data.objects['Skin']
samples = json.loads(sample_file.read_text())
assert set(samples['bones']) == set(arm.pose.bones.keys())
objects = list(scene.objects) + list(bpy.data.shape_keys)
tracks = sorted({tr.name for ob in objects if ob.animation_data for tr in ob.animation_data.nla_tracks})
assert len(tracks) == 6, tracks
# The importer stashes a separate action for each armature, mesh or animated root.
# Restore the matching action on every owner, including the external locomotion root.
def activate(name):
    for ob in objects:
        ad = ob.animation_data
        if not ad:
            continue
        ad.action = None
        for track in ad.nla_tracks:
            track.mute = True
            if track.name == name and track.strips:
                ad.action = track.strips[0].action

def time_at(seconds):
    value = seconds*scene.render.fps
    scene.frame_set(math.floor(value), subframe=value%1)

clips = {}
for name in tracks:
    activate(name)
    lengths = [ob.animation_data.action.frame_range[1] for ob in objects
               if ob.animation_data and ob.animation_data.action]
    for frame in [0, round(max(lengths)/2), int(max(lengths))]:
        scene.frame_set(frame)
        assert all(math.isfinite(v) for bone in arm.pose.bones for row in bone.matrix for v in row)
    clips[name] = max(lengths)/30
activate('Tumbler, sofa, sip, rise and set down')
max_position_mm = max_morph = 0.
for sample in samples['frames']:
    time_at(sample['t'])
    for name, joint in zip(samples['bones'], sample['j']):
        point = arm.matrix_world @ arm.pose.bones[name].head
        expected = Vector((joint[0], -joint[2], joint[1]))
        max_position_mm = max(max_position_mm, 1000*(point-expected).length)
    for name, i in samples['morphs'].items():
        max_morph = max(max_morph, abs(skin.data.shape_keys.key_blocks[name].value-sample['m'][i]))
report={'blender':bpy.app.version_string,'bones':len(arm.pose.bones),'clips':clips,
        'frames':len(samples['frames']),'maxHeroPositionMm':max_position_mm,'maxHeroMorphError':max_morph,
        'parents':{b.name:b.parent.name if b.parent else None for b in arm.pose.bones}}
report_file.write_text(json.dumps(report,indent=2)+'\n')
if max_position_mm>=.1 or max_morph>=.0001:
    raise RuntimeError('Blender playback differs from the live sample. See '+str(report_file))
