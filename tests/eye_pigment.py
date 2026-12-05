"""Compare the exported open eyes with the registered frontal portrait."""
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from measure_anthropometry import EYES, GLB, Surface
from stock_surface import reference_colour


def check(model):
    glb = GLB(model.read_bytes())
    skin = next(mesh for mesh in glb.j['meshes'] if mesh['name'] == 'Skin')
    primitive = skin['primitives'][0]
    material = glb.j['materials'][primitive['material']]
    assert not any(material.get('emissiveFactor', [0, 0, 0]))
    base = material['pbrMetallicRoughness']['baseColorTexture']['index']
    image = glb.j['images'][glb.j['textures'][base]['source']]
    texture = np.array(Image.open(io.BytesIO(glb.view_data(image['bufferView']))).convert('RGB'))
    atlas = np.asarray(Image.open(ROOT / 'assets/ari-portrait-turn.jpg').convert('RGB'))
    surface = Surface(model)
    uv = np.array(glb.values(primitive['attributes']['TEXCOORD_0']))
    height, width = texture.shape[:2]
    luma = np.array([.2126, .7152, .0722])

    for side, outline in enumerate(EYES):
        # Both photographed lid margins must converge in depth as well as height.
        for blink in (0, .5, 1):
            gaps = [np.linalg.norm(surface.point(x, a, blink) - surface.point(x, b, blink))
                    for x, a, b in outline[1:-1]]
            if blink == 0:
                open_gap = max(gaps)
                assert open_gap > .008
            elif blink == .5:
                assert .4*open_gap < max(gaps) < .6*open_gap, 'Incomplete half blink'
            else:
                assert max(gaps) < .0005, 'Eye remains open at full blink'

        columns, top, bottom = np.array(outline).T
        x = np.linspace(columns[0]+3, columns[-1]-3, 23)
        hi, lo = np.interp(x, columns, top), np.interp(x, columns, bottom)
        positions, colours = [], []
        for y in hi + np.linspace(.16, .84, 7)[:, None] * (lo-hi):
            for px, py in zip(x, y):
                triangle, weights = surface.marker(px, py)
                positions.append(weights @ surface.positions[triangle] / surface.scale)
                u, v = weights @ uv[triangle]
                colours.append(texture[int(v*height), int(u*width)])
        source = reference_colour(atlas, np.array(positions), False)
        observed = np.array(colours) @ luma
        target = source @ luma
        # Skin has a gentle exposure correction. A single gain permits it
        # while preserving the iris edge, sclera and small light reflections.
        gain = (observed @ target) / (target @ target)
        error = np.sqrt(np.mean((observed - gain*target)**2))
        correlation = np.corrcoef(target, observed)[0, 1]
        print(f'Eye {side+1} portrait correlation {correlation:.3f}, RMS {error:.2f} / 255, gain {gain:.2f}')
        assert .85 < gain < 1.35 and correlation > .94 and error < 11, 'Painted eye lost its reference detail'

    # An opaque overlay can hide a correctly baked eye in the actual scene.
    assert not any(node.get('name') in ('AriEyes', 'AriLidRims') and 'mesh' in node
                   for node in glb.j['nodes']), 'An extra surface covers the published eye'


if __name__ == '__main__':
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'character/ari.glb')
