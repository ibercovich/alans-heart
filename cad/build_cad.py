#!/usr/bin/env python3
"""Generate the printable parts for the pneumatic beating heart.

Outputs (STL, millimetres) in --out:
  mold_anterior.stl   mold half on the front (anterior) side of the heart
  mold_posterior.stl  mold half on the back (posterior) side
  core.stl            hollow core that forms the air chamber, with its shaft
  aortic_plug.stl     barbed plug that seals the aorta and takes the air tube
  heart_reference.stl the silicone heart the mold produces (not for printing)

Geometry source: BodyParts3D (c) The Database Center for Life Science,
licensed under CC Attribution-Share Alike 2.1 Japan. The generated parts are
derivatives and carry the same licence.

All modelling is done on signed-distance fields sampled on a voxel grid, which
keeps offsets, boolean operations and the open source meshes robust.

Run:  pip install -r requirements.txt && python build_cad.py
      (about 2 minutes and 7 GB of memory; add --pitch 1.0 for a 15-second draft)
"""
from __future__ import annotations

import argparse
import os
import sys
import urllib.request

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage as ndi
from skimage import measure

# --------------------------------------------------------------------------
# Parameters (millimetres)
# --------------------------------------------------------------------------
SCALE = 1.00          # 1.0 = life-size adult male heart as scanned
WALL = 13.0           # thinnest silicone wall around the air chamber
CHAMBER_R = 28.0      # air chamber is a rounded spindle of this radius along the heart's long axis
CHAMBER_SHIFT = 8.0   # spindle moved this far toward the front wall, where the beat should show
AORTA_R = 16.5        # the exposed aorta is straightened to a cylinder of at least this radius
AORTA_EXT = 16.0      # the aorta stub is extended this far beyond the scanned vessel
PULM_STUB = 26.0      # scanned pulmonary trunk length used beyond the pulmonary valve
PULM_EXT = 14.0       # the trunk stub is extended straight by this much (the scan forks early)
AORTA_FREE = 21.0     # top part of the aorta stub kept clear of neighbouring vessels
AORTA_GAP = 3.5       # width of that clearance
SHAFT_R = 12.0        # largest core shaft radius = aortic lumen radius (reduced to fit the aorta)
AORTA_WALL = 4.0      # silicone wall left around the aortic lumen
SHELL_T = 4.0         # mold shell thickness
FLANGE_T = 5.0        # flange thickness of each mold half
FLANGE_OUT = 17.0     # flange reach beyond the heart surface
BOLT_OFFSET = 11.0    # bolt circle distance from the heart surface
BOLT_R = 2.25         # M4 clearance
BOLT_SPACING = 40.0
KEY_R = 3.0           # registration bump radius
FIT = 0.15            # clearance between mating printed parts
RIM = 4.0             # mold wall continues this far above the cut vessels
POUR_MARGIN = 1.0     # the space above the pour opening is kept clear, this much wider than it
CLAMP_Z0 = 12.0       # shaft clamp block, heights above the vessel cut plane
CLAMP_Z1 = 34.0
SHAFT_TOP = 46.0      # shaft end above the vessel cut plane
CORE_SKIN = 3.0       # wall thickness of the hollow core
SHAFT_FLAT = 2.5      # depth of the anti-rotation flat on the shaft
FOOT_HALF_X = 45.0    # foot plate half-sizes
FOOT_HALF_Y = 34.0
VENT_R = 1.25
VENT_MIN_ML = 0.05    # trapped-air pockets smaller than this get no vent
VENT_PASSAGE = 1.5    # air is assumed unable to escape through gaps narrower than twice this
VENT_MAX = 14

BASE_URL = ("https://raw.githubusercontent.com/Kevin-Mattheus-Moerman/"
            "BodyParts3D/main/assets/BodyParts3D_data/stl/")
WALL_ID = "FMA7274"                     # wall of heart (closed muscle shell)
SOLID_VESSELS = ["FMA3736", "FMA4720"]  # ascending aorta, superior vena cava
PULM_ARTERY_ID = "FMA66326"             # pulmonary artery tree (open hollow tube)
PULM_VALVE_ID = "FMA7246"               # marks where the pulmonary trunk starts
PULM_TRUNK_LEN = 60.0                   # path length of artery wall used to model the trunk
AO_PITCH = 2.0                          # resolution of the enclosure test
AO_DIRECTIONS = 64
AO_THRESHOLD = 0.86                     # fraction of blocked directions = "inside"
SURFACE_VESSELS = ["FMA3818", "FMA3895", "FMA3802", "FMA4685", "FMA3840nsn",
                   "FMA3862nsn", "FMA4707", "FMA4713", "FMA71567", "FMA76751"
                   ]                    # coronary arteries and cardiac veins
AORTA_ID = "FMA3736"
ANTERIOR = np.array([0.0, -1.0, 0.0])   # BodyParts3D: -y is the front of the body

B3 = np.ones((3, 3, 3), bool)


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
def log(*a):
    print(*a, flush=True)


def fetch_sources(src):
    os.makedirs(src, exist_ok=True)
    ids = [WALL_ID, *SOLID_VESSELS, PULM_ARTERY_ID, PULM_VALVE_ID, *SURFACE_VESSELS]
    for i in ids:
        p = os.path.join(src, i + ".stl")
        if not os.path.exists(p):
            log("downloading", i)
            urllib.request.urlretrieve(BASE_URL + i + ".stl", p)


def load(src, i):
    return trimesh.load(os.path.join(src, i + ".stl"), process=True)


