/**
 * Rebuilds src/home/assets from Poly Haven (CC0). Only needed when a source or a setting changes.
 *   npm i --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
 *   node scripts/home/bake.mjs [work-dir]
 * `things.glb` holds every piece of furniture under its own name, thinned out, with small pictures.
 * Surfaces become two pictures like those of scripts/bake-assets.py: colour, and normal x, y with roughness in blue.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join as joinMeshes, flatten, mergeDocuments, meshopt, prune, simplify, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const work = resolve(process.argv[2] ?? '/tmp/hh-home'), out = resolve(dirname(fileURLToPath(import.meta.url)), '../../src/home/assets');
/** Name here, source, triangles to keep, size of its colour picture. */
const THINGS = [
  ['bed', 'GothicBed_01', 15000, 1024], ['nightstand', 'ClassicNightstand_01', 2002, 512], ['clock', 'alarm_clock_01', 5000, 512], ['lamp', 'desk_lamp_arm_01', 7000, 512],
  ['desk', 'metal_office_desk', 5000, 1024], ['chair', 'dining_chair_02', 6000, 512], ['boombox', 'boombox', 5000, 512], ['darts', 'dartboard', 1200, 512],
  ['shelf', 'wooden_bookshelf_worn', 2500, 512], ['books', 'book_encyclopedia_set_01', 4500, 512], ['cactus', 'potted_plant_04', 6000, 512], ['pillows', 'throw_pillows_01', 3000, 512],
  ['bag', 'trashbag', 4000, 512], ['sconce', 'industrial_wall_sconce', 3000, 512], ['planter', 'planter_box_01', 2000, 512], ['hose', 'garden_hose_wall_mounted_01', 5000, 256],
];
const SURFACES = [['wallpaper', 'decrepit_wallpaper', 1024], ['floor', 'old_wooden_floor_02', 1024], ['siding', 'weathered_plank_siding', 1024], ['slates', 'roof_slates_03', 1024], ['damask', 'quatrefoil_jacquard_fabric', 512]];

const get = async (url) => { const r = await fetch(url, { headers: { 'user-agent': 'asset-fetch' } }); if (!r.ok) throw new Error(`${r.status} ${url}`); return Buffer.from(await r.arrayBuffer()); };
async function fetched(url, path) { try { return await readFile(path); } catch { const b = await get(url); await mkdir(dirname(path), { recursive: true }); await writeFile(path, b); return b; } }
const files = async (id) => JSON.parse(await fetched(`https://api.polyhaven.com/files/${id}`, join(work, `${id}.json`)));

await mkdir(out, { recursive: true });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const all = await io.readJSON({ json: { asset: { version: '2.0' }, scenes: [{ nodes: [] }] }, resources: {} });
for (const [name, id, keep, size] of THINGS) {
  const { url, include } = (await files(id)).gltf['1k'].gltf, dir = join(work, id);
  await fetched(url, join(dir, `${id}.gltf`));
  for (const [p, f] of Object.entries(include)) { const to = normalize(join(dir, p)); if (!to.startsWith(dir)) throw new Error(p); await fetched(f.url, to); }
  const doc = await io.read(join(dir, `${id}.gltf`)), root = doc.getRoot();
  const count = () => root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices().getCount() / 3, 0), before = count();
  await doc.transform(flatten(), joinMeshes(), weld());
  if (before > keep) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: keep / before, error: name === 'books' ? 0.08 : 0.02 }));
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^baseColor/, resize: [size, size], quality: 82 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^normal/, resize: [512, 512], quality: 78 }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /^(metallic|occlusion)/, resize: [256, 256], quality: 75 }));
  const scene = root.listScenes()[0], holder = doc.createNode(name);
  for (const n of scene.listChildren()) holder.addChild(n);
  scene.addChild(holder);
  console.log(name, before, '->', count());
  mergeDocuments(all, doc);
}
const [into, ...rest] = all.getRoot().listScenes();
for (const s of rest) { for (const n of s.listChildren()) into.addChild(n); s.dispose(); }
await all.transform(dedup(), prune(), unpartition(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(join(out, 'things.glb'), all);
console.log('things.glb', (await stat(join(out, 'things.glb'))).size >> 10, 'KB');

for (const [name, id, size] of SURFACES) {
  const f = await files(id), pic = async (key) => { const { url } = f[key]['1k'].jpg; return sharp(await fetched(url, join(work, id, url.split('/').pop()))).resize(size, size).removeAlpha(); };
  await (await pic('Diffuse')).webp({ quality: 80 }).toFile(join(out, `${name}_c.webp`));
  const n = await (await pic('nor_gl')).toColourspace('srgb').raw().toBuffer(), r = await (await pic('Rough')).greyscale().toColourspace('b-w').raw().toBuffer();
  for (let i = 0; i < size * size; i++) n[i * 3 + 2] = r[i];
  await sharp(n, { raw: { width: size, height: size, channels: 3 } }).webp({ quality: 80 }).toFile(join(out, `${name}_n.webp`));
  console.log(name, (await stat(join(out, `${name}_c.webp`))).size >> 10, (await stat(join(out, `${name}_n.webp`))).size >> 10, 'KB');
}
