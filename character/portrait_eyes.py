"""Fit a portable, light-responsive pair of eyes to Ari's photographed lid margins."""
import numpy as np
from PIL import Image

from stock_surface import (EYE_MARGINS, PORTRAIT_Y, STOCK_Y, embed_image,
                           portrait_to_bind, sample_chart, smooth)


PUPILS = ((760, 317), (932, 316))
TARGETS = ('Blink', 'Focus', 'Warmth', 'LookLeft', 'LookRight', 'LookDown')
COLS, ROWS = 37, 15
TILE = 256
# The photographed upper lid travels farther than the lower lid on a blink.
LASH_FRACTION = .23


def normalize(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1.e-10)


def front_sampler(skin, faces, knots, head_joint):
    """Interpolate the same front skin and head/neck weights that border this opening."""
    p = skin['POSITION']
    region = ((p[:, 0] > knots[0] - .018) & (p[:, 0] < knots[-1] + .018) &
              (np.abs(p[:, 1] - 1.756) < .035) & (p[:, 2] > .085))
    faces = faces[region[faces].any(axis=1)]
    a, b, c = p[faces].transpose(1, 0, 2)
    ab, ac = b - a, c - a
    det = ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0]
    det[np.abs(det) < 1.e-12] = np.nan
    head = (skin['WEIGHTS_0'] * (skin['JOINTS_0'] == head_joint)).sum(axis=1)[faces]

    def sample(x, y):
        x, y = np.broadcast_arrays(x, y)
        dx = x.ravel()[:, None] - a[:, 0]
        dy = y.ravel()[:, None] - a[:, 1]
        s = (dx * ac[:, 1] - dy * ac[:, 0]) / det
        t = (dy * ab[:, 0] - dx * ab[:, 1]) / det
        z = a[:, 2] + s * ab[:, 2] + t * ac[:, 2]
        valid = (s >= -1.e-6) & (t >= -1.e-6) & (s + t <= 1.000001)
        if not np.all(valid.any(axis=1)):
            raise ValueError('Eye sample falls outside the fitted face')
        pick = (np.arange(x.size), np.argmax(np.where(valid, z, -np.inf), axis=1))
        a_w, b_w, c_w = head[pick[1]].T
        weight = a_w + s[pick] * (b_w - a_w) + t[pick] * (c_w - a_w)
        return z[pick].reshape(x.shape), weight.reshape(x.shape)
    return sample


def borders(margins, x):
    columns, upper, lower = np.asarray(margins).T
    knots, upper = portrait_to_bind(columns, upper)
    _, lower = portrait_to_bind(columns, lower)
    return np.interp(x, knots, upper), np.interp(x, knots, lower)


def portrait_colour(atlas, x, y):
    rgb = sample_chart(atlas, 0, False, .981 * x.ravel() + .0027,
                       np.interp(y.ravel(), STOCK_Y, PORTRAIT_Y))
    return rgb.reshape((*x.shape, 3))


