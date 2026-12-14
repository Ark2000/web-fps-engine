# Echo Lab 07 · 近墙照明与 HDR 交付

用新版 Chrome 或 Edge 双击 [游戏](../build/EchoLab.html)。标题页选「演示目录」逐项体验，按 T 播放同路线镜头对照，按 V 换镜。主线可参考 [操作路线](WALKTHROUGH.md)。

**先看效果**　打开 [纯 Canvas 图册](../build/FieldGuide.html)，按 S 在 18 项实验与 8 组系统界面之间切换。按 R 在设计稿和实拍间切换，按 C 查看原版与随身记录的同步对照。拖动分隔线，按上下键切换步行、转头、冲刺。保留两个 HTML 的同级关系即可从图册直达游戏。

**灯具与机关**　08 查看手电筒、煤油灯和打火机各自的灯体与照明。前景已移除玩家手模和手臂。03 检查抽屉滑动，07 观察手轮解锁和门缝变化。07、08 的持灯握轮原稿标注为「早期概念图」，按 R 返回实拍。

**明暗与泛光**　默认游戏画面启用自动曝光和 Bloom。图册 08 的关灯四格固定有效曝光为 1.14，另收录明暗适应和泛光实拍。近墙时灯具收回，场景光源使用独立挂点。

**转场复核**　05 查看配电箱近景，13 查看窥孔，14 查看进出铁柜，16 查看手动读档，17 查看过场播放和跳过。用上下键逐张查看过程帧。关灯机位和报告字段见 [验收说明](VERIFICATION.md)。

**复用框架**　本地 WFE 基于上游提交 `9d2e9c57fa55d610320179e2cb48c02a862937b9`，包含 Canvas 系统界面、物理交互、BodyCamera、[CameraTransition](../vendor/web-fps-engine/docs/CAMERA-TRANSITION.md)、过场跳过修复和手电阴影参数，包内版本保留 0.3.0。重建请使用随附的 [完整快照](../vendor/web-fps-engine/)。先读 [Canvas 接入](SYSTEM-UI.md)、[物理交互](INTERACTION.md) 和 [镜头参数](CAMERA.md)。旧镜头补丁仅覆盖镜头阶段的改动。

**复核本轮**　[报告](../reports/verification.json) 的 html、inputs 和 screenshots 对应本轮正式构建、输入指纹与截图摘要。checks.guide 记录图册张数、设计图、跳转及两张图册截图的摘要。可查看 [手机图册](../reports/field-guide.png)、[镜头拖动](../reports/field-compare.png)、[引擎重建](../reports/engine-check.json) 和 [验收说明](VERIFICATION.md)。在解压后的模板目录执行 `npm ci`、`npm run check`、`npm run package`、`npm run validate-package`，最后一步在新临时目录核对文件、重建引擎并复现游戏 HTML。

**美术来源**　[场景与材质提示词](../concepts/PROMPTS.md)、[系统页面设计稿](../concepts/system/)、[逐张提示词](../concepts/system/briefs/) 与 [早期探索](../concepts/ui/) 分开保留。最终画面见 [实拍目录](../reports/screenshots/)。
