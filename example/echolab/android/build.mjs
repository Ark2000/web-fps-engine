import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const root = fileURLToPath(new URL('.', import.meta.url)),
  src = (f) => path.join(root, f)
const { build } = createRequire(src('../template/package.json'))('esbuild')
const env = process.env,
  ndk = env.ANDROID_NDK_HOME,
  sdk = env.ANDROID_HOME
const work = src('../../../tmp/and'),
  out = path.join(work, 'assets/app'),
  lib = path.join(work, 'lib/arm64-v8a')
for (const dir of [out, lib, path.join(work, 'res/drawable'), path.join(work, 'classes')])
  fs.mkdirSync(dir, { recursive: true })
process.chdir(work)
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit', windowsHide: true })
const tools = path.join(sdk, 'build-tools', '35.0.1'),
  jar = path.join(sdk, 'platforms/android-35/android.jar')
const java = (cmd) => path.join(env.JAVA_HOME, 'bin', cmd)
const llvm = path.join(ndk, 'toolchains/llvm/prebuilt/windows-x86_64')
const copy = (a, b) => fs.copyFileSync(a, b)
if (!fs.existsSync('package/android/libnode/bin/arm64-v8a/libnode.so')) {
  run(
    'cmd.exe',
    '/c',
    'npm.cmd pack nodejs-mobile-react-native@18.20.4 @napi-rs/canvas-android-arm64@1.2.1 --silent',
  )
  run(
    'tar',
    '-xf',
    'nodejs-mobile-react-native-18.20.4.tgz',
    'package/android/libnode/include',
    'package/android/libnode/bin/arm64-v8a',
    'package/LICENSE',
  )
  run('tar', '-xf', 'napi-rs-canvas-android-arm64-1.2.1.tgz', 'package/skia.android-arm64.node')
}
copy('package/android/libnode/bin/arm64-v8a/libnode.so', lib + '/libnode.so')
// Android resolves N-API symbols through explicit ELF dependencies.
run(
  'python',
  '-c',
  "import lief; so=lief.parse('package/skia.android-arm64.node'); so.add_library('libnode.so'); so.write('lib/arm64-v8a/libcanvas.so')",
)
copy(llvm + '/sysroot/usr/lib/aarch64-linux-android/libc++_shared.so', lib + '/libc++_shared.so')
copy(src('../native/licenses/LICENSE.node'), out + '/LICENSE.node')
copy('package/LICENSE', out + '/LICENSE.mobile')
for (const [name, file] of [
  ['three', '../template/node_modules/three/LICENSE'],
  ['engine', '../../../LICENSE'],
  ['meshoptimizer', '../../../node_modules/meshoptimizer/LICENSE.md'],
  ['canvas', '../native/node_modules/@napi-rs/canvas/LICENSE'],
])
  copy(src(file), out + '/LICENSE.' + name)
const credits = []
for (const mod of Object.keys(JSON.parse(fs.readFileSync(src('package-lock.json'))).packages).filter(
  Boolean,
)) {
  const dir = src(mod),
    meta = JSON.parse(fs.readFileSync(dir + '/package.json'))
  const license = fs.readdirSync(dir).find((x) => /^licen[cs]e/i.test(x))
  credits.push(
    meta.name + ' ' + meta.version + ' ' + meta.license + ' ' + (meta.author?.name || meta.author || ''),
    license ? fs.readFileSync(path.join(dir, license), 'utf8') : '',
  )
}
fs.writeFileSync(out + '/LICENSE.audio', credits.join('\n'))
copy(src('../icon.xml'), 'res/drawable/icon.xml')
run(process.execPath, src('../native/build.mjs'))
// The compact Android V8 build omits ICU. Resolve the UI's Unicode classes at build time.
const game = fs.readFileSync(src('../native/lab.bundle.mjs'), 'utf8')
const portable = game
  .replaceAll('\\\\p{Regional_Indicator}', '[\\\\u{1f1e6}-\\\\u{1f1ff}]')
  .replace(/\\p\{[\w=]+\}/g, (property) => {
    const test = new RegExp(property, 'u'),
      esc = (i) => '\\u{' + i.toString(16) + '}'
    let result = '',
      start = -1
    for (let i = 0; i <= 0x110000; i++) {
      if (i < 0x110000 && test.test(String.fromCodePoint(i))) {
        if (start < 0) start = i
      } else if (start >= 0) {
        result += esc(start) + (i > start + 1 ? '-' + esc(i - 1) : '')
        start = -1
      }
    }
    return result
  })
