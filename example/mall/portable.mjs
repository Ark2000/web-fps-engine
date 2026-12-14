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
    'visual-regression.mjs',
    'visual-regression.html',
    'native/platform.mjs',
    'native/timer.mjs',
    'native/play.mjs',
    'tests/escape.jsonl',
    'contract.json',
    'reference.lock.json',
    'report.mjs',
    'report.html',
    'isolated-web.mjs',
    'retention.mjs',
    'verify.mjs',
    'regression.mjs',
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
  for (const item of ['package.json', 'LICENSE.txt', 'index.js', 'src/koffi/index.js', 'src/koffi/src/static.js']) {
    const name = 'node_modules/koffi/' + item
    copy(path.join(base, 'native', name), name)
  }
  const timerBinding = 'node_modules/@koromix/koffi-win32-x64'
  copy(path.join(base, 'native', timerBinding), timerBinding)
  copy(path.join(root, 'node_modules/playwright-core'), 'node_modules/playwright-core')
  for (const [src, dest] of [
    ['LICENSE', 'engine'],
    ['node_modules/@dimforge/rapier3d-compat/LICENSE', 'rapier'],
    ['node_modules/fflate/LICENSE', 'fflate'],
  ])
    copy(path.join(root, src), 'licenses/LICENSE.' + dest)
  const launcher = (cmd, script = 'run.mjs') =>
    '@echo off\r\ncd /d "%~dp0"\r\n"node.exe" "' +
    script +
    '" ' +
    cmd +
    ' %*\r\nif errorlevel 1 (pause & exit /b 1)\r\n'
  put('Play.cmd', launcher('play --profile nativeStandard'))
  put('Play High.cmd', launcher('play --profile nativeReference'))
  put('Benchmark 720p.cmd', launcher('bench --profile nativeStandard'))
  put('Benchmark 1080p.cmd', launcher('bench --profile nativeReference'))
  put('Benchmark 1440p.cmd', launcher('bench --profile nativeExtreme'))
  for (const [size, profile] of [
    ['720p', 'webCompatible'],
    ['1080p', 'webHigh'],
  ])
    put('Benchmark Web ' + size + '.cmd', launcher('--profile ' + profile + ' --out out/reports', 'isolated-web.mjs'))
  put('Report.cmd', launcher('report') + 'start "" "out\\reports\\Mall-Report.html"\r\n')
  put(
    'Read me.txt',
    [
      'AFTER CLOSING    /    Mall Benchmark v1.0',
      'Extract this entire folder. Double-click Play.cmd or Play High.cmd for the native game.',
      'Open After Closing.html in Chrome or Edge for the offline WebGPU edition.',
      'Enter to start. WASD to move, drag or arrows to look, Shift to run, E to use, F torch, P metrics, Esc pause.',
      'On the lift use arrows then E. Enter the four digits at the staff exit. M toggles sound.',
      'Each Benchmark launcher runs three uncapped cold + warm traversals. Allow 16 minutes per profile.',
      'Run launchers one at a time. Report.cmd summarizes completed runs and opens the local report.',
      'Repeating a profile in out/reports replaces its previous captures. Archive results before retesting.',
      'The Web launchers request the high-performance GPU and use isolated in-memory HTML for high-precision timers.',
      'Use .\\node.exe isolated-web.mjs --profile webHigh --expect-gpu nvidia --out out/reports to require NVIDIA.',
      'Run .\\node.exe run.mjs agent tests/escape.jsonl to inspect the automated puzzle walkthrough.',
      'Reports are saved in out/reports. Open a terminal here and run .\\node.exe run.mjs help for more commands.',
      'Diagnostic example: .\\node.exe run.mjs bench --profile nativeStandard --smoke 16',
      'The Web benchmark needs Chrome or Edge. The native game and benchmarks use Direct3D 12 by default.',
      'For Vulkan add --backend vulkan. Open-source notices are included under licenses/ and node_modules/.',
    ].join('\r\n'),
  )
  put(
    '快速开始.txt',
    '\uFEFF' +
      [
        'AFTER CLOSING    /    金海广场    /    Mall Benchmark v1.0',
        '',
        '完整解压后，双击 Play.cmd 开始游戏。RTX 5060 可选 Play High.cmd。',
        '网页版用 Chrome 或 Edge 打开 After Closing.html，需启用 WebGPU 和硬件加速。',
        '按 Enter 进入商场。WASD 移动，拖动鼠标或用方向键转向，Shift 奔跑，E 互动。',
        '在电梯里按上下方向键选层，再按 E 确认。F 手电，L 切换照明，M 静音，P 性能面板，Esc 暂停。',
        '先修复中庭配电箱，再前往地下超市找员工卡。留意小票上的时间。',
        '',
        '标题页按 B 可观看 160 秒的演示。结束后按 J 保存当前窗口的采样结果。',
        '正式测试请双击 Benchmark 开头的脚本，一次运行一个。每档三轮冷、热缓存配对约需 16 分钟。',
        '原生默认使用 D3D12。Web 脚本会请求高性能显卡，并在隔离页面中运行同一份离线游戏。',
        '双击 Report.cmd 打开汇总报告。建议先检查报告中的 GPU、分辨率和档位。',
        '原始数据在 out\\reports。同档复测会覆盖旧文件，请提前保留需要对比的结果。',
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
