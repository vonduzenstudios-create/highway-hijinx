import { describe, expect, it } from 'vitest';
import { RATE } from '../src/fx/synth';
import { choose, Stretch, TAKES } from '../src/fx/voices';

const tone = (hz: number, seconds: number) => Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE));
/** Plays a whole recording; the clip may skip the fades at its ends. */
function play(x: Float32Array, speed: number, pitch: number): Float32Array {
  const s = new Stretch(x), out: number[] = [];
  while (!s.done) out.push(...s.next(speed, pitch));
  return Float32Array.from(out);
}
/** Upward zero crossings a second, over the middle half. */
function note(x: Float32Array): number {
  let n = 0; const a = Math.floor(x.length / 4), b = Math.floor((x.length * 3) / 4);
  for (let i = a; i < b; i++) if (x[i] <= 0 && x[i + 1] > 0) n++;
  return (n * RATE) / (b - a);
}

describe('drivers crying out', () => {
  it('keep one voice per person, and the same words for the same seed', () => {
    for (const pitch of [96, 118, 139, 182, 215, 239]) {
      const who = new Set<string>();
      for (const kind of ['gasp', 'panic', 'scream', 'shout', 'groan'] as const) for (let seed = 0; seed < 5; seed++) {
        const t = choose(kind, pitch, 1.5, seed)!;
        expect(t.kind).toBe(kind); expect(choose(kind, pitch, 1.5, seed)).toBe(t);
        who.add(t.who);
      }
      expect(who.size).toBe(1);
      expect([...who][0][0]).toBe(pitch < 160 ? 'm' : 'f');
    }
  });
  it('pick short words when there is little time', () => {
    for (const p of [110, 210]) for (let s = 0; s < 6; s++) expect(choose('panic', p, 0.5, s)!.peak).toBeLessThan(2.2);
    for (const t of TAKES) if (t.kind === 'panic') expect(t.peak).toBeGreaterThan(0.5);
  });
  it('laugh for as long as asked, never the same way twice running, and stay quiet when there is no such cry', () => {
    const three = [choose('laugh', 125, 0.9, 1)!, choose('laugh', 125, 0.9, 2)!, choose('laugh', 125, 1.4, 3)!];
    expect(new Set(three).size).toBe(3);
    expect(three.map((t) => t.peak)).toEqual([0.9, 0.9, 1.3]);
    expect(choose('yodel' as 'laugh', 125, 1, 1)).toBeUndefined();
  });
  it('pass through untouched at normal speed', () => {
    const x = tone(220, 1), y = play(x, 1, 1);
    for (let i = 3000; i < 40000; i += 97) expect(y[i]).toBeCloseTo(x[i], 4);
  });
  it('last longer in slow motion without dropping in pitch', () => {
    const x = tone(300, 1), y = play(x, 0.25, 1);
    expect(y.length / x.length).toBeCloseTo(4, 0);
    expect(note(y)).toBeGreaterThan(285); expect(note(y)).toBeLessThan(315);
    expect(y.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThan(1.05);
  });
});
