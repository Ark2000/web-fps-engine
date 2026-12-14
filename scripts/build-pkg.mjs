import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
process.chdir(root)

fs.rmSync('dist', { recursive: true, force: true })
fs.mkdirSync('dist', { recursive: true })

// 1. Emit .d.ts declarations via tsc
const tscJs = path.resolve('node_modules/typescript/bin/tsc')
execFileSync(process.execPath, [tscJs, '--project', 'tsconfig.build.json'], {
  stdio: 'inherit',
})

// 2. Build browser library entrypoints (ESM, tree-shakeable, three external)
await build({
  entryPoints: {
    index: 'src/index.ts',
    'scene/index': 'src/scene/index.ts',
    'lighting/index': 'src/lighting/index.ts',
    'motion/index': 'src/motion/index.ts',
    'items/index': 'src/items/index.ts',
    'ui/index': 'src/ui/index.ts',
    'library/index': 'src/library/index.ts',
    'plugins/physics/PhysicsWorld': 'src/plugins/physics/PhysicsWorld.ts',
    'plugins/ai/index': 'src/plugins/ai/index.ts',
    'qa/probe': 'src/qa/probe.ts',
  },
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: ['chrome113', 'safari17', 'firefox121'],
  external: ['three', 'three/*'],
  treeShaking: true,
})

// 3. Build Node CLI (ESM, optional heavy tools external)
await build({
  entryPoints: {
    'cli/index': 'cli/index.ts',
  },
  outdir: 'dist',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  banner: { js: '#!/usr/bin/env node' },
  external: [
    'esbuild',
    'playwright-core',
    'sharp',
    '@gltf-transform/*',
    'meshoptimizer',
    'subset-font',
    'three',
  ],
})

for (const file of ['GameActivity.java', 'ChromeActivity.java']) {
  fs.copyFileSync('cli/android/' + file, 'dist/cli/' + file)
}
console.log('Built web-fps-engine into dist/')
