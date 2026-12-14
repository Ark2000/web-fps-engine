# 回声实验室 · Echo Lab 07

第一人称解谜恐怖模板，独立使用 [web-fps-engine](https://github.com/Ark2000/web-fps-engine/tree/9d2e9c57fa55d610320179e2cb48c02a862937b9) 0.3.0 的本地扩展版（Canvas、物理交互、BodyCamera、镜头转场、近墙照明与 HDR 自动曝光）及 Three.js 0.187.0。故事发生在 1999 年的临海声学研究所。玩家修复供电、听辨校准音、开启隔音门，最后把一份来历可疑的母盘送回值班室。

## 直接试玩

解压后用新版 Chrome 或 Edge 打开 [build/EchoLab.html](build/EchoLab.html)。资源和声音均在本地，试玩无需安装开发环境或启动服务。标题页选择「进入实验室」体验主线，或选「演示目录」逐项检查。

- **先试镜头**　标题页按 **T** 或选择「镜头对照 A / B」。先原版、再随身记录，各 12.4 秒。回放中 V 随时切换，P 暂停，空格结束。自由操作时 V 切换并保存偏好。第 01 项按 T 可再次播放。详见[镜头测量和接入](docs/CAMERA.md)。
- **第一人称画面**　手电筒、煤油灯和打火机启用时，画面中只显示灯具，玩家的手和手臂已移除。观察灯头朝向、光斑、灯罩和火焰判断光源状态。操作机关时看抽屉行程、手轮转动、门缝和闸柄回弹。
- **近墙与明暗适应**　贴近墙面或柜门时，灯具会收回，场景照明使用独立挂点。手电光束有中心亮斑、过渡光圈与外围散光。游戏默认启用 HDR 自动曝光与 Bloom 泛光。图册 08 分开展示自动曝光、泛光与固定曝光的三灯对照。
- **转场与关灯**　图册 05 查看配电箱进出，14 查看藏入和离开衣柜。场内对准照明开关按 E 断开或恢复照明回路。图册 08 的关灯四格固定曝光为 1.14，依次为空手、手电、煤油灯、打火机，贴近柜门一组在柜门外约 26 厘米拍摄。
- **第一次验收**　从 01 开始，跑几步，在默认随身记录模式按住 C 蹲下，再按 X 感受管道冲击。完成后按 N 顺序切到 02，随时按 G 切换项目。
- **图册选项**　打开 [实机验收图册](build/FieldGuide.html)，用左右键切换项目，上下键翻看同一项的实拍。07 和 08 共用的持灯握轮图是早期概念稿，按 R 在原稿和本轮实拍之间切换。按 S 查看 8 组系统界面，按 C 打开「镜头 A/B」，左右拖动同一时刻的画面对比步行、转头与冲刺。也可以给游戏 HTML 地址加上 `#demo=radio` 或 `#demo=panel`，选择任意一个场内实验。
- **按区域查找**　游戏里有 18 张实习卡。看向卡片按 G，手册会翻到相应项目。手册内按 M 切换平面图，红点代表当前位置。也可用方向键和 Enter 选择。
- **演示和主线**　分项会临时配齐所需道具。手册内的「回到主线」恢复进入演示前的里程碑、背包、姿势和资源。演示试存只在当前演示内有效，历史勾选和设置跨局保留。
- **视觉舒适度**　设置里可降低镜头动态幅度、减少闪烁、调整亮度与颗粒、关闭录像取景框。性能吃紧时用「流畅」档，关闭地面镜像。启动遇到图形问题，可点「使用 WebGL 2 重试」。
- **存档**　自动检查点和手动存档分槽保存。从标题页「载入记录」或暂停页「记录与载入」进入存档页，主线可保存时可导出 JSON，也可从文件恢复。移动 HTML、换浏览器或使用隐私窗口前建议先导出。载入文件会更新自动检查点，手动槽保持原样。

![实验室入口实机](reports/screenshots/release-room.webp)

## 操作

|场景|操作|
|---|---|
|移动与镜头|WASD 走，Shift 跑，C 或左 Ctrl 随镜头选择蹲姿（B 按住、A 点按），右 Ctrl 始终按住蹲伏，鼠标或方向键环顾，右键或 Z 凝视|
|换镜头|V 选用原版或随身记录，01 中按 T 回放同路线，X 触发管道冲击。触屏点「对照」和「换镜」|
|物件|E 操作，左键拖动抽屉或隔音门，长按 E 取母盘。按住 Q 屏息|
|光源|1 手电，2 煤油灯，3 打火机，4 夜视，F 收起当前光源或恢复上次选择，对准墙上照明开关按 E 切换室内灯光|
|装备箱|Tab 或 I，A / D 选择，拖放或方向键移动，R 旋转，双击或 E 检查，Enter 拼合或使用|
|检查|左拖旋转，右拖或 Shift 拖动绕视轴转，滚轮或加减键缩放，B 翻面，0 复位，E 或 Esc 返回|
|配电箱|B 对照磁带、Esc 返回，E 或点保险座，点按、上下拖动数字轮或滚轮调整，右键反向，也可直接输入三位数。点红柄或按 Enter 合闸|
|收音机|B 对照磁带，拖动刻度或旋钮，方向键微调，Shift 加方向键每次 1 MHz，空格播放，1–4 弹奏|
|值班室|归档机界面按 S 保存，带母盘时按 Enter 封存|
|暂停与演示|Esc 或 P 暂停，空格跳过过场，G 手册，M 切换地图，演示通过后 N 跳到下一项|
|触屏|横屏左半移动、右半环顾。点击右下方操作，检查时双指缩放和旋转，手册可选下一项|
|手柄|场内双摇杆移动和观察，A 互动，B 蹲伏，X 光源，Y 装备箱。菜单和精细操作建议保留键鼠或触屏|

在设备近景或物品检查中，按 P 暂停、G 查手册。返回后数字轮、磁带播放位置、检查角度和缩放会保留。触屏可点配电箱或接收器右上方的「磁带」直接检查 B 面。

按键设置支持给常用功能增加备用键。提示以默认布局为准。过场对白和声音线索可在「声音与字幕」里单独控制。

## 开发与验收

WFE 的 RenderPipeline 默认使用手动曝光，可通过 `autoExposure` 选项启用自动测光。Echo Lab 示例默认开启自动曝光和 Bloom。内部场景使用 RGBA16F，经过 ACES 色调映射后输出到 8 位 sRGB。参阅 [近墙照明指南](vendor/web-fps-engine/docs/VIEW-LIGHT.md) 和 [自动曝光指南](vendor/web-fps-engine/docs/AUTO-EXPOSURE.md)。

建议 Node.js 22.12 或更新版本。构建时安装锁定的 npm 依赖。引擎快照已随项目附上。完整验收需要本机 Chromium 浏览器，找不到时设置环境变量 `CHROME_PATH` 指向浏览器可执行文件。

```sh
npm ci
npm run build
npm test
npm run check
npm run package
npm run validate-package
```

- `npm run build` 生成正式单文件。`npm run build:qa` 生成带诊断接口和独立存档前缀的 `build/qa.html`。
- `npm run check:engine` 在临时目录从 TypeScript 重建引擎并核对全部模块。`node scripts/camera-metrics.mjs` 离线重测镜头响应。[镜头转场 API](vendor/web-fps-engine/docs/CAMERA-TRANSITION.md) 介绍 CameraTransition。FlashlightRig 可通过 shadowNear、shadowBias、shadowNormalBias 调整近裁面和阴影偏移。
- `npm test` 运行纯逻辑测试。`npm run check:cpu` 另检查构建、许可和资源嵌入。`npm run check:logic` 额外在 Chromium 内跑步行、分项、说明卡、存读档、边界和触屏输入，跳过场景绘制。`npm run check` 会跑完整构建、浏览器流程、双后端关灯、自动曝光、泛光与镜头转场回归，并采集实拍。所有浏览器均使用新的测试环境。
- `npm run package` 产出 `build/EchoLab-Template.zip` 和 SHA-256。打包前会核对完整验收报告、源码指纹、正式版、图册和每张实拍。仅用于开发时可在构建后执行 `node scripts/package.mjs --source-only` 生成缺少有效验收记录时的精简包。`npm run validate-package` 解压到临时目录，重新安装、测试与构建，在同一环境核对 HTML 的 SHA-256。
- 在模板根目录安装锁定依赖后，关闭其他图形负载，运行 `node scripts/first-light.mjs` 测 WebGPU，再单独运行 `node scripts/first-light.mjs --gl` 测 WebGL 2。每次均用新浏览器离线打开发行版，实按三种灯具。
- 两次结果分别写入 `reports/first-light-gpu.json` 和 `reports/first-light-gl.json`。先核对 `file.sha256` 和 `valid`，再看 `lamps`。遇到 `inconclusive` 时保留原报告，待机器空闲后复测。计时独立于 `npm run check`。
- 实际检查记录在 [交付摘要](docs/RELEASE.md)、[验收说明](docs/VERIFICATION.md)、[机器报告](reports/verification.json) 和 [实机截图](reports/screenshots/)。
- 定制玩法先读 [扩展指南](docs/FRAMEWORK.md)，试走主线参考 [完整路线与解法](docs/WALKTHROUGH.md)。[概念图和生成提示](concepts/PROMPTS.md) 与 [场景还原说明](docs/ART.md) 记录了美术来源。

## 依赖与范围

引擎随包保留 [原版许可](vendor/web-fps-engine/LICENSE)，Three.js 见 [许可文本](docs/THREE-LICENSE.txt)。两份 MIT 许可也内嵌于 HTML。完整扩展请保留本地 vendor 快照。[系统界面](docs/SYSTEM-UI.md) 与 [物理交互](docs/INTERACTION.md) 分别从 `web-fps-engine/ui` 和 `web-fps-engine/items` 接入。
