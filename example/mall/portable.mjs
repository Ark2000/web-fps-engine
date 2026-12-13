import { zipSync } from 'fflate'
import path from 'node:path'
import fs from 'node:fs'
import { base, root, out, sha256, save, provenance } from './build.mjs'
import { buildWeb } from './browser.mjs'

/** The release contains the same native module and single-page document used for benchmark runs.
 * Include the runtime and license notices so a clean machine doesn't need git, npm, Node or a bundler. */
export async function portable(data, values) {
  if (process.platform !== 'win32' || process.arch !== 'x64')
    throw new Error('Windows x64 packaging requires a Windows x64 host')
  if (!data.locked) throw new Error('Freeze the reference before building a portable release')
  const dir = path.resolve(values.out ?? out)
  const web = await buildWeb()
  const files = new Map()
  function put(name, content) {
    files.set(name.replaceAll('\\', '/'), typeof content === 'string' ? Buffer.from(content, 'utf8') : content)
  }
  function copy(from, destination) {
    const info = fs.statSync(from)
    if (info.isDirectory()) {
      for (const item of fs.readdirSync(from).sort()) copy(path.join(from, item), destination + '/' + item)
    } else put(destination, fs.readFileSync(from))
  }
  async function notice(file, url) {
    if (values.notices) return copy(path.resolve(values.notices, file), 'licenses/' + file)
    const res = await fetch(url)
    if (!res.ok) throw new Error('Missing license: ' + url + '. Supply --notices with LICENSE.node and LICENSE.sdl2.')
    put('licenses/' + file, Buffer.from(await res.arrayBuffer()))
  }
  await notice('LICENSE.node', 'https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE')
  await notice('LICENSE.sdl2', 'https://raw.githubusercontent.com/libsdl-org/SDL/release-2.32.8/LICENSE.txt')
  for (const [file, needle] of [
    ['LICENSE.node', 'Node.js'],
    ['LICENSE.sdl2', 'Sam Lantinga'],
  ]) {
    if (
      !files
        .get('licenses/' + file)
        .toString()
        .includes(needle)
    )
      throw new Error('Invalid ' + file)
  }
  copy(process.execPath, 'node.exe')
  copy(path.join(base, 'native', 'prebuilt.mjs'), 'build.mjs')
  copy(path.join(out, 'native', 'app.mjs'), 'app.mjs')
  copy(web.file, 'After Closing.html')
  put('worker.cjs', data.workerSource)
  for (const name of [
    'run.mjs',
    'qa.mjs',
    'browser.mjs',
    'parity.mjs',
    'native/platform.mjs',
    'native/play.mjs',
    'tests/escape.jsonl',
    'contract.json',
    'reference.lock.json',
    'report.mjs',
    'report.html',
  ]) {
    copy(path.join(base, name), name)
  }
  for (const [pkg, contents] of [
    ['gpu', ['src', 'dist']],
    ['sdl', ['src/javascript', 'dist']],
  ]) {
    const name = 'node_modules/@kmamal/' + pkg
    for (const resource of ['package.json', 'LICENSE', ...contents]) {
      copy(path.join(base, 'native', name, resource), name + '/' + resource)
    }
  }
  copy(path.join(root, 'node_modules/playwright-core'), 'node_modules/playwright-core')
  for (const [src, dest] of [
    ['LICENSE', 'engine'],
    ['node_modules/@dimforge/rapier3d-compat/LICENSE', 'rapier'],
    ['node_modules/fflate/LICENSE', 'fflate'],
  ])
    copy(path.join(root, src), 'licenses/LICENSE.' + dest)
  const launcher = (cmd) =>
    '@echo off\r\ncd /d "%~dp0"\r\n"node.exe" "run.mjs" ' + cmd + ' %*\r\nif errorlevel 1 pause\r\n'
  put('Play.cmd', launcher('play --profile nativeStandard'))
  put('Play High.cmd', launcher('play --profile nativeReference'))
  put('Benchmark 720p.cmd', launcher('bench --profile nativeStandard'))
  put('Benchmark 1080p.cmd', launcher('bench --profile nativeReference'))
  put('Benchmark 1440p.cmd', launcher('bench --profile nativeExtreme'))
  put(
    'Read me.txt',
    [
      'AFTER CLOSING    /    Mall Benchmark v1.0',
      'Extract this entire folder. Double-click Play.cmd or Play High.cmd for the native game.',
      'Open After Closing.html in Chrome or Edge for the offline WebGPU edition.',
      'Enter to start. WASD to move, drag or arrows to look, Shift to run, E to use, F torch, P metrics, Esc pause.',
      'On the lift use arrows then E. Enter the four digits at the staff exit. M toggles sound.',
      'Each Benchmark launcher runs three uncapped cold + warm traversals. Allow 16 minutes per profile.',
      'Reports are saved in out/reports. Open a terminal here and run .\\node.exe run.mjs help for more commands.',
      'Diagnostic example: .\\node.exe run.mjs bench --profile nativeStandard --smoke 16',
      'The Web benchmark needs Chrome or Edge. The native game and benchmarks use Direct3D 12 by default.',
      'For Vulkan add --backend vulkan. Open-source notices are included under licenses/ and node_modules/.',
    ].join('\r\n'),
  )
  const hashes = Object.fromEntries([...files].map(([name, bytes]) => [name, sha256(bytes)]))
  put(
    'release.json',
    JSON.stringify(
      {
        identity: provenance(),
        node: process.version,
        web: { compressedBytes: web.compressedBytes, build: web.build },
        files: hashes,
      },
      null,
      2,
    ),
  )
  const prefix = 'After Closing/'
  const archive = zipSync(Object.fromEntries([...files].map(([name, bytes]) => [prefix + name, bytes])), { level: 6 })
  const file = path.join(dir, 'After-Closing-Windows-x64.zip')
  save(file, archive)
  save(file + '.sha256', sha256(archive) + '  ' + path.basename(file) + '\n')
  console.log(file, archive.length, sha256(archive))
}
