import { lookOf, type VehicleSpec } from './spec';

/**
 * Paint schemes, lettering, rivets and hatch lines of everything that is not a plain car, drawn by the car's shader from
 * the place on the pristine body. All companies and brands are made up.
 */

/** Rows of the sheet that number plates and lettering share: 8 of plates, 8 of names, and the police word at the bottom. */
export const SHEET_ROWS = 17;
/** Which scheme the shader uses (`uLivery`). 0 is a plain car, 1 the police. */
const SCHEMES = ['', 'police', 'semi', 'box', 'coach', 'motorhome', 'camper', 'cradle', 'boat'];
export const liveryOf = (s: VehicleSpec): number => Math.max(0, SCHEMES.indexOf(lookOf(s)));

/** One name per row, or two or four side by side. Red is the first colour, green the second. */
const NAMES: readonly (readonly [string, string?][])[] = [
  [['NORTHFALL', 'FREIGHT LINES']],
  [['TUMBLEDOWN', 'FOODS, KEPT COLD SINCE 1961']],
  [['QUILLFEATHER', 'PAPER AND PACKAGING']],
  [['HOBNAIL', 'TOOLS THAT OUTLIVE YOU']],
  [['SILVERWREN'], ['LONGDAY LINES']],
  [['TWO HERONS'], ['ORBIT TOURS']],
  [['Fernway'], ['Wandermere'], ['Skimmer 21'], ['Saltgrass']],
  [['DRAYCOTT', 'HAULAGE'], ['NORTHFALL', 'FREIGHT LINES'], ['WIDE TURNS', 'KEEP BACK 200 FT'], ['LS 4821 KT']],
];

/** Draws all of them, from the row at `y` on. */
export function letterBig(g: CanvasRenderingContext2D, y: number, width: number, height: number): void {
  g.save();
  g.fillStyle = '#000'; g.fillRect(0, y, width, height * NAMES.length);
  // Red and green must not cover each other.
  g.globalCompositeOperation = 'lighter';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  NAMES.forEach((row, i) => row.forEach(([name, under], j) => {
    const w = width / row.length, x = w * (j + 0.5), top = y + i * height, script = name !== name.toUpperCase();
    const write = (text: string, font: string, size: number, at: number, color: string, share: number) => {
      g.font = font.replace('$', `${size}`); g.fillStyle = color;
      g.save(); g.translate(x, top + at); g.scale(Math.min(1.7, (w * share) / g.measureText(text).width), 1); g.fillText(text, 0, 0); g.restore();
    };
    const big = script ? 'italic 700 $px Georgia, "Liberation Serif", serif' : i % 2 ? '800 $px "Arial Black", Arial, "Liberation Sans", sans-serif' : 'italic 900 $px "Arial Black", Arial, "Liberation Sans", sans-serif';
    write(name, big, under ? 86 : 100, height * (under ? 0.38 : 0.54), '#f00', 0.94);
    if (under) write(under, '700 $px Arial, "Liberation Sans", sans-serif', 30, height * 0.86, '#0f0', 0.8);
  }));
  g.restore();
}

