import { CylinderGeometry, SphereGeometry, TorusGeometry, type Object3D } from 'three';
import { dark, group, label, mesh, paint, std, steel, tube, weld } from './models';

/** The look of the things that are tied to the bridge: see tethers.ts. */

/** Radius of the wrecking ball, and how far above its middle the chain is fixed. */
export const BALL = { r: 0.4, eye: 0.5 };
/** Solid steel, scarred from a career of old hotels. */
export function wreckingBall(): Object3D {
  const map = paint(512, 256, (g, r) => {
    g.fillStyle = '#4a4744'; g.fillRect(0, 0, 512, 256);
    // Yellow warning band, mostly gone, then rust and scars over everything.
    g.fillStyle = '#c99a17'; g.fillRect(0, 104, 512, 44); g.fillStyle = '#17181a'; for (let i = 0; i < 16; i++) { g.beginPath(); g.moveTo(i * 32, 148); g.lineTo(i * 32 + 22, 104); g.lineTo(i * 32 + 36, 104); g.lineTo(i * 32 + 14, 148); g.fill(); }
    for (let i = 0; i < 46; i++) { const x = r() * 512, y = r() * 256, s = 14 + r() * 40, f = g.createRadialGradient(x, y, 0, x, y, s), c = r() < 0.6 ? '88,48,26' : '44,42,40'; f.addColorStop(0, `rgba(${c},${0.35 + r() * 0.4})`); f.addColorStop(1, `rgba(${c},0)`); g.fillStyle = f; g.fillRect(x - s, y - s, s * 2, s * 2); }
    for (let i = 0; i < 5200; i++) { const s = 0.5 + r() ** 5 * 4; g.fillStyle = r() < 0.5 ? `rgba(${74 + r() * 50},${42 + r() * 20},24,${0.2 + r() * 0.5})` : `rgba(${50 + r() * 26},${48 + r() * 24},${46 + r() * 20},${0.4 + r() * 0.6})`; g.fillRect(r() * 512, r() * 256, s * (1 + r()), s); }
    for (let i = 0; i < 90; i++) { g.strokeStyle = `rgba(${170 + r() * 50},${168 + r() * 50},165,${0.25 + r() * 0.5})`; g.lineWidth = 0.6 + r() * 1.6; const x = r() * 512, y = r() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 22); g.stroke(); }
  });
  const ball = new SphereGeometry(BALL.r, 40, 26), p = ball.attributes.position;
  // Not quite round any more.
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 - 0.022 * Math.max(0, Math.sin(x * 19 + y * 11) * Math.sin(y * 17 - z * 13) * Math.sin(z * 21 + x * 7) * 2.2); p.setXYZ(i, x * k, y * k, z * k); }
  ball.computeVertexNormals();
  return group(
    mesh(ball, std(map ? 0xffffff : 0x4a4744, 0.62, 0.55, { map })),
    mesh(weld([new CylinderGeometry(0.085, 0.15, 0.09, 20).translate(0, BALL.r + 0.005, 0), new TorusGeometry(0.052, 0.02, 8, 16).translate(0, BALL.eye - 0.005, 0)]), dark()),
  );
}

/** Where the cord is tied to the hook, above its middle. */
export const HOOK = 0.2;
/** A ship's grapnel with four claws and the end of a bungee cord spliced to it. */
export function bungeeHook(): Object3D {
  const claws = [0, 1, 2, 3].map((i) => tube([[0, -0.15, 0], [0.05, -0.2, 0], [0.125, -0.185, 0], [0.165, -0.11, 0], [0.16, -0.04, 0]], 0.0115, 14).rotateY((i * Math.PI) / 2));
  const tips = [0, 1, 2, 3].map((i) => new CylinderGeometry(0.0005, 0.022, 0.06, 6).scale(1, 1, 0.55).translate(0.159, -0.02, 0).rotateY((i * Math.PI) / 2));
  const tag = label(128, 64, '#ffe14a', (c) => { c.fillStyle = '#16120f'; c.textAlign = 'center'; c.font = '900 25px Arial, sans-serif'; c.fillText('1 PERSON', 64, 28); c.fillText('MAX', 64, 54); });
  // What he has not let go of yet.
  const coil = mesh(weld([0, 1, 2, 3, 4, 5].map((i) => new TorusGeometry(0.15 + 0.012 * ((i * 7) % 3), 0.013, 7, 40).rotateX(0.12 * Math.sin(i * 2.4)).rotateY(0.1 * Math.cos(i * 3.1)).translate(0.02 * Math.sin(i * 4), 0.46, (i - 2.5) * 0.014))), cord()); coil.name = 'load';
  return group(
    mesh(weld([...claws, ...tips, new CylinderGeometry(0.016, 0.02, 0.32, 12).translate(0, 0.005, 0), new TorusGeometry(0.03, 0.009, 7, 14).translate(0, 0.185, 0)]), steel()),
    // The cord, spliced to the ring.
    mesh(weld([new TorusGeometry(0.036, 0.013, 8, 18).rotateY(Math.PI / 2).translate(0, 0.232, 0), ...[0, 1, 2].map((i) => new TorusGeometry(0.02, 0.012, 7, 14).rotateX(Math.PI / 2).translate(0, 0.278 + i * 0.02, 0))]), cord()),
    coil,
    mesh(new CylinderGeometry(0.034, 0.034, 0.05, 16, 1, true), std(tag ? 0xffffff : 0xffe14a, 0.6, 0, { map: tag }), 0, 0.05),
  );
}

let woven: ReturnType<typeof std> | undefined;
/** Yellow and black, woven. */
export function cord(): ReturnType<typeof std> {
  if (woven) return woven;
  const map = label(64, 64, '#e2b30b', (c) => { c.fillStyle = '#131313'; for (let i = -1; i < 3; i++) { c.beginPath(); c.moveTo(i * 32, 64); c.lineTo(i * 32 + 32, 0); c.lineTo(i * 32 + 43, 0); c.lineTo(i * 32 + 11, 64); c.fill(); c.beginPath(); c.moveTo(i * 32, 0); c.lineTo(i * 32 + 32, 64); c.lineTo(i * 32 + 38, 64); c.lineTo(i * 32 + 6, 0); c.fill(); } });
  return (woven = std(map ? 0xffffff : 0xe2b30b, 0.8, 0, { map }));
}