def eye_pigment(atlas, x, y, pupil, u, v, slot):
    # The source is lit. Keep small variations in the whites and the colour
    # at the inner corner, but let the apartment light the eye just once.
    photo = portrait_colour(atlas, x, y)
    value = photo @ [.2126, .7152, .0722]
    variation = np.clip(.36 * (value - 100), -24, 17)[..., None]
    medial = u if slot == 0 else 1 - u
    corner = smooth(.74, .98, medial)[..., None]
    white = np.array([160, 151, 145]) + variation
    duct = np.array([141, 100, 90]) + variation
    sclera = white * (1 - corner) + duct * corner
    # Keep the photographed pink tissue where the tear ducts meet the lids.
    ends = np.maximum(smooth(.78, .97, medial), .65 * (1 - smooth(.02, .16, medial)))
    margin = np.maximum(1 - smooth(.02, .18, v), smooth(.80, .99, v))
    lining = np.maximum(.80 * ends, .40 * margin)[..., None]
    tissue = np.clip(.80 * photo + [30, 22, 20], [62, 41, 34], [188, 162, 150])
    sclera = sclera * (1 - lining) + tissue * lining

    # Work in bind-space millimetres so a circular iris stays circular in the
    # tapered lid UVs. Each iris has a dark rim, a brown stroma and a pupil.
    dx, dy = (x - pupil[0]) / .0072, (y - pupil[1]) / .0072
    r, angle = np.hypot(dx, dy), np.arctan2(dy, dx)
    phase = angle + slot * 1.37
    r += .012 * np.sin(7 * phase) + .007 * np.sin(13 * phase)
    fibers = (np.sin(27 * phase + 4 * r) + .55 * np.sin(47 * phase - 8 * r)
              + .28 * np.sin(79 * phase + 6 * r))
    band = smooth(.32, .52, r) * (1 - smooth(.72, .98, r))
    stroma = np.array([75, 51, 35]) + (band * (1 + .44 * fibers))[..., None] * [19, 14, 8]
    rim = smooth(.77, .98, r)[..., None]
    iris = stroma * (1 - rim) + np.array([53, 42, 35]) * rim
    opening = smooth(.33, .41, r)[..., None]
    iris = np.array([19, 17, 16]) * (1 - opening) + iris * opening
    edge = smooth(.95, 1.10, r)[..., None]
    return iris * (1 - edge) + sclera * edge


def lid_pigment(atlas, x, y, v, upper):
    rgb = portrait_colour(atlas, x, y)
    margin = smooth(.76, .99, v)[..., None]
    tint, amount = ([48, 31, 26], .25) if upper else ([138, 91, 79], .26)
    return rgb * (1 - amount * margin) + np.array(tint) * (amount * margin)


def grid_indices(rows, cols, reverse=False):
    corners = (np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)).ravel()
    a = corners[corners % cols != 0]
    b = corners[corners % cols != cols - 2]
    tris = np.concatenate((np.stack((a, a + 1, a + cols), axis=1),
                           np.stack((b + 1, b + cols + 1, b + cols), axis=1)))
    return tris[:, ::-1] if reverse else tris


def surface_normals(positions):
    n = normalize(np.cross(np.gradient(positions, axis=1), np.gradient(positions, axis=0)))
    # Each corner is a single anatomical point, shared by all rows of the rim.
    n[:, 0] = n[:, 1]
    n[:, -1] = n[:, -2]
    return np.where(n[..., 2:3] < 0, -n, n)


def texture_uv(slot, lane, u, v, lanes):
    # Leave two texels of gutter around every tile for mip filtering.
    return np.stack(((TILE * slot + 2 + u * (TILE - 5) + .5) / (2 * TILE),
                     (TILE * lane + 2 + v * (TILE - 5) + .5) / (lanes * TILE)), axis=-1)


