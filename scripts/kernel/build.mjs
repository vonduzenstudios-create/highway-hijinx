/** Compiles kernel.ts to WebAssembly and writes it into the game as text. Run with `npm run kernel` after changing it. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const here = import.meta.dirname, dir = mkdtempSync(join(tmpdir(), 'kernel-')), out = join(dir, 'kernel.wasm');
execFileSync('npx', ['-y', '-p', 'assemblyscript@0.28.21', 'asc', join(here, 'kernel.ts'), '-O3', '--runtime', 'stub', '--noAssert', '--enable', 'simd', '--importMemory', '--initialMemory', '1', '-o', out], { stdio: 'inherit' });
const code = readFileSync(out);
rmSync(dir, { recursive: true });
writeFileSync(join(here, '../../src/physics/kernel.wasm.ts'), `// Made by scripts/kernel/build.mjs from scripts/kernel/kernel.ts. Do not edit.\nexport const KERNEL =\n  '${code.toString('base64')}';\n`);
console.log(`kernel: ${code.length} bytes`);
