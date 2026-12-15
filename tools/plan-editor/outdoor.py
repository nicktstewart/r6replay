"""Removes what is drawn far outside the building (trees, rocks, sheds, other buildings) from the floor plans.

The building is the area defenders stand in during the preparation phase of the user's own replays (its convex
hull): replays and plans share
the level's coordinates, so the two line up exactly. A drawn piece (wall, low cover, glass, railing, furniture) with
no pixel within `--reach` metres of that area is taken away; what stands close to the building stays.

    python tools/plan-editor/outdoor.py <plans dir> <matches dir> [--reach 8] [--dry]

Rewrites the class grids of <plans dir>/simple and <plans dir>/minimal in place, after copying each original to
<name>.orig.png the first time. Maps with no replays (or too few defender positions) are left as they are.
Needs Pillow and NumPy.
"""
import argparse
import gzip
import json
import os
import re
from collections import Counter, deque

import numpy as np
from PIL import Image

C_NONE, C_IN, C_OUT = 0, 1, 2
DRAWN = {3, 4, 6, 8, 9, 11}  # low, wall, glass, railing, furniture, outdoor wall
CELL = 1.0  # metres per footprint cell


def key(name):
    """A map's name with year tags and punctuation dropped: 'ClubHouseY10' and 'Clubhouse' both give 'clubhouse'."""
    return re.sub(r'[^a-z]', '', re.sub(r'Y\d+$', '', name).lower())


def defenders(matches):
    """Per map: {(cell x, cell y): set of rounds} of defenders' positions in the preparation phase."""
    out = {}
    for root, _, files in os.walk(matches):
        for f in files:
            if not f.endswith('.json.gz') or f == 'index.json.gz':
                continue
            try:
                d = json.load(gzip.open(os.path.join(root, f)))
            except (OSError, ValueError):
                continue
            teams = [t.get('role') for t in d.get('teams', [])]
            if 'Defense' not in teams:
                continue
            team = teams.index('Defense')
            cells = out.setdefault(key(d['map']['name']), {})
            rnd = os.path.join(root, f)
            for m in d.get('movement', []):
                if m.get('teamIndex') != team:
                    continue
                for s in m.get('samples', []):
                    if s.get('phase') == 'prep':
                        cells.setdefault((int(np.floor(s['x'] / CELL)), int(np.floor(s['y'] / CELL))), set()).add(rnd)
    return out


def hull(pts):
    """Convex hull (counter-clockwise) of integer points."""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts
    cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0:
            hi.pop()
        hi.append(p)
    return lo[:-1] + hi[:-1]


def footprint(cells, rounds=2):
    """The building: the convex hull of the cells defenders stood in during at least `rounds` rounds, so rooms
    nobody stood in during the preparation phase and courtyards between wings count too. (x0, y0, mask) in world
    cells (y up)."""
    ks = [k for k, r in cells.items() if len(r) >= rounds]
    if len(ks) < 30:
        return None
    # the cells' corners, so the hull covers whole cells
    h = hull([(x + dx, y + dy) for x, y in ks for dx in (0, 1) for dy in (0, 1)])
    xs, ys = [p[0] for p in h], [p[1] for p in h]
    x0, y0 = min(xs), min(ys)
    m = np.zeros((max(ys) - y0, max(xs) - x0), bool)
    cy, cx = np.mgrid[0:m.shape[0], 0:m.shape[1]]
    px, py = cx + x0 + 0.5, cy + y0 + 0.5
    m[:] = True
    for (ax, ay), (bx, by) in zip(h, h[1:] + h[:1]):
        m &= (bx - ax) * (py - ay) - (by - ay) * (px - ax) >= 0
    return x0, y0, m


def near_mask(fp, w, h, ppm, off, reach):
    """The plan's pixels within `reach` metres of the footprint."""
    x0, y0, m = fp
    r = int(np.ceil(reach / CELL))
    m = np.pad(m, r)
    x0, y0 = x0 - r, y0 - r
    # dilate by a disc of radius r cells
    d = np.zeros_like(m)
    ys, xs = np.nonzero(m)
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dx * dx + dy * dy > r * r:
                continue
            yy, xx = ys + dy, xs + dx
            ok = (yy >= 0) & (yy < m.shape[0]) & (xx >= 0) & (xx < m.shape[1])
            d[yy[ok], xx[ok]] = True
    # each plan pixel's world position, then its cell
    i = np.arange(w)
    j = np.arange(h)
    wx = (i + 0.5 - off[0]) / ppm
    wy = (off[1] - (j + 0.5)) / ppm
    cx = np.floor(wx / CELL).astype(int) - x0
    cy = np.floor(wy / CELL).astype(int) - y0
    okx = (cx >= 0) & (cx < d.shape[1])
    oky = (cy >= 0) & (cy < d.shape[0])
    out = np.zeros((h, w), bool)
    sub = d[np.clip(cy, 0, d.shape[0] - 1)][:, np.clip(cx, 0, d.shape[1] - 1)]
    out[:] = sub & oky[:, None] & okx[None, :]
    return out


def clean(cls, near):
    """Takes away drawn pieces (8-connected) with no pixel in `near`; each becomes the ground around it."""
    h, w = cls.shape
    drawn = np.isin(cls, list(DRAWN))
    seen = np.zeros_like(drawn)
    removed = 0
    for sy, sx in zip(*np.nonzero(drawn & ~near)):
        if seen[sy, sx]:
            continue
        piece, q, hit = [], deque([(sy, sx)]), False
        seen[sy, sx] = True
        while q:
            y, x = q.popleft()
            piece.append((y, x))
            hit = hit or near[y, x]
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < h and 0 <= xx < w and drawn[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        q.append((yy, xx))
        if hit:
            continue
        ground = Counter()
        for y, x in piece:
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= yy < h and 0 <= xx < w and not drawn[yy, xx]:
                    ground[int(cls[yy, xx])] += 1
        g = ground.most_common(1)[0][0] if ground else C_NONE
        for y, x in piece:
            cls[y, x] = g
        removed += len(piece)
    return removed


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('plans')
    ap.add_argument('matches')
    ap.add_argument('--reach', type=float, default=6.0)
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    cells = defenders(a.matches)
    for kind in ('simple', 'minimal'):
        p = os.path.join(a.plans, kind, 'plans.json')
        if not os.path.exists(p):
            continue
        for stem, m in sorted(json.load(open(p, encoding='utf-8'))['maps'].items()):
            fp = footprint(cells.get(key(stem), {}))
            if fp is None:
                print(f'{kind} {stem}: no replays, left as is')
                continue
            for f in m['floors']:
                path = os.path.join(a.plans, kind, f['classes'])
                orig = path[:-4] + '.orig.png'
                src = orig if os.path.exists(orig) else path
                im = Image.open(src)
                cls = np.array(im)
                near = near_mask(fp, f['width'], f['height'], f['matrix'][0][0], f['offset'], a.reach)
                n = clean(cls, near)
                print(f'{kind} {stem} {f["name"]}: {n} px removed')
                if a.dry:
                    continue
                if not os.path.exists(orig):
                    im.save(orig)
                out = Image.fromarray(cls, mode=im.mode)
                if im.mode == 'P':
                    out.putpalette(im.getpalette())
                out.save(path)


if __name__ == '__main__':
    main()
