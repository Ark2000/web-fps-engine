import type { DecodedPage, PageSource } from '../../src/runtime/stream'

interface WorkerPort {
  postMessage(message: unknown, transfer: ArrayBuffer[]): void
  terminate(): unknown
}
export class PageWorker implements PageSource {
  private jobs = new Map<number, (data: DecodedPage) => void>()
  constructor(
    readonly port: WorkerPort,
    snapshot: Float32Array<ArrayBuffer>,
  ) {
    port.postMessage(snapshot, [snapshot.buffer])
  }
  decode(index: number, ids: Uint32Array, done: (result: DecodedPage) => void) {
    this.jobs.set(index, done)
    this.port.postMessage({ index, ids }, [])
  }
  complete = (data: DecodedPage) => {
    this.jobs.get(data.index)?.(data)
    this.jobs.delete(data.index)
  }
  dispose() {
    this.jobs.clear()
    this.port.terminate()
  }
}
