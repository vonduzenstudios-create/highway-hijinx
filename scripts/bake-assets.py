#!/usr/bin/env python3
"""Rebuilds src/assets from public domain photographs. Only needed when a source or a setting changes.

    pip install numpy pillow
    python3 scripts/bake-assets.py [work-dir]

Sources come from three npm packages that carry Poly Haven, ambientCG and EZ-Tree files; see CREDITS.md.
Surfaces become two JPEGs each: `*_c` is colour, `*_n` holds normal x and y in red and green and roughness in blue.
The sky is one JPEG from 4 degrees below the horizon to straight up, stored as x / (1 + x) so 8 bits hold its range.
"""
import io, os, subprocess, sys, tarfile
import numpy as np
from PIL import Image

WORK = sys.argv[1] if len(sys.argv) > 1 else '/tmp/hh-assets'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets')
LIB, EZ = 'com.mavrodiev.asset-library@1.4.0', '@dgreenheck/ez-tree@1.1.0'
SUN_ELEVATION = 36.0  # degrees, where the game wants the sun; must match SUN in graphics.ts
SKY_BOTTOM = -4.0
os.makedirs(WORK, exist_ok=True)
os.makedirs(OUT, exist_ok=True)
tars = {}


def read(pkg, path):
    if pkg not in tars:
        name = os.path.join(WORK, pkg.replace('/', '_').replace('@', '_') + '.tgz')
        if not os.path.exists(name):
            made = subprocess.run(['npm', 'pack', pkg, '--silent'], cwd=WORK, check=True, capture_output=True, text=True).stdout.split()[-1]
            os.rename(os.path.join(WORK, made), name)
        tars[pkg] = tarfile.open(name)
    return tars[pkg].extractfile('package/' + path).read()


def image(pkg, path, mode='RGB'):
    return Image.open(io.BytesIO(read(pkg, path))).convert(mode)


