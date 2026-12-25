"""Seats the hair on the heads. Usage: hair.py folder... with the .bin and .webp of each person, changed in place.

Skin that hair hides is sunk below it, so that it cannot come through where triangles are few. Every hair vertex
learns how loosely it hangs (fourth number of the normal) and how far it can move in before it meets the head or
the clothes (fourth number of the position). The glasses are measured first, on ears that are still in place.
"""
import glob, gzip, json, os, sys, numpy as np
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
from scipy.spatial import cKDTree

SKIN, CLOTH, HAIR, SHEET = 0, 1, 2, (2048, 1024)
DEEP, REACH = 0.013, 0.05            # deepest the skin goes, and how close hair must lie to count as covering it
HEAD_BONES, EYES = [3, 4, 5, 6], [5, 6]
TYPES = dict(pos='<i2', nrm='i1', uv='<u2', ji='u1', jw='u1', info='<u2', morph='<i2', idx='<u2')
ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def outward(p, eyes):
    """Away from the middle of the skull and, below it, from the axis of the neck. `hhOut` in crowd.ts is the same."""
    q = p - eyes; q[:, 1] -= np.clip(q[:, 1], -.35, .03); q[:, 2] += .09
    return q / np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-6)

def cast(o, d, tri, solid=None, far=.2):
    """Distance along each ray to the first triangle, or infinity. `solid(triangle, u, v)` can let rays through."""
    a, e1, e2 = tri[:, 0], tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]; best = np.full(len(o), np.inf)
    mid, r = tri.mean(1), np.linalg.norm(tri - tri.mean(1, keepdims=True), axis=2).max(1)
    for s in range(0, len(o), 256):
        O, D = o[s:s + 256], d[s:s + 256]; w = mid[None] - O[:, None]; t = np.einsum('ijk,ik->ij', w, D)
        i, j = np.nonzero((np.einsum('ijk,ijk->ij', w, w) - t * t < r * r) & (t > -r) & (t < far + r))
        h = np.cross(D[i], e2[j]); det = np.einsum('ij,ij->i', e1[j], h); k = np.abs(det) > 1e-12; i, j, h, det = i[k], j[k], h[k], det[k]
        q = O[i] - a[j]; u = np.einsum('ij,ij->i', q, h) / det; c = np.cross(q, e1[j]); v = np.einsum('ij,ij->i', D[i], c) / det; t = np.einsum('ij,ij->i', e2[j], c) / det
        k = (u >= 0) & (v >= 0) & (u + v <= 1) & (t >= 0) & (t < far); i, j, u, v, t = i[k], j[k], u[k], v[k], t[k]
        if solid: k = solid(j, u, v); i, t = i[k], t[k]
        np.minimum.at(best, i + s, t)
    return best

