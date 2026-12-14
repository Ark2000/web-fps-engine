import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { type Args, CliError, flagStr, log } from './util'
import { runBuild } from './build'

const api = 35
const min = 26

function escapeXml(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
}

export async function runAndroid(args: Args) {
  const id = flagStr(args, 'id')
  if (!id || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)+$/.test(id)) throw new CliError('Expected --id com.example.game')
  for (const option of ['in', 'out', 'name', 'version-code', 'version', 'icon', 'config', 'runtime']) {
    if (args.flags[option] === true || args.flags[option] === '') throw new CliError('Expected a value for --' + option)
  }
  const runtime = flagStr(args, 'runtime', 'webview')
  if (runtime !== 'webview' && runtime !== 'chrome') throw new CliError('Expected --runtime webview or chrome')
  const chrome = runtime === 'chrome'
  const code = flagStr(args, 'version-code', '1')!
  if (!/^[1-9]\d*$/.test(code) || Number(code) > 2100000000) throw new CliError('Invalid --version-code')
  const label = flagStr(args, 'name', id.split('.').pop())!
  const version = flagStr(args, 'version', '1.0')!
  const output = path.resolve(flagStr(args, 'out', id + '.apk')!)
  if (!/\.apk$/i.test(output)) throw new CliError('--out must end in .apk')
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT
  if (!sdk) throw new CliError('Set ANDROID_HOME to the Android SDK directory')
  const platform = path.resolve(sdk, 'platforms', 'android-' + api, 'android.jar')
  const builds = path.resolve(sdk, 'build-tools')
  const rev = fs.existsSync(builds) && fs.readdirSync(builds).filter(x => /^\d+\.\d+\.\d+$/.test(x) && parseInt(x) >= api)
    .sort((a,b) => b.localeCompare(a, 'en', { numeric: true }))[0]
  if (!rev || !fs.existsSync(platform)) throw new CliError('Install SDK Platform 35 and Android Build Tools 35+')
  const tools = path.join(builds, rev)
  const jdk = process.env.JAVA_HOME ? path.resolve(process.env.JAVA_HOME, 'bin') : ''
  const key = process.env.WFE_KEYSTORE
  if (!key || !fs.existsSync(key) || !process.env.WFE_STORE_PASSWORD) {
    throw new CliError('Set WFE_KEYSTORE and WFE_STORE_PASSWORD for APK signing')
  }
  const icon = flagStr(args, 'icon')
  if (icon && !/\.(png|xml)$/i.test(icon)) throw new CliError('Expected a PNG or Android vector drawable')
  const input = flagStr(args, 'in') ?? (await runBuild({ _: [], flags: { config: args.flags.config } })).out
  if (!/\.html?$/i.test(input) || !fs.existsSync(input)) throw new CliError('Expected an offline HTML file')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfe-android-'))
  const run = (bin: string, ...params: string[]) => {
    const exe = bin + (process.platform === 'win32' ? '.exe' : '')
    execFileSync(exe, params, { cwd: dir, stdio: 'inherit', windowsHide: true })
  }
  const java = path.join(jdk, 'java')
  const signer = path.join(tools, 'lib', 'apksigner.jar')
  try {
    fs.mkdirSync(path.join(dir, 'assets'))
    fs.copyFileSync(input, path.join(dir, 'assets/index.html'))
    fs.copyFileSync(new URL('./GameActivity.java', import.meta.url), path.join(dir, 'GameActivity.java'))
    if (chrome) fs.copyFileSync(new URL('./ChromeActivity.java', import.meta.url), path.join(dir, 'ChromeActivity.java'))
    if (icon) {
      fs.mkdirSync(path.join(dir, 'res/drawable'), { recursive: true })
      fs.copyFileSync(icon, path.join(dir, 'res/drawable/icon' + path.extname(icon).toLowerCase()))
      run(path.join(tools, 'aapt2'), 'compile', '--dir', 'res', '-o', 'resources.zip')
    }
    fs.writeFileSync(path.join(dir, 'AndroidManifest.xml'), `<manifest xmlns:android="http://schemas.android.com/apk/res/android"
      package="${id}" android:versionCode="${code}" android:versionName="${escapeXml(version)}">
      <uses-sdk android:minSdkVersion="${min}" android:targetSdkVersion="${api}"/>
      ${chrome ? '<uses-permission android:name="android.permission.INTERNET"/><uses-feature android:name="android.hardware.vulkan.level" android:required="false"/>' : ''}
      <uses-feature android:glEsVersion="0x00030000" android:required="true"/>
      <application android:label="${escapeXml(label)}" android:hardwareAccelerated="true" ${icon ? 'android:icon="@drawable/icon"' : ''}
        android:allowBackup="false" android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen">
        ${chrome ? '<activity android:name="dev.wfe.GameActivity" android:screenOrientation="sensorLandscape" android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize" android:exported="false"/>' : ''}
        <activity android:name="dev.wfe.${chrome ? 'ChromeActivity' : 'GameActivity'}" android:screenOrientation="sensorLandscape"
          android:exported="true" android:configChanges="orientation|screenSize|keyboardHidden|smallestScreenSize">
          <intent-filter>
            <action android:name="android.intent.action.MAIN"/>
            <category android:name="android.intent.category.LAUNCHER"/>
          </intent-filter>
        </activity>
      </application>
    </manifest>`)
    run(path.join(tools, 'aapt2'), 'link', '-I', platform, '--manifest', 'AndroidManifest.xml',
      '-A', 'assets', '-o', 'raw.apk', ...(icon ? ['resources.zip'] : []))
    run(path.join(jdk, 'javac'), '-source', '8', '-target', '8', '-bootclasspath', platform, '-d', 'classes', 'GameActivity.java', ...(chrome ? ['ChromeActivity.java'] : []))
    run(path.join(jdk, 'jar'), 'cf', 'activity.jar', '-C', 'classes', '.')
    run(java, '-cp', path.join(tools, 'lib/d8.jar'), 'com.android.tools.r8.D8', '--lib', platform, '--min-api', String(min), 'activity.jar')
    run(path.join(jdk, 'jar'), 'uf', 'raw.apk', 'classes.dex')
    run(path.join(tools, 'zipalign'), '-f', '4', 'raw.apk', 'aligned.apk')
    run(java, '-jar', signer, 'sign', '--ks', path.resolve(key), '--ks-pass', 'env:WFE_STORE_PASSWORD',
      ...(process.env.WFE_KEY_ALIAS ? ['--ks-key-alias', process.env.WFE_KEY_ALIAS] : []),
      ...(process.env.WFE_KEY_PASSWORD ? ['--key-pass', 'env:WFE_KEY_PASSWORD'] : []),
      '--out', 'signed.apk', 'aligned.apk')
    run(java, '-jar', signer, 'verify', 'signed.apk')
    fs.mkdirSync(path.dirname(output), { recursive: true })
    fs.copyFileSync(path.join(dir, 'signed.apk'), output)
    log('Signed and verified ' + output)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
