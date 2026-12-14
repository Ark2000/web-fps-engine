# Echo Lab 07 画布与输入约定

交互、场景、UI 共用这一份约定。2026-12-14，画面和事件坐标都按浏览器视口的 CSS 像素处理。

## 画布

- `#scene` 保持 WFE 唯一的输入目标、指针锁目标和 Three 渲染表面。`#hud` 是它上方的一张全屏 Canvas 2D，只绘制，`pointer-events: none`。两张画布都占满视口，`touch-action: none`。不创建 HTML 按钮、表单或模拟元素。导入用原生文件选择。
- `Interface` 在 window 捕获阶段接收原生指针。游戏自由移动时，未命中手势热区的指针原样到达 `#scene`、Input 与 TouchPad，不合成事件，不重复派发。锁定时鼠标转动、场景抓取仍属于 Controls。菜单、设备、检查和箱内的按下全归 Interface，空白点也吞掉。归属以 pointerId 为键，按下时选定，经过其他区域也保持到 up / cancel。UI 消费的按下调用 preventDefault、stopImmediatePropagation、setPointerCapture，抑制派生的鼠标点击。原生键盘菜单事件仍由 Game 调用 `ui.key(e)`。
- 每帧实际绘制时同步生成命中表。`g.ui.regions` 是数组，每项包含 `{id,left,top,width,height,label}`，实时可见区域为 CSS 像素。`g.ui.region(id)` 取当前一个区域，`g.ui.at(x,y)` 返回命中的记录或空。场内触屏命名 `touch:use`、`touch:sprint`、`touch:duck`、`touch:hold`、`touch:camera`、`touch:replay`、`touch:impact`、`touch:skip`。普通命令 `act:guide`、`act:go:door`、`act:start` 等仍用原 action 字符串。器械命名 `hit:breaker`、`hit:fuse`、`hit:code0` 至 `hit:code2`、`hit:dial`、`hit:scale`、`hit:play`、`hit:note0` 至 `hit:note3`、`hit:lever`。箱内条目 `item:tape` 等，检查 `specimen`。诊断版可通过 `window.qa.ui.region('hit:dial')` 读到实时位置，使用真实鼠标触摸输入。正式版不暴露 qa。

## 交互

- UI 只在命中上述 touch 热区时转发 `g.input.canvasButton(name, phase, e)`。动作 `use / sprint / duck / hold / impact / camera / replay / skip`。阶段 `down / move / up / cancel`，事件是原生 PointerEvent。按下与释放之间绝不另调场景 Input。触控取消、失焦、打开界面时清理按住状态。Controls 不再查询 DOM 按钮。
- `g.gripHint` 为空或 `{id,held,blocked,axisX,axisY,value,source}`。方向屏幕 Y 向下。优先显示正在操作的物件，再显示实习卡。交互模块处理拖动方向、机关行程与视角限制。
- `stage.startDrag(event, hit, rect)` 的 hit 为无前缀的字符串，如 `code0`、`breaker`、`scale`、`dial`。rect 为 `{left,top,width,height}`。UI 负责捕获和释放，随后调用 `stage.moveDrag(event)`、`stage.endDrag(cancel,event)`。返回 true 时跳过单击。器械手势由 `fixture-grip.js` 处理。设备按下调用 `beginFixture(this.g, e, hit, rect)` 获取 contact 或 null。有 `contact.fixture` 时移动交给 `moveFixture(this.g, contact, e)`。释放时匹配 pointerId 或无事件，先清空 contact 再返回 `endFixture(this.g, contact, cancel, event)` 的去重结果。
- 机身重听使用 `hit:play` 的投影位置。显影由 UI 直接处理 `hit:lever`，以 `g.lab.live.pressGrip` 的世界坐标为中心，或按 `g.lab.live.photo` 的局部位置 (-0.52, 1.095, 0.174)、0.30 × 0.28 投影。按压设 `g.developHeld`，曝光来自 `g.develop`。保留键盘替代操作与取消。