def build_eye(slot, skin, faces, atlas, head, eye_canvas, lid_canvas, lid_roughness):
    margins = EYE_MARGINS[slot]
    pupil = portrait_to_bind(*PUPILS[slot])
    knots, _ = portrait_to_bind(np.asarray(margins)[:, 0], np.asarray(margins)[:, 1])
    ray = front_sampler(skin, faces, knots, head)
    xline = np.linspace(knots[0], knots[-1], COLS)
    vline = np.linspace(0., 1., ROWS)
    x, v = np.meshgrid(xline, vline)
    u = (x - knots[0]) / np.ptp(knots)
    yt, yb = borders(margins, xline)
    z, _ = ray(x, yb + v * (yt - yb))
    # Span the socket between the registered upper and lower margins. Clear
    # the highest underlying skin triangle, then taper the corneal dome back
    # to those margins and both corners.
    rise = (z - (z[0] + v * (z[-1] - z[0]))).max(axis=0)
    rise += .00022

    def depth(xx, yy):
        top, bottom = borders(margins, xx)
        frac = np.clip((yy - bottom) / np.maximum(top - bottom, .0001), -.18, 1.18)
        lo = np.interp(xx, xline, z[0] + rise)
        across = (xx - knots[0]) / np.ptp(knots)
        cap = .00095 * np.sin(np.pi * np.clip(frac, 0, 1)) * np.sin(np.pi * across)
        return lo + frac * np.interp(xx, xline, z[-1] - z[0]) + cap

    def optical(xx, yy):
        # The central cornea is steeper than the sclera. Its smaller optical
        # radius keeps the key reflection on the iris during a light sweep.
        dx, dy = xx - pupil[0], yy - pupil[1]
        cornea = np.exp(-(dx*dx + dy*dy) / .008**2)
        sx = np.clip(dx / .0175 * (1 + .70 * cornea) + (.06 if slot else -.06), -.91, .91)
        sy = np.clip(dy / .015 * (1 + .58 * cornea), -.68, .68)
        normal = normalize(np.stack((sx, sy, np.sqrt(np.maximum(.09, 1 - sx*sx - sy*sy))), axis=-1))
        return np.stack((xx, yy, depth(xx, yy)), axis=-1), normal

    # The lateral gaze eases out at the corners. Re-evaluate the aperture and
    # the optical depth at the new column so the white never leaves its socket.
    y = yb + v * (yt - yb)
    eye, normal = optical(x, y)
    shifts = {}
    for name, offset in [('LookLeft', .0042), ('LookRight', -.0042), ('LookDown', 0.)]:
        xx = x + offset * smooth(0, .24, u) * (1 - smooth(.76, 1, u))
        top, bottom = borders(margins, xx)
        vv = v - (.16 * 4*v*(1-v) if name == 'LookDown' else 0.)
        posed, posed_n = optical(xx, bottom + vv * (top - bottom))
        shifts[name] = (posed - eye, posed_n - normal)
    # At full closure the optical surface folds to a line behind the original
    # closed-lid skin. It cannot show through, even viewed from the temple.
    def at_lash(xx):
        top, bottom = borders(margins, xx)
        lash_y = bottom + LASH_FRACTION * (top - bottom)
        lash_z, _ = ray(xx, lash_y)
        return np.stack((xx, lash_y, lash_z - .0012), axis=-1)
    shut = at_lash(x)
    _, shut_normal = optical(x, shut[..., 1])
    shifts['Blink'] = (shut - eye, shut_normal - normal)
    _, head_w = ray(x, y)
    optic = (eye, normal, texture_uv(slot, 0, u, v, 1), head_w, grid_indices(ROWS, COLS), shifts)

    pix = np.clip((np.arange(TILE) - 2) / (TILE - 5), 0, 1)
    tu, tv = np.meshgrid(pix, pix)
    tx = knots[0] + tu * np.ptp(knots)
    top, bottom = borders(margins, tx)
    ty = bottom + tv * (top - bottom)
    eye_canvas[:, slot*TILE:(slot+1)*TILE] = eye_pigment(atlas, tx, ty, pupil, tu, tv, slot)
    lids = []
    for upper in (True, False):
        lane = 0 if upper else 1
        sign = 1 if upper else -1
        def lid_paths(xx, vv):
            top, bottom = borders(margins, xx)
            span = top - bottom
            border = top if upper else bottom
            breadth = smooth(0., .0045, span)
            outer = border + sign * (.00145 if upper else .00092) * breadth
            open_edge = border - sign * .00030 * breadth
            return outer + vv*(open_edge-outer)
        lv = np.linspace(0., 1., 6)
        lx, lv = np.meshgrid(xline, lv)
        lu = (lx - knots[0]) / np.ptp(knots)
        open_y = lid_paths(lx, lv)
        # Only the narrow rim rides the margin. The original skinned lids
        # supply the newly covered area and the complete closed portrait.
        ridge = (.00017 + .00014 * np.sin(np.pi * lv) + (.00010 if upper else 0.))
        ridge *= smooth(0., .0045, yt - yb)
        rest = np.stack((lx, open_y, depth(lx, open_y) + ridge), axis=-1)
        n = surface_normals(rest)
        _, weights = ray(lx, open_y)
        lids.append((rest, n, texture_uv(slot, lane, lu, lv, 2), weights,
                     grid_indices(len(lv), COLS, reverse=upper),
                     {'Blink': (at_lash(lx) - rest, np.zeros_like(n))}))
        region = np.s_[lane*TILE:(lane+1)*TILE, slot*TILE:(slot+1)*TILE]
        lid_canvas[region] = np.clip(lid_pigment(atlas, tx, lid_paths(tx, tv), tv, upper), 0, 255)
        lid_roughness[region] = 255*(.61 - (.13 if upper else .34)*smooth(.65, 1., tv))
    return optic, lids


