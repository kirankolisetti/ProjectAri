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
samples = json.loads(sample_file.read_text())
arm, = [obj for obj in scene.objects if obj.type == 'ARMATURE']
# Blender can suffix mesh objects when the glTF node becomes an empty parent.
# Read the exported set so the review supports both generations of the rig.
with model_file.open('rb') as source:
    source.seek(12)
    chunk_size = int.from_bytes(source.read(4), 'little')
    assert source.read(4) == b'JSON'
    model = json.loads(source.read(chunk_size))
expected_faces = {m['name'] for m in model['meshes']
                  if set(samples['morphs']).issubset(m.get('extras', {}).get('targetNames', []))}
faces = [obj for obj in scene.objects if obj.type == 'MESH' and obj.find_armature() == arm
         and obj.data.shape_keys and set(samples['morphs']).issubset(obj.data.shape_keys.key_blocks.keys())]
face_names = {obj.name.split('.')[0]: obj for obj in faces}
assert 'Skin' in expected_faces and expected_faces == face_names.keys(), (expected_faces, list(face_names))
skin = face_names['Skin']
# Blender preserves the Mixamo namespace separator. Three's animation tracks
# strip it when constructing the runtime bone names.
def runtime_name(name):
    return name.replace('mixamorig:', 'mixamorig', 1) if name.startswith('mixamorig:') else name


blender_names = {runtime_name(b.name): b.name for b in arm.pose.bones}
assert len(blender_names) == len(arm.pose.bones) == len(samples['bones']) == 52
assert set(samples['bones']) == blender_names.keys(), sorted(set(samples['bones']) ^ blender_names.keys())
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
                strip = track.strips[0]
                ad.action = strip.action
                if getattr(strip, 'action_slot', None) is not None:
                    ad.action_slot = strip.action_slot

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
        point = arm.matrix_world @ arm.pose.bones[blender_names[name]].head
        expected = Vector((joint[0], -joint[2], joint[1]))
        max_position_mm = max(max_position_mm, 1000*(point-expected).length)
    for face in faces:
        for name, i in samples['morphs'].items():
            max_morph = max(max_morph, abs(face.data.shape_keys.key_blocks[name].value-sample['m'][i]))
report={'blender':bpy.app.version_string,'bones':len(arm.pose.bones),'clips':clips,
        'faceMesh':skin.name, 'faceMeshes':[obj.name for obj in faces], 'morphs':list(samples['morphs']),
        'frames':len(samples['frames']),'maxHeroPositionMm':max_position_mm,'maxHeroMorphError':max_morph,
        'parents':{b.name:b.parent.name if b.parent else None for b in arm.pose.bones}}
report_file.write_text(json.dumps(report,indent=2)+'\n')
if max_position_mm>=.1 or max_morph>=.0001:
    raise RuntimeError('Blender playback differs from the live sample. See '+str(report_file))
