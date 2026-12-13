import { once } from 'node:events'
import { createServer } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { browserQA, buildWeb } from './browser.mjs'
import { json, out } from './build.mjs'

async function ready(page) {
  await page.waitForFunction(() => window.__mall?.ready || window.__mall?.error, null, { timeout: 60000 })
  const info = await page.evaluate(() => {
    const m = window.__mall,
      nav = performance.getEntriesByType('navigation')[0]
    return {
      error: m.error,
      firstFrameMs: m.firstFrameMs,
      firstPlayableMs: m.firstPlayableMs || null,
      caps: m.caps,
      encodedBytes: nav.encodedBodySize,
      transferMs: nav.responseEnd,
    }
  })
  if (info.error) throw new Error(info.error)
  assert.equal(info.caps.fallback, false, 'Expected accelerated WebGPU')
  return info
}

async function play(page, dir) {
  await page.screenshot({ path: path.join(dir, 'title.png') })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__mall.observe()?.stage === 0)
  await page.keyboard.down('w')
  try {
    await page.waitForFunction(() => window.__mall.observe().prompt.includes('RELAY'), null, { timeout: 8000 })
  } finally {
    await page.keyboard.up('w')
  }
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.__mall.observe().stage === 1)
  await page.keyboard.press('p')
  await page.waitForFunction(() => window.__mall.observe().time > 2.4)
  await page.screenshot({ path: path.join(dir, 'game.png') })
  await page.keyboard.press('Escape')
  await page.keyboard.press('q')
  await page.waitForFunction(() => window.__mall.mode() === 'title')
  await page.keyboard.press('b')
  await page.waitForFunction(() => window.__mall.mode() === 'bench')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.__mall.mode() === 'title')
  return true
}

/** Localhost only, one gzipped document. Chromium enforces the bandwidth cap through its network stack. */
async function download(web, values) {
  const doc = gzipSync(fs.readFileSync(web.file), { level: 9 })
  const server = createServer((req, res) => {
    if (!req.url?.startsWith('/index.html')) {
      res.writeHead(204)
      res.end()
      return
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': doc.length,
      'Cache-Control': 'no-store',
    })
    res.end(doc)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    return await browserQA(values, async (page) => {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: 12500000,
        uploadThroughput: 12500000,
        connectionType: 'ethernet',
      })
      await page.goto('http://127.0.0.1:' + server.address().port + '/index.html?mute&play')
      const sample = await ready(page)
      assert.ok(sample.firstPlayableMs > 0)
      assert.equal(await page.evaluate(() => window.__mall.observe()?.stage), 0)
      await page.keyboard.press('f')
      assert.equal(await page.evaluate(() => window.__mall.observe().torch), false)
      assert.equal(sample.encodedBytes, doc.length)
      return {
        mbps: 100,
        latencyMs: 0,
        firstPlayableBudgetMs: 10000,
        underBudget: sample.firstPlayableMs <= 10000,
        ...sample,
      }
    })
  } finally {
    server.close()
  }
}

export async function qaWeb(values) {
  const web = await buildWeb()
  const dir = path.resolve(values.out ?? path.join(out, 'qa'))
  fs.mkdirSync(dir, { recursive: true })
  const tests = await browserQA(values, async (page) => {
    const attempted = []
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) attempted.push(r.url())
    })
    await page.context().setOffline(true)
    await page.goto(pathToFileURL(web.file).href + '?mute')
    const first = await ready(page)
    await play(page, dir)
    assert.deepEqual(attempted, [])
    return {
      offline: true,
      enteredGame: true,
      resetRelay: true,
      interruptedBenchmark: true,
      ...first,
      firstPlayableMs: await page.evaluate(() => window.__mall.firstPlayableMs),
    }
  })
  const network = await download(web, values)
  const touch = await browserQA({ ...values, touchQA: true }, async (page) => {
    await page.goto(pathToFileURL(web.file).href + '?mute')
    await ready(page)
    assert.ok(await page.evaluate(() => window.__mall.touch))
    await page.touchscreen.tap(195, 430)
    await page.waitForFunction(() => window.__mall.mode() === 'play')
    await page.locator('[data-key="KeyF"]').tap()
    assert.equal(await page.evaluate(() => window.__mall.observe().torch), false)
    return { emulated: true, enteredGame: true, torch: true }
  })
  const data = { web, tests, network, touch }
  json(path.join(dir, 'web-qa.json'), data)
  console.log(JSON.stringify(data))
}
