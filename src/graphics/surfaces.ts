import { LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, type ColorSpace } from 'three';

const urls = import.meta.glob<string>('../assets/*.{jpg,webp}', { eager: true, query: '?url', import: 'default' });

/** Colour in `c`; in `n`, normal x and y are red and green and roughness is blue. See scripts/bake-assets.py. */
export interface Surface { c: Texture; n: Texture }

const loaded: Texture[] = [];
let slant = 8;
/** How carefully surfaces seen at a slant are sampled, 1 to 16. The road is nearly always seen that way. */
export function setSlant(n: number): void {
  if (n === slant) return;
  slant = n;
  for (const t of loaded) { t.anisotropy = n; t.needsUpdate = true; }
}

/** Loads one picture from src/assets. */
export const loadTexture = (file: string, colorSpace: ColorSpace = SRGBColorSpace): Promise<Texture> => loadPicture(urls[`../assets/${file}`], colorSpace);

/** Loads a picture from anywhere. One that fails to load comes back plain grey, so the game still runs. */
export async function loadPicture(url: string, colorSpace: ColorSpace = SRGBColorSpace): Promise<Texture> {
  let t: Texture;
  try {
    t = await new TextureLoader().loadAsync(url);
  } catch {
    console.warn(`could not load ${url}`);
    const c = document.createElement('canvas'); c.width = c.height = 2;
    const g = c.getContext('2d')!; g.fillStyle = '#8080c0'; g.fillRect(0, 0, 2, 2);
    t = new Texture(c); t.needsUpdate = true;
  }
  t.colorSpace = colorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = slant;
  loaded.push(t);
  return t;
}

export async function loadSurface(name: string): Promise<Surface> {
  const [c, n] = await Promise.all([loadTexture(`${name}_c.jpg`), loadTexture(`${name}_n.jpg`, LinearSRGBColorSpace)]);
  return { c, n };
}
