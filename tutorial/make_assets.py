#!/usr/bin/env python3
"""Prepare the 3D data that make_page.py embeds in alans-heart.html.

Reads the printable parts from cad/out and writes to tutorial/assets:
  viewer.bin, viewer.json   light meshes for the interactive view, plus simple
                            models of the bought parts (syringe, servo, controller ...)
  print.bin, print.json     the four parts to print, simplified for embedding,
                            with their measured deviation from the files in cad/out

Run:  python tutorial/make_assets.py        (packages: cad/requirements.txt plus rtree)
"""
from __future__ import annotations

import json
import os

import fast_simplification
import numpy as np
import trimesh
from scipy import ndimage as ndi
from scipy.interpolate import CubicSpline
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CAD = os.path.join(ROOT, "cad", "out")
OUT = os.path.join(ROOT, "tutorial", "assets")

VIEW_FACES = {"heart": 64_000, "moldA": 46_000, "moldP": 46_000, "core": 14_000}
PRINT_FACES = {"mold_anterior": 129_000, "mold_posterior": 129_000, "core": 60_000}


def log(*a):
    print(*a, flush=True)


# --------------------------------------------------------------------------
# mesh utilities
# --------------------------------------------------------------------------
def simplify(mesh, faces):
    if len(mesh.faces) <= faces:
        return mesh
    v, f = fast_simplification.simplify(mesh.vertices.astype(np.float32), mesh.faces, target_count=faces)
    out = trimesh.Trimesh(v.astype(np.float64), f, process=True)
    pieces = sorted(out.split(only_watertight=False), key=lambda q: -len(q.faces))
    out = pieces[0]
    out.fix_normals()
    return out


def deviation(a, b, n=150_000):
    """Largest and 99.9th-percentile distance from the surface of a to the surface of b (exact per sample)."""
    pts, _ = trimesh.sample.sample_surface(a, n, seed=3)
    pts = np.vstack([pts, a.vertices])
    _, dist, _ = trimesh.proximity.closest_point(b, pts)
    return float(dist.max()), float(np.percentile(dist, 99.9))


def sphere_dirs(n):
    i = np.arange(n) + 0.5
    z = 1 - 2 * i / n
    r = np.sqrt(1 - z * z)
    t = i * np.pi * (3 - np.sqrt(5))
    return np.stack([r * np.cos(t), r * np.sin(t), z], axis=1)