def write_surface(out, name, parts, material, head, neck):
    pos = np.concatenate([part[0].reshape(-1, 3) for part in parts])
    norm = np.concatenate([part[1].reshape(-1, 3) for part in parts])
    uv = np.concatenate([part[2].reshape(-1, 2) for part in parts])
    weight = np.concatenate([part[3].ravel() for part in parts])
    ind, start = [], 0
    for p, _, _, _, faces, _ in parts:
        ind.append(faces + start)
        start += p.size // 3
    zeros = np.zeros(len(weight))
    attrs = dict(POSITION=out.accessor(pos,'VEC3',bounds=True), NORMAL=out.accessor(norm,'VEC3'),
                 TEXCOORD_0=out.accessor(uv,'VEC2'),
                 JOINTS_0=out.accessor(np.tile([head,neck,0,0],(len(pos),1)),'VEC4',5121),
                 WEIGHTS_0=out.accessor(np.stack((weight,1-weight,zeros,zeros),axis=1),'VEC4'))
    # Unused channels must retain the shared six-shape dictionary. All of
    # their zero positions and normals can use the same glTF accessor.
    zero_target = out.accessor(np.zeros_like(pos), 'VEC3', bounds=True)
    def target(rows, bounds=False):
        values = np.concatenate(rows)
        return out.accessor(values, 'VEC3', bounds=bounds) if np.any(values) else zero_target

    targets = []
    for key in TARGETS:
        ds, ns = [], []
        for rest, _, _, _, _, shifts in parts:
            delta, delta_n = shifts.get(key, (np.zeros_like(rest), np.zeros_like(rest)))
            ds.append(delta.reshape(-1, 3))
            ns.append(delta_n.reshape(-1, 3))
        targets.append(dict(POSITION=target(ds, True), NORMAL=target(ns)))
    out.mesh(name, dict(attributes=attrs,indices=out.accessor(np.concatenate(ind).reshape(-1,1),'SCALAR',5123),
                        material=material,targets=targets),extras={'targetNames':list(TARGETS)})


def add_eyes(out, skin, faces, atlas):
    names = [out.j['nodes'][j]['name'].split(':')[-1] for j in out.j['skins'][0]['joints']]
    head, neck = names.index('Head'), names.index('Neck')
    eye_canvas = np.zeros((TILE, 2*TILE, 3), dtype=np.uint8)
    lid_canvas = np.zeros((2*TILE, 2*TILE, 3), dtype=np.uint8)
    lid_roughness = np.zeros((2*TILE, 2*TILE), dtype=np.uint8)
    optics, lids = [], []
    for slot in range(2):
        surface, margins = build_eye(slot, skin, faces, atlas, head, eye_canvas, lid_canvas, lid_roughness)
        optics.append(surface)
        lids.extend(margins)
    for name, label, parts, rgb, roughness in [
        ('AriEyes', 'Dark brown iris and cornea', optics, eye_canvas, .22),
        ('AriLidRims', 'Eyelid rims and tearline', lids, lid_canvas, 1.)
    ]:
        tex = embed_image(out, Image.fromarray(rgb), label)
        pbr = dict(baseColorTexture={'index':tex}, metallicFactor=0., roughnessFactor=roughness)
        if name == 'AriLidRims':
            rough = np.zeros_like(lid_canvas)
            rough[...,0], rough[...,1] = 255, lid_roughness
            index = embed_image(out, Image.fromarray(rough), 'Lid and meniscus roughness')
            pbr['metallicRoughnessTexture'] = {'index':index}
        material = dict(name=label, pbrMetallicRoughness=pbr)
        if name == 'AriEyes':
            material['extras'] = {'lashUV': (2.5 + LASH_FRACTION * (TILE - 5)) / TILE}
        out.j['materials'].append(material)
        write_surface(out,name,parts,len(out.j['materials'])-1,head,neck)
