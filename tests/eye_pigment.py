"""Check the pupil, brown iris and sclera in the model's exported base colour."""
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from measure_anthropometry import GLB, PUPILS, from_portrait


def check(model):
    g = GLB(model.read_bytes())
    skin = next(mesh for mesh in g.j['meshes'] if mesh['name'] == 'Skin')
    primitive = next(mesh for mesh in g.j['meshes'] if mesh['name'] == 'AriEyes')['primitives'][0]
    material = g.j['materials'][primitive['material']]
    assert not any(material.get('emissiveFactor', [0, 0, 0])), 'The eyes must respond to scene lighting'
    pbr = material['pbrMetallicRoughness']
    image = g.j['images'][g.j['textures'][pbr['baseColorTexture']['index']]['source']]
    pixels = np.array(Image.open(io.BytesIO(g.view_data(image['bufferView']))).convert('RGB'))

    # Sample triangle centres through the exported UVs. Look up the reference
    # pupil in bind space, so the test remains independent of tile resolution.
    triangles = np.array(g.values(primitive['indices'])).reshape(-1, 3)
    attrs = primitive['attributes']
    xy = np.array(g.values(attrs['POSITION']))[triangles, :2].mean(axis=1) / skin['extras']['anatomy']['scale']
    uv = np.array(g.values(attrs['TEXCOORD_0']))[triangles].mean(axis=1)
    height, width = pixels.shape[:2]
    rgb = pixels[(uv[:, 1]*height).astype(int), (uv[:, 0]*width).astype(int)].astype(float)
    for eye, reference in enumerate(PUPILS):
        radius_mm = 1000 * np.linalg.norm(xy - from_portrait(*reference), axis=1)
        # Ignore mixed pixels along the pupil boundary, corneal rim and eyelids.
        interior = (uv[:, 1] > .20) & (uv[:, 1] < .79)
        regions = [radius_mm < 1.8, (radius_mm > 3.6) & (radius_mm < 5.6),
                   (radius_mm > 9.0) & (radius_mm < 12.0)]
        samples = [rgb[interior & region] for region in regions]
        assert all(len(sample) >= 5 for sample in samples), 'Missing registered eye samples'
        pupil, iris, white = [np.median(sample, axis=0) for sample in samples]
        p, i, w = np.array([pupil, iris, white]) @ [.2126, .7152, .0722]
        print(f'Eye {eye+1} median sRGB luma (0–255): pupil {p:.1f}, iris {i:.1f}, sclera {w:.1f}')
        assert i - p > 25 and w - i > 48, 'Eye pigment loses separation before lighting'
        assert iris[0] > iris[1] > iris[2] and w < 205, 'Check brown iris and natural scleral colour'


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'character/ari.glb')
