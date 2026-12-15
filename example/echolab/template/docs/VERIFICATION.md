# 回声实验室 · 验收记录

## 先打开哪一个文件

- [EchoLab.html](../build/EchoLab.html) 运行正式游戏。单文件可独立复制。
- [FieldGuide.html](../build/FieldGuide.html) 是离线图册。实机画面与概念图分开标识，按左右键切换项目。「去场内体验」会打开同目录下的游戏，并选中该项说明。
- [verification.json](../reports/verification.json) 是随包的那一版测试结果，包括时间、平台、引擎及浏览器版本、实际渲染后端、用时、分项结果、警告、文件与截图 SHA-256。每张截图也可单独从 [screenshots](../reports/screenshots/) 查看。
- [相机测量](CAMERA.md) 给出按键、回放、数据来源和有意保留的差异。[七档实测数据](../reports/camera-metrics.json) 保留新旧预设的数值。[引擎验证](../reports/engine-check.json) 记录 WFE 源码基线、构建结果与回归清单。
- 完整包内的 `SHA256SUMS.txt` 列出打包时的每个文件。项目工作区的 `build/SHA256SUMS.txt` 额外列出游戏、图册和源码包的哈希。重新运行 `npm run validate-package` 可在本机生成 `reports/rebuild.json`，记录解压、重新安装、源文件比对和 HTML 复现结果。

## 按项目复核

每个链接会选中手册的对应页。点「进入第 … 项」再操作，完成时会有勾选，按 N 可前往下一项。历史勾选和本次完成情况分开判断。

