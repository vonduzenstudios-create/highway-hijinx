import { CanvasTexture, SRGBColorSpace } from 'three';
import { wayTurn, wayX } from '../world/bend';
import { INNER_EDGE, OUTER_EDGE, PERIOD, RAIL_X } from '../world/road';

/** Size of the picture on the screen, and the height of the strip along its bottom. */
const W = 512, HGT = 296, BAR = 44;
const FONT = '"Helvetica Neue", Arial, "Liberation Sans", sans-serif';
/** The map is seen from behind and above the car: metres back, and what makes a metre there a pixel. */
const BACK = 182, ZOOM = 150, RISE = 273, SKY = -20;
/** How far ahead and behind the map is drawn, metres. */
const FAR = 1500, NEAR = -75;
/** Pictures a second. */
const RATE = 7;
const MILE = 1609.34, FOOT = 0.3048;
/** Miles to wherever its owner was going, and the time of day in seconds, when the game starts. */
const TRIP = 11.8, CLOCK = 15.7 * 3600;

/** Where on the road the map is centred, and which way it looks. */
export interface Spot { x: number; z: number; dir: 1 | -1 }

/** Turns places in the world into places on the screen, with the road ahead pointing up. `z` is along the straight road of the physics; bends are added here. */
export function chart({ x, z, dir }: Spot): (px: number, pz: number) => [number, number, number] {
  const turn = wayTurn(z), l = Math.hypot(1, turn), tx = (turn / l) * dir, tz = dir / l, x0 = x + wayX(z);
  return (px, pz) => {
    const dx = px + wayX(pz) - x0, dz = pz - z, ahead = dx * tx + dz * tz, right = dz * tx - dx * tz, k = ZOOM / (Math.max(ahead, NEAR - 40) + BACK);
    return [W / 2 + right * k, SKY + RISE * k, k];
  };
}

/** Rounded the way a GPS does it: feet when near, tenths of a mile further off. */
export function distance(metres: number): string {
  const miles = metres / MILE;
  if (miles >= 0.19) return `${miles.toFixed(1)} mi`;
  return `${Math.max(50, Math.round(metres / FOOT / 50) * 50)} ft`;
}

const clock = (seconds: number) => { const m = Math.floor(seconds / 60), h = Math.floor(m / 60) % 12; return `${h || 12}:${String(m % 60).padStart(2, '0')}`; };
/** Always the same number for the same place, 0 to 1. */
const chance = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/** What the map needs to know about a car. */
export interface Driven { position: { x: number; z: number }; velocity: { z: number }; forward: { x: number; z: number }; dir: 1 | -1; speed: number }

/**
 * The navigation in the dashboard: a map that follows the road as it is drawn, bends and all. There is one picture, and
 * it shows where the car is that the player looks out of. All other cars show the same, too small to tell.
 */
export class Gps {
  readonly picture: CanvasTexture;
  private g: CanvasRenderingContext2D;
  private wait = 0;
  private time = CLOCK;
  private left = TRIP * MILE;
  private car: Driven | null = null;
  /** 0 hidden .. 1 fully down, and the last distance told. */
  private card = 0;
  private told = 0;

  constructor() {
    const c = document.createElement('canvas'); c.width = W; c.height = HGT;
    this.g = c.getContext('2d')!;
    this.picture = new CanvasTexture(c); this.picture.colorSpace = SRGBColorSpace; this.picture.anisotropy = 8;
    this.draw({ position: { x: -INNER_EDGE - 9, z: -300 }, velocity: { z: 29 }, forward: { x: 0, z: 1 }, dir: 1, speed: 29 });
  }

  /** Once a frame. `police`: metres to where some have been reported, or null. */
  /** Degrees Fahrenheit outside. */
  outside = 72;
  update(car: Driven | null, police: number | null, dt: number): void {
    this.time += dt;
    if (car !== this.car) { this.car = car; this.wait = 0; this.card = 0; }
    if (!car) return;
    this.left -= Math.max(0, car.velocity.z * car.dir) * dt;
    if (this.left < MILE) this.left += TRIP * MILE;
    if (police !== null) this.told = police;
    const want = police !== null ? 1 : 0;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = Math.max(0, this.wait + 1 / RATE);
    this.card += Math.max(-0.5, Math.min(0.5, want - this.card));
    this.draw(car);
  }

