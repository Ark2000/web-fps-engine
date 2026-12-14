/**
 * `wfe serve [dir|file] [--port 8080] [--host 127.0.0.1] [--isolate]`
 *
 * Minimal static server for test builds. `--isolate` adds COOP/COEP (cross-origin isolation → precise timers,
 * `performance.measureUserAgentSpecificMemory`). Never caches. Refuses paths outside the root.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { type Args, MIME, flagBool, flagNum, flagStr, loadConfig, log } from './util'

export interface ServeOptions {
  root: string
  port?: number
  host?: string
  isolate?: boolean
  /** File served for `/` (default index.html, or the single file passed). */
  index?: string
  quiet?: boolean
}

export function serve(o: ServeOptions): Promise<{ server: http.Server; url: string; close: () => Promise<void> }> {
  const root = path.resolve(o.root)
  const index = o.index ?? 'index.html'
  const server = http.createServer((req, res) => {
    let rel: string
    try {
      rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    } catch {
      res.writeHead(400).end('bad request')
      return
    }
    if (rel.endsWith('/')) rel += index
    const file = path.resolve(root, '.' + rel)
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403).end('forbidden')
      return
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
        if (!o.quiet) log(`404 ${rel}`)
        return
      }
      const headers: Record<string, string | number> = {
        'content-type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'content-length': st.size,
        'cache-control': 'no-store',
      }
      if (o.isolate) {
        headers['cross-origin-opener-policy'] = 'same-origin'
        headers['cross-origin-embedder-policy'] = 'require-corp'
        headers['cross-origin-resource-policy'] = 'same-origin'
      }
      res.writeHead(200, headers)
      if (req.method === 'HEAD') {
        res.end()
        return
      }
      fs.createReadStream(file).pipe(res)
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(o.port ?? 8080, o.host ?? '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : (o.port ?? 8080)
      const url = `http://${o.host ?? '127.0.0.1'}:${port}/`
      resolve({ server, url, close: () => new Promise<void>((r) => server.close(() => r())) })
    })
  })
}

export async function runServe(a: Args): Promise<void> {
  let target = a._[0]
  if (!target) {
    try {
      const cfg = await loadConfig(flagStr(a, 'config'))
      target = path.resolve(cfg.root ?? '.', cfg.testOut ?? 'work/test.html')
    } catch {
      target = '.'
    }
  }
  const abs = path.resolve(target)
  const isFile = fs.existsSync(abs) && fs.statSync(abs).isFile()
  const root = isFile ? path.dirname(abs) : abs
  const index = isFile ? path.basename(abs) : 'index.html'
  const { url } = await serve({
    root,
    index,
    port: flagNum(a, 'port', 8080),
    host: flagStr(a, 'host', '127.0.0.1'),
    isolate: flagBool(a, 'isolate'),
  })
  log(`serving ${root} at ${url}${isFile ? ` (/ → ${index})` : ''}  — Ctrl+C to stop`)
  await new Promise<never>(() => undefined)
}