/** `hhInk` reads a name, `hhBig` paints a body, `hhMarks` draws what is on top of the paint: seams, rivets, doors. */
export const bigGlsl = /* glsl */ `
/** A name from row \`row\` (0 to 7), piece \`cell\` of \`cells\`, on a board of size \`size\` around \`mid\` on the flat side or back of a body. */
vec2 hhInk(vec3 p, vec3 n, vec2 mid, vec2 size, float row, float cell, float cells) {
  bool side = abs(n.x) > abs(n.z);
  vec2 uv = vec2(side ? .5 - (p.z - mid.x) * sign(p.x) / size.x : .5 + (p.x - mid.x) * sign(n.z) / size.x, .5 + (p.y - mid.y) / size.y);
  float on = step(0., uv.x) * step(uv.x, 1.) * step(0., uv.y) * step(uv.y, 1.);
  uv = clamp(uv, vec2(.004, .02), vec2(.996, .98));
  if (on < .5) return vec2(0.);
  vec2 way = vec2(side ? -sign(p.x) : sign(n.z), 1.) / (size * vec2(cells, ${SHEET_ROWS}.));
  return textureGrad(uPlates, vec2((cell + uv.x) / cells, (${SHEET_ROWS - 9}. - row + uv.y) / ${SHEET_ROWS}.), (side ? hhPx.zy : hhPx.xy) * way, (side ? hhPy.zy : hhPy.xy) * way).rg;
}
/** 1 above a line that swings up from y0 to y1 between two places along the car. */
float hhSweep(vec3 p, float y0, float y1, float z0, float z1, float px) { return smoothstep(-px, px, p.y - mix(y0, y1, smoothstep(z0, z1, p.z))); }
float hhBand(vec3 p, float y0, float y1, float z0, float z1, float w, float px) { return smoothstep(px, -px, abs(p.y - mix(y0, y1, smoothstep(z0, z1, p.z))) - w); }

float hhMask = 0.; // 1 where paint gives way to black glass
vec3 hhBig(vec3 p, vec3 n) {
  int own = int(uLivery + .5), who = int(mod(vState.w + .5, 4.));
  float side = step(.6, abs(n.x)), px = max(hhWide, .002), back = step(n.z, -.6);
  vec3 c = vPaint;
  if (own == 2) {
    // Tractor: stripes along the bonnet and the cab, a name on the doors.
    vec3 tone = who == 0 ? vec3(.75) : who == 1 ? vPaint * .25 : who == 2 ? vec3(.62, .42, .1) : vec3(.5, .52, .55);
    if (who != 3) {
      float run = hhBand(p, 1.95, 1.62, .4, 3.6, .1, px) + hhBand(p, 1.76, 1.48, .4, 3.6, .022, px);
      c = mix(c, tone, clamp(run, 0., 1.) * side);
    }
    if (who == 1) c = mix(c, tone, hhSweep(p, 3.1, 2.6, -.8, 1.4, px) * side);
    vec2 ink = hhInk(p, n, vec2(1.4, 1.46), vec2(.62, .3), 7., mod(vState.w + .5, 2.) < 1. ? 0. : 1., 4.) * side;
    float light = step(dot(vPaint, vec3(.3, .6, .1)), .35);
    c = mix(c, vec3(light * .7 + .02), max(ink.r, ink.g));
  } else if (own == 3) {
    // Trailer: white, with the colours and name of one of four firms on the sides and the doors.
    float z = p.z;
    if (side > .5 || back > .5) {
      vec3 A = who == 0 ? vec3(.01, .05, .22) : who == 1 ? vec3(.5, .02, .015) : who == 2 ? vec3(.015, .16, .07) : vec3(.02, .02, .022), B = who == 0 ? vec3(.02, .28, .62) : who == 1 ? vec3(.85, .4, .02) : who == 2 ? vec3(.35, .5, .06) : vec3(.8, .33, .01);
      if (side > .5) {
        float zz = z;
        if (who == 0) { c = mix(c, A, 1. - hhSweep(p, 3.2, 1.5, -7., -1., px)); c = mix(c, B, hhBand(p, 3.3, 1.58, -7., -1., .05, px)); }
        else if (who == 1) { c = mix(c, A, smoothstep(px, -px, abs(p.y - 1.75) - .2)); c = mix(c, B, smoothstep(px, -px, abs(p.y - 2.02) - .035)); }
        else if (who == 2) { float leaf = (p.y - 2.62) * .9 + (zz + 5.6); c = mix(c, A, smoothstep(px, -px, abs(leaf) - .55)); c = mix(c, B, smoothstep(px, -px, abs(leaf - .85) - .13)); }
        else c = mix(c, B, smoothstep(px, -px, 3.72 - p.y));
      }
      vec2 ink = side > .5 ? hhInk(p, n, vec2(1.1, who == 3 ? 2.65 : 2.85), vec2(8.4, 1.05), float(who), 0., 1.) : hhInk(p, n, vec2(0., 3.35), vec2(2.1, .27), float(who), 0., 1.);
      if (back > .5) ink = max(ink, hhInk(p, n, vec2(-.56, 1.95), vec2(.42, .21), 7., 2., 4.));
      c = mix(c, A, ink.r); c = mix(c, B, ink.g);
    }
  } else if (own == 4) {
    // Coach: sweeping bands toward the back and the name above the windows.
    vec3 dark = vPaint * .22, hot = who == 0 ? vec3(.62, .05, .02) : who == 1 ? vec3(.02, .22, .5) : who == 2 ? vec3(.72, .4, .03) : vec3(.05, .3, .2);
    float lum = dot(vPaint, vec3(.3, .6, .1));
    float s1 = hhSweep(p, 3.7, .2, -5.6, 1.6, px), s2 = hhSweep(p, 3.7, .2, -5.0, 2.4, px), s3 = hhSweep(p, 3.7, .2, -4.8, 2.7, px);
    c = mix(c, hot, (1. - s3) * side); c = mix(c, lum > .3 ? vec3(.05, .055, .06) : vec3(.72), (1. - s2) * side); c = mix(c, hot, (1. - s1) * side);
    c = mix(c, hot, back);
    // The front is black glass from the lamps up, with a sign over the windscreen.
    float mask = smoothstep(-px, px, n.z - .25) * max(smoothstep(-px, px, p.y - 1.08) * step(p.y, 1.8), smoothstep(-px, px, p.y - 3.02));
    c = mix(c, vec3(.008), mask); hhMask = mask;
    c = mix(c, vec3(1., .42, .03), hhInk(p, vec3(0., 0., 1.), vec2(0., 3.2), vec2(1.5, .2), who < 2 ? 4. : 5., mod(float(who), 2.), 2.).r * mask * step(2.5, p.y));
    vec2 ink = hhInk(p, n, vec2(1.6, 3.2), vec2(2.9, .33), who < 2 ? 4. : 5., mod(float(who), 2.), 2.) * side;
    c = mix(c, lum > .3 ? hot : vec3(.8), ink.r * (1. - mask));
  } else if (own == 5 || own == 6) {
    // Motorhome and camper: white, with swooping stripes in one of four sets of colours.
    vec3 A = who == 0 ? vec3(.16, .09, .045) : who == 1 ? vec3(.02, .07, .2) : who == 2 ? vec3(.05, .055, .06) : vec3(.02, .13, .13), B = who == 0 ? vec3(.5, .33, .17) : who == 1 ? vec3(.12, .32, .55) : who == 2 ? vec3(.5, .03, .02) : vec3(.75, .4, .1);
    c *= vec3(.98, .965, .93);
    float up = own == 5 ? 1.42 : 1.22;
    c = mix(c, A, smoothstep(px, -px, p.y - .74) * max(side, back));
    if (side > .5) {
      c = mix(c, A, hhBand(p, up + .95, up - .12, -3.9, .6, .1, px)); c = mix(c, B, hhBand(p, up + .72, up - .27, -3.6, 1.2, .035, px));
      c = mix(c, B, hhBand(p, up + 1.2, up + .06, -4.1, .1, .028, px)); c = mix(c, vec3(.35, .36, .37), hhBand(p, up + .5, up - .36, -3.2, 1.8, .02, px));
    }
    vec2 ink = side > .5 ? (own == 5 ? hhInk(p, n, vec2(2.05, 2.42), vec2(.95, .27), 6., 1., 4.) : hhInk(p, n, vec2(.2, 2.5), vec2(1.5, .42), 6., 0., 4.))
      : own == 5 ? (back > .5 ? hhInk(p, n, vec2(.25, 2.62), vec2(1.0, .28), 6., 1., 4.) : hhInk(p, n, vec2(0., 2.72), vec2(1.3, .36), 6., 1., 4.)) : hhInk(p, n, vec2(0., 2.42), vec2(1.3, .36), 6., 0., 4.);
    c = mix(c, A, ink.r);
  } else if (own == 8) {
    // Boat: colour above, white below, a thin line between, name and number on the sides.
    vec3 white = vec3(.8, .79, .76);
    float deck = step(.35, n.y) * step(1.5, p.y);
    float s1 = hhSweep(p, 1.3, 1.62, -2.6, 2.4, px), s2 = hhBand(p, 1.24, 1.56, -2.6, 2.4, .018, px);
    c = mix(white, vPaint, s1); c = mix(c, vPaint, s2); c = mix(c, white, deck);
    vec2 ink = hhInk(p, n, vec2(-1.5, 1.5), vec2(1.15, .28), 6., who < 2 ? 2. : 3., 4.) * side, num = hhInk(p, n, vec2(1.55, 1.66), vec2(.7, .16), 7., 3., 4.) * side;
    c = mix(c, white, max(ink.r, num.r) * (1. - deck));
  }
  return c;
}

/** How dark a line drawn on the body is, 0 to 1. Bends the light at rivets through hhBump. */
float hhMarks(vec3 p, vec3 n) {
  int own = int(uLivery + .5); float d = 0., side = step(.6, abs(n.x));
  if (own == 3) {
    // Panels of a trailer meet every 1.22 m, with two rows of rivets at each post between them.
    float at = abs(n.x) > .6 ? p.z : abs(n.z) > .6 ? p.x + 9. : p.z, w = abs(fract(at / 1.22) - .5) * 1.22, post = abs(abs(fract(at / .61) - .5) * .61 - .02);
    float up = abs(n.y) > .6 ? p.x : p.y, seen = hhSeen(28.);
    if (n.z > -.6) {
      d = .45 * hhLine(w, .0015, abs(n.x) <= .6 && abs(n.z) > .6 ? hhFw.x : hhFw.z);
      float dot_ = length(vec2(post, (fract(up / .1) - .5) * .1));
      d = max(d, .3 * (1. - smoothstep(.004, .0075, dot_)) * seen);
      if (abs(n.y) < .6) hhBump += vec3(0., 0., 1.) * side * .012 * sin(at * 10.3) * hhSeen(4.);
    }
  } else if (own == 5 || own == 6) {
    // Entry door on the right, with its handle and step light, and hatches along the bottom.
    vec2 q = own == 5 ? vec2(p.z - .85, p.y - 1.43) : vec2(p.z - .55, p.y - 1.42);
    vec2 a = abs(q) - vec2(.34, .9) + .06; float door = length(max(a, 0.)) + min(max(a.x, a.y), 0.) - .06;
    if (side > .5 && p.x < 0.) { d = .9 * hhLine(door, .003, max(hhFw.y, hhFw.z)); d = max(d, step(max(abs(q.x + .27) - .02, abs(q.y + .1) - .07), 0.)); }
    // Hatches: one before and one behind the wheels.
    vec2 h1 = own == 5 ? vec2(-3.3, .72) : vec2(-3.05, .72), h2 = own == 5 ? vec2(-.4, .72) : vec2(1.45, .72);
    if (side > .5) for (int i = 0; i < 2; i++) {
      vec2 k = abs(p.zy - (i == 0 ? h1 : h2)) - vec2(.38, .19) + .03; float r = length(max(k, 0.)) + min(max(k.x, k.y), 0.) - .03;
      if (!(i == 1 && p.x < 0.)) { d = max(d, .85 * hhLine(r, .0025, max(hhFw.y, hhFw.z))); d = max(d, .8 * step(length(p.zy - (i == 0 ? h1 : h2) - vec2(0., .13)) , .022)); }
    }
    if (own == 6 && side > .5) d = max(d, .3 * hhLine(abs(fract(p.y / .3 + .1) - .5) * .3, .0015, hhFw.y)); // ribbed sheets
  }
  return d;
}
`;