  private draw(car: Driven): void {
    const g = this.g, { dir } = car, z = car.position.z, on = chart({ x: car.position.x, z, dir });
    g.save(); g.beginPath(); g.rect(0, 0, W, HGT); g.clip();
    g.lineCap = g.lineJoin = 'round'; g.textBaseline = 'middle';
    g.fillStyle = '#1b2530'; g.fillRect(0, 0, W, HGT);
    /** A strip along the road, between two distances from its middle. Metres. */
    const strip = (a: number, b: number, from: number, to: number, color: string) => {
      const n = Math.max(2, Math.ceil(Math.abs(to - from) / 30)), at = (i: number) => z + dir * (from + (to - from) * (i / n) ** 1.6);
      g.fillStyle = color; g.beginPath();
      for (let i = 0; i <= n; i++) { const [x, y] = on(a, at(i)); g.lineTo(x, y); }
      for (let i = n; i >= 0; i--) { const [x, y] = on(b, at(i)); g.lineTo(x, y); }
      g.fill();
    };
    /** Nothing further back than the lower edge of the map. */
    const seen = (pz: number) => z + dir * Math.max(NEAR, (pz - z) * dir);
    /** A side street through these places, `wide` metres. */
    const street = (path: number[][], wide: number, color: string) => {
      g.strokeStyle = color;
      path.map(([x, pz]) => on(x, seen(pz))).forEach((q, i, all) => {
        if (!i) return;
        const p = all[i - 1];
        g.lineWidth = Math.max(1.2, (wide * (p[2] + q[2])) / 2); g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke();
      });
    };
    const ahead = (pz: number) => (pz - z) * dir;
    // The woods along the highway, and what lies behind them.
    strip(-150, 150, NEAR, FAR, '#1d3529');
    const cell = PERIOD / 6, here = Math.round(z / cell);
    for (let i = here - 6; i <= here + 6; i++) for (const s of [-1, 1]) {
      const z0 = i * cell, r = (k: number) => chance(i, k + s * 0.5), side = (d: number) => s * d, near = 165 + 30 * r(1), z1 = z0 + cell;
      if (ahead(z0) < NEAR - cell && ahead(z1) < NEAR - cell || Math.min(ahead(z0), ahead(z1)) > FAR) continue;
      // A lake or a park in some of the blocks.
      const kind = r(2);
      if (kind > 0.62) {
        g.fillStyle = kind > 0.82 ? '#17395a' : '#22402e'; g.beginPath();
        for (let a = 0; a < 14; a++) { const t = (a / 14) * 6.2832, q = 1 + 0.25 * Math.sin(t * 3 + i); const [x, y] = on(side(330 + 95 * Math.cos(t) * q), seen(z0 + cell * (0.5 + 0.34 * Math.sin(t) * q))); g.lineTo(x, y); }
        g.fill();
      }
      // Streets: one beside the woods, one further out, and links between them.
      for (const [d, w] of [[205, 9], [470, 7]]) street([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => i / 8).map((t) => [side(d + 14 * Math.sin((z0 + cell * t) * 0.011)), z0 + cell * t]), w, '#46566a');
      const zl = z0 + cell * (0.15 + 0.3 * r(3));
      if (ahead(zl) > NEAR) { street([[side(205), zl], [side(470), zl + 20], [side(900), zl - 40 * r(4)]], 6, '#3a4959'); street([[side(near), zl + 110], [side(330), zl + 110]], 5, '#3a4959'); }
    }
    // The road over the bridge, where it really is.
    const bridges = [-1, 0, 1].map((i) => (Math.round(z / PERIOD) + i) * PERIOD).filter((b) => ahead(b) > NEAR && ahead(b) < FAR);
    strip(-RAIL_X, RAIL_X, NEAR, FAR, '#56687d');
    strip(-INNER_EDGE, INNER_EDGE, NEAR, FAR, '#1d3529');
    // The way to go: our side of the road.
    const [a, c] = [-dir * (INNER_EDGE + 0.5), -dir * OUTER_EDGE];
    strip(a + dir * 3, c - dir * 3, 0, FAR, '#0e4fa8'); strip(a, c, 0, FAR, '#3f9bff');
    for (const b of bridges) {
      street([[-900, b], [900, b]], 15, '#1b2530'); street([[-900, b], [900, b]], 10, '#8393a6');
      const [x, y, k] = on(-dir * 130, b);
      if (k > 0.26 && y > 74) this.label('Overpass Rd', x, y - 15);
    }
    // Number of the highway.
    for (let i = -1; i < 3; i++) {
      const pz = (Math.round(z / 580) + i + 0.5) * 580, [x, y, k] = on(dir * 20, pz);
      if (ahead(pz) < 40 || k < 0.24 || y < 60) continue;
      g.fillStyle = '#f2f5f8'; g.beginPath(); g.roundRect(x - 15, y - 13, 30, 26, 8); g.fill();
      g.fillStyle = '#16202a'; g.textAlign = 'center'; g.font = `700 18px ${FONT}`; g.fillText('41', x, y + 1);
    }
    // The car. It turns on the map when it changes lanes.
    const [cx, cy] = on(car.position.x, z), yaw = Math.atan2(-car.forward.x * dir, car.forward.z * dir);
    g.save(); g.translate(cx, cy); g.rotate(yaw);
    g.fillStyle = '#ffffff38'; g.beginPath(); g.arc(0, 0, 27, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.strokeStyle = '#0b2f63'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -20); g.lineTo(16, 16); g.lineTo(0, 8); g.lineTo(-16, 16); g.closePath(); g.stroke(); g.fill();
    g.restore();
    this.words(car);
    g.restore();
    this.picture.needsUpdate = true;
  }

