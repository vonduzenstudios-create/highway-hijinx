#!/usr/bin/env python3
"""Makes src/fx/fire.webp: two seconds of a burning puddle, which the game plays back on every flame.

    pip install numpy scipy numba pillow
    python3 scripts/bake-fire.py [out.webp]

A small fluid simulation in three dimensions. Vapour leaves the ground, burns as it rises, and glows by its heat.
What counts is how long ago it caught fire (`age`): hot at once, cooler and redder with time, gone at 1. The picture
is a grid of COLS x ROWS moments that run in a loop, each the square root of the light, so 8 bits hold its range.
COLS, ROWS and the shape of a moment must match `src/fx/flames.ts`. Takes about a minute.
"""
import os, sys
import numpy as np
import scipy.fft as fft
from numba import njit, prange
from PIL import Image

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'fx', 'fire.webp')
NX, NY, NZ = 96, 176, 80            # across, up, deep
CELL = 1.0 / NX                     # metres
COLS, ROWS, W, H = 8, 6, 128, 224   # moments in the picture, pixels of each
FRAMES, BLEND, FPS, SUB = COLS * ROWS, 14, 26, 4
DT, WARM = 1 / FPS / SUB, 70        # frames before the first picture
R0 = 0.24                           # radius of the puddle, metres
LIFT, LIFE, SWIRL = 22.0, 0.95, 0.2
rng = np.random.default_rng(4)


@njit(parallel=True, fastmath=True)
def advect(q, u, v, w, k):
    nx, ny, nz = q.shape
    out = np.empty_like(q)
    for i in prange(nx):
        for j in range(ny):
            for l in range(nz):
                x, y, z = i - u[i, j, l] * k, j - v[i, j, l] * k, l - w[i, j, l] * k
                y = min(max(y, 0.0), ny - 1.001)
                x = min(max(x, 0.0), nx - 1.001); z = min(max(z, 0.0), nz - 1.001)
                a, b, c = int(x), int(y), int(z)
                f, g, h = x - a, y - b, z - c
                out[i, j, l] = (((q[a, b, c] * (1 - f) + q[a + 1, b, c] * f) * (1 - g) + (q[a, b + 1, c] * (1 - f) + q[a + 1, b + 1, c] * f) * g) * (1 - h)
                                + ((q[a, b, c + 1] * (1 - f) + q[a + 1, b, c + 1] * f) * (1 - g) + (q[a, b + 1, c + 1] * (1 - f) + q[a + 1, b + 1, c + 1] * f) * g) * h)
    return out


@njit(parallel=True, fastmath=True)
def sharpen(q, once, back):
    """The second half of a MacCormack step: gives back what the first one blurred, within the old range."""
    nx, ny, nz = q.shape
    out = np.empty_like(q)
    for i in prange(nx):
        for j in range(ny):
            for l in range(nz):
                x = once[i, j, l] + 0.5 * (q[i, j, l] - back[i, j, l])
                lo = hi = once[i, j, l]
                for a, b, c in ((1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)):
                    s = once[min(max(i + a, 0), nx - 1), min(max(j + b, 0), ny - 1), min(max(l + c, 0), nz - 1)]
                    lo, hi = min(lo, s), max(hi, s)
                out[i, j, l] = min(max(x, lo), hi)
    return out


