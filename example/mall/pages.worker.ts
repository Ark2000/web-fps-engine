import { gather } from '../../src/runtime/stream'
import { STRIDE } from '../../src/runtime/scene'

declare const NODE_WORKER: boolean
declare const parent: {
  postMessage(data: unknown, transfer: ArrayBuffer[]): void
  on(event: 'message', fn: typeof handle): void
}
let data: Float32Array
function handle(request: Float32Array | { ids: Uint32Array; index: number }) {
  if (request instanceof Float32Array) {
    data = request
    return
  }
  const t = performance.now()
  const values = new Float32Array(request.ids.length * STRIDE)
  gather(data, request.ids, values)
  const output = { index: request.index, values, ms: performance.now() - t }
  if (NODE_WORKER) parent.postMessage(output, [values.buffer])
  else self.postMessage(output, { transfer: [values.buffer] })
}
if (NODE_WORKER) parent.on('message', handle)
else self.onmessage = (e) => handle(e.data)
