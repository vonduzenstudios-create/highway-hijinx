#!/usr/bin/env python3
"""Makes src/fx/voices: drivers panicking in a language that does not exist. Only needed to change what they shout.

    apt-get install libttspico-utils flite ffmpeg     (multiverse on Ubuntu)
    pip install numpy scipy soundfile pyworld "setuptools<80"
    python3 scripts/bake-voices.py [work-dir] [take ...]     (names such as m1-line1 to make only those)

Two free speech engines read made-up words calmly. The WORLD vocoder then takes the voice apart, and this script
performs it: pitch climbs and wobbles, words rush, the last vowel is held and torn into a scream, the timbre gets
the bright, hard edge of someone at full volume. The words are ours; none come from another game.
`voices.json` lists every take with the voice's pitch and when its scream breaks out (for a laugh or a line, its length).
A `line` is the exception: the policeman says it in plain English, calmly, and `mouth` says how his lips move.
"""
import json, os, subprocess, sys
import numpy as np
import pyworld as pw
import soundfile as sf
from scipy.interpolate import interp1d
from scipy.ndimage import gaussian_filter1d, median_filter
from scipy.signal import butter, resample_poly, sosfilt, sosfiltfilt

WORK = sys.argv[1] if len(sys.argv) > 1 else '/tmp/hh-voices'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'fx', 'voices')
RATE, HOP = 44100, 0.005
os.makedirs(WORK, exist_ok=True); os.makedirs(OUT, exist_ok=True)

# id: engine, its voice, size of the head (below 1 is bigger), speaking pitch in Hz
WHO = {
    'm1': ('flite', 'rms', 0.98, 108), 'm2': ('pico', 'de-DE', 0.83, 128),
    'f1': ('pico', 'it-IT', 1.0, 200), 'f2': ('pico', 'es-ES', 1.07, 228),
}
# kind, words. The last vowel of a panic or a scream is the one that gets held.
SAY = {
    'm1': [('panic', 'Oy, voddle fip? Nuh nuh nuh, zibbada graah!'), ('panic', 'Wubba doe? Moogah splink, moogah splink, vraah!'),
           ('panic', 'Nuh! Grebbo nuh, dah!'), ('scream', 'Bwaah!'), ('scream', 'Oh, frabbadah!'),
           ('shout', 'Zorga plim! Tubba vindo shpeck!'), ('shout', 'Yubba grizzo, von dibble!'), ('gasp', 'Hoopa!'), ('groan', 'Ohh, my blurgo.'),
           ('line', "Crime doesn't pay.")],
    'm2': [('panic', 'Ei, wasso plimm? Na na na, driggo fluda, waah!'), ('panic', 'Hubba da! Schnibbo da! Mamma lugga, raah!'),
           ('panic', 'Oi oi oi, blutta raah!'), ('scream', 'Jaah!'), ('scream', 'Nei, gorraah!'),
           ('shout', 'Du grimbo! Wo is mei flabba?'), ('shout', 'Takka blumm, du zwibbo!'), ('gasp', 'Hoppa!'), ('groan', 'Uuh, dabba duh.')],
    'f1': [('panic', 'Oh, ma ceffu? No no no, zibba lo carro, vaaa!'), ('panic', 'Guada, guada! Ploffa minni, ploffa minni, daaa!'),
           ('panic', 'Uè, fribbo, naaa!'), ('scream', 'Iaaa!'), ('scream', 'Mamma glippa, naaa!'),
           ('shout', 'Bruzzo flecca! Ta gonfi il dabba!'), ('shout', 'Ma scibbi zuppo, eh?'), ('gasp', 'Oppa!'), ('groan', 'Ohi, la mia fubba.')],
    'f2': [('panic', 'Ay, que flumbo? No no no, chibbi ralda, yaah!'), ('panic', 'Mira ponga! Zubi zubi zubi, daah!'),
           ('panic', 'Ay ay ay, trocka, naah!'), ('scream', 'Aaah!'), ('scream', 'Oh, vindalaah!'),
           ('shout', 'Tu grulla de fompo! Bah!'), ('shout', 'Ocho blingas, tarrado!'), ('gasp', 'Uuy!'), ('groan', 'Ay, mi pobla noggi.')],
}