  private label(words: string, x: number, y: number): void {
    const g = this.g;
    g.font = `600 17px ${FONT}`; g.textAlign = 'center'; g.strokeStyle = '#1b2530'; g.lineWidth = 5; g.strokeText(words, x, y); g.fillStyle = '#dce6f0'; g.fillText(words, x, y);
  }

  /** What to do next, how fast, how far, and the warning. */
  private words(car: Driven): void {
    const g = this.g, mph = Math.round(car.speed * 2.23694);
    g.fillStyle = '#0c5c46'; g.beginPath(); g.roundRect(10, 10, 214, 66, 11); g.fill();
    g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(38, 62); g.lineTo(38, 26); g.moveTo(26, 38); g.lineTo(38, 25); g.lineTo(50, 38); g.stroke();
    g.textAlign = 'left'; g.font = `700 28px ${FONT}`; g.fillText(distance(this.left), 68, 32); g.font = `500 17px ${FONT}`; g.fillText(`Stay on 41 ${car.dir > 0 ? 'North' : 'South'}`, 68, 59);
    // Speed and the limit, on the side his hand does not cover.
    const over = mph > 68, top = HGT - BAR - 66, at = W - 130;
    g.fillStyle = '#f4f6f8'; g.beginPath(); g.roundRect(at + 10, top, 48, 56, 6); g.fill();
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = `700 10px ${FONT}`; g.fillText('SPEED', at + 34, top + 10); g.fillText('LIMIT', at + 34, top + 21); g.font = `700 25px ${FONT}`; g.fillText('65', at + 34, top + 41);
    g.fillStyle = over ? '#d42a20' : '#0c1218'; g.beginPath(); g.roundRect(at + 62, top, 58, 56, 6); g.fill();
    g.fillStyle = '#fff'; g.font = `700 28px ${FONT}`; g.fillText(String(mph), at + 91, top + 23); g.font = `500 12px ${FONT}`; g.fillText('mph', at + 91, top + 45);
    g.fillStyle = '#0a1016'; g.fillRect(0, HGT - BAR, W, BAR);
    g.font = `600 21px ${FONT}`; const y = HGT - BAR / 2;
    g.fillStyle = '#dbe6f1'; g.textAlign = 'left'; g.fillText(clock(this.time), 16, y);
    g.textAlign = 'center'; g.fillStyle = '#5fd08a'; g.fillText(`Arrive ${clock(this.time + this.left / 27)}`, W / 2, y);
    g.textAlign = 'right'; g.fillStyle = '#dbe6f1'; g.fillText(`${this.outside}\u00b0`, W - 16, y);
    if (this.card <= 0) return;
    // Slides down over the far part of the map.
    const h = 92, cy = h * (this.card - 1);
    g.fillStyle = '#f7f9fb'; g.beginPath(); g.roundRect(6, cy - 16, W - 12, h + 16, 16); g.fill();
    g.fillStyle = '#2b6fe0'; g.beginPath(); g.arc(54, cy + 46, 32, 0, 7); g.fill();
    // A policeman's cap with its badge.
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(31, cy + 38); g.quadraticCurveTo(54, cy + 14, 77, cy + 38); g.lineTo(70, cy + 48); g.lineTo(38, cy + 48); g.fill();
    g.fillStyle = '#0c2450'; g.beginPath(); g.moveTo(38, cy + 51); g.lineTo(70, cy + 51); g.quadraticCurveTo(54, cy + 68, 38, cy + 51); g.fill();
    g.fillStyle = '#ffc531'; g.beginPath(); g.arc(54, cy + 37, 5.5, 0, 7); g.fill();
    g.textAlign = 'left'; g.fillStyle = '#121a22'; g.font = `700 34px ${FONT}`; g.fillText('Police reported ahead', 100, cy + 33);
    g.fillStyle = '#4c5b6a'; g.font = `600 25px ${FONT}`; g.fillText(distance(this.told), 100, cy + 68);
  }
}
