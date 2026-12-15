# Quick performance check

`quickPerf` measures each scenario for about one second of real frames. Four scenarios take about five seconds. That is enough to find the problems that matter while you work:

| Issue | Meaning |
| --- | --- |
| `slow` | The median frame is over budget, 16.7 ms by default. |
| `jank` | More than 5 % of frames take over twice the budget. |
| `stall` | The screen freezes for over 250 ms after switching into the scenario. This is usually shader or pipeline compilation. |
| `leak` | Geometry or texture counts grow after returning to the first scenario. |

A stall is measured until the last frozen frame. Compilation often lands a few frames after the first new frame, so a stalled scenario takes longer to measure. That extra time is the freeze itself.

```js
import { quickPerf, formatPerf } from 'web-fps-engine/qa'

const report = await quickPerf(
  [
    { name: 'high', apply: () => game.setQuality('high') },
    { name: 'low', apply: () => game.setQuality('low') },
  ],
  { renderer: engine.renderer, stats: engine.stats },
)
console.log(formatPerf(report))
```

`apply` may return a promise. Options:

- `sampleMs`: the window per scenario. Default 1000.
- `budget.frameMs`, `budget.stallMs`, `budget.jankRatio`.
- `revisit: false` skips the leak check.

`sampleFrames(ms)` samples the current scene without switching anything.

## When to use the long benchmark

Use the quick check after every change. Run a long benchmark only to compare two versions within a few percent, on the same idle machine. Longer windows mostly add precision to numbers that are already known. They rarely find new problems.

Echo Lab runs the quick check with `npm run perf` from `example/echolab/template`.
