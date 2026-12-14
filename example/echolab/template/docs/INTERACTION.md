# WFE 物理交互接入与验收

2026-12-14 · Echo Lab 07

**公开入口**　`web-fps-engine` 与 `web-fps-engine/items` 均导出 `GripInput`、`LinearTravel`、`projectTrack`、`RailStroke`、`GripMemory`、`gripReach`、`DetentedDial`、`LeverStroke`。完整示例见引擎 `docs/PHYSICAL-INTERACTION.md`，已通过 TypeScript 严格编译。

**模板接入**　`src/controls.js` 将场景指针和 Canvas `canvasButton(name, phase, e)` 转给 `GripInput`。`src/game.js` 的 `beginDrag` 与 `mechanics` 管理钥匙解锁、把手拖动、碰撞限位和声音。`src/grip.js` 与 `src/door.js` 负责命中检测、门两侧的拖动方向和交互距离。`src/fixture-grip.js` 与 `src/device-motion.js` 对接拨轮、旋钮、闸柄与回弹。`src/travel.js` 仅转导出兼容旧调用。

~~~js
import { LinearTravel, projectTrack, RailStroke } from 'web-fps-engine'
const rail = new LinearTravel({ metres: 0.5, pixels: 180, follow: 26 })
const stroke = new RailStroke(rail, projectTrack(camera, handle, { x: 1, y: 0, z: 0 }))
stroke.move(dx, dy)            // 每次输入
stroke.advance(dt)            // 每帧，dt 用秒
rail.step(dt, 0, clearance)   // 碰撞上限为 0 至 1，释放后继续更新
stroke.finish(cancel)         // 松手或取消
~~~

**操作**　按住左键或触摸把手，顺提示方向拖动，松手保留位置。手轮解锁后按住左键继续拖动，观察门缝变化。对准铁柜按 E 进入，再按 E 离开。E 或手柄 A 提供单次辅助。手柄 RT 加右摇杆拖动，方向键上暂停。

**历史基线（早期交互适配）**　Chromium 159，1440 × 810，原生鼠标输入，固定 60 Hz 逻辑步进。门已解锁，向左拖后等待 0.8 秒读数。表中应用测试采用过渡外壳。

| 操作 | 原版 | WFE 适配 |
| --- | --- | --- |
| 两帧间拖动 107 px 并释放 | 开 94.6%，偏航 20.84° | 开 39.0%，偏航 0° |
| 握住 0.22 秒，末帧拖 77 px 松手 | 开 94.9%，偏航 15.00° | 开 29.4%，偏航 0° |
| 静握 0.8 秒松手 | 开 94.9% | 保持关闭 |
| 斜侧抽屉向右拖 150 px，保持 0.2 秒 | 0% | 82.5% |
| 闸柄上提命中区高度 25% | 闸柄未跟随，误通电 | 行程 40.3%，松开回弹 |

**验证入口**　在 [引擎目录](../vendor/web-fps-engine/) 执行 `npm ci`、`npm run typecheck`、`npm test`。物理交互单测覆盖投影、24 至 240 Hz、碰撞与重抓。另可执行 `node --test test/physical-interaction.browser.mjs` 检查键鼠、锁定鼠标、Canvas 双触控与取消。成品的器械命中、释放和触屏记录见 [模板报告](../reports/verification.json)。
