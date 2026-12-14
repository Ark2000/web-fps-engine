# 从 Echo Lab 拆出 Canvas 界面

独立入口 `web-fps-engine/ui` 提供 CanvasSurface、SystemUI、createUITheme、文字测量与几何辅助。可先读 [WFE 接入示例](../../../../docs/SYSTEM-UI.md)，再看 [Northbound 的完整输入与绘制循环](../../../../example/system-ui/main.ts)。独立示例采用一张 Canvas 2D，游戏叠加界面采用场景和 HUD 两张画布。

## 改一页

1. 从 [页面定义](../src/ui/records.js) 的 `title(g)` 开始。修改标题、背景、菜单项和动作 ID。背景来自 [无字底图](../concepts/system/art-laboratory.png)，标签、选择态、进度与按键由系统绘制。
2. 在 [命令分发](../src/ui/commands.js) 中处理动作，更新宿主状态。保留每项唯一 ID，供焦点、拖动和自动化测试使用。存档、声音、关卡与语言都由宿主维护。
3. 在 [主题](../src/ui/theme.js) 调整配色、字级和留白。保留 [Interface](../src/interface.js) 的帧循环，在暂停时也更新页面。切屏需结束旧手势并重置界面状态。
4. 同时检查 1366 × 768、844 × 390 和 390 × 844。使用 [画布输入约定](CANVAS.md) 核对指针归属，检查长文本滚动、键盘焦点、触控取消与屏幕旋转。

|用途|模板入口|正式版实拍|
|---|---|---|
|标题、暂停、存档、确认|[records.js](../src/ui/records.js)|[标题](../reports/screenshots/release-title.webp) · [暂停](../reports/screenshots/release-pause.webp)|
|音量、偏好、绑定|[settings.js](../src/ui/settings.js)|[音频](../reports/screenshots/release-audio.webp)|
|背包、物品翻面|[equipment.js](../src/ui/equipment.js)|[装备箱](../reports/screenshots/release-bag.webp) · [检查](../reports/screenshots/release-inspect.webp)|
|实验手册、地图、笔记|[manual.js](../src/ui/manual.js)|[竖屏手册](../reports/screenshots/portrait-manual.webp)|
|场内提示和器械|[hud.js](../src/ui/hud.js)|[横屏现场](../reports/screenshots/compact-room.webp) · [配电](../reports/screenshots/release-breaker.webp)|

## 密集地图与小屏回归

[平面图](../src/map.js) 保留四个连通区域，按可用画幅为 18 个编号预留位置。宽度超过高度的 1.1 倍时，高度低于 470 CSS 像素用 10 × 2 分区，其他横屏用 8 × 3，其余画幅用 6 × 4。切换画幅时玩家位置按所在房间重新投影。[手册](../src/ui/manual.js) 在地图页清空左侧目录，让地图占满内容区。编号和目录项复用同一组 `act:guide:<id>`，绘制时注册命中区域。

[触摸回归](../scripts/touch.mjs) 在 568 × 320 下逐一读取 18 个编号的实际矩形，取中心整像素，先核对命中 ID，再用 Chromium 模拟触屏点击，检查选中的 guideID。结果见 [报告](../reports/verification.json) 的 `checks.gestures.mapTaps`，本轮 18 项均通过。修改分区或字号后请复查全部中心点。

## 存档页 saves

从标题页「载入记录」或主线暂停页「记录与载入」进入。[records.js](../src/ui/records.js) 为 `kind: 'saves'` 提供槽位、时间、章节和缩略图。空槽禁用读取，自动检查点与手动槽分别对应 load 和 manualLoad。可保存时显示「保存进度」和导出命令，演示中仅使用本次演示的手动槽。[桌面实拍](../reports/screenshots/release-save.webp) · [触屏横向](../reports/screenshots/compact-save.webp) · [触屏纵向](../reports/screenshots/portrait-save.webp)。

## 用底层画布做图册

[图册脚本](../scripts/review.mjs) 把审核过摘要的实拍与缩放后的设计图嵌进一个 HTML。CanvasSurface 统一处理 CSS 像素、DPR、命中区域和焦点。镜头对照用 clip 裁切右侧画面，拖动中保留指针。打开 [FieldGuide.html](../build/FieldGuide.html) 按 S 看系统界面，R 切设计稿，C 比较镜头。左右切项目，上下切图或动作。图册中的「去场内体验」打开同目录 EchoLab.html 对应的手册页。