fs.writeFileSync(out + '/lab.mjs', portable)
for (const f of ['canvas', 'game']) {
  await build({
    entryPoints: [src(f + '.cjs')],
    platform: 'node',
    bundle: true,
    target: 'node18',
    outfile: out + '/' + f + '.cjs',
    plugins: [
      {
        name: 'skia',
        setup(b) {
          b.onResolve({ filter: /^\.\/js-binding$/ }, () => ({ path: src('binding.cjs') }))
        },
      },
    ],
    legalComments: 'inline',
  })
}
for (const f of ['world.vert', 'world.frag', 'quad.vert', 'quad.frag'])
  if (fs.existsSync(src(f)))
    run(ndk + '/shader-tools/windows-x86_64/glslc.exe', '-O', src(f), '-o', out + '/' + f + '.spv')
for (const f of ['world.frag', 'quad.frag'])
  run(
    ndk + '/shader-tools/windows-x86_64/glslc.exe',
    '-DFAST=1',
    '-O',
    src(f),
    '-o',
    out + '/fast-' + f + '.spv',
  )
run(
  ndk + '/shader-tools/windows-x86_64/glslc.exe',
  '-DFAST=1',
  '-DOPAQUE=1',
  '-O',
  src('world.frag'),
  '-o',
  out + '/opaque.frag.spv',
)
run(
  llvm + '/bin/clang++.exe',
  '--target=aarch64-linux-android28',
  '-std=c++17',
  '-O3',
  '-shared',
  '-fPIC',
  '-Wl,-z,max-page-size=16384',
  '-Wl,--no-undefined',
  '-Ipackage/android/libnode/include/node',
  src('host.cpp'),
  '-L' + lib,
  '-lnode',
  '-landroid',
  '-llog',
  '-lvulkan',
  '-laaudio',
  '-o',
  lib + '/libecho.so',
)
run(tools + '/aapt2.exe', 'compile', '--dir', 'res', '-o', 'resources.zip')
run(
  tools + '/aapt2.exe',
  'link',
  '-I',
  jar,
  '--manifest',
  src('AndroidManifest.xml'),
  '-o',
  'raw.apk',
  'resources.zip',
)
run(
  java('javac'), '-encoding','UTF-8',
  '-source',
  '8',
  '-target',
  '8',
  '-classpath',
  jar,
  '-d',
  'classes',
  src('LabActivity.java'),
)
run(java('jar'), 'cf', 'activity.jar', '-C', 'classes', '.')
run(
  java('java'),
  '-cp',
  tools + '/lib/d8.jar',
  'com.android.tools.r8.D8',
  '--lib',
  jar,
  '--min-api',
  '28',
  'activity.jar',
)
run(java('jar'), 'uf', 'raw.apk', 'classes.dex', 'lib', 'assets')
run(tools + '/zipalign.exe', '-f', '4', 'raw.apk', 'aligned.apk')
const apk = src('../../../tmp/EchoLab-Native.apk')
run(
  java('java'),
  '-jar',
  tools + '/lib/apksigner.jar',
  'sign',
  '--ks',
  env.WFE_KEYSTORE,
  '--ks-pass',
  'env:WFE_STORE_PASSWORD',
  '--out',
  apk,
  'aligned.apk',
)
run(java('java'), '-jar', tools + '/lib/apksigner.jar', 'verify', apk)
console.log(apk)
