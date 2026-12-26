import {
  BufferAttribute, Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4,
  Mesh, MeshDepthMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry, Quaternion, RGBADepthPacking, Scene, ShaderMaterial, Sphere, Vector3, Vector4,
  WebGLRenderTarget, type BufferGeometry, type IUniform, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { mulberry, type GameContext } from '../core/context';
import { inAir } from '../weather/air';
import { SUN } from '../graphics/sky';
import { canSimplify } from '../graphics/simple';
import { loadSurface, loadTexture } from '../graphics/surfaces';
import { quality } from '../graphics/quality';
import { NOISE, NOISE_MAPS, WOODS_EDGE } from './materials';
import { BRIDGE, groundHeight, PERIOD, RAIL_X, wave, wrap } from './road';
import { inYard, YARD } from './yard';
import { growTree, KINDS, type TreeModel } from './treeGen';

/** Most trees of one kind drawn in full at once. How near they must be is `quality.trees`. */
const FULL = 60;
const TILE = 512;

interface Tree { x: number; y: number; z: number; kind: number; size: number; turn: number; tint: Color; far: number; deep: boolean }
interface Lawn { group: Group; side: number; count: number; geometry: InstancedBufferGeometry }

/** Same shape as WOODS_EDGE in materials.ts. */
function woods(x: number, z: number): number {
  const e = 36 + 6 * Math.sin(z * wave(6) + Math.sign(x) * 1.3) + 3.5 * Math.sin(z * wave(20) + x * 0.02);
  return Math.abs(x) - e;
}

/** Height of the drawn ground. Past 110 m it climbs away from what physics knows; nothing gets that far. */
export function terrainHeight(x: number, z: number): number {
  const ax = Math.abs(x), far = Math.max(0, ax - 110);
  let y = groundHeight(x, z) + far * 0.1 * (1 + 0.5 * Math.sin(z * wave(2) + Math.sign(x)));
  // The cross road runs level through the rise, in a dip that widens as the sides get higher, and ends over a crest.
  const cut = Math.min(1, Math.max(0, (18 + far * 0.7 - Math.abs(wrap(z))) / (11 + far * 0.7))) * Math.min(1, Math.max(0, (196 - ax) / 36));
  if (ax > BRIDGE.reach - 1 && cut > 0) y += (Math.min(y, BRIDGE.deck - 0.06) - y) * cut;
  return y;
}

/** The woods are planted from here on for one PERIOD; what stands further off only closes the view from the bridge. */
const END = -1150;

const HASH = 'float hhH1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }';

const SWAY = /* glsl */ `
  uniform float uTime;
  vec3 hhSway(vec3 p, vec3 root, float h) {
    float a = uTime * 1.1 + root.x * .13 + root.z * .09, k = h * h;
    return vec3(sin(a) * .5 + sin(a * 2.7 + p.y) * .25, 0., cos(a * .8) * .3) * k
      + vec3(sin(uTime * 5.3 + p.x * 3. + p.z), sin(uTime * 6.1 + p.z * 4.), cos(uTime * 4.7 + p.y * 3.)) * .018 * min(1., h * 3.);
  }`;

/** Light that shines through a leaf. Runs after the sun, so directLight still holds its shadowed colour. Goes with `BOTH`, or the far side gets no shadow. */
const BOTH = { HH_BOTH_SIDES: 'true' };
const THROUGH = (amount: number) => /* glsl */ `#include <lights_fragment_end>
  { float hhB = max(0., .35 - dot(normal, directLight.direction)) + .55 * pow(max(0., dot(geometryViewDir, -directLight.direction)), 3.);
    reflectedLight.directDiffuse += directLight.color * diffuseColor.rgb * vec3(1.15, 1.25, .45) * hhB * ${amount.toFixed(2)} * RECIPROCAL_PI; }`;

/** Snow on a crown: on what faces up, thicker the more has fallen. `shade` is 1 on the outside of the crown. */
const SNOWY = (shade: string, at: string) => /* glsl */ `
  if (${inAir('white')} > 0.) {
    float hhTop = dot(normal, viewMatrix[1].xyz), hhB = dot(diffuseColor.rgb, vec3(.3, .6, .1));
    diffuseColor.rgb = mix(diffuseColor.rgb, hhB * vec3(1.02, .96, .84), .45);
    float hhA = smoothstep(.62, 1.02, hhTop * .45 + ${shade} * .32 + ${inAir('white')} * .42 + (hhH1(floor(${at})) - .5) * .5);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.78, .80, .84), hhA * .92);
  }`;

/** Patches per side of a square of grass. Those behind the camera are not drawn. */
const PATCHES = 8;

/** The woods and the grass. Trees near the camera are full models, the rest are pictures of the same models. */
export class Woods {
  readonly group = new Group();
  readonly trunks: { x: number; z: number; r: number }[] = [];
  private trees: Tree[] = [];
  private time: IUniform<number> = { value: 0 };
  private wood: InstancedMesh[] = []; private leaves: InstancedMesh[] = [];
  private cards!: InstancedBufferGeometry; private far!: Mesh;
  private meadow!: Lawn; private lawn!: Lawn;
  private range = 0;
  /** How many trees are drawn at all. */
  private shown = 0;
  /** How many trees throw a shadow. */
  private shading = 0;
  private wants = '';
  private seen = new Vector3(1e9, 0, 0);
  /** On a drive every tree stands wherever its copy nearest to the camera would be. */
  endless = false;
  private grass = { uCam: { value: new Vector3() } };
  /** 1 draws the pictures of near trees too, for a view that leaves out the models. */
  private flat: IUniform<number> = { value: 0 };

  async init(ctx: GameContext): Promise<void> {
    const [bark, oak, ash, pine] = await Promise.all([loadSurface('bark'), loadTexture('leaf_oak.webp'), loadTexture('leaf_ash.webp'), loadTexture('leaf_pine.webp')]);
    const leaf: Record<string, Texture> = { oak, ash, pine }, models = KINDS.map(growTree);
    this.plant(models);
    models.forEach((m, i) => this.model(m, bark.c, leaf[KINDS[i].leaf], KINDS[i].leaf));
    this.pictures(ctx.renderer, models, bark.c, KINDS.map((k) => leaf[k.leaf]));
    this.meadow = this.sow(100, 60000, 6, 1);
    this.lawn = this.sow(26, 46000, 7, 0.4);
    this.arrange(ctx.camera.position);
  }

  /** Named pieces, for `?measure`. */
  get parts(): Record<string, Object3D[]> {
    return { 'near trees': [...this.wood, ...this.leaves], 'tree pictures': [this.far], grass: [this.meadow.group, this.lawn.group] };
  }

  update(camera: Vector3, time: number): void {
    // From up on the bridge the fine grass is too far off to see.
    this.lawn.group.visible = Math.abs(camera.x) > RAIL_X - 12 && camera.y < terrainHeight(camera.x, camera.z) + 6;
    for (const l of [this.meadow, this.lawn]) if (l.group.visible) this.lay(l, camera);
    this.time.value = time;
    this.grass.uCam.value.copy(camera);
    // At speed the choice may lag a few trees behind, or it would be made anew every frame.
    if (camera.distanceToSquared(this.seen) > (this.endless ? 144 : 16) || this.wants !== this.wish) this.arrange(camera);
  }

  private away: Object3D[] = [];
  /** Lightens the woods for a small picture: no grass, and every tree flat. */
  mirrored(on: boolean): void {
    this.flat.value = on ? 1 : 0;
    if (on) { this.away = [...this.wood, ...this.leaves, this.meadow.group, this.lawn.group].filter((o) => o.visible); for (const o of this.away) o.visible = false; return; }
    for (const o of this.away) o.visible = true;
    this.away = [];
  }

  private get wish(): string { return `${quality.trees} ${quality.shade} ${quality.deep} ${this.endless}`; }

  private plant(models: TreeModel[]): void {
    const r = mulberry(77), cells = new Map<string, Tree[]>(), key = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`;
    const add = (x: number, z: number, gap: number, size: number, kind: number, sunk = 0) => {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
        for (const o of cells.get(key(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(o.x - x, o.z - z) < gap) return;
      const t: Tree = {
        x, y: terrainHeight(x, z) - 0.12 - sunk * size * models[kind].height, z, kind, size, turn: r() * 6.283, far: 0, deep: woods(x, z) > 30,
        tint: new Color().setRGB(0.80 + r() * 0.34, 0.86 + r() * 0.22, 0.70 + r() * 0.35),
      };
      const k = key(x, z), c = cells.get(k); if (c) c.push(t); else cells.set(k, [t]);
      this.trees.push(t);
      if (!sunk && Math.abs(x) < 115 && Math.abs(z) < 130) this.trunks.push({ x, z, r: models[kind].trunk * size * 1.3 });
    };
    // Pines keep to groups; the rest is mixed.
    const kindAt = (x: number, z: number) => (Math.sin(x * 0.041 + 2) + Math.sin(z * 0.027) + r() * 1.1 > 1.45 ? 3 : Math.floor(r() * 3));
    for (let i = 0; i < 9000; i++) {
      const s = r() < 0.5 ? -1 : 1, x = s * (30 + Math.pow(r(), 1.5) * 210), z = END + r() * PERIOD, e = woods(x, z);
      if ((Math.abs(z) < 13 && Math.abs(x) < 202) || e < 0) continue;
      // Small at the edge; tall inside, with room to walk under the branches.
      add(x, z, e < 5 ? 4.4 : 6.6, e < 5 ? 0.6 + r() * 0.4 : 1.1 + r() * 0.45, kindAt(x, z));
    }
    // Undergrowth: crowns sunk to the ground along the edge of the woods and here and there inside.
    for (let i = 0; i < 5200; i++) {
      const s = r() < 0.5 ? -1 : 1, x = s * (30 + r() * 62), z = -620 + r() * 1000, e = woods(x, z);
      if (Math.abs(z) < 12 || e < -3 || (e > 9 && r() < 0.72)) continue;
      if (Math.abs(z) < 85 && (e > 0 || r() < 0.4)) continue; // the getaway runs through here
      add(x, z, 1.7, 0.13 + r() * 0.17, Math.floor(r() * 3), 0.33);
    }
    // A few on their own out on the verge.
    for (let i = 0; i < 46; i++) {
      const x = (r() < 0.5 ? -1 : 1) * (RAIL_X + 9 + r() * 9), z = -700 + r() * 1000;
      if (Math.abs(z) > 24) add(x, z, 12, 0.45 + r() * 0.4, Math.floor(r() * 3));
    }
    // Close the view where the road runs out.
    for (let i = 0; i < 700; i++) add((r() < 0.5 ? -1 : 1) * (RAIL_X + 6 + r() * 130), END - r() * 330, 5, 0.9 + r() * 0.5, kindAt(i, 0));
    // Felled last, so that every other tree stands where it always stood.
    this.trees = this.trees.filter((t) => inYard(t.x, t.z) < 0.4);
    for (let i = this.trunks.length; i-- > 0;) if (inYard(this.trunks[i].x, this.trunks[i].z) >= 0.4) this.trunks.splice(i, 1);
  }

  private model(m: TreeModel, bark: Texture, leaf: Texture, kind: string): void {
    const woodMat = new MeshStandardMaterial({ map: bark, roughness: 0.95 });
    const leafMat = new MeshStandardMaterial({ map: leaf, roughness: 0.62, alphaTest: 0.5, alphaToCoverage: true, side: DoubleSide });
    leafMat.color.setRGB(...(kind === 'pine' ? [0.50, 0.52, 0.46] : [0.50, 0.46, 0.33]) as [number, number, number]);
    const move = (mat: MeshStandardMaterial, leafy: boolean) => {
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uTime = this.time;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n attribute float aShade; varying float vShade; ${SWAY}`)
          .replace('#include <begin_vertex>', `vec3 transformed = position; vShade = aShade; transformed += hhSway(position, instanceMatrix[3].xyz, max(0., position.y) * .045)${leafy ? '' : ' * .8'};`);
        if (!leafy) return;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n varying float vShade; ${HASH}`)
          // Far away the small gaps blur shut and leaves vanish; make up for it.
          .replace('#include <alphatest_fragment>', 'diffuseColor.a *= 1. + .3 * max(0., log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 512.));\n#include <alphatest_fragment>')
          .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= .55 + .45 * vShade;')
          .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n normal = normalize(vNormal);\n${SNOWY('vShade', 'vMapUv * 9.')}`)
          .replace('#include <lights_fragment_end>', THROUGH(0.75))
          .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse *= .3 + .7 * vShade * vShade; reflectedLight.indirectDiffuse *= .45 + .55 * vShade; reflectedLight.indirectSpecular *= .05 + .30 * vShade; reflectedLight.directSpecular *= .6 * vShade;\n#include <aomap_fragment>');
      };
      mat.customProgramCacheKey = () => `tree-${leafy}`;
    };
    move(woodMat, false); move(leafMat, true);
    Object.assign(leafMat.defines!, BOTH);
    canSimplify(woodMat, true); canSimplify(leafMat, true);
    const w = new InstancedMesh(m.wood, woodMat, FULL), l = new InstancedMesh(m.leaves, leafMat, FULL);
    // Their shadows come from the pictures, which cost two triangles a tree instead of thousands.
    l.setColorAt(0, new Color(1, 1, 1)); // now, because a tint makes it another shader
    for (const o of [w, l]) { o.receiveShadow = true; o.frustumCulled = false; this.group.add(o); }
    this.wood.push(w); this.leaves.push(l);
  }

  /** Photographs every model from the side, colour in one sheet and direction and shade in another, then plants the pictures. */
  private pictures(r: WebGLRenderer, models: TreeModel[], bark: Texture, leaves: Texture[]): void {
    const n = models.length, make = () => {
      const t = new WebGLRenderTarget(TILE * n, TILE, { samples: 4, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
      t.texture.anisotropy = 4; return t;
    };
    const sheets = [make(), make()], cam = new OrthographicCamera(), before = r.getRenderTarget(), box: Vector4[] = [];
    const draw = (map: Texture, normals: boolean, leafy: boolean) => new ShaderMaterial({
      side: DoubleSide, uniforms: { map: { value: map } }, toneMapped: false,
      vertexShader: 'attribute float aShade; varying vec2 vUv; varying vec3 vN; varying float vS; void main() { vUv = uv; vN = normalMatrix * normal; vS = aShade; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec3 vN; varying float vS; void main() { vec4 c = texture2D(map, vUv); ${leafy ? 'if (c.a < .45) discard;' : ''}
        gl_FragColor = ${normals ? `vec4(normalize(vN).xy * .5 + .5, ${leafy ? 'vS' : '.45'}, 1.)` : `vec4(sqrt(c.rgb * ${leafy ? '(.55 + .45 * vS)' : '.8'}), 1.)`}; }`,
    });
    models.forEach((m, i) => {
      const w = m.radius * 1.04, h = m.height * 1.03;
      box.push(new Vector4(w, h, 0, 0));
      cam.left = -w; cam.right = w; cam.top = h; cam.bottom = 0; cam.near = 0; cam.far = 60; cam.position.set(0, 0, 30); cam.updateProjectionMatrix();
      sheets.forEach((s, k) => {
        const scene = new Scene();
        scene.add(new Mesh(m.wood, draw(bark, k === 1, false)), new Mesh(m.leaves, draw(leaves[i], k === 1, true)));
        r.setRenderTarget(s);
        s.viewport.set(i * TILE, 0, TILE, TILE); s.scissor.set(i * TILE, 0, TILE, TILE); s.scissorTest = true;
        r.setRenderTarget(s);
        r.setClearColor(k ? 0x8080a0 : 0x3a4a22, 0); r.clear();
        const auto = r.autoClear; r.autoClear = false; r.render(scene, cam); r.autoClear = auto;
      });
    });
    r.setRenderTarget(before);

    const g = new InstancedBufferGeometry(), q = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('normal', q.attributes.normal); g.setAttribute('uv', q.attributes.uv);
    for (const [k, size] of [['aAt', 4], ['aLook', 4], ['aOn', 1]] as const) g.setAttribute(k, new InstancedBufferAttribute(new Float32Array(this.trees.length * size), size));
    g.instanceCount = this.trees.length;
    this.cards = g;
    const uniforms = { uBox: { value: box }, uSheet: { value: sheets[1].texture } };
    // Pictures turn to face whoever looks: the camera, or the sun when drawing shadows. For shadows they stand halfway
    // out toward the sun, so the leaves of a full model behind them are dappled by their own crown.
    const place = (face: string, on: string) => /* glsl */ `
      int hhK = int(floor(aLook.w + .01)); vec2 hhBox = uBox[hhK].xy;
      vec3 hhD = ${face}; hhD.y = 0.; hhD = normalize(hhD + vec3(1e-5, 0., 0.)); vec3 hhRt = vec3(hhD.z, 0., -hhD.x);
      vec3 transformed = aAt.xyz + (hhRt * position.x * 2. * hhBox.x + vec3(0., position.y * hhBox.y, 0.)) * aAt.w * ${on};`;
    const attrs = `attribute vec4 aAt, aLook; attribute float aOn; uniform vec4 uBox[${n}]; varying vec2 vSheet; varying vec3 vRt;`;
    const sun = `vec3(${SUN.x.toFixed(4)}, 0., ${SUN.z.toFixed(4)})`;
    const sheetUv = `vSheet = vec2((float(hhK) + (fract(aLook.w) > .25 ? 1. - uv.x : uv.x) * .996 + .002) / ${n}., uv.y);`;
    const m = new MeshStandardMaterial({ map: sheets[0].texture, roughness: 0.8, alphaTest: 0.5, alphaToCoverage: true, side: DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms, { uFlat: this.flat });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${attrs} uniform float uFlat; varying vec3 vTint; varying float vFlip;`)
        .replace('#include <beginnormal_vertex>', `${place('cameraPosition - aAt.xyz', 'max(aOn, uFlat)')} vec3 objectNormal = hhD; vRt = hhRt; vTint = aLook.rgb; vFlip = fract(aLook.w) > .25 ? -1. : 1.; ${sheetUv}`)
        .replace('#include <begin_vertex>', '');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n uniform sampler2D uSheet; varying vec2 vSheet; varying vec3 vRt; varying vec3 vTint; varying float vFlip; ${HASH}`)
        .replace('#include <map_fragment>', `vec4 hhC = texture2D(map, vSheet), hhS = texture2D(uSheet, vSheet); vec3 hhT = hhC.rgb / max(hhC.a, .05); hhT *= hhT;
          float hhLod = log2(max(length(dFdx(vSheet * vec2(${n}., 1.))), length(dFdy(vSheet * vec2(${n}., 1.)))) * ${TILE}.);
          diffuseColor = vec4(hhT * vTint * vec3(.52, .49, .36), hhC.a * (1. + .22 * max(0., hhLod))); hhS.rgb = mix(vec3(.5, .5, .6), hhS.rgb / max(hhS.a, .05), step(.05, hhS.a));`)
        .replace('#include <normal_fragment_maps>', `vec2 hhXy = hhS.xy * 2. - 1.; hhXy.x *= vFlip; vec3 hhF3 = normalize(cross(vRt, vec3(0., 1., 0.)));
          normal = normalize((viewMatrix * vec4(vRt * hhXy.x + vec3(0., hhXy.y, 0.) + hhF3 * sqrt(max(.04, 1. - dot(hhXy, hhXy))), 0.)).xyz);
          ${SNOWY('hhS.b', `vSheet * vec2(${n}., 1.) * 110.`)}`)
        .replace('#include <lights_fragment_end>', THROUGH(0.75))
        // Trees in a wood shade each other from below; a flat picture cannot take real shadows.
        .replace('#include <aomap_fragment>', `float hhUp = smoothstep(.02, .75, vSheet.y); reflectedLight.directDiffuse *= hhS.b * hhS.b * (.12 + .88 * hhUp); reflectedLight.indirectDiffuse *= (.2 + .7 * hhS.b) * (.45 + .55 * hhUp); reflectedLight.indirectSpecular *= .2; reflectedLight.directSpecular *= .3;
          #include <aomap_fragment>`);
    };
    m.customProgramCacheKey = () => 'tree-card';
    canSimplify(Object.assign(m, { defines: { ...m.defines, ...BOTH } }), true);
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: sheets[0].texture, alphaTest: 0.5, side: DoubleSide });
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, uniforms);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${attrs}`).replace('#include <begin_vertex>', `${place(sun, '1.')} transformed += hhD * hhBox.x * aAt.w * .5; ${sheetUv}`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec2 vSheet;').replace('#include <map_fragment>', 'diffuseColor.a *= texture2D(map, vSheet).a;');
    };
    depth.customProgramCacheKey = () => 'tree-card-depth';
    const mesh = this.far = new Mesh(g, m);
    mesh.customDepthMaterial = depth; mesh.castShadow = true; mesh.frustumCulled = false; mesh.renderOrder = 2;
    // The nearest come first; shadows end 250 m out, and in the woods nobody misses the last of them.
    mesh.onBeforeShadow = () => { g.instanceCount = this.shading; };
    mesh.onAfterShadow = () => { g.instanceCount = this.shown; };
    this.group.add(mesh);
  }

  /** Decides which trees are full models from where the camera is. */
  private arrange(camera: Vector3): void {
    this.seen.copy(camera);
    const place = (t: Tree) => (this.endless ? t.z + PERIOD * Math.round((camera.z - t.z) / PERIOD) : t.z);
    const d = (t: Tree) => (t.x - camera.x) ** 2 + (place(t) - camera.z) ** 2;
    this.range = quality.trees; this.wants = this.wish;
    // Nearest first, so that what they hide is never shaded.
    for (const t of this.trees) t.far = d(t);
    this.trees.sort((a, b) => a.far - b.far);
    this.shading = this.trees.filter((t) => t.far < quality.shade ** 2).length;
    const n = KINDS.map(() => 0), near: Tree[] = [], { aAt, aLook, aOn } = this.cards.attributes as Record<string, BufferAttribute>;
    let i = 0;
    for (const t of this.trees) {
      if ((t.deep && t.far > quality.deep ** 2) || (this.endless && t.z < END)) continue;
      const full = t.far < this.range ** 2 && n[t.kind] < FULL;
      if (full) { near.push(t); n[t.kind]++; }
      aAt.setXYZW(i, t.x, t.y, place(t), t.size); aLook.setXYZW(i, t.tint.r, t.tint.g, t.tint.b, t.kind + (t.turn > 3.14 ? 0.5 : 0)); aOn.setX(i++, full ? 0 : 1);
    }
    this.shown = this.cards.instanceCount = i;
    for (const a of [aAt, aLook, aOn]) a.needsUpdate = true;
    n.fill(0);
    const M = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0), p = new Vector3(), s = new Vector3();
    for (const t of near) {
      M.compose(p.set(t.x, t.y, place(t)), q.setFromAxisAngle(up, t.turn), s.setScalar(t.size));
      const i = n[t.kind]++;
      this.wood[t.kind].setMatrixAt(i, M); this.leaves[t.kind].setMatrixAt(i, M); this.leaves[t.kind].setColorAt(i, t.tint);
    }
    n.forEach((c, k) => {
      for (const m of [this.wood[k], this.leaves[k]]) { m.count = c; m.instanceMatrix.needsUpdate = true; }
      if (this.leaves[k].instanceColor) this.leaves[k].instanceColor!.needsUpdate = true;
    });
  }

  /** Puts the patches of a lawn around the camera, each on a fixed place in the world. */
  private lay(l: Lawn, camera: Vector3): void {
    const size = l.side / PATCHES, x0 = Math.floor(camera.x / size - PATCHES / 2 + 0.5), z0 = Math.floor(camera.z / size - PATCHES / 2 + 0.5);
    l.geometry.instanceCount = Math.round(l.count * quality.grass);
    l.group.children.forEach((o, i) => {
      const x = (x0 + (i % PATCHES)) * size, z = (z0 + Math.floor(i / PATCHES)) * size;
      o.position.set(x, groundHeight(x + size / 2, z + size / 2), z);
      o.visible = quality.grass > 0 && Math.max(Math.abs(x), Math.abs(x + size)) > RAIL_X;
    });
  }

  /** Grass grows in a square that follows the camera; every tuft has a fixed place in the world. */
  private sow(SIDE: number, TOTAL: number, blades: number, thick: number): Lawn {
    const PATCH = SIDE / PATCHES, COUNT = Math.round(TOTAL / PATCHES ** 2), r = mulberry(TOTAL), pos: number[] = [], tip: number[] = [], idx: number[] = [];
    for (let b = 0; b < blades; b++) {
      const a = r() * 6.283, o = [Math.cos(r() * 6.28) * r() * 0.16, Math.sin(r() * 6.28) * r() * 0.16], h = 0.55 + r() * 0.5, w = (0.011 + r() * 0.008) * thick, lean = 0.1 + r() * 0.5;
      const c = Math.cos(a), s = Math.sin(a), i = pos.length / 3;
      for (const [t, k] of [[0, 1], [0.55, 0.8]]) for (const e of [-1, 1]) { pos.push(o[0] + c * w * k * e - s * lean * t * t * h, t * h, o[1] + s * w * k * e + c * lean * t * t * h); tip.push(t); }
      pos.push(o[0] - s * lean * h, h * 0.96, o[1] + c * lean * h); tip.push(1);
      idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2, i + 2, i + 3, i + 4);
    }
    const g = new InstancedBufferGeometry(), seed = new Float32Array(COUNT * 4);
    for (let i = 0; i < COUNT * 4; i++) seed[i] = r();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('aTip', new BufferAttribute(new Float32Array(tip), 1)); g.setIndex(idx);
    g.setAttribute('aSeed', new InstancedBufferAttribute(seed, 4)); g.instanceCount = COUNT;
    const m = new MeshStandardMaterial({ roughness: 0.75, side: DoubleSide });
    m.customProgramCacheKey = () => `grass-${SIDE}`;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.grass, NOISE_MAPS, { uTime: this.time });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', /* glsl */ `#include <common>
        attribute float aTip; attribute vec4 aSeed; uniform vec3 uCam; uniform float uTime; varying vec3 vBlade;
        ${NOISE} ${WOODS_EDGE}
        // The same shape as groundHeight() in road.ts.
        float hhGround(vec2 q) {
          float d = abs(q.x) - ${(RAIL_X + 1).toFixed(3)}; if (d <= 0.) return 0.;
          float hills = 5.6 * (1. - exp(-(d * d) / 160.)) + (d > 12. ? sin(q.x * .05 + 1.) * cos(q.y * ${wave(9).toFixed(7)}) * min(1., (d - 12.) / 30.) * 1.2 : 0.);
          float up = clamp((abs(q.x) - 21.) / 12., 0., 1.), o = max(0., abs(hhWrap(q.y)) - ${(BRIDGE.halfWidth + 1).toFixed(2)});
          return mix(max(hills, ${(BRIDGE.deck - 0.06).toFixed(3)} * up * up * (3. - 2. * up) * exp(-(o * o) / 60.)), ${YARD.y.toFixed(3)}, hhYard(vec2(q.x, hhWrap(q.y))));
        }`)
        .replace('#include <begin_vertex>', /* glsl */ `
          // Every patch has the same tufts, so turn it by its place to hide that.
          vec2 hhO = modelMatrix[3].xz, hhS = aSeed.xy; float hhR = floor(hhH1(floor(hhO / ${PATCH.toFixed(4)} + .5)) * 8.);
          if (mod(hhR, 2.) > .5) hhS = hhS.yx; if (mod(hhR, 4.) > 1.5) hhS.x = 1. - hhS.x; if (hhR > 3.5) hhS.y = 1. - hhS.y;
          vec2 hhQ = hhO + hhS * ${PATCH.toFixed(4)};
          float hhEdge = abs(hhQ.x) - ${(RAIL_X + 0.35).toFixed(3)}, hhW = hhWoods(hhQ), hhPatch = hhF(hhQ * .35), hhDry = clamp(hhF(hhQ * .021) * 1.5 - .5 + (hhF(hhQ * .13 + 9.) - .5) * .8, 0., 1.);
          float hhFoot = smoothstep(1.6, .3, hhEdge) * step(.5, hhN(hhQ * .8));
          float hhH = (.07 + .16 * aSeed.z * hhPatch + .50 * hhFoot * aSeed.z + .26 * smoothstep(3., 9., hhEdge) * hhPatch * aSeed.w * aSeed.z) * step(0., hhEdge);
          hhH *= 1. - .6 * ${inAir('white')}; hhH *= step(aSeed.w, mix(1., .35, hhW)) * smoothstep(${SIDE / 2}., ${(SIDE * 0.36).toFixed(1)}, length(hhQ - uCam.xz));
          hhH *= step(${(BRIDGE.halfWidth + 0.5).toFixed(2)}, max(abs(hhWrap(hhQ.y)), step(abs(hhQ.x), 24.) * 99.)) * step(abs(hhQ.x), 125.) * (1. - hhBuilt(hhQ));
          float hhA = aSeed.w * 6.283, hhCs = cos(hhA), hhSn = sin(hhA);
          vec3 transformed = vec3(position.x * hhCs - position.z * hhSn, position.y, position.x * hhSn + position.z * hhCs) * vec3(1.25, 1., 1.25) * vec3(.35 + hhH, hhH, .35 + hhH);
          transformed.xz += vec2(sin(uTime * 1.7 + hhQ.x * .4 + hhQ.y * .25), cos(uTime * 1.3 + hhQ.y * .5)) * .10 * hhH * aTip * aTip;
          transformed += vec3(hhQ.x, hhGround(hhQ) - .02, hhQ.y) - modelMatrix[3].xyz;
          if (hhH < .02) transformed = vec3(0., -50., 0.);
          vBlade = mix(vec3(.085, .105, .036), vec3(.27, .225, .125), clamp(hhDry * .85 + (aSeed.z - .5) * .5 + hhFoot * .35, 0., 1.)) * (.62 + .62 * aTip) * (.8 + .4 * aSeed.w);
          vBlade = mix(vBlade, vec3(.74, .76, .80), ${inAir('white')} * step(aSeed.y, .35 + .5 * ${inAir('white')}));`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vBlade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize(vNormal);')
        .replace('#include <lights_fragment_end>', THROUGH(0.5));
    };
    canSimplify(Object.assign(m, { defines: { ...m.defines, ...BOTH } }), true);
    g.boundingSphere = new Sphere(new Vector3(PATCH / 2, 0.3, PATCH / 2), PATCH * 0.9 + 1);
    const group = new Group();
    for (let i = 0; i < PATCHES ** 2; i++) {
      const o = new Mesh(g as BufferGeometry, m);
      o.receiveShadow = true; group.add(o);
    }
    this.group.add(group);
    return { group, side: SIDE, count: COUNT, geometry: g };
  }
}
