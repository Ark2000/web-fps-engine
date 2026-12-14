import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
export const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((x) => x && existsSync(x))
export const address = (file = 'build/qa.html') => pathToFileURL(resolve(file)).href
export const logicOnly = process.argv.includes('--logic') || process.env.LAB_LOGIC === '1'
export const softwareOnly = logicOnly || process.env.LAB_SOFTWARE === '1'
export async function launch() {
  const args = ['--disable-background-timer-throttling']
  if (softwareOnly)
    args.push(
      '--disable-gpu',
      '--use-angle=swiftshader',
      '--disable-gpu-compositing',
      '--enable-unsafe-swiftshader',
    )
  return chromium.launch({ executablePath, headless: true, args })
}