def ambient_occlusion(mesh, pitch=1.0, n_dir=96, steps=(1.5, 3.0, 5.0, 8.0, 12.0, 17.0, 24.0)):
    """Per-vertex openness (1 = open sky, 0 = buried), from a voxel copy of the solid."""
    lo = mesh.bounds[0] - 4 * pitch
    shape = np.ceil((mesh.bounds[1] + 4 * pitch - lo) / pitch).astype(int)
    occ = np.zeros(shape, bool)
    pts, _ = trimesh.sample.sample_surface(mesh, int(mesh.area / pitch ** 2 * 12) + 1000, seed=1)
    ijk = np.floor((np.vstack([pts, mesh.vertices]) - lo) / pitch).astype(int)
    occ[ijk[:, 0], ijk[:, 1], ijk[:, 2]] = True
    box = np.ones((3, 3, 3), bool)
    lab, _ = ndi.label(~ndi.binary_dilation(occ, box))
    solid = ndi.binary_erosion(lab != lab[0, 0, 0], box)

    v, nrm = mesh.vertices, mesh.vertex_normals
    hit = np.zeros(len(v))
    weight = np.zeros(len(v))
    top = np.array(shape) - 1
    for d in sphere_dirs(n_dir):
        c = nrm @ d
        use = c > 0.05
        if not use.any():
            continue
        blocked = np.zeros(use.sum(), bool)
        base = v[use] + 1.2 * pitch * nrm[use]
        for s in steps:
            q = np.floor((base + s * d - lo) / pitch).astype(int)
            inside = np.all((q >= 0) & (q <= top), axis=1)
            q = np.clip(q, 0, top)
            blocked |= inside & solid[q[:, 0], q[:, 1], q[:, 2]]
        hit[use] += c[use] * blocked
        weight[use] += c[use]
    ao = 1.0 - hit / np.maximum(weight, 1e-9)
    # two rounds of neighbour averaging remove the voxel noise
    e = mesh.edges_unique
    n = len(v)
    adj = coo_matrix((np.ones(len(e) * 2), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(n, n)).tocsr()
    deg = np.asarray(adj.sum(axis=1)).ravel()
    for _ in range(2):
        ao = 0.5 * ao + 0.5 * (adj @ ao) / np.maximum(deg, 1)
    return np.clip(ao, 0, 1)


def plane_loops(mesh, normal, origin):
    """Closed curves where a plane cuts the mesh: list of (n, 3) point arrays."""
    seg = trimesh.intersections.mesh_plane(mesh, plane_normal=normal, plane_origin=origin)
    if len(seg) == 0:
        return []
    pts = seg.reshape(-1, 3)
    _, inv = np.unique(np.round(pts, 3), axis=0, return_inverse=True)
    inv = inv.reshape(-1, 2)
    n = inv.max() + 1
    g = coo_matrix((np.ones(len(inv)), (inv[:, 0], inv[:, 1])), shape=(n, n))
    _, lab = connected_components(g, directed=False)
    seg_lab = lab[inv[:, 0]]
    return [seg[seg_lab == k].reshape(-1, 3) for k in np.unique(seg_lab)]


def circles(loops, r_lo, r_hi, axes):
    """Centres of loops that are circles of radius r_lo..r_hi, in the two given axes."""
    found = []
    for p in loops:
        q = p[:, axes]
        c = 0.5 * (q.min(axis=0) + q.max(axis=0))
        r = np.linalg.norm(q - c, axis=1)
        if len(p) >= 12 and r_lo < r.mean() < r_hi and r.std() < 0.12 * r.mean():
            found.append((c[0], c[1], r.mean()))
    return found


# --------------------------------------------------------------------------
# primitives for the bought parts
# --------------------------------------------------------------------------
def cyl(p0, p1, r, sections=32):
    return trimesh.creation.cylinder(radius=r, segment=[p0, p1], sections=sections)


def box(lo, hi):
    lo, hi = np.array(lo, float), np.array(hi, float)
    m = trimesh.creation.box(extents=np.abs(hi - lo))
    m.apply_translation((lo + hi) / 2)
    return m


def ring(p0, p1, r_in, r_out, sections=48):
    return trimesh.creation.annulus(r_min=r_in, r_max=r_out, segment=[p0, p1], sections=sections)


def revolve(profile, origin, axis, sections=48):
    """Solid of revolution of an (r, h) profile about `axis` through `origin`."""
    prof = np.array(list(profile) + [profile[0]], float)
    m = trimesh.creation.revolve(prof, sections=sections)
    m.apply_transform(trimesh.geometry.align_vectors([0, 0, 1], axis))
    m.apply_translation(origin)
    m.fix_normals()
    return m


def spline(points, n, t0=None, t1=None):
    p = np.array(points, float)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    bc = ((1, np.array(t0, float)) if t0 is not None else (2, np.zeros(3)),
          (1, np.array(t1, float)) if t1 is not None else (2, np.zeros(3)))
    return CubicSpline(d, p, bc_type=bc)(np.linspace(0, d[-1], n))


def sweep(path, r_out, r_in=0.0, sections=18):
    """Round tube along a path; hollow when r_in > 0."""
    path = np.asarray(path, float)
    n, s = len(path), sections
    tang = np.gradient(path, axis=0)
    tang /= np.linalg.norm(tang, axis=1)[:, None]
    ref = np.array([0, 0, 1.0]) if abs(tang[0][2]) < 0.9 else np.array([1.0, 0, 0])
    u = np.cross(tang[0], ref)
    frames = []
    for i in range(n):
        u = u - tang[i] * np.dot(u, tang[i])
        u /= np.linalg.norm(u)
        frames.append((u.copy(), np.cross(tang[i], u)))
    ang = np.linspace(0, 2 * np.pi, s, endpoint=False)

    def rings(r):
        return np.array([path[i] + r * (np.cos(a) * frames[i][0] + np.sin(a) * frames[i][1])
                         for i in range(n) for a in ang])

    faces = []
    for i in range(n - 1):
        for j in range(s):
            a, b = i * s + j, i * s + (j + 1) % s
            c, d = a + s, b + s
            faces += [[a, b, d], [a, d, c]]
    verts = rings(r_out)
    last = (n - 1) * s
    if r_in > 0:
        off = len(verts)
        verts = np.vstack([verts, rings(r_in)])
        for i in range(n - 1):
            for j in range(s):
                a, b = off + i * s + j, off + i * s + (j + 1) % s
                c, d = a + s, b + s
                faces += [[a, d, b], [a, c, d]]
        for j in range(s):
            a, b = j, (j + 1) % s
            faces += [[a, off + b, b], [a, off + a, off + b]]
            a, b = last + j, last + (j + 1) % s
            faces += [[a, b, off + b], [a, off + b, off + a]]
    else:
        c0 = len(verts)
        verts = np.vstack([verts, path[0], path[-1]])
        for j in range(s):
            faces += [[c0, (j + 1) % s, j], [c0 + 1, last + j, last + (j + 1) % s]]
    m = trimesh.Trimesh(verts, faces, process=True)
    m.fix_normals()
    return m


def join(*meshes):
    return trimesh.util.concatenate(list(meshes))


# --------------------------------------------------------------------------
# packing
def snap_to_grid(mesh):
    """The mesh on the 16-bit grid it is stored on.

    Vertices that land on the same grid point are merged and the triangles that
    collapse are dropped, so the STL the page writes from the stored data is
    still a closed solid.
    """
    v, f = np.asarray(mesh.vertices, float), np.asarray(mesh.faces)
    lo = v.min(axis=0)
    size = float(max((v.max(axis=0) - lo).max(), 1e-6))
    q = np.round((v - lo) / size * 65535).astype(np.int64)
    uq, inv = np.unique(q, axis=0, return_inverse=True)
    f = inv.reshape(-1)[f]
    f = f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
    flaps = trimesh.grouping.group_rows(np.sort(f, axis=1), require_count=2)      # two triangles on the same three points
    if len(flaps):
        f = np.delete(f, flaps.reshape(-1), axis=0)
    return trimesh.Trimesh(lo + uq * (size / 65535), f, process=False)


def as_stl_reader_sees(entry, blob):
    """Rebuild a stored part exactly as the page does (float32 corners, no shared vertices) and weld it."""
    nv, nf = entry["nv"], entry["nf"]
    q = np.frombuffer(blob, "<u2", nv * 3, entry["off"]).reshape(-1, 3)
    idx = np.frombuffer(blob, "<u4" if entry["wide"] else "<u2", nf * 3, entry["off"] + nv * 6).reshape(-1, 3)
    p = (np.array(entry["lo"]) + q * (entry["size"] / 65535)).astype(np.float32)
    return trimesh.Trimesh(p[idx].reshape(-1, 3), np.arange(nf * 3).reshape(-1, 3), process=True)


# --------------------------------------------------------------------------
class Pack:
    """Meshes as 16-bit positions and 16/32-bit triangle indices in one binary blob."""

    def __init__(self):
        self.buf = bytearray()
        self.parts = []

    def add(self, pid, mesh, ao=None, **extra):
        v, f = np.asarray(mesh.vertices, float), np.asarray(mesh.faces)
        lo = v.min(axis=0)
        size = float(max((v.max(axis=0) - lo).max(), 1e-6))
        q = np.round((v - lo) / size * 65535).astype("<u2")
        wide = len(v) > 65535
        entry = {"id": pid, "nv": len(v), "nf": len(f), "lo": [round(float(x), 4) for x in lo],
                 "size": round(size, 4), "wide": wide, "off": len(self.buf), "ao": ao is not None}
        entry.update(extra)
        self.buf += q.tobytes() + f.astype("<u4" if wide else "<u2").tobytes()
        if ao is not None:
            self.buf += np.round(ao * 255).astype(np.uint8).tobytes()
        self.parts.append(entry)
        return entry

    def save(self, name, meta=None):
        with open(os.path.join(OUT, name + ".bin"), "wb") as fh:
            fh.write(self.buf)
        with open(os.path.join(OUT, name + ".json"), "w") as fh:
            json.dump({"parts": self.parts, "meta": meta or {}}, fh, separators=(",", ":"))
        log(f"{name}.bin: {len(self.buf) / 1e6:.2f} MB, {len(self.parts)} parts, "
            f"{sum(p['nf'] for p in self.parts)} triangles")


# --------------------------------------------------------------------------
def main():
    os.makedirs(OUT, exist_ok=True)
    src = {n: trimesh.load(os.path.join(CAD, n + ".stl")) for n in
           ("heart_reference", "mold_anterior", "mold_posterior", "core", "aortic_plug")}
    heart, mold_a, mold_p, core, plug = (src[n] for n in
                                         ("heart_reference", "mold_anterior", "mold_posterior", "core", "aortic_plug"))
    z_top = float(heart.bounds[1][2])
    z_floor = float(min(mold_a.bounds[0][2], mold_p.bounds[0][2]))
    log(f"vessel cut plane z = {z_top:.1f}, mold stands on z = {z_floor:.1f}")

    # ---- facts measured from the parts ------------------------------------
    holes = circles(plane_loops(mold_a, [0, 1, 0], [0, 4.0, 0]), 2.0, 2.5, [0, 2])
    flange = sorted([(x, z) for x, z, _ in holes if z < z_top + 5], key=lambda p: np.arctan2(p[1], p[0]))
    # the cross screw runs through the clamp block, clear of the shaft hole only away from the parting plane
    cross = [(x, z) for x, z, _ in circles(plane_loops(mold_a, [0, 1, 0], [0, 15.0, 0]), 2.0, 2.5, [0, 2])
             if z >= z_top + 5]
    log(f"flange screw holes: {len(flange)}, cross screw holes: {len(cross)} at {np.round(cross, 1).tolist()}")
    assert len(cross) == 1 and len(flange) >= 6

    vents = {}
    for name, m in (("anterior", mold_a), ("posterior", mold_p)):
        for z in np.arange(m.bounds[0][2] + 2, m.bounds[1][2] - 0.3, 1.5):   # vents run to the top of the mold
            for x, y, r in circles(plane_loops(m, [0, 0, 1], [0, 0, z]), 0.9, 1.6, [0, 1]):
                key = (name, round(x / 2), round(y / 2))
                vents.setdefault(key, []).append((x, y, z))
    vent_list = []
    for (name, _, _), hits in vents.items():
        if len(hits) >= 2:
            h = np.array(hits)
            vent_list.append({"half": name, "x": float(h[:, 0].mean()), "y": float(h[:, 1].mean()),
                              "z0": float(h[:, 2].min()), "z1": float(h[:, 2].max())})
    log("vents:", [{k: (round(v, 1) if isinstance(v, float) else v) for k, v in q.items()} for q in vent_list])

    top = heart.vertices[heart.vertices[:, 2] > z_top - 0.6]
    svc = top[np.hypot(top[:, 0], top[:, 1]) > 18.5]
    svc_c = svc[:, :2].mean(axis=0)
    aorta_r = float(np.hypot(top[:, 0], top[:, 1])[np.hypot(top[:, 0], top[:, 1]) <= 18.5].max())
    shaft = core.vertices[core.vertices[:, 2] > z_top + 2]
    shaft_r = float(np.hypot(shaft[:, 0], shaft[:, 1]).max())
    log(f"pour opening centre ({svc_c[0]:.1f}, {svc_c[1]:.1f}), aorta outer radius {aorta_r:.1f}, shaft radius {shaft_r:.1f}")

    body = core.vertices[core.vertices[:, 2] < z_top - 45]
    c = body.mean(axis=0)
    _, _, vt = np.linalg.svd(body - c, full_matrices=False)
    ax = vt[0] * np.sign(vt[0][2])
    t = (body - c) @ ax
    rad = float(np.percentile(np.linalg.norm((body - c) - np.outer(t, ax), axis=1), 98))
    ch_a, ch_b = c + ax * (t.max() - rad), c + ax * (t.min() + rad)
    log(f"air chamber axis {np.round(ch_a, 1)} -> {np.round(ch_b, 1)}, radius about {rad:.0f}")

    # ---- printable parts, simplified for embedding --------------------------
    pp = Pack()
    report = {}
    for name in ("mold_anterior", "mold_posterior", "core", "aortic_plug"):
        full = src[name]
        m = snap_to_grid(simplify(full, PRINT_FACES[name]) if name in PRINT_FACES else full)
        d1, p1 = deviation(m, full)
        d2, p2 = deviation(full, m)
        ext = m.bounds[1] - m.bounds[0]
        report[name] = {"faces": len(m.faces), "faces_full": len(full.faces), "watertight": bool(m.is_watertight),
                        "max_dev_mm": round(max(d1, d2), 3), "p999_dev_mm": round(max(p1, p2), 3),
                        "volume_cm3": round(abs(m.volume) / 1000, 1), "size_mm": [round(float(x), 1) for x in ext]}
        log(f"print {name:15s} {len(full.faces):6d} -> {len(m.faces):6d} faces, {len(m.vertices):6d} vertices, "
            f"watertight {m.is_watertight}, deviation max {max(d1, d2):.3f} mm, 99.9 % under {max(p1, p2):.3f} mm, "
            f"volume {abs(m.volume) / 1000:.1f} (full {abs(full.volume) / 1000:.1f}) cm3")
        assert m.is_watertight
        entry = pp.add(name, m)
        check = as_stl_reader_sees(entry, bytes(pp.buf))
        log(f"      as an STL: {len(check.faces)} faces, watertight {check.is_watertight}, volume {abs(check.volume) / 1000:.2f} cm3")
        assert check.is_watertight and len(check.faces) == len(m.faces)
    pp.save("print", report)

    # ---- viewer meshes --------------------------------------------------------
    vp = Pack()
    for pid, full in (("heart", heart), ("moldA", mold_a), ("moldP", mold_p), ("core", core)):
        m = simplify(full, VIEW_FACES[pid])
        ao = ambient_occlusion(m)
        log(f"view  {pid:6s} {len(m.faces):6d} faces, watertight {m.is_watertight}, openness {ao.min():.2f}..{ao.max():.2f}")
        vp.add(pid, m, ao=ao)

    # mold screws (M4): pan head on the anterior side, nut on the posterior side
    def screw(x, z, y_head, length, y_nut):
        return join(cyl([x, y_head, z], [x, y_head + 2.8, z], 3.5, 20),
                    cyl([x, y_head - length, z], [x, y_head, z], 2.0, 14),
                    cyl([x, y_nut - 3.2, z], [x, y_nut, z], 4.0, 6))
    vp.add("bolts", join(*[screw(x, z, 5.0, 16.0, -5.0) for x, z in flange]))
    clamp_y = shaft_r + 8.0
    vp.add("xbolt", screw(cross[0][0], cross[0][1], clamp_y, 50.0, -clamp_y))

    # aortic plug in place: its shoulder 4 mm below the rim, hose barb pointing up
    plug_z0 = z_top - 4.0 - 16.0
    pm = plug.copy()
    pm.apply_translation([0, 0, plug_z0])
    vp.add("plug", pm)
    tie_z = plug_z0 + 7.0
    vp.add("ziptie", join(ring([0, 0, tie_z - 2.2], [0, 0, tie_z + 2.2], aorta_r - 1.3, aorta_r + 0.3),
                          box([-3.2, -aorta_r - 4.6, tie_z - 2.8], [3.2, -aorta_r + 0.2, tie_z + 2.8])))

    # ---- air unit (dimensions of typical parts; measure your own) ----------------
    zb = z_floor + 12.0          # top of the baseboard
    R, L = 35.0, 100.0           # horn radius used, pushrod length
    zs = zb + 16.0               # servo shaft height
    zp = zs + R                  # plunger axis height: level with the horn hole at mid-travel
    y_h = -6.0                   # plane of the horn; the plunger axis is at y = 0
    tip0, bar0, bar1 = 165.0, 190.0, 340.0        # syringe tip end, barrel front and rear
    r_in, r_out = 20.0, 22.0                      # barrel bore and outer radius
    area = np.pi * r_in ** 2                      # mm2
    th_rest, th_full = np.radians(40.0), np.radians(-40.0)

    def rod_end_x(th, xs):      # x of the pushrod's plunger end for horn angle th
        return xs + R * np.sin(th) - np.sqrt(L ** 2 - (R * np.cos(th) - R) ** 2)
    seal_len, rod_len = 12.0, 150.0
    front_rest = bar0 + 100_000.0 / area           # seal face at the 100 mL mark
    xs = front_rest + seal_len + rod_len + 9.0 - rod_end_x(th_rest, 0.0)
    e0 = rod_end_x(0.0, xs)                         # pushrod end at mid-travel (parts are modelled there)
    stroke = rod_end_x(th_rest, xs) - rod_end_x(th_full, xs)
    log(f"air unit: servo shaft x {xs:.1f}, stroke {stroke:.1f} mm = {stroke * area / 1000:.1f} mL, "
        f"plunger axis {zp - zb:.0f} mm above the board")

    vp.add("board", box([150, -72, z_floor], [585, 72, zb]))
    blocks = join(box([212, -24, zb], [240, 24, zp - r_out]), box([296, -24, zb], [324, 24, zp - r_out]))
    vp.add("blocks", blocks)

    def strap(x0):
        # pipe clamp: a band over the barrel, made of short flat pieces, with two feet
        pieces = []
        for a in np.linspace(0, np.pi, 15)[:-1] + np.pi / 28:
            b = box([0, -2.6, -0.75], [14, 2.6, 0.75])
            b.apply_translation([0, 0, r_out + 0.75])
            b.apply_transform(trimesh.transformations.rotation_matrix(a - np.pi / 2, [1, 0, 0]))
            b.apply_translation([x0, 0, zp])
            pieces.append(b)
        legs = [box([x0, s * (r_out + 1.5), zp - r_out], [x0 + 14, s * r_out, zp]) for s in (-1, 1)]
        feet = [box([x0, s * (r_out + 13), zp - r_out], [x0 + 14, s * r_out, zp - r_out + 1.5]) for s in (-1, 1)]
        return join(*pieces, *legs, *feet)
    vp.add("clamps", join(strap(219), strap(303)))

    barrel = join(
        ring([bar0, 0, zp], [bar1, 0, zp], r_in, r_out, 56),
        ring([bar0 - 2, 0, zp], [bar0, 0, zp], 2.4, r_out, 56),
        revolve([(2.4, 0), (5.2, 0), (3.4, 23), (2.4, 23)], [bar0 - 2, 0, zp], [-1, 0, 0], 32),
        ring([bar1, 0, zp], [bar1 + 3, 0, zp], r_in, r_out + 11, 56))
    vp.add("barrel", barrel)
    front_mid = e0 - 9.0 - rod_len - seal_len
    vp.add("seal", join(cyl([front_mid, 0, zp], [front_mid + seal_len, 0, zp], r_in - 0.15, 48),
                        cyl([front_mid - 4, 0, zp], [front_mid, 0, zp], r_in - 6, 48)))
    rod0, rod1 = front_mid + seal_len, e0 - 9.0
    vp.add("plunger", join(
        box([rod0, -1.6, zp - 15], [rod1, 1.6, zp + 15]),
        box([rod0, -15, zp - 1.6], [rod1, 15, zp + 1.6]),
        cyl([rod0, 0, zp], [rod0 + 3, 0, zp], 17, 40),
        cyl([rod1, 0, zp], [rod1 + 3, 0, zp], 23, 48)))
    vp.add("pushrod", join(
        cyl([e0 - 2, 0, zp], [xs - 6, 0, zp], 1.5, 12),
        cyl([e0 - 6, 0, zp], [e0 + 12, 0, zp], 3.2, 16),
        cyl([xs - 12, 0, zp], [xs + 5, 0, zp], 3.2, 16),
        cyl([xs, y_h + 1, zp], [xs, 4, zp], 2.2, 12)))

    y_t = y_h - 5.0              # servo face that carries the output shaft
    vp.add("servo", join(
        box([xs - 30.2, y_t - 38, zs - 10], [xs + 10.2, y_t, zs + 10]),
        box([xs - 37.2, y_t - 11, zs - 10], [xs + 17.2, y_t - 8.5, zs + 10]),
        cyl([xs, y_t, zs], [xs, y_t + 2.6, zs], 6.5, 28),
        cyl([xs - 14, y_t, zs], [xs - 14, y_t + 1.4, zs], 4.5, 20)))
    vp.add("horn", join(
        cyl([xs, y_h - 2.4, zs], [xs, y_h + 1.6, zs], 6.5, 28),
        box([xs - 4.5, y_h - 1.2, zs], [xs + 4.5, y_h + 1.2, zs + R + 1]),
        cyl([xs, y_h - 1.2, zs + R + 1], [xs, y_h + 1.2, zs + R + 1], 4.5, 20)))
    vp.add("bracket", join(
        box([xs - 44, y_t - 42, zb], [xs + 24, y_t + 2, zs - 10]),
        box([xs - 44, y_t - 13.5, zs - 10], [xs - 30.4, y_t - 11, zs + 12]),
        box([xs + 10.4, y_t - 13.5, zs - 10], [xs + 24, y_t - 11, zs + 12])))

    # controller: perfboard with the Pico, the audio jack, the power jack and the big capacitor
    px0, px1, py0, py1 = 405.0, 495.0, 20.0, 68.0
    zc = zb + 8.0
    posts = [cyl([x, y, zb], [x, y, zc], 2.5, 12) for x in (px0 + 5, px1 - 5) for y in (py0 + 5, py1 - 5)]
    vp.add("perf", join(box([px0, py0, zc], [px1, py1, zc + 1.6]), *posts))
    kx, ky, kz = 444.0, 38.0, zc + 1.6 + 8.5
    vp.add("pico", box([kx - 25.5, ky - 10.5, kz], [kx + 25.5, ky + 10.5, kz + 1.2]))
    vp.add("picoparts", join(
        box([kx - 25.5, ky - 10.5, zc + 1.6], [kx + 25.5, ky - 8, kz]),
        box([kx - 25.5, ky + 8, zc + 1.6], [kx + 25.5, ky + 10.5, kz]),
        box([kx - 3.5, ky - 3.5, kz + 1.2], [kx + 3.5, ky + 3.5, kz + 2.2]),
        box([kx - 27, ky - 4, kz + 1.2], [kx - 20, ky + 4, kz + 4.0])))
    jx = 428.0
    vp.add("jack", join(box([jx - 6, py1 - 12, zc + 1.6], [jx + 6, py1, zc + 7.6]),
                        cyl([jx, py1, zc + 4.6], [jx, py1 + 3.5, zc + 4.6], 3.0, 20)))
    dx = 478.0
    vp.add("power", join(box([dx - 4.5, py1 - 14, zc + 1.6], [dx + 4.5, py1, zc + 12.6]),
                         cyl([dx, py1, zc + 7.6], [dx, py1 + 16, zc + 7.6], 4.6, 20)))
    vp.add("bigcap", cyl([dx, 34, zc + 1.6], [dx, 34, zc + 21.6], 5.0, 24))
    table = z_floor
    vp.add("lead", sweep(spline([[xs - 34, y_t - 19, zs], [xs - 48, y_t - 19, zs - 6], [xs - 62, -14, zb + 3],
                                 [xs - 52, 8, zb + 3], [px1 - 8, py0 + 2, zc + 3]], 40, t0=[-1, 0, 0]), 1.8, sections=10))
    vp.add("powercable", sweep(spline([[dx, py1 + 16, zc + 7.6], [dx, py1 + 34, zc + 2], [dx + 12, 108, table + 4],
                                       [dx + 50, 122, table + 3], [dx + 88, 118, table + 3]], 40, t0=[0, 1, 0]), 2.2, sections=10))
    vp.add("phone", join(box([292, 118, table], [442, 190, table + 8])))
    vp.add("screen", box([297, 122, table + 8], [437, 186, table + 8.4]))
    vp.add("audiocable", join(
        sweep(spline([[jx, py1 + 3.5, zc + 4.6], [jx, py1 + 22, zc], [jx + 6, 104, table + 3],
                      [jx + 28, 132, table + 3], [456, 150, table + 4], [442, 154, table + 4]], 48,
                     t0=[0, 1, 0], t1=[-1, 0, 0]), 1.5, sections=10),
        cyl([jx, py1 + 3.5, zc + 4.6], [jx, py1 + 16, zc + 4.6], 3.4, 16),
        cyl([442, 154, table + 4], [454, 154, table + 4], 3.4, 16)))

    # air tube: over the plug's barb, up and over, down to the syringe tip (shortened: really 1.5-2 m)
    tube_path = spline([[0, 0, plug_z0 + 17.5], [0, 0, z_top + 36], [22, -3, z_top + 66], [62, -6, z_top + 78],
                        [102, -6, z_top + 58], [126, -4, 60], [136, -2, 0], [146, 0, zp + 12], [tip0 - 2, 0, zp],
                        [bar0 - 6, 0, zp]], 140, t0=[0, 0, 1], t1=[1, 0, 0])
    n = len(tube_path)
    a, b = int(n * 0.40), int(n * 0.58)
    vp.add("tubeA", sweep(tube_path[:a], 4.5, 3.0, 16))
    vp.add("tubeB", sweep(tube_path[b:], 4.5, 3.0, 16))
    gap = tube_path[a + 2:b - 1]
    vp.add("tubegap", join(*[sweep(gap[i:i + 3], 1.6, sections=8) for i in range(0, len(gap) - 2, 5)]))
    for e in vp.parts:
        if not e["ao"]:
            log(f"view  {e['id']:10s} {e['nf']:6d} faces")

    meta = {
        "zTop": z_top, "zFloor": z_floor, "shaftR": shaft_r, "aortaR": aorta_r,
        "svc": [float(svc_c[0]), float(svc_c[1])], "vents": vent_list,
        "flange": [[float(x), float(z)] for x, z in flange], "cross": [float(cross[0][0]), float(cross[0][1])],
        "chamberA": ch_a.tolist(), "chamberB": ch_b.tolist(), "chamberR": rad,
        "plugZ0": plug_z0, "tieZ": tie_z, "clampY": clamp_y,
        "air": {"zb": zb, "zs": zs, "zp": zp, "xs": float(xs), "yh": y_h, "R": R, "L": L, "e0": float(e0),
                "thRest": float(th_rest), "thFull": float(th_full), "area": float(area),
                "tip0": tip0, "bar0": bar0, "bar1": bar1, "frontMid": float(front_mid), "sealLen": seal_len,
                "stroke": float(stroke)},
        "tubeBreak": [tube_path[a].tolist(), tube_path[b].tolist(), tube_path[(a + b) // 2].tolist()],
        "tubeTop": tube_path[int(n * 0.22)].tolist(),
        "pico": [kx, ky, kz], "jack": [jx, py1, zc + 4.6], "power": [dx, py1, zc + 7.6], "cap": [dx, 34, zc + 21.6],
        "phone": [367, 154, table + 8],
    }
    vp.save("viewer", meta)


if __name__ == "__main__":
    main()