def save(img, name, q=86):
    p = os.path.join(OUT, name)
    img.save(p, quality=q, subsampling=0) if name.endswith('jpg') else img.save(p, quality=q, method=6)
    print(name, img.size, os.path.getsize(p) // 1024, 'KB')


def surface(name, size, pkg, colour, normal, rough, q=84):
    """rough is an image whose alpha is smoothness (Unity packing), or a plain roughness picture."""
    save(image(pkg, colour).resize((size, size), Image.LANCZOS), name + '_c.jpg', q)
    n = image(pkg, normal).resize((size, size), Image.LANCZOS)
    r = Image.open(io.BytesIO(read(pkg, rough))).resize((size, size), Image.LANCZOS)
    b = r.getchannel('A').point(lambda v: 255 - v) if r.mode == 'RGBA' else r.convert('L')
    x, y, _ = n.split()
    save(Image.merge('RGB', (x, y, b)), name + '_n.jpg', q)


def radiance(b):
    i = b.index(b'\n\n') + 2
    j = b.index(b'\n', i)
    t = b[i:j].split()
    h, w, p = int(t[1]), int(t[3]), j + 1
    out, d = np.zeros((h, w, 4), np.uint8), np.frombuffer(b, np.uint8)
    for y in range(h):
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(d[p]); p += 1
                if n > 128: out[y, x:x + n - 128, c] = d[p]; p += 1; x += n - 128
                else: out[y, x:x + n, c] = d[p:p + n]; p += n; x += n
    return (out[..., :3] * np.ldexp(1.0, out[..., 3].astype(int) - 136)[..., None]).astype(np.float32)


def bilinear(a, u, v):
    """u and v in pixels; wraps sideways."""
    h, w = a.shape[:2]
    v = np.clip(v, 0, h - 1.001)
    x0, y0 = np.floor(u).astype(int), v.astype(int)
    fx, fy = (u - x0)[..., None], (v - y0)[..., None]
    p = a[y0, x0 % w] * (1 - fx) + a[y0, (x0 + 1) % w] * fx
    q = a[y0 + 1, x0 % w] * (1 - fx) + a[y0 + 1, (x0 + 1) % w] * fx
    return (p * (1 - fy) + q * fy).astype(np.float32)


def fbm(h, w, cells, octaves, seed):
    rng, out, amp = np.random.default_rng(seed), np.zeros((h, w), np.float32), 1.0
    for _ in range(octaves):
        g = Image.fromarray(rng.random((max(2, cells * h // w), cells), np.float32))
        g = Image.fromarray(np.concatenate([np.asarray(g)] * 2, 1))  # wraps sideways
        out += amp * (np.asarray(g.resize((w * 2, h), Image.BICUBIC))[:, w // 2:w // 2 + w] - 0.5)
        amp *= 0.55; cells *= 2
    return out


def sky():
    a = radiance(read(LIB, 'HDRIs/kloofendal_48d_partly_cloudy_puresky_2k.hdr'))
    h, w = a.shape[:2]
    lum = a.mean(2)
    sy, sx = np.unravel_index(lum.argmax(), lum.shape)
    elev = 90 - (sy + 0.5) / h * 180
    # Take the sun out of the picture: the game lights the scene with its own, of the same strength.
    el, az = np.radians(90 - (np.arange(h) + 0.5) / h * 180)[:, None], np.radians((np.arange(w) + 0.5 - sx) / w * 360)[None]
    se = np.radians(elev)
    ang = np.degrees(np.arccos(np.clip(np.sin(el) * np.sin(se) + np.cos(el) * np.cos(se) * np.cos(az), -1, 1)))
    solid = (np.pi / h) * (2 * np.pi / w) * np.cos(el)
    disc = ang < 2.2
    around = np.median(a[(ang > 2.2) & (ang < 3.2)], 0)
    power = ((a - around) * (solid * disc)[..., None]).sum((0, 1))
    k = np.clip((ang - 1.6) / 1.2, 0, 1)[..., None]
    a = np.minimum(a, around * 1.6) * (ang < 6)[..., None] + a * (ang >= 6)[..., None]
    a = around * (1 - k) + a * k
    up = np.sin(el).clip(0)
    print('sun was at', round(float(elev), 1), 'deg; irradiance', power.round(2), '; sky on level ground', (a * (solid * up)[..., None]).sum((0, 1)).round(2))
    # 4K, with the sun moved to SUN_ELEVATION and in the middle column. Heights are eased so the horizon and the top stay put.
    W, H = 4096, int(round(4096 / 360 * (90 - SKY_BOTTOM)))
    e = 90 - (np.arange(H) + 0.5) / H * (90 - SKY_BOTTOM)
    s = (elev - SUN_ELEVATION) / (SUN_ELEVATION * (90 - SUN_ELEVATION))
    src = np.where(e > 0, e + s * e * (90 - e), e)
    v = np.repeat(((90 - src) / 180 * h - 0.5)[:, None], W, 1)
    u = np.repeat((((np.arange(W) + 0.5) / W - 0.5) * w + sx)[None], H, 0)
    # The photograph is softer than the screen. Ragged displacement gives cloud edges detail at the finer scale.
    fade = np.clip((90 - e) / 25, 0, 1)[:, None]
    u = u + fbm(H, W, 200, 4, 1) * 3.4 * fade
    v = v + fbm(H, W, 200, 4, 2) * 2.6 * fade
    b = bilinear(a, u, v)
    b *= 1 + fbm(H, W, 160, 4, 3)[..., None] * 0.10 * np.clip(b.min(2, keepdims=True) / b.max(2, keepdims=True) * 2 - 0.9, 0, 1)
    print('horizon', b[H - int(H * 7 / 94):H - int(H * 5 / 94)].mean((0, 1)).round(3), 'max', b.max())
    x = b / (1 + b)
    x = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - 0.055)
    x = x * 255 + np.random.default_rng(4).random(x.shape, np.float32)
    save(Image.fromarray(np.clip(x, 0, 255).astype(np.uint8)), 'sky.jpg', 88)


def leaf(name, size=512):
    """Bleeds leaf colour into the clear parts, so distant leaves do not get dark or white rims."""
    a = np.asarray(image(EZ, f'src/lib/assets/leaves/{name}_color.png', 'RGBA').resize((size, size), Image.LANCZOS)).astype(np.float32)
    c, k = a[..., :3] * a[..., 3:], a[..., 3:].copy()
    fill, have = c.copy(), k.copy()
    s = size
    while s > 1:
        s //= 2
        cc, kk = [np.stack([np.asarray(Image.fromarray(m[..., i]).resize((s, s), Image.BOX).resize((size, size), Image.BILINEAR)) for i in range(m.shape[2])], 2) for m in (c, k)]
        miss = have < 8
        fill, have = np.where(miss, cc, fill), np.where(miss, kk, have)
    rgb = np.where(k > 128, a[..., :3], fill / np.maximum(have, 1e-3))
    im = Image.fromarray(np.concatenate([rgb, k], 2).clip(0, 255).astype(np.uint8), 'RGBA')
    p = os.path.join(OUT, f'leaf_{name}.webp'); im.save(p, quality=88, exact=True, method=6)
    print(name, im.size, os.path.getsize(p) // 1024, 'KB')


P, A = 'Textures/PolyHaven/', 'Textures/ambientCG/'
surface('asphalt', 1024, LIB, P + 'clean_asphalt/clean_asphalt_diff_1k.jpg', P + 'clean_asphalt/clean_asphalt_nor_gl_1k.jpg', P + 'clean_asphalt/clean_asphalt_MetallicSmoothness.png')
for name, src in (('grass', 'leafy_grass'), ('verge', 'forrest_ground_01'), ('gravel', 'rocky_trail')):
    surface(name, 1024, LIB, f'{P}{src}/{src}_diff_1k.jpg', f'{P}{src}/{src}_nor_gl_1k.jpg', f'{P}{src}/{src}_mask_1k.png', 80)
surface('concrete', 1024, LIB, A + 'Concrete034/Concrete034_1K-JPG_Color.jpg', A + 'Concrete034/Concrete034_1K-JPG_NormalGL.jpg', A + 'Concrete034/Concrete034_MetallicSmoothness.png')
surface('weathered', 1024, LIB, P + 'plaster_grey_04/plaster_grey_04_diff_1k.jpg', P + 'plaster_grey_04/plaster_grey_04_nor_gl_1k.jpg', P + 'plaster_grey_04/plaster_grey_04_MetallicSmoothness.png')
surface('steel', 512, LIB, A + 'Metal041A/Metal041A_1K-JPG_Color.jpg', A + 'Metal041A/Metal041A_1K-JPG_NormalGL.jpg', A + 'Metal041A/Metal041A_MetallicSmoothness.png')
surface('bark', 512, EZ, 'src/lib/assets/bark/oak_color_1k.jpg', 'src/lib/assets/bark/oak_normal_1k.jpg', 'src/lib/assets/bark/oak_roughness_1k.jpg')
for n in ('oak', 'ash', 'pine'): leaf(n)
sky()