@njit(parallel=True, fastmath=True)
def swirl(u, v, w, amount, dt):
    """Puts back the small eddies that the grid swallows."""
    nx, ny, nz = u.shape
    cx, cy, cz, m = np.zeros_like(u), np.zeros_like(u), np.zeros_like(u), np.zeros_like(u)
    for i in prange(1, nx - 1):
        for j in range(1, ny - 1):
            for l in range(1, nz - 1):
                cx[i, j, l] = (w[i, j + 1, l] - w[i, j - 1, l] - v[i, j, l + 1] + v[i, j, l - 1]) * 0.5
                cy[i, j, l] = (u[i, j, l + 1] - u[i, j, l - 1] - w[i + 1, j, l] + w[i - 1, j, l]) * 0.5
                cz[i, j, l] = (v[i + 1, j, l] - v[i - 1, j, l] - u[i, j + 1, l] + u[i, j - 1, l]) * 0.5
                m[i, j, l] = np.sqrt(cx[i, j, l] ** 2 + cy[i, j, l] ** 2 + cz[i, j, l] ** 2)
    for i in prange(2, nx - 2):
        for j in range(2, ny - 2):
            for l in range(2, nz - 2):
                a, b, c = m[i + 1, j, l] - m[i - 1, j, l], m[i, j + 1, l] - m[i, j - 1, l], m[i, j, l + 1] - m[i, j, l - 1]
                s = amount * dt / CELL / (np.sqrt(a * a + b * b + c * c) + 1e-5) * 1.0
                a, b, c = a * s, b * s, c * s
                u[i, j, l] += (b * cz[i, j, l] - c * cy[i, j, l]) * CELL * 60
                v[i, j, l] += (c * cx[i, j, l] - a * cz[i, j, l]) * CELL * 60
                w[i, j, l] += (a * cy[i, j, l] - b * cx[i, j, l]) * CELL * 60


kx, ky, kz = np.fft.fftfreq(NX) * 2 * np.pi, np.fft.fftfreq(2 * NY) * 2 * np.pi, np.fft.rfftfreq(NZ) * 2 * np.pi
KX, KY, KZ = np.sin(kx)[:, None, None].astype(np.float32), np.sin(ky)[None, :, None].astype(np.float32), np.sin(kz)[None, None, :].astype(np.float32)
K2 = KX ** 2 + KY ** 2 + KZ ** 2
K2[K2 < 1e-6] = np.inf


def settle(u, v, w):
    """Takes out what would squeeze the air. The ground is a mirror."""
    f = [fft.rfftn(np.concatenate([q, s * q[:, ::-1]], 1), workers=4) for q, s in ((u, 1), (v, -1), (w, 1))]
    d = (KX * f[0] + KY * f[1] + KZ * f[2]) / K2
    return [fft.irfftn(q - k * d, s=(NX, 2 * NY, NZ), workers=4)[:, :NY].astype(np.float32) for q, k in zip(f, (KX, KY, KZ))]


def soft(n, amount):
    """Smooth noise over the puddle."""
    q = fft.rfft2(rng.standard_normal((NX, NZ)))
    k = np.hypot(np.fft.fftfreq(NX)[:, None] * NX, np.fft.rfftfreq(NZ)[None] * NZ)
    x = fft.irfft2(q * np.exp(-(k / n) ** 2), s=(NX, NZ))
    return (x / x.std() * amount).astype(np.float32)


X, Z = np.meshgrid((np.arange(NX) + .5) * CELL - .5, (np.arange(NZ) + .5) * CELL - NZ * CELL / 2, indexing='ij')
far = np.hypot(X, Z)
edge = np.minimum(np.minimum(np.arange(NX) + 1, NX - np.arange(NX))[:, None], np.minimum(np.arange(NZ) + 1, NZ - np.arange(NZ))[None])
calm = np.clip(edge / 8, 0, 1).astype(np.float32)[:, None, :] * np.clip((NY - np.arange(NY)) / 14, 0, 1).astype(np.float32)[None, :, None]
calm = 1 - (1 - calm) * 0.2


def heat(left):
    """Temperature, 0..1, of gas with this much of its life left."""
    return np.where(left > 0, np.minimum(1, (1.02 - left) * 5) * np.clip(left, 0, 1) ** 0.5, 0)


def glow(kelvin):
    """Colour of soot at a temperature, for red, green and blue."""
    return np.stack([(1.0 if c == 0 else [0, 1.9, 4.6][c]) * np.exp(14388 / nm * (1 / 1900 - 1 / kelvin)) for c, nm in enumerate((0.61, 0.55, 0.46))], -1) * np.array([1, .27, .034])


