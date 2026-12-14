/**
 * `wfe qa compare base.json new.json [--budgets qa.budgets.json] [--out diff.json]`
 *
 * Budget values per metric (dot paths into a scene result, e.g. `draws.mean`, `boot.longTasks.maxMs`):
 *   "+5%"  new ≤ base × 1.05        "+2"  new ≤ base + 2
 *   "-5%"  new ≥ base × 0.95        "-2"  new ≥ base − 2      (higher-is-better metrics such as fps)
 *   200    new ≤ 200 (absolute ceiling, base ignored)
 * Budgets may be global or per scene: `{ "p95": "+5%", "scenes": { "forecourt": { "p95": "+8%" } } }`.
 * Exits non-zero on any regression.
 */
import fs from 'node:fs'
import { type Args, CliError, flagStr, log } from '../util'
import { writeJson } from './browser'

export type Budget = string | number
export interface Budgets {
  [metric: string]: Budget | Record<string, Record<string, Budget>> | undefined
  scenes?: Record<string, Record<string, Budget>>
}

export const DEFAULT_BUDGETS: Record<string, Budget> = {
  p95: '+5%',
  p99: '+10%',
  'draws.mean': '+10%',
  'tris.mean': '+10%',
  heapMB: '+2',
  heapSlopeKBs: '+4',
  'boot.longTasks.maxMs': '+200',
  hitches: '+5',
  fps: '-5%',
}

interface Row {
  scene: string
  metric: string
  base: number | null
  next: number | null
  budget: Budget
  ok: boolean
  delta: string
}

function get(o: unknown, dotted: string): number | null {
  let cur: unknown = o
  for (const k of dotted.split('.')) {
    if (!cur || typeof cur !== 'object') return null
    cur = (cur as Record<string, unknown>)[k]
  }
  return typeof cur === 'number' && Number.isFinite(cur) ? cur : null
}

export function check(base: number | null, next: number | null, budget: Budget): boolean {
  if (next === null) return true
  if (typeof budget === 'number') return next <= budget
  const m = /^([+-])\s*(\d+(?:\.\d+)?)\s*(%?)$/.exec(budget.trim())
  if (!m) throw new CliError(`bad budget "${budget}"`)
  if (base === null) return true
  const v = Number(m[2])
  const rel = m[3] === '%'
  if (m[1] === '+') return next <= (rel ? base * (1 + v / 100) : base + v) + 1e-9
  return next >= (rel ? base * (1 - v / 100) : base - v) - 1e-9
}

export function compare(
  base: { scenes: Record<string, unknown> },
  next: { scenes: Record<string, unknown> },
  budgets: Budgets,
): Row[] {
  const rows: Row[] = []
  const global: Record<string, Budget> = {}
  for (const [k, v] of Object.entries(budgets)) if (k !== 'scenes' && (typeof v === 'string' || typeof v === 'number')) global[k] = v
  for (const scene of Object.keys(next.scenes)) {
    const b = base.scenes[scene]
    const n = next.scenes[scene]
    const per = { ...global, ...(budgets.scenes?.[scene] ?? {}) }
    for (const [metric, budget] of Object.entries(per)) {
      const bv = b ? get(b, metric) : null
      const nv = get(n, metric)
      const ok = check(bv, nv, budget)
      const delta =
        bv !== null && nv !== null ? (bv !== 0 ? `${nv >= bv ? '+' : ''}${(((nv - bv) / Math.abs(bv)) * 100).toFixed(1)}%` : `${nv - bv}`) : 'n/a'
      rows.push({ scene, metric, base: bv, next: nv, budget, ok, delta })
    }
  }
  return rows
}

export async function runCompare(a: Args): Promise<Row[]> {
  const [basePath, nextPath] = a._
  if (!basePath || !nextPath) throw new CliError('usage: wfe qa compare base.json new.json [--budgets file]')
  const base = JSON.parse(fs.readFileSync(basePath, 'utf8'))
  const next = JSON.parse(fs.readFileSync(nextPath, 'utf8'))
  const bf = flagStr(a, 'budgets')
  const budgets: Budgets = bf ? JSON.parse(fs.readFileSync(bf, 'utf8')) : DEFAULT_BUDGETS
  const rows = compare(base, next, budgets)
  const missing = Object.keys(base.scenes ?? {}).filter((s) => !(s in (next.scenes ?? {})))
  log(`${'scene'.padEnd(18)} ${'metric'.padEnd(22)} ${'base'.padStart(10)} ${'new'.padStart(10)} ${'delta'.padStart(8)}  budget`)
  for (const r of rows) {
    const mark = r.ok ? '  ' : '✗ '
    log(
      `${mark}${r.scene.padEnd(16)} ${r.metric.padEnd(22)} ${String(r.base ?? '-').padStart(10)} ${String(r.next ?? '-').padStart(10)} ${r.delta.padStart(8)}  ${r.budget}`,
    )
  }
  for (const s of missing) log(`✗ scene "${s}" missing from ${nextPath}`)
  const out = flagStr(a, 'out')
  if (out) writeJson(out, { rows, missing })
  const failed = rows.filter((r) => !r.ok)
  if (failed.length || missing.length) {
    throw new CliError(`${failed.length} regression(s)${missing.length ? `, ${missing.length} missing scene(s)` : ''}`)
  }
  log(`ok: ${rows.length} checks within budget`)
  return rows
}