|场内入口|重点观察|实机画面|
|---|---|---|
|[01 步态与镜头震动](../build/EchoLab.html#demo=walk)|T 同路线，V 换镜头，X 冲击。检查起停、步态、碰撞、侧移和余晃|[原版](../reports/screenshots/camera-classic-walking.webp) · [随身记录](../reports/screenshots/camera-body-walking.webp)|
|[02 翻看实物](../build/EchoLab.html#demo=inspect)|检查磁带，拖动、滚轮缩放、翻到 B 面看刻痕|[磁带](../reports/screenshots/cassette.webp)|
|[03 推拉抽屉](../build/EchoLab.html#demo=drawer)|向下拖动把手，观察抽屉沿导轨打开，铜帽露出后按 E 取出|[抽屉行程](../reports/screenshots/grab-drawer.webp)|
|[04 格子装备箱](../build/EchoLab.html#demo=case)|压住其他物品会退回，有空位可旋转，熔芯和铜帽可合成|[背包](../reports/screenshots/equipment.webp)|
|[05 接通电路](../build/EchoLab.html#demo=panel)|装保险，转动三位数字轮，错误回弹，成功供电|[电闸](../reports/screenshots/breaker.webp) · [通电](../reports/screenshots/connected.webp)|
|[06 频率与音序](../build/EchoLab.html#demo=radio)|转旋钮、拖刻度、定频、回放和复奏，错音后重试|[收音机](../reports/screenshots/tuning.webp) · [弹出钥匙](../reports/screenshots/released-key.webp)|
|[07 转钥匙与推门](../build/EchoLab.html#demo=door)|转钥匙、缓开一条门缝、继续推开或关回|[手轮](../reports/screenshots/wheel-grip.webp) · [门缝](../reports/screenshots/door-gap.webp) · [背面拉门](../reports/screenshots/back-pull.webp)|
|[08 四种随身光源](../build/EchoLab.html#demo=light)|手电、煤油灯、打火机和夜视的照明差异、资源消耗|[手电](../reports/screenshots/light-torch.webp) · [煤油灯](../reports/screenshots/light-lantern.webp) · [打火机](../reports/screenshots/light-lighter.webp) · [夜视](../reports/screenshots/light-scope.webp)|
|[09 黑暗与心跳](../build/EchoLab.html#demo=stress)|理智下降、心率升高，短暂幻视先于实体威胁|[幻视](../reports/screenshots/apparition.webp)|
|[10 声源与遮挡](../build/EchoLab.html#demo=sound)|转身听方向，隔墙听高频衰减，观察示波器|[监听台](../reports/screenshots/listening.webp)|
|[11 纸页与闪回](../build/EchoLab.html#demo=lore)|读值班笔记、触发闪回，再从手册重读|[回忆](../reports/screenshots/flashback.webp) · [复现原物](../reports/screenshots/memory-desk.webp)|
|[12 暗房显影](../build/EchoLab.html#demo=photo)|中途松手显影会回退，完成后可检查照片背面|[显影盘](../reports/screenshots/developed.webp)|
|[13 重复走廊](../build/EchoLab.html#demo=loop)|窥孔远望，两次重复经过门牌，编号变化|[窥孔](../reports/screenshots/peephole.webp) · [走廊](../reports/screenshots/passage.webp)|
|[14 藏匿与屏息](../build/EchoLab.html#demo=hide)|藏入铁柜，Q 屏息两秒，长时间屏息后喘气|[铁柜](../reports/screenshots/locker.webp)|
|[15 取盘与撤离](../build/EchoLab.html#demo=chase)|取盘中断、追踪、冲刺回安全区。原地停留可试被抓和重试|[追踪](../reports/screenshots/pursuer.webp) · [重试](../reports/screenshots/lost.webp)|
|[16 存档与补给](../build/EchoLab.html#demo=save)|试存后走开再读档，确认位置恢复并和主线独立|[归档机](../reports/screenshots/archive.webp)|
|[17 过场与字幕](../build/EchoLab.html#demo=film)|回放记录，观察字幕和敲击同步，暂停、恢复或跳过|[监听记录](../reports/screenshots/cinema.webp) · [窗后脚步](../reports/screenshots/booth.webp)|
|[18 暂停与设置](../build/EchoLab.html#demo=prefs)|设置即时保存，重绑冲突会拒绝，镜头运动可降到零|[设置](../reports/screenshots/settings.webp)|

## 关灯、自动曝光与镜头转场

- 图册 08 将两类实拍分开。灯具开关和三灯对照锁定增益为 1，有效曝光为 1.14。默认画面的 [明暗适应](../reports/screenshots/exposure-adaptation.webp)、[暗房测光](../reports/screenshots/exposure-darkroom.webp) 与 [Bloom 泛光](../reports/screenshots/exposure-bloom.webp) 由曝光专项采集。双后端测光记录见 `checks.exposure` 和 `checks.exposureGL`。

- 先看 [室内灯具](../reports/screenshots/blackout-fixtures.webp)。上排为顶灯，下排为台灯，每排从左到右依次为开启、断开、恢复。房间照明回路由墙上开关控制，独立供电的指示灯仍可点亮。
- [近墙](../reports/screenshots/blackout-near.webp)、[地面](../reports/screenshots/blackout-floor.webp)、[贴近柜门](../reports/screenshots/blackout-locker.webp) 和 [08 隔音间墙面](../reports/screenshots/blackout-08.webp) 均在关灯后拍摄。上排为空手、手电，下排为煤油灯、打火机。柜门机位在 01 号柜门外约 26 厘米。逐格看灯具轮廓和被照表面，检查灯体收回时是否穿墙、光斑是否连续。场景光与前景灯头使用各自的位置。
- [前景检查](../scripts/foreground.mjs) 遍历相机下的可见与隐藏节点。固定时间后分别隐藏三种工具和整个前景，比较两次绘制的像素，检查残留几何。转场记录中的 `info.geometry` 给出采样帧数与前景可见帧数。
- 新版第一人称前景只保留灯具。检查抽屉、隔音门和配电箱时，观察位移、限位、回弹与声音。图册 07、08 的持灯握轮概念图单独保留在设计对照模式中。
- 在图册 05、13、14、16、17 用上下键翻看配电箱、窥孔、藏匿、读档与过场的过程帧。播放中按空格跳过 17 的监听记录，观察视野从当前画面回到探索状态。
- [机器报告](../reports/verification.json) 的 `checks.lighting` 和 `checks.lightingGL` 记录光源顺序、机位、回路与亮度测量。`checks.cameraTransitions` 和 `checks.cameraTransitionsGL` 的 `cases` 记录帧数、关键帧和相邻帧变化峰值。按 `pictures` 中的名称查找同轮 WebP，第二个后端复测数据，图册采用默认后端截图。

## 测试怎样运行

1. 通过 Node 测试纯逻辑，包括 2,000 次确定性格子移动与旋转、失败回滚、组合与奖励、错误码、音序超时、按压衰减、体力与理智、存档边界、触屏文字和按键冲突。滑动机构按 24、30、60、90、144、240 Hz 检查行程与响度，还检查闸柄回弹和暂停中的钥匙托盘。
2. 构建正式版和测试版。正式版的单 HTML 含样式、脚本、材质和许可。测试期间检查控制台错误、页面异常、外部 HTTP 请求与正式包中测试对象的隔离。
3. 诊断版把游戏循环置于可复现的 60 Hz 时间步。`story` 和 `storyClassic` 分别用随身记录和原版从标题页到封存母盘，全部依靠键盘完成移动、背包、合闸、复奏、调查和归档。导航脚本只读当前位置和目标，不写入位置或预置道具。`checkpoint` 另用定位辅助反复试错、存档、导出下载、损坏文件及落点与家具重叠时的拒绝路径、导入、刷新和分槽恢复。
4. `stations` 独立检查 18 项演示，验证菜单、实际浏览器键鼠操作和状态变化。`cards` 从卡片前方用两种预设分别验证 18 次场内视线选取和对应手册页，另试平面图选项。`boundaries` 覆盖失焦、两路字幕开关、暂停后续播、磁带复查与视角保留、闪回道具、存档落点与门扇及抽屉、装备箱内一键跳转、角色挡住抽屉、气息耗尽、补给和被抓后的重试。
5. `gestures` 通过 Chromium 触摸输入验证移动和环顾同时发生、取消手势后停步、双指缩放旋转、背包拖动、触摸检查后从 A 面翻到 B 面再返回及窗口转向。`desktop`、`touchLandscape` 和 `touchPortrait` 在正式版按浏览器实时帧运行。触屏验证使用浏览器模拟输入。测试包含点按供电、过场、指针锁定或触屏入口、主线与演示往返和读档。
6. 完整测试复跑强制 WebGL 2 路径。默认后端名称与是否为软件渲染，以报告相应 `info` 字段为准。`guide` 遍历 18 个实验与 8 个系统页面，检查镜头拖动、触屏切换和正式版直达配电手册页。
7. `cameraMetrics` 记录七档控制器时间步，`comparison` 在浏览器核对同路线的眼位、独立场景光挂点、准星、冲击衰减、暂停、快速换镜、降低动态与过场交还视角。移动端检查横屏与竖屏的镜头切换、操作按钮和手电可见性。`comparisonGL` 复跑 WebGL 2。`lockedMouse` 在真实指针锁下测量第一帧、稳定转角、方向键和后退冲刺。`engine` 单独重建 WFE、执行类型检查、通跑引擎测试、核对每个构建文件。
8. 截图从每轮实际运行产生。带 `release-`、`compact-` 和 `portrait-` 前缀的截图来自正式版。其余场内图来自同源诊断版，使用明确的拍摄位置或时间步。检查包内图像时按报告内的文件名和哈希比对。

`npm run check:logic` 适合只改规则和操作时快速回归。它直接驱动诊断版的游戏更新函数和浏览器输入，不执行场景绘制。记录另存为 `reports/logic.json`。随包图册与运行报告仅采用完整验收的结果。

## 如何解释读数

心率数字是角色生理模型的输出。`audio.rms` 是取自 Web Audio 混音总线的均方根电平。`near` 与 `behind` 是监听台近处和墙后送入音频引擎的遮挡系数，范围 0 到 1。建议戴耳机复核音色和空间方向。

日常改动后执行 `npm run perf`。它约 5 秒测完四档画质，每档采样 1 秒，报告帧率、帧时间、切换画质时的卡顿和回到首档后的资源增长，并列出超出预算的问题。诊断版过期时会自动重建。加 `--light` 比较开关手电，加 `--strict` 在发现问题时以失败退出。某档切换卡住时，测试会一直等到画面恢复，所以总时长会相应变长，多出的时间就是卡顿本身。

完整性能测试 `node scripts/performance.mjs` 每档预热约 1.5 秒、采样约 2.4 秒，共需半分钟以上。它只用于在同一台空闲机器上比较两个版本、分辨几个百分点的差异，不必每次改动都跑。
