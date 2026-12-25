import type { Store } from './home';
export const CLICKED = 7;
export const BRAND = { name: 'Heave-Ho', slogan: 'If you can lift it, we ship it', dark: '#0b4a4c', accent: '#ff5fa2' };
export class Shop implements Store {
  root = document.createElement('div'); fresh = true; onDone?: (b: { id: string; count: number }[]) => void;
  starter = [{ id: 'bowling-ball', count: 1 }, { id: 'cinder-block', count: 2 }, { id: 'watermelon', count: 2 }, { id: 'flour', count: 1 }, { id: 'beer-bottle', count: 2 }];
  constructor() { this.root.style.cssText = 'background:#eee;display:none'; const b = document.createElement('button'); b.textContent = 'Check out'; b.onclick = () => this.onDone?.([{ id: 'cinder-block', count: 3 }, { id: 'washing-machine', count: 1 }]); this.root.append(b); document.body.append(this.root); }
  open(): void { this.root.style.display = 'block'; } close(): void { this.root.style.display = 'none'; }
  film(g: CanvasRenderingContext2D, t: number) {
    g.fillStyle = '#f4f2ee'; g.fillRect(0, 0, 1024, 576); g.fillStyle = BRAND.dark; g.fillRect(0, 0, 1024, 74); g.fillStyle = BRAND.accent; g.font = 'bold 40px sans-serif'; g.fillText('Heave-Ho', 30, 52);
    for (let i = 0; i < 8; i++) { g.fillStyle = `hsl(${i * 45} 40% 60%)`; g.fillRect(30 + (i % 4) * 245, 100 + (i >> 2) * 230, 225, 150); g.fillStyle = '#222'; g.fillRect(30 + (i % 4) * 245, 262 + (i >> 2) * 230, 150, 14); }
    const x = 0.5 + 0.3 * Math.sin(t), y = 0.5 + 0.2 * Math.cos(t * 1.3); g.fillStyle = '#000'; g.fillRect(x * 1024, y * 576, 14, 20); return { x, y };
  }
}