def seat(path):
    b = gzip.open(path).read(); n = int.from_bytes(b[:4], 'little'); h = json.loads(b[4:4 + n]); body = b[4 + n:]
    if 'glasses' in h: return print(h['id'], 'is done already')
    A = {k: np.frombuffer(body, TYPES[k], c, o).copy() for k, (o, c) in h['views'].items()}
    pos, nrm = A['pos'].reshape(-1, 4), A['nrm'].reshape(-1, 4); P = pos[:, :3] / 32767 * h['scale']; kind = A['info'][::2]; uv = A['uv'].reshape(-1, 2) / 65535
    J = np.array(h['joints']).reshape(-1, 3); eyes = J[EYES].mean(0); T = A['idx'][:h['lods'][0]].reshape(-1, 3).astype(int); part = kind[T[:, 0]]
    # The bridge of the nose and the ears, on the bare skin.
    used = np.unique(T[part == SKIN]); q = P[used] - eyes; x = np.abs(q[:, 0])
    nose = (x < .006) & (np.abs(q[:, 1]) < .008); side = (np.abs(q[:, 1]) < .03) & (q[:, 2] < -.03) & (q[:, 2] > -.16); ear = np.argmax(np.where(side, x, 0))
    h['glasses'] = dict(bridge=round(float(P[used][nose, 2].max()), 4), half=round(float(x[ear]), 4), ears=round(float(-q[ear, 2]), 4))
    out = outward(P, eyes); W = np.zeros((len(P), 256)); np.add.at(W, (np.arange(len(P))[:, None], A['ji'].reshape(-1, 4)), A['jw'].reshape(-1, 4) / 255)
    head = (kind == SKIN) & (W[:, HEAD_BONES].sum(1) > .5)
    # Lashes and brows share the material of hair but have their own corners of the sheet.
    hair = (kind == HAIR) & (uv[:, 0] > 1344 / SHEET[0]); th = T[hair[T].all(1)]
    alpha = np.asarray(Image.open(path[:-4] + '.webp').convert('RGBA'))[..., 3]
    def solid(j, u, v):
        c = uv[th[j]]; c = c[:, 0] + (c[:, 1] - c[:, 0]) * u[:, None] + (c[:, 2] - c[:, 0]) * v[:, None]
        return alpha[np.clip((c[:, 1] * SHEET[1]).astype(int), 0, SHEET[1] - 1), np.clip((c[:, 0] * SHEET[0]).astype(int), 0, SHEET[0] - 1)] > 115
    # Covered is what hair hides from every side, not only from straight ahead.
    H = np.nonzero(head)[0]; o = out[H]; e = np.cross(o, [0.31, 0.2, 0.93]); e /= np.linalg.norm(e, axis=1, keepdims=True); f = np.cross(o, e); seen = np.zeros(len(H), int)
    for k in range(16):
        lean, a = (.7, 2.2)[k // 8], k * np.pi / 4; d = o + lean * (np.cos(a) * e + np.sin(a) * f); d /= np.linalg.norm(d, axis=1, keepdims=True)
        seen += ~np.isfinite(cast(P[H] - o * .006, d, P[th], solid, REACH * (1, 1.8)[k // 8]))
    ahead = np.isfinite(cast(P[H] - o * .006, o, P[th], solid, REACH)); bare = (seen > 0) | ~ahead
    deep = np.zeros(len(P)); deep[H] = np.minimum(DEEP, .6 * np.maximum(0, cKDTree(P[H][bare]).query(P[H])[0] - .003))
    N = P - out * deep[:, None]; pos[:, :3] = np.round(N / h['scale'] * 32767)
    # Room to move inward, and how loosely each lock hangs: hair close to the skin is rooted there.
    G = np.nonzero(hair)[0]; solid_ = T[(part == SKIN) | (part == CLOTH)]; gap = cast(P[G], -out[G], N[solid_], None, .06); under = np.isfinite(cast(P[G], out[G], N[solid_], None, .03))
    # The far side of the head is not something hair can lean on.
    gap = np.where(under, 0, np.minimum(gap, .06)); near = cKDTree(P[H]).query(P[G])[0]
    # Hair that lies on the shoulders stays there.
    held = ramp(.01, .05, cKDTree(P[np.unique(T[part == CLOTH])]).query(P[G])[0])
    pos[:, 3] = 0; nrm[:, 3] = 0; pos[G, 3] = np.round(gap / h['scale'] * 32767); nrm[G, 3] = np.round(127 * ramp(.008, .05, near) * held)
    # Far away a head has few triangles. Where they let the scalp through, it gets the hair of the level before.
    at = np.cumsum([0] + h['lods']); levels = [A['idx'][at[i]:at[i + 1]].reshape(-1, 3) for i in range(3)]; S = H[ahead]; shows = []
    def scalp(t):
        nonlocal th
        t = t.astype(int); th = t[hair[t].all(1)]; o = P[S] + out[S] * .12
        return float((cast(o, -out[S], N[t[kind[t[:, 0]] == SKIN]]) < cast(o, -out[S], N[th], solid) - .0005).mean())
    for i in range(3):
        shows.append(scalp(levels[i]))
        if i == 2 and shows[2] > shows[1] + .03:
            cut = lambda t: hair[t.astype(int)].all(1); levels[2] = np.concatenate([levels[2][~cut(levels[2])], levels[1][cut(levels[1])]]); shows.append(scalp(levels[2]))
    idx = np.concatenate(levels).ravel(); h['lods'] = [t.size for t in levels]
    if len(idx) != len(A['idx']): h['views']['idx'][1] = len(idx); body = body[:h['views']['idx'][0]] + bytes(idx.nbytes + -idx.nbytes % 4)
    A['idx'] = idx.astype('<u2')
    for k, v in A.items(): o_ = h['views'][k][0]; r = v.tobytes(); body = body[:o_] + r + body[o_ + len(r):]
    j = json.dumps(h, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as fp: fp.write(gzip.compress(len(j).to_bytes(4, 'little') + j + body, 9, mtime=0))
    print(h['id'], 'covered', int((~bare).sum()), 'of', len(H), 'loose', int((nrm[G, 3] > 12).sum()), 'of', len(G), 'scalp showing per level', ['%.1f%%' % (100 * x) for x in shows], flush=True)

if __name__ == '__main__':
    files = [f for d in sys.argv[1:] for f in sorted(glob.glob(os.path.join(d, '*.bin'))) if os.path.exists(f[:-4] + '.webp')]
    with ProcessPoolExecutor() as ex: list(ex.map(seat, files))