# What the mouth does for each sound: open, round, lips pressed together, corners pulled wide.
LIPS = {
    'k': (0.2, 0, 0, 0.1), 'r': (0.2, 0.6, 0, 0), 'ay': (0.95, 0, 0, 0.25), 'm': (0, 0, 1, 0), 'd': (0.2, 0, 0, 0.2), 'ah': (0.6, 0, 0, 0.1),
    'z': (0.12, 0, 0, 0.5), 'n': (0.2, 0, 0, 0.3), 't': (0.15, 0, 0, 0.35), 'p': (0, 0, 1, 0), 'ey': (0.6, 0, 0, 0.8), 'pau': (0, 0, 0.1, 0),
}


def lips(voice, text, wav, track):
    """[seconds, open, round, press, stretch] at the middle of every sound of the finished line."""
    said = subprocess.run(['flite', '-voice', voice, '-psdur', '-t', text, '-o', wav], check=True, capture_output=True, text=True).stdout
    x, r = sf.read(wav)
    cut = max(0, np.flatnonzero(np.abs(x) > 0.01 * np.abs(x).max())[0] - 300) / r
    out, was = [], 0.0
    for phone, end in (q.split(':') for q in said.split()):
        at = float(np.interp((was + float(end)) / 2 - cut, track, np.arange(len(track)) * HOP)); was = float(end)
        if phone != 'pau': out.append([round(at, 3), *LIPS[phone]])
    return [[0, *LIPS['pau']], *out, [round(len(track) * HOP, 3), *LIPS['pau']]]


def speak(engine, voice, text, path):
    if engine == 'flite': subprocess.run(['flite', '-voice', voice, '-t', text, '-o', path], check=True)
    else: subprocess.run(['pico2wave', '-l', voice, '-w', path, text], check=True)
    x, r = sf.read(path)
    assert r == 16000, r
    on = np.flatnonzero(np.abs(x) > 0.01 * np.abs(x).max())
    return np.ascontiguousarray(x[max(0, on[0] - 300):on[-1] + 800]), r


def smooth(t, a, b):
    u = np.clip((t - a) / max(1e-6, b - a), 0, 1)
    return u * u * (3 - 2 * u)