def outside_of(solid):
    """Voxels connected to the grid border through empty space."""
    lab, _ = ndi.label(~solid)
    border = np.unique(np.concatenate([
        lab[0].ravel(), lab[-1].ravel(), lab[:, 0].ravel(), lab[:, -1].ravel(),
        lab[:, :, 0].ravel(), lab[:, :, -1].ravel()]))
    return np.isin(lab, border[border != 0])


def largest_component(mask):
    lab, n = ndi.label(mask)
    if n <= 1:
        return mask
    sizes = ndi.sum(mask, lab, index=np.arange(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


def signed_distance(solid, pitch):
    """Negative inside, positive outside, in millimetres."""
    return ((ndi.distance_transform_edt(~solid) - ndi.distance_transform_edt(solid))
            * pitch).astype(np.float32)


def closing(solid, r, pitch):
    """Morphological closing with a ball of radius r (mm), holes sealed."""
    grown = ndi.distance_transform_edt(~solid) * pitch <= r
    out = outside_of(grown)
    return ndi.distance_transform_edt(~out) * pitch > r


def enclosure_fraction(solid, pitch, coarse_pitch, n_dir):
    """For every voxel: fraction of directions in which a ray hits `solid`.

    Heart chambers and vessel lumens are open to the outside only through
    narrow orifices, so they score close to 1; free space outside scores
    around 0.5 or less. Evaluated on a coarse grid, returned on the fine one.
    """
    f = max(1, int(round(coarse_pitch / pitch)))
    pad = [(0, (-n) % f) for n in solid.shape]
    sp = np.pad(solid, pad)
    c = sp.reshape(sp.shape[0] // f, f, sp.shape[1] // f, f, sp.shape[2] // f, f).any(axis=(1, 3, 5))
    c = ndi.binary_dilation(c, B3)                      # seal thin sheets against sampling leaks
    n = int(np.ceil(np.linalg.norm(c.shape))) + 2
    ctr_in = (np.array(c.shape) - 1) / 2.0
    ctr_out = np.array([(n - 1) / 2.0] * 3)
    acc = np.zeros(c.shape, np.float32)
    cf = c.astype(np.float32)
    k = np.arange(n_dir) + 0.5
    phi = np.arccos(1 - 2 * k / n_dir)
    theta = np.pi * (1 + 5 ** 0.5) * k
    dirs = np.stack([np.cos(theta) * np.sin(phi), np.sin(theta) * np.sin(phi), np.cos(phi)], axis=1)
    for d in dirs:
        u = np.cross(d, [1.0, 0, 0] if abs(d[0]) < 0.9 else [0, 1.0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(d, u)
        A = np.stack([u, v, d], axis=1)                 # output index -> input offset
        rot = ndi.affine_transform(cf, A, offset=ctr_in - A @ ctr_out, output_shape=(n, n, n), order=1)
        blocked = np.maximum.accumulate(rot[:, :, ::-1], axis=2)[:, :, ::-1]
        acc += ndi.affine_transform(blocked, A.T, offset=ctr_out - A.T @ ctr_in, output_shape=c.shape, order=1)
    acc /= n_dir
    fine = ndi.zoom(acc, f, order=1)
    return fine[:solid.shape[0], :solid.shape[1], :solid.shape[2]]


class Grid:
    def __init__(self, lo, shape, pitch):
        self.lo = np.asarray(lo, float)
        self.shape = tuple(int(s) for s in shape)
        self.pitch = float(pitch)

    def axes(self):
        return [self.lo[k] + (np.arange(self.shape[k]) + 0.5) * self.pitch for k in range(3)]

    def ogrid(self):
        x, y, z = self.axes()
        return (x[:, None, None].astype(np.float32), y[None, :, None].astype(np.float32),
                z[None, None, :].astype(np.float32))

    def index(self, p):
        return np.floor((np.asarray(p) - self.lo) / self.pitch).astype(int)

    def coords(self, mask):
        return self.lo + (np.argwhere(mask) + 0.5) * self.pitch


def surface_voxels(mesh, g: Grid):
    occ = np.zeros(g.shape, bool)
    n = int(mesh.area / g.pitch ** 2 * 12) + 1000
    pts, _ = trimesh.sample.sample_surface(mesh, n, seed=1)
    pts = np.vstack([pts, mesh.vertices])
    ijk = np.floor((pts - g.lo) / g.pitch).astype(int)
    ijk = ijk[np.all((ijk >= 0) & (ijk < np.array(g.shape)), axis=1)]
    occ[ijk[:, 0], ijk[:, 1], ijk[:, 2]] = True
    return occ


def fill_closed(mesh, g: Grid):
    """Solid voxelisation of a closed mesh (pinholes sealed by one voxel)."""
    s = ~outside_of(ndi.binary_dilation(surface_voxels(mesh, g), B3))
    return ndi.binary_erosion(s, B3)


def shaded_views(solid, path, scale=1):
    """Six orthographic depth-shaded views of a boolean volume."""
    tiles = []
    for ax in range(3):
        for flip in (False, True):
            s = np.moveaxis(solid, ax, 0)
            if flip:
                s = s[::-1]
            hit = s.any(axis=0)
            depth = np.where(hit, s.argmax(axis=0), s.shape[0]).astype(np.float32)
            gy, gx = np.gradient(ndi.gaussian_filter(depth, 1.0))
            nrm = np.dstack([-gx, -gy, np.ones_like(gx)])
            nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
            light = np.array([-0.45, -0.55, 0.7])
            light /= np.linalg.norm(light)
            sh = np.clip((nrm * light).sum(axis=2), 0, 1) * 0.85 + 0.15
            tiles.append(np.rot90(np.where(hit, sh * 255, 18).astype(np.uint8)))
    h = max(t.shape[0] for t in tiles)
    w = max(t.shape[1] for t in tiles)
    canvas = np.full((2 * h, 3 * w), 18, np.uint8)
    for k, t in enumerate(tiles):
        r, c = k % 2, k // 2
        canvas[r * h:r * h + t.shape[0], c * w:c * w + t.shape[1]] = t
    im = Image.fromarray(canvas)
    if scale != 1:
        im = im.resize((int(canvas.shape[1] * scale), int(canvas.shape[0] * scale)))
    im.save(path)


# --------------------------------------------------------------------------
# Stage A: watertight outer hull of the heart, in body coordinates
# --------------------------------------------------------------------------
def build_hull(src, pitch, preview_dir=None):
    wall_mesh = load(src, WALL_ID)
    lo = wall_mesh.bounds[0] - 34.0
    hi = wall_mesh.bounds[1] + 34.0
    hi[2] += 20.0
    g = Grid(lo, np.ceil((hi - lo) / pitch), pitch)
    log("body grid", g.shape, f"{np.prod(g.shape) / 1e6:.1f} M voxels")

    wall = fill_closed(wall_mesh, g)
    log(f"  wall muscle volume {wall.sum() * pitch ** 3 / 1000:.0f} mL")
    d_wall = ndi.distance_transform_edt(~wall) * pitch

    # ascending aorta: straight-line fit through its slice centroids
    aorta = fill_closed(load(src, AORTA_ID), g)
    pts = g.coords(aorta)
    z0, z1 = pts[:, 2].min(), pts[:, 2].max()
    cents = []
    for zz in np.arange(z0 + 2, z1 - 2, 2.0):
        sl = pts[np.abs(pts[:, 2] - zz) < 1.0]
        if len(sl) > 20:
            cents.append(sl.mean(axis=0))
    cents = np.array(cents)
    c = cents.mean(axis=0)
    axis = np.linalg.svd(cents - c)[2][0]
    if axis[2] < 0:
        axis = -axis
    t = (pts - c) @ axis
    root = c + np.percentile(t, 0.5) * axis          # lower end of the aorta (valve level)
    aorta_len = float(np.percentile(t, 99.5) - np.percentile(t, 0.5))
    cut_t = aorta_len - 1.0 + AORTA_EXT              # height of the vessel cut plane above root
    log("  aortic axis", np.round(axis, 3), f"tilt from vertical {np.degrees(np.arccos(axis[2])):.1f} deg,",
        f"scanned length {aorta_len:.0f} mm, cut plane {cut_t:.0f} mm above the valve")

    X, Y, Z = g.ogrid()
    T = (X - root[0]) * axis[0] + (Y - root[1]) * axis[1] + (Z - root[2]) * axis[2]

    # extend the aorta: sweep the cross-section near its upper end along the axis
    t_ref = aorta_len - 4.0
    ext_zone = np.argwhere((T > t_ref) & (T <= cut_t + 16.0))
    pos = g.lo + (ext_zone + 0.5) * pitch
    back = pos - ((pos - root) @ axis - t_ref)[:, None] * axis[None, :]
    src_idx = np.floor((back - g.lo) / pitch).astype(int)
    ok = np.all((src_idx >= 0) & (src_idx < np.array(g.shape)), axis=1)
    hit = np.zeros(len(ext_zone), bool)
    hit[ok] = aorta[src_idx[ok, 0], src_idx[ok, 1], src_idx[ok, 2]]
    aorta[ext_zone[hit, 0], ext_zone[hit, 1], ext_zone[hit, 2]] = True

    # straighten the aorta: a clean cylinder around the fitted axis guarantees an
    # even wall around the straight core shaft (the scanned vessel is slightly curved)
    radial2 = ((X - root[0]) ** 2 + (Y - root[1]) ** 2 + (Z - root[2]) ** 2) - T ** 2
    aorta |= (radial2 <= AORTA_R ** 2) & (T >= 8.0) & (T <= cut_t + 16.0)
    union = wall | aorta
    for i in SOLID_VESSELS:
        if i != AORTA_ID:
            union |= fill_closed(load(src, i), g)
    for i in SURFACE_VESSELS:
        union |= fill_closed(load(src, i), g) & (d_wall <= 6.0)

    # Pulmonary trunk: the artery tree is an open tube that forks just above the
    # heart. Follow its wall from the pulmonary valve, fill the lumen, and cut
    # the trunk square to its own direction below the fork.
    pv_centre = load(src, PULM_VALVE_ID).centroid
    tube = ndi.binary_dilation(surface_voxels(load(src, PULM_ARTERY_ID), g), B3)
    r2 = (X - pv_centre[0]) ** 2 + (Y - pv_centre[1]) ** 2 + (Z - pv_centre[2]) ** 2
    reach = tube & (r2 <= 20.0 ** 2)
    six = ndi.generate_binary_structure(3, 1)
    steps = np.zeros(g.shape, np.int16)
    for k in range(1, int(PULM_TRUNK_LEN / pitch) + 1):
        grown = ndi.binary_dilation(reach, six) & tube
        new = grown & ~reach
        if not new.any():
            break
        steps[new] = k
        reach = grown
    ring = g.coords((steps * pitch >= 22.0) & (steps * pitch <= 34.0))
    pa_dir = ring.mean(axis=0) - pv_centre
    pa_dir /= np.linalg.norm(pa_dir)
    log("  pulmonary trunk direction", np.round(pa_dir, 3),
        f"angle to aorta {np.degrees(np.arccos(pa_dir @ axis)):.0f} deg")
    sl = ndi.find_objects(reach.astype(np.uint8))[0]
    pad = int(17.0 / pitch) + 4
    sl = tuple(slice(max(q.start - pad, 0), min(q.stop + pad, dim)) for q, dim in zip(sl, g.shape))
    trunk = np.zeros(g.shape, bool)
    trunk[sl] = closing(reach[sl], 17.0, pitch)
    along = (X - pv_centre[0]) * pa_dir[0] + (Y - pv_centre[1]) * pa_dir[1] + (Z - pv_centre[2]) * pa_dir[2]
    trunk &= along <= PULM_STUB
    lab, n = ndi.label(trunk)
    if n > 1:
        trunk = lab == lab[tuple(g.index(pv_centre + 8.0 * pa_dir))]
    # extend it straight: sweep the cross-section near its end along its direction
    a_ref = PULM_STUB - 4.0
    zone = np.argwhere((along > a_ref) & (along <= PULM_STUB + PULM_EXT) & (r2 <= 70.0 ** 2))
    pos = g.lo + (zone + 0.5) * pitch
    back = pos - ((pos - pv_centre) @ pa_dir - a_ref)[:, None] * pa_dir[None, :]
    bi = np.floor((back - g.lo) / pitch).astype(int)
    ok = np.all((bi >= 0) & (bi < np.array(g.shape)), axis=1)
    hit = np.zeros(len(zone), bool)
    hit[ok] = trunk[bi[ok, 0], bi[ok, 1], bi[ok, 2]]
    trunk[zone[hit, 0], zone[hit, 1], zone[hit, 2]] = True
    log(f"  pulmonary trunk stub {trunk.sum() * pitch ** 3 / 1000:.1f} mL")
    union |= trunk

    # Seal chambers: anything almost fully enclosed counts as inside. The test
    # runs on a coarse grid, so drop its thin halo around the outer surface.
    occl = enclosure_fraction(union, pitch, AO_PITCH, AO_DIRECTIONS)
    fill = (occl >= AO_THRESHOLD) & ~union
    deep = ndi.distance_transform_edt(fill) * pitch > 3.0
    fill = ndi.distance_transform_edt(~deep) * pitch <= 3.0
    union = ~outside_of(union | fill)
    hull = largest_component(closing(union, 1.5, pitch))

    # free-standing aorta stub: clear a gap between it and the vena cava beside it
    d_aorta = ndi.distance_transform_edt(~aorta) * pitch
    hull &= ~((T > cut_t - AORTA_FREE) & (d_aorta > 0) & (d_aorta <= AORTA_GAP))
    hull &= T <= cut_t + 14.0        # the exact cut is made later, in the mold frame
    vol = (hull & (T <= cut_t)).sum() * pitch ** 3 / 1000
    log(f"  heart outer volume {vol:.0f} mL (about 290 would mean the chambers leaked)")
    if preview_dir:
        shaded_views(hull, os.path.join(preview_dir, "preview_hull_body_frame.png"), scale=2 * pitch)
    return g, hull, root, axis, cut_t


# --------------------------------------------------------------------------
# Stage B: parts, in the mold frame
#   origin  aortic valve level on the aortic axis
#   +z      along the aorta (up when pouring)
#   +y      anterior; y = 0 is the parting plane, which contains the core shaft
# --------------------------------------------------------------------------
def to_mold_frame(g, hull, root, axis, cut_t):
    pitch = g.pitch
    phi_b = ndi.gaussian_filter(signed_distance(hull, pitch), 0.8 / pitch)
    zv = axis / np.linalg.norm(axis)
    yv = ANTERIOR - (ANTERIOR @ zv) * zv
    yv /= np.linalg.norm(yv)
    xv = np.cross(yv, zv)
    R = np.stack([xv, yv, zv])                       # rows: mold axes in body coordinates
    P = (g.coords(hull)[::23] - root) @ R.T * SCALE
    z_top = cut_t * SCALE
    lo = P.min(axis=0) - np.array([FLANGE_OUT + 8, SHELL_T + 8, SHELL_T + 18])
    hi = P.max(axis=0) + np.array([FLANGE_OUT + 8, SHELL_T + 8, 0])
    lo[1] = min(lo[1], -FOOT_HALF_Y - 4)
    hi[1] = max(hi[1], FOOT_HALF_Y + 4)
    hi[2] = z_top + SHAFT_TOP + 5
    m = Grid(lo, np.ceil((hi - lo) / pitch), pitch)
    M = R.T * (pitch / (SCALE * pitch))
    off = (root + R.T @ ((m.lo + 0.5 * pitch) / SCALE) - g.lo) / pitch - 0.5
    phi = SCALE * ndi.affine_transform(phi_b, M, offset=off, output_shape=m.shape, order=1,
                                       mode="constant", cval=60.0)
    # Centre the frame on the aortic stub (largest inscribed circle of its section)
    # and size the shaft to leave AORTA_WALL of silicone around the lumen.
    k_ref = int(m.index([0, 0, z_top + 2.0])[2])
    section = phi[:, :, k_ref] < 0
    lab, _ = ndi.label(section)
    i0, j0 = m.index([0, 0, 0])[:2]
    stub2d = ndi.distance_transform_edt(lab == lab[i0, j0]) * pitch
    k_lo = int(m.index([0, 0, 20.0 * SCALE])[2])
    k_hi = int(m.index([0, 0, z_top - 6.0])[2])                      # stay clear of the capped top
    depth = np.minimum(stub2d, (-phi[:, :, k_lo:k_hi]).min(axis=2))   # clearance of a vertical cylinder
    ci, cj = np.unravel_index(np.argmax(depth), depth.shape)
    centre = m.lo[:2] + (np.array([ci, cj]) + 0.5) * pitch
    m.lo[:2] -= centre - 0.37 * pitch       # keep voxel centres off the exact planes y = 0 etc.
    shaft_r = min(SHAFT_R, np.floor((depth.max() - AORTA_WALL) * 2) / 2)
    log(f"  aorta stub: fits a cylinder of radius {depth.max():.1f} mm, axis moved by "
        f"({centre[0]:+.1f}, {centre[1]:+.1f}) mm, shaft radius {shaft_r:.1f} mm")
    # above the cut plane the mold cavity continues straight up (open top)
    sdf2d = (ndi.distance_transform_edt(~section) - ndi.distance_transform_edt(section)) * pitch
    phi[:, :, k_ref:] = ndi.gaussian_filter(sdf2d, 0.8 / pitch)[:, :, None]
    # the other cut vessel (vena cava) is the pour opening; keep its outline
    gate = section & (lab != lab[i0, j0])
    if not gate.any():
        sys.exit("no pour opening: the vena cava does not reach the cut plane")
    pour2d = ((ndi.distance_transform_edt(~gate) - ndi.distance_transform_edt(gate)) * pitch).astype(np.float32)
    log(f"  pour opening (vena cava): {gate.sum() * pitch ** 2:.0f} mm2")
    log("mold grid", m.shape, f"{np.prod(m.shape) / 1e6:.1f} M voxels, vessel cut plane z = {z_top:.1f}")
    return m, phi.astype(np.float32), z_top, shaft_r, pour2d


def cyl_z(X, Y, r, cx=0.0, cy=0.0):
    return np.sqrt((X - cx) ** 2 + (Y - cy) ** 2) - r


def build_core(m, phi_cut, X, Y, Z, z_top, shaft_r):
    """Hollow core: spindle-shaped air-chamber body + straight shaft up through the aorta.

    The body is a capsule from just below the aortic valve to the apex, kept at
    least WALL away from the outer surface. A slim spindle keeps the girth small
    enough to pull the rigid core out through the aortic opening.
    """
    pitch = m.pitch
    inside = phi_cut < 0
    pts = m.coords(inside)[::5]
    apex = pts[np.argmax(np.linalg.norm(pts, axis=1))]            # farthest point from the valve
    a = np.array([0.0, CHAMBER_SHIFT, -6.0])
    b = apex + np.array([0.0, CHAMBER_SHIFT, 0.0])
    ab = b - a
    L = np.linalg.norm(ab)
    u = ab / L
    s_par = np.clip((X - a[0]) * u[0] + (Y - a[1]) * u[1] + (Z - a[2]) * u[2], 0.0, L)
    capsule = np.sqrt((X - a[0] - s_par * u[0]) ** 2 + (Y - a[1] - s_par * u[1]) ** 2
                      + (Z - a[2] - s_par * u[2]) ** 2) - CHAMBER_R
    del s_par
    body = ndi.gaussian_filter(np.maximum(capsule, phi_cut + WALL), 1.5 / pitch)
    del capsule
    keep = largest_component(body < 0)
    body = np.where((body < 0) & ~keep, 1.0, body)
    min_wall = float(-phi_cut[np.abs(body) < pitch].max())
    # girth seen along the spindle: perimeter of the body's shadow on a plane across it
    bp = m.coords(keep)[::3]
    e1 = np.cross(u, [0.0, 0.0, 1.0])
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(u, e1)
    uv = np.floor(np.stack([bp @ e1, bp @ e2], axis=1) / pitch).astype(int)
    uv -= uv.min(axis=0) - 2
    shadow = np.zeros(uv.max(axis=0) + 3, bool)
    shadow[uv[:, 0], uv[:, 1]] = True
    shadow = ndi.binary_fill_holes(ndi.binary_closing(shadow, iterations=2))
    girth = max(np.linalg.norm(np.diff(c, axis=0), axis=1).sum()
                for c in measure.find_contours(shadow.astype(float), 0.5)) * pitch

    i0, j0 = m.index([0, 0, 0])[:2]
    col = np.where(body[i0, j0, :] < -2.0)[0]
    if len(col) == 0:
        sys.exit("core shaft does not meet the air chamber: adjust CHAMBER_R / CHAMBER_SHIFT")
    z_hit = m.lo[2] + (col.max() + 0.5) * pitch
    z_low = z_hit - 12.0
    z_end = z_top + SHAFT_TOP
    shaft = np.maximum(cyl_z(X, Y, shaft_r), z_low - Z)           # open-ended upward for now
    shaft_keyed = np.maximum(shaft, np.where(Z >= z_top + CLAMP_Z0 - 2.0, Y - (shaft_r - SHAFT_FLAT), -1e3))
    k = 4.0                                                        # fillet where shaft meets body
    blend = -k * np.log(np.exp(-np.clip(body, -60, 60) / k) + np.exp(-np.clip(shaft, -60, 60) / k))
    core = np.minimum(shaft_keyed, np.maximum(blend, phi_cut + WALL - 3.0))
    del blend, shaft, shaft_keyed
    hollow = np.maximum(np.maximum(core, -(core + CORE_SKIN)), Z - z_end)   # open bore at the top
    solid = np.maximum(core, Z - z_end)
    return hollow.astype(np.float32), solid.astype(np.float32), z_low, z_hit, girth, min_wall


def find_vents(m, cast, mold_solid, z_top):
    """Trapped-air pockets when the mold is filled from the bottom up.

    A cavity voxel is vented if air can leave it by moving only sideways or up
    until it reaches the open top. Every sizeable unvented pocket gets a vent
    drilled upward from its highest point.
    """
    pitch = m.pitch
    k_top = int(m.index([0, 0, z_top - 0.5 * pitch])[2])
    # air and thick silicone do not pass through hairline gaps: analyse the
    # cavity shrunk by VENT_PASSAGE, so narrow connections do not count as vents
    wide = ndi.distance_transform_edt(cast) * pitch > VENT_PASSAGE
    openings = np.zeros(cast.shape, bool)
    vents = []
    for _ in range(VENT_MAX + 1):
        vented = np.zeros(cast.shape, bool)
        vented[:, :, k_top] = wide[:, :, k_top]
        for kk in range(k_top - 1, -1, -1):
            sl = wide[:, :, kk]
            if not sl.any():
                continue
            seeds = sl & (vented[:, :, kk + 1] | openings[:, :, kk])
            if not seeds.any():
                continue
            lab, _ = ndi.label(sl)
            ok = np.unique(lab[seeds])
            vented[:, :, kk] = np.isin(lab, ok[ok != 0])
        trapped = wide & ~vented
        trapped[:, :, k_top + 1:] = False
        lab, n = ndi.label(trapped)
        if n == 0:
            break
        vols = ndi.sum(trapped, lab, index=np.arange(1, n + 1)) * pitch ** 3 / 1000
        order = np.argsort(vols)[::-1]
        if vols[order[0]] < VENT_MIN_ML or len(vents) >= VENT_MAX:
            log(f"  unvented pockets left: {int((vols >= 0.02).sum())}, largest {vols[order[0]]:.2f} mL")
            break
        added = 0
        for o in order:
            if vols[o] < VENT_MIN_ML or len(vents) >= VENT_MAX:
                break
            idx = np.argwhere(lab == o + 1)
            top = idx[idx[:, 2] == idx[:, 2].max()]
            i, j, kk = top[np.argmin(((top - top.mean(axis=0)) ** 2).sum(axis=1))]
            col = mold_solid[i, j, kk:]
            enter = int(np.argmax(col)) if col.any() else 0             # where the vent enters the mold wall
            rest = col[enter:]
            leave = enter + (int(np.argmin(rest)) if (~rest).any() else len(rest))   # and where it comes out
            p0 = m.lo + (np.array([i, j, kk]) + 0.5) * pitch
            vents.append((p0[0], p0[1], p0[2] - 1.0, p0[2] + (leave + 2) * pitch, float(vols[o])))
            openings[i, j, kk] = True
            added += 1
        if added == 0:
            break
    return vents


def flange_points(m, phi, z_top, z_low_limit):
    """Bolt and key positions along the flange, in the parting plane."""
    j0 = int(m.index([0, 0, 0])[1])
    sl = phi[:, j0, :]
    xs, _, zs = m.axes()
    best = None
    for c in measure.find_contours(sl, BOLT_OFFSET):
        pts = np.stack([np.interp(c[:, 0], np.arange(len(xs)), xs), np.interp(c[:, 1], np.arange(len(zs)), zs)], axis=1)
        pts = pts[(pts[:, 1] <= z_top - 6.0) & (pts[:, 1] >= z_low_limit)]
        if len(pts) < 2:
            continue
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1)
        # split where filtering removed a stretch of the curve
        breaks = np.where(seg > 3.0)[0]
        for part in np.split(pts, breaks + 1):
            if len(part) < 2:
                continue
            length = np.linalg.norm(np.diff(part, axis=0), axis=1).sum()
            if best is None or length > best[0]:
                best = (length, part)
    length, pts = best
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    n = max(3, int(round((length - 16.0) / BOLT_SPACING)) + 1)
    bolt_s = np.linspace(8.0, length - 8.0, n)
    key_s = [(bolt_s[0] + bolt_s[1]) / 2, (bolt_s[n // 2 - 1] + bolt_s[n // 2]) / 2, (bolt_s[-2] + bolt_s[-1]) / 2]
    at = lambda sv: np.stack([np.interp(sv, d, pts[:, 0]), np.interp(sv, d, pts[:, 1])], axis=1)
    return at(bolt_s), at(np.array(key_s))


def build_parts(m, phi, z_top, shaft_r, pour2d):
    pitch = m.pitch
    X, Y, Z = m.ogrid()
    z_rim = z_top + RIM
    phi_cut = np.maximum(phi, Z - z_top)                       # the cast heart, solid
    inside = phi_cut < 0
    heart_vol = inside.sum() * pitch ** 3 / 1000
    pts = m.coords(inside)[::7]
    centroid = pts.mean(axis=0)
    z_min = pts[:, 2].min()
    body_pts = pts[pts[:, 2] < 40.0 * SCALE]                    # below the top of the atria
    box = np.ptp(body_pts, axis=0)
    long_axis = np.linalg.norm(body_pts[np.argmax(np.linalg.norm(body_pts, axis=1))])
    log(f"heart: outer volume {heart_vol:.0f} mL; body without vessel stubs fits a "
        f"{box[0]:.0f} x {box[1]:.0f} x {box[2]:.0f} mm box, aortic valve to apex {long_axis:.0f} mm")

    core, core_solid, z_low, z_hit, girth, min_wall = build_core(m, phi_cut, X, Y, Z, z_top, shaft_r)
    z_pin = z_top + (CLAMP_Z0 + CLAMP_Z1) / 2
    pin = np.sqrt(X ** 2 + (Z - z_pin) ** 2) - BOLT_R              # cross bolt along y
    core = np.maximum(core, -pin)

    cast = inside & (core_solid > 0)
    chamber_vol = (inside & (core_solid <= 0)).sum() * pitch ** 3 / 1000
    lumen = (np.abs(core_solid) < pitch) & (Z >= z_hit + 6.0) & (Z < z_top)
    log(f"  air chamber {chamber_vol:.0f} mL, silicone {heart_vol - chamber_vol:.0f} mL "
        f"({(heart_vol - chamber_vol) * 1.07:.0f} g of Ecoflex)")
    log(f"  thinnest wall around chamber {min_wall:.1f} mm, around the aortic lumen {-phi[lumen].max():.1f} mm")
    log(f"  demolding: core girth {girth:.0f} mm through a {2 * np.pi * shaft_r:.0f} mm opening "
        f"= stretch x{girth / (2 * np.pi * shaft_r):.1f}")

    # ---- mold body ---------------------------------------------------------
    z_foot = z_min - SHELL_T - 12.0
    xc = centroid[0]
    shell = np.maximum(phi - SHELL_T, Z - z_rim)
    flange = np.maximum(np.maximum(np.abs(Y) - FLANGE_T, phi - FLANGE_OUT), Z - z_rim)
    stand = np.maximum(np.maximum(np.abs(Y) - FLANGE_T, np.abs(X - xc) - 22.0),
                       np.maximum(z_foot - Z, Z - centroid[2]))
    foot = np.maximum(np.maximum(np.abs(X - xc) - FOOT_HALF_X, np.abs(Y) - FOOT_HALF_Y),
                      np.maximum(z_foot - Z, Z - (z_foot + FLANGE_T)))
    k_top = int(m.index([0, 0, z_top])[2])
    top2d = phi[:, :, k_top][:, :, None]
    bridge = np.maximum(np.maximum(np.abs(Y) - FLANGE_T, np.abs(X) - (shaft_r + 26.0)),
                        np.maximum((z_top - 10.0) - Z, Z - (z_top + CLAMP_Z1)))
    window = np.maximum(top2d - 3.0, Z - (z_top + CLAMP_Z0))      # keep the openings visible
    bridge = np.maximum(bridge, -window)
    clamp = np.maximum(np.maximum(np.abs(X) - (shaft_r + 9.0), np.abs(Y) - (shaft_r + 8.0)),
                       np.maximum((z_top + CLAMP_Z0) - Z, Z - (z_top + CLAMP_Z1)))
    mold = np.minimum(np.minimum(np.minimum(shell, flange), np.minimum(stand, foot)), np.minimum(bridge, clamp))
    del shell, flange, stand, foot, bridge, clamp, window
    mold = np.maximum(mold, -np.maximum(phi, Z - z_rim))            # the cavity itself
    hole = cyl_z(X, Y, shaft_r + FIT)                               # shaft passage, with its flat
    hole = np.maximum(hole, np.where(Z >= z_top + CLAMP_Z0 - 2.0, Y - (shaft_r - SHAFT_FLAT) - FIT, -1e3))
    mold = np.maximum(mold, -np.maximum(hole, z_low - Z))
    mold = np.maximum(mold, -pin)
    del hole
    # clear chimney straight up from the pour opening, through bridge and clamp
    mold = np.maximum(mold, -np.maximum(pour2d[:, :, None] - POUR_MARGIN, z_rim - Z))

    bolts, keys = flange_points(m, phi, z_top, z_min - BOLT_OFFSET - 3.0)
    for bx, bz in bolts:
        mold = np.maximum(mold, -(np.sqrt((X - bx) ** 2 + (Z - bz) ** 2) - BOLT_R))
    log(f"  flange: {len(bolts)} M4 bolts, {len(keys)} registration keys, 1 M4 cross bolt through the shaft clamp")

    # for the vent analysis the stubs continue a little above the cut, as the open mold top does
    cast_open = (phi < 0) & (core_solid > 0) & (Z <= z_top + RIM)
    vents = find_vents(m, cast_open, mold <= 0, z_top)
    del cast_open
    for vx, vy, vz0, vz1, vol in vents:
        mold = np.maximum(mold, -np.maximum(cyl_z(X, Y, VENT_R, vx, vy), np.maximum(vz0 - Z, Z - vz1)))
    log(f"  vents: {len(vents)} (pocket sizes mL: {', '.join(f'{v[4]:.2f}' for v in vents)})")

    half_a = np.maximum(mold, -Y)                                    # anterior, y >= 0
    half_b = np.maximum(mold, Y)                                     # posterior, y <= 0
    for kx, kz in keys:
        sph = np.sqrt((X - kx) ** 2 + Y ** 2 + (Z - kz) ** 2) - KEY_R
        half_a = np.maximum(half_a, -(sph - FIT))
        half_b = np.minimum(half_b, sph)
    del mold
    heart_ref = np.maximum(phi_cut, -core_solid)
    return {"mold_anterior": half_a, "mold_posterior": half_b, "core": core, "heart_reference": heart_ref}


def aortic_plug(shaft_r):
    """Barbed plug for the aortic lumen with a hose barb for 6 mm ID tubing."""
    r = shaft_r
    bore = 2.25
    prof = [(bore, 0.0), (r - 1.5, 0.0), (r + 0.6, 2.5), (r + 0.6, 5.0), (r - 0.8, 5.0), (r - 0.8, 9.0),
            (r + 0.9, 9.0), (r + 0.3, 12.0), (r + 0.9, 12.0), (r + 0.3, 16.0), (3.3, 16.0), (3.3, 19.0),
            (4.1, 19.0), (3.3, 23.0), (4.1, 23.0), (3.3, 27.0), (4.1, 27.0), (3.0, 31.0), (bore, 31.0)]
    mesh = trimesh.creation.revolve(np.array(prof + [prof[0]]), sections=96)
    mesh.fix_normals()
    return mesh


def sdf_to_mesh(m, sdf, target_faces):
    import fast_simplification
    padded = np.pad(sdf, 1, constant_values=10.0)
    v, f, _, _ = measure.marching_cubes(padded, level=-1e-3, spacing=(m.pitch,) * 3)
    v += m.lo - 0.5 * m.pitch
    if len(f) > target_faces:
        v, f = fast_simplification.simplify(v.astype(np.float32), f, target_count=target_faces)
    mesh = trimesh.Trimesh(v, f, process=True)
    parts = sorted(mesh.split(only_watertight=False), key=lambda q: -len(q.faces))
    if len(parts) > 1:
        dropped = sum(abs(q.volume) for q in parts[1:] if len(q.faces) >= 4) / 1000
        if dropped > 0.05:
            log(f"    WARNING: {len(parts) - 1} loose fragment(s) dropped, {dropped:.2f} mL")
            for q in sorted(parts[1:], key=lambda q: -len(q.faces))[:6]:
                log("      fragment faces", len(q.faces), "centre", np.round(q.bounds.mean(axis=0), 1),
                    "size", np.round(q.bounds[1] - q.bounds[0], 1))
        mesh = parts[0]
    mesh.fix_normals()
    return mesh


def export_all(m, parts, out, shaft_r):
    report = []
    for name, sdf in parts.items():
        mesh = sdf_to_mesh(m, sdf, 400_000 if name.startswith("mold") else 250_000)
        mesh.export(os.path.join(out, name + ".stl"))
        ext = mesh.bounds[1] - mesh.bounds[0]
        report.append((name, len(mesh.faces), mesh.is_watertight, abs(mesh.volume) / 1000, ext))
        shaded_views(sdf <= 0, os.path.join(out, f"preview_{name}.png"), scale=2 * m.pitch)
    plug = aortic_plug(shaft_r)
    plug.export(os.path.join(out, "aortic_plug.stl"))
    ext = plug.bounds[1] - plug.bounds[0]
    report.append(("aortic_plug", len(plug.faces), plug.is_watertight, abs(plug.volume) / 1000, ext))
    log("\npart               faces   watertight  material cm3   size mm")
    for name, nf, wt, vol, ext in report:
        log(f"{name:18s} {nf:7d}  {wt!s:10s} {vol:9.1f}      {ext[0]:.0f} x {ext[1]:.0f} x {ext[2]:.0f}")
    return report


def section_preview(m, parts, out):
    """Colour-coded cut through the assembled mold, for checking the design."""
    cols = {"mold_anterior": (90, 140, 220), "mold_posterior": (70, 190, 150),
            "heart_reference": (225, 90, 90), "core": (240, 215, 120)}
    def cut(axis, idx):
        shp = [n for a, n in enumerate(m.shape) if a != axis]
        rgb = np.full((*shp, 3), 22, np.uint8)
        for name, c in cols.items():
            rgb[np.take(parts[name], idx, axis=axis) <= 0] = c
        return np.rot90(rgb)
    i0, j0, _ = m.index([0, 0, 0])
    tiles = [cut(1, j0), cut(0, i0)]
    h = max(t.shape[0] for t in tiles)
    canvas = np.full((h, sum(t.shape[1] for t in tiles) + 20, 3), 22, np.uint8)
    x = 0
    for t in tiles:
        canvas[:t.shape[0], x:x + t.shape[1]] = t
        x += t.shape[1] + 20
    im = Image.fromarray(canvas)
    im = im.resize((int(canvas.shape[1] * 2 * m.pitch), int(canvas.shape[0] * 2 * m.pitch)))
    im.save(os.path.join(out, "preview_section.png"))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--src", default="source_meshes", help="folder for the downloaded BodyParts3D meshes")
    ap.add_argument("--out", default="out", help="output folder for STL files and previews")
    ap.add_argument("--pitch", type=float, default=0.5, help="voxel size in mm (1.0 for a quick draft)")
    ap.add_argument("--stage", default="all", choices=["hull", "all"])
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    fetch_sources(args.src)
    g, hull, root, axis, cut_t = build_hull(args.src, args.pitch, preview_dir=args.out)
    if args.stage == "hull":
        return
    m, phi, z_top, shaft_r, pour2d = to_mold_frame(g, hull, root, axis, cut_t)
    del hull
    parts = build_parts(m, phi, z_top, shaft_r, pour2d)
    section_preview(m, parts, args.out)
    export_all(m, parts, args.out, shaft_r)


if __name__ == "__main__":
    main()