def picture(left):
    a = np.clip(left, 0, 1)
    T = 1330 + 620 * heat(a)
    soot = np.clip((a - .22) * 5, 0, 1) ** 1.5 * np.clip((1.0 - a) * 5, .04, 1)
    dens = soot * 9 * CELL
    e, through = np.zeros((NX, NY, 3)), np.ones((NX, NY))
    for l in range(NZ):
        q = 1 - np.exp(-dens[:, :, l])
        e += (through * q)[..., None] * glow(T[:, :, l])
        through *= 1 - q
    # The middle of the grid, from just above the ground, fills the pixels of one moment.
    wide, base = 74, 3
    img = e[(NX - wide) // 2:(NX + wide) // 2, base:base + int(wide * H / W)].transpose(1, 0, 2)[::-1]
    return np.stack([np.asarray(Image.fromarray(img[..., c].astype(np.float32)).resize((W, H), Image.BICUBIC)) for c in range(3)], -1)


def main():
    u, v, w, left = (np.zeros((NX, NY, NZ), np.float32) for _ in range(4))
    k = DT / CELL
    shots, drift, puffs = [], soft(9, 1), soft(6, 1)
    for f in range(WARM + FRAMES + BLEND):
        for _ in range(SUB):
            # The puddle does not burn evenly: patches come and go.
            drift = drift * .93 + soft(9, .37); puffs = puffs * .985 + soft(5, .17)
            on = np.clip((R0 * (1 + .16 * puffs) - far) / .045, 0, 1) * np.clip(.8 + .5 * drift, 0, 1)
            left[:, :3] = np.maximum(left[:, :3], on[:, None])
            v[:, :3] = v[:, :3] * (1 - on[:, None]) + on[:, None] * (.55 + .3 * drift[:, None])
            u[:, :4] += on[:, None] * soft(8, .10)[:, None]; w[:, :4] += on[:, None] * soft(8, .10)[:, None]
            v += LIFT * DT * heat(left).astype(np.float32)
            swirl(u, v, w, SWIRL, DT)
            u, v, w = settle(u, v, w)
            u *= calm; v *= calm; w *= calm
            moved = []
            for q in (u, v, w, left):
                a = advect(q, u, v, w, k)
                moved.append(sharpen(q, a, advect(a, -u, -v, -w, k)))
            u, v, w, left = moved
            left = np.clip(left - DT / LIFE, 0, 1); left[left < .02] = 0
        if f >= WARM:
            shots.append(picture(left))
        if f % 10 == 0:
            print(f, 'fastest', float(np.abs(v).max()).__round__(2), 'm/s', flush=True)
    # The end runs into the beginning.
    for i in range(BLEND):
        t = (i + 1) / (BLEND + 1); t = t * t * (3 - 2 * t)
        shots[i] = shots[i] * t + shots[FRAMES + i] * (1 - t)
    top = np.percentile(np.stack(shots[:FRAMES])[..., 0], 99.7)
    sheet = np.zeros((H * ROWS, W * COLS, 3))
    for i, s in enumerate(shots[:FRAMES]):
        # Clear of the borders of its cell, so neighbours never show.
        x, y = np.minimum(np.arange(W), W - 1 - np.arange(W)) / 9, np.minimum(np.arange(H) / 20, 1)
        s = s * np.clip(x, 0, 1)[None, :, None] * y[:, None, None]
        sheet[(i // COLS) * H:(i // COLS + 1) * H, (i % COLS) * W:(i % COLS + 1) * W] = s
    out = np.sqrt(np.clip(sheet / top, 0, 1))
    Image.fromarray((out * 255 + .5).astype(np.uint8)).save(OUT, quality=84, method=6)
    print(OUT, os.path.getsize(OUT) // 1024, 'KB')


main()