def held_vowel(f0, sp, r):
    """The most open, loudest moment of the last word that has one: where a scream can live."""
    hz = np.linspace(0, r / 2, sp.shape[1])
    band = lambda a, b: gaussian_filter1d(10 * np.log10(sp[:, (hz >= a) & (hz < b)].mean(1) + 1e-12), 3)
    body, bright = band(100, 3000), band(650, 1500) - band(150, 500)
    v = f0 > 0
    good = v & (body > body[v].max() - 11)
    good[: len(f0) // 3] = False
    runs = np.split(np.flatnonzero(good), np.flatnonzero(np.diff(np.flatnonzero(good)) > 1) + 1)
    last = [q for q in runs if len(q) >= 10][-1]
    last = last[-60:]
    last = last[len(last) // 5: -2]
    return int(last[np.argmax(body[last] + 0.8 * bright[last])])


def perform(x, r, kind, size, base, rng, track=None):
    """`track` is filled with where in the calm recording each frame came from, seconds."""
    f0, t = pw.harvest(x, r, f0_floor=60, f0_ceil=420, frame_period=HOP * 1000)
    f0 = pw.stonemask(x, f0, t, r)
    sp, ap = pw.cheaptrick(x, f0, t, r), pw.d4c(x, f0, t, r)
    n, power = len(f0), 10 * np.log10(sp.mean(1) + 1e-12)
    # Shorten the polite pauses between words.
    quiet = gaussian_filter1d(power, 3) < power.max() - 42
    src, run = [], 0
    for i in range(n):
        run = run + 1 if quiet[i] else 0
        if run < 12: src.append(i)
    src = np.array(src, float)

    pace = {'panic': 1.12, 'scream': 1.0, 'shout': 1.12, 'gasp': 1.25, 'groan': 0.85, 'line': 0.72}[kind]
    hold = {'panic': 0.95, 'scream': 1.05, 'shout': 0.0, 'gasp': 0.0, 'groan': 0.25, 'line': 0.0}[kind] * (0.85 + 0.35 * rng.random())
    if hold:
        c = held_vowel(f0, sp, r)
        lead = src[src < c]
        if kind == 'scream': lead = lead[-int(0.6 / HOP):]  # straight to the point
        # Words tumble out faster and faster.
        speed = pace * (1 + (0.42 if kind == 'panic' else 0) * np.linspace(0, 1, 400))
        warp = np.cumsum(1 / speed); warp = (warp - warp[0]) / (warp[-1] - warp[0])
        m = int(len(lead) / np.mean(speed))
        a = lead[np.clip((np.interp(np.linspace(0, 1, m), warp, np.linspace(0, 1, 400)) * (len(lead) - 1)).astype(int), 0, len(lead) - 1)]
        h = int(hold / HOP)
        # Wander around the vowel, so the held sound stays alive.
        near = [k for k in range(max(0, c - 7), min(n, c + 8)) if f0[k] > 0]
        w = gaussian_filter1d(rng.standard_normal(h + 80), 9)[40:40 + h]
        b = np.interp(w / (np.abs(w).max() + 1e-9), [-1, 1], [near[0], near[-1]])
        z = src[src >= c][::1]
        z = z[: int(0.16 / HOP)]
        frames, onset, stop = np.concatenate([a, b, z]), len(a), len(a) + h
    else:
        m = int(len(src) / pace)
        frames = src[np.linspace(0, len(src) - 1, m).astype(int)]
        onset = stop = len(frames)
    if track is not None: track[:] = list(frames * HOP)
    N, T = len(frames), np.arange(len(frames)) * HOP
    total, t0, t1 = N * HOP, onset * HOP, stop * HOP

    i0 = np.clip(frames.round().astype(int), 0, n - 1)
    voiced = f0[i0] > 0
    voiced[onset:stop] = True
    mid = np.median(f0[f0 > 0])
    # Speech melody: what the engine did, but wider.
    lf = np.where(f0 > 0, np.log(np.maximum(f0, 1) / mid), np.nan)
    ok = np.flatnonzero(~np.isnan(lf)); lf = np.interp(np.arange(n), ok, lf[ok])
    melody = gaussian_filter1d(np.clip(lf[i0], -0.45, 0.45), 3) * {'panic': 1.25, 'shout': 1.5, 'scream': 1.0, 'gasp': 1.3, 'groan': 0.9, 'line': 1.35}[kind]
    top = 3.3 if base < 160 else 3.0
    if kind == 'panic': lift = 1.5 + 0.65 * smooth(T, 0, t0)
    elif kind == 'shout': lift = 1.75 + 0.15 * np.sin(T * 5)
    elif kind == 'gasp': lift = 1.5 + 0.7 * T / total
    elif kind == 'groan': lift = 1.05 - 0.25 * T / total
    elif kind == 'line': lift = 1.06 - 0.22 * T / total  # it settles: that is that
    else: lift = np.full(N, 1.9)
    if kind in ('panic', 'scream'):
        s = smooth(T, t0 - 0.05, t0 + 0.13)
        cry = top * (0.93 + 0.1 * np.sin(np.pi * np.clip((T - t0) / max(0.1, t1 - t0), 0, 1) ** 0.7) - 0.28 * smooth(T, t1 - 0.3, total))
        lift = lift * (1 - s) + cry * s
        melody = melody * (1 - s)
    else: s = np.zeros(N)
    shake = gaussian_filter1d(rng.standard_normal(N), 2.2); shake /= shake.std()
    drift = gaussian_filter1d(rng.standard_normal(N), 16); drift /= drift.std()
    wob = 0.014 * np.sin(2 * np.pi * np.cumsum(5.8 + 0.8 * drift) * HOP) * (0.5 + s)
    f = base * lift * np.exp(melody + 0.009 * shake * (1 + s) + 0.022 * drift + wob)
    f = np.where(voiced, f, 0.0)

    # A bigger or smaller head, a wide open mouth, and the hard edge of a raised voice.
    bins = sp.shape[1]; hz = np.linspace(0, r / 2, bins)
    effort = {'panic': 0.65, 'scream': 0.9, 'shout': 0.85, 'gasp': 0.35, 'groan': 0.0, 'line': 0.3}[kind]
    S, A = np.empty((N, bins)), np.empty((N, bins))
    lsp = np.log(sp + 1e-16)
    for k in range(N):
        e = effort + (1 - effort) * s[k]
        # Shouting opens the jaw: the first resonance climbs, the rest barely move.
        jaw = 1 + 0.2 * e * np.exp(-((hz / 1300) ** 2))
        at = np.clip(hz / (size * jaw), 0, r / 2)
        q = np.interp(at, hz, lsp[i0[k]])
        tilt = e * (11 * smooth(hz, 700, 2600) - 5 * (1 - smooth(hz, 150, 700))) / 4.343
        S[k] = np.exp(q + tilt)
        rough = 0.10 + 0.22 * s[k]
        A[k] = np.clip(np.interp(at, hz, ap[i0[k]]) + (rough * smooth(hz, 1500, 7000) if voiced[k] else 0), 1e-4, 1)
    y = pw.synthesize(f, S, A, r, HOP * 1000)

    # A scream tears: the folds beat unevenly, which the ear hears as alarm.
    m = np.arange(len(y)) / r
    fi, si = np.interp(m, T, np.where(f > 0, f, base * 2)), np.interp(m, T, s)
    half = np.cumsum(fi / 2) / r + 0.03 * np.cumsum(rng.standard_normal(len(y))) / np.sqrt(r)
    grit = interp1d(T, np.clip(0.5 + 0.35 * drift, 0.1, 1), fill_value='extrapolate')(m)
    y *= 1 - si * grit * 0.42 * (0.5 + 0.5 * np.sin(2 * np.pi * half)) - si * grit * 0.2 * (0.5 + 0.5 * np.sin(2 * np.pi * 73 * m + 2 * np.sin(7 * m)))

    # Even out the words, let the scream stand above them.
    env = np.sqrt(gaussian_filter1d(y * y, 0.03 * r) + 1e-10)
    y *= (env / env.max() + 0.03) ** -0.35
    y *= 0.55 + 0.45 * np.interp(m, T, np.maximum(s, 0.75 * smooth(T, 0, max(0.2, t0)) if kind == 'panic' else (0 if hold and kind != 'groan' else 1)))
    y = resample_poly(y, 441, 160)
    m = np.arange(len(y)) / RATE
    # The engines stop at 8 kHz. Breath and spit above that follow the band just below.
    band = sosfiltfilt(butter(4, [4500, 7400], 'bandpass', fs=RATE, output='sos'), y)
    air = sosfilt(butter(4, [7300, 14500], 'bandpass', fs=RATE, output='sos'), rng.standard_normal(len(y)))
    y += 0.35 * air / air.std() * np.sqrt(gaussian_filter1d(band * band, 0.004 * RATE))
    y = sosfilt(butter(2, 130 if base < 160 else 180, 'highpass', fs=RATE, output='sos'), y)
    y /= np.abs(y).max()
    y = np.tanh(y * (1.6 + 1.2 * effort)); y /= np.abs(y).max()
    fade = int(0.05 * RATE); y[:200] *= np.linspace(0, 1, 200); y[-fade:] *= np.linspace(1, 0, fade)
    return y * 0.9, (t0 + 0.12 if kind in ('panic', 'scream') else 0.0), f


def save(name, y):
    out = os.path.join(WORK, name + '.out.wav'); sf.write(out, y, RATE)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', out, '-ac', '1', '-ar', '44100', '-b:a', '56k', '-map_metadata', '-1', os.path.join(OUT, name + '.mp3')], check=True)


# The man on the bridge. id: how many "ha"s, pitch at the start and end against his speaking voice, vowel (0 open, 1 narrow).
LAUGHS = {'laugh1': (4, 1.75, 1.45, 0.0), 'laugh2': (4, 2.0, 1.55, 0.75), 'laugh3': (6, 2.35, 1.5, 0.0), 'laugh4': (6, 1.9, 1.35, 0.35)}


def laugh(x, r, size, base, count, high, low, narrow, rng):
    """Breath, voice, breath, voice, five times a second: built from the open vowel of one spoken "ha"."""
    f0, t = pw.harvest(x, r, f0_floor=60, f0_ceil=420, frame_period=HOP * 1000)
    sp = pw.cheaptrick(x, f0, t, r)
    c = held_vowel(f0, sp, r)
    beat, tail = 0.2, 0.1
    N = int((count * beat + tail) / HOP); T = np.arange(N) * HOP
    k = np.minimum((T / beat).astype(int), count - 1); at = T - k * beat  # which ha, and how far into it
    last = k == count - 1
    span = np.where(last, beat + tail, beat)
    voiced = (at > 0.05) & (at < span - 0.035)
    u = np.clip((at - 0.05) / (span - 0.085), 0, 1)
    each = 1 + 0.05 * rng.standard_normal(count)
    arc = low + (high - low) * (1 - k / max(1, count - 1)) ** 0.8
    if count > 4: arc = arc * np.array([0.86, 1.0, 1.04, 1.02, 0.98, 0.95])[k]  # the big one swells first
    shake = gaussian_filter1d(rng.standard_normal(N), 2.2); shake /= shake.std()
    f = base * arc * each[k] * (1.1 - 0.24 * u) * (1 + 0.012 * shake)
    f = np.where(voiced, f, 0.0)
    loud = np.where(voiced, np.exp(-1.7 * u) * smooth(at, 0.045, 0.085), 0) + 0.13 * smooth(at, 0, 0.02) * (1 - smooth(at, 0.05, 0.08)) + 0.05 * (u >= 1)
    loud *= (1 - 0.3 * k / count) * (0.94 + 0.06 * rng.standard_normal(count))[k]
    hz = np.linspace(0, r / 2, sp.shape[1])
    S, A = np.empty((N, len(hz))), np.empty((N, len(hz)))
    for i in range(N):
        q = np.log(sp[int(np.clip(c + 5 * np.sin(i * 0.31), 0, len(sp) - 1))] + 1e-16)
        # A narrower vowel, "heh": the first resonance drops, the second climbs.
        w = 1.14 - 0.3 * narrow * np.exp(-((hz / 900) ** 2)) + 0.22 * narrow * np.exp(-(((hz - 1900) / 700) ** 2))
        v = np.interp(np.clip(hz / (size * w), 0, r / 2), hz, q)
        bright = 7 * smooth(hz, 700, 2600) * (1 - 0.4 * u[i])
        S[i] = np.exp(v + (bright + 20 * np.log10(loud[i] + 1e-4)) / 4.343)
        A[i] = np.clip(0.02 + (0.3 + 0.35 * u[i]) * smooth(hz, 900, 5500), 0, 1) if voiced[i] else 1.0
    y = pw.synthesize(f, S, A, r, HOP * 1000)
    y = resample_poly(y, 441, 160)
    y = sosfilt(butter(2, 110, 'highpass', fs=RATE, output='sos'), y); y /= np.abs(y).max()
    y = np.tanh(y * 1.9); y /= np.abs(y).max()
    fade = int(0.03 * RATE); y[-fade:] *= np.linspace(1, 0, fade)
    # The game trims silence at the front, so begin with audible breath.
    return y * 0.9, count * beat + tail


def main():
    index, only = os.path.join(OUT, 'voices.json'), sys.argv[2:]
    takes = json.load(open(index)) if only else {}
    engine, voice, size, base = WHO['m2']
    x, r = speak(engine, voice, 'Ha! Haah!', os.path.join(WORK, 'ha.wav'))
    for i, (name, shape) in enumerate(LAUGHS.items()):
        if only and 'm2-' + name not in only: continue
        y, length = laugh(x, r, size, base, *shape, np.random.default_rng(40 + i))
        takes['m2-' + name] = {'pitch': base, 'peak': round(length, 3)}
        save('m2-' + name, y)
    for w, (engine, voice, size, base) in WHO.items():
        count = {}
        for j, (kind, text) in enumerate(SAY[w]):
            count[kind] = count.get(kind, 0) + 1
            name = f'{w}-{kind}{count[kind]}'
            if only and name not in only: continue
            x, r = speak(engine, voice, text, os.path.join(WORK, name + '.wav'))
            track = []
            y, peak, f = perform(x, r, kind, size, base, np.random.default_rng(j * 7 + len(w) + ord(w[0]) + int(w[1])), track)
            save(name, y)
            takes[name] = {'pitch': base, 'peak': round(peak, 3)}
            if kind == 'line': takes[name].update(peak=round(len(y) / RATE, 3), mouth=lips(voice, text, os.path.join(WORK, 'lips.wav'), track))
            v = f[f > 0]
            print(f"{name:12} {len(y) / RATE:.2f}s scream at {peak:.2f}s  pitch {np.percentile(v, 5):.0f} / {np.median(v):.0f} / {v.max():.0f}")
    with open(index, 'w') as f: f.write('{\n' + ',\n'.join(f' {json.dumps(k)}: {json.dumps(v)}' for k, v in takes.items()) + '\n}\n')


if __name__ == '__main__': main()
