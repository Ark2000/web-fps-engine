# 模板改造指南

## 引擎边界

引擎从 Ark2000/web-fps-engine 0.3.0 扩展，[固定提交 9d2e9c5](https://github.com/Ark2000/web-fps-engine/tree/9d2e9c57fa55d610320179e2cb48c02a862937b9)。本地依赖位于 [vendor/web-fps-engine](../vendor/web-fps-engine/)，包含 TypeScript、构建脚本、测试、发行文件与类型声明。Three.js 固定为 0.187.0。场景与玩法在 [src](../src/) 中，现有游戏可继续按各自版本开发。镜头流程见 [CAMERA.md](CAMERA.md)，早期镜头改动见 [镜头补丁](WFE-BodyCamera.patch)。当前完整接口见 [Canvas 系统界面](SYSTEM-UI.md) 和 [交互接入](INTERACTION.md)。

### 三个复用入口

- **界面**　从 `web-fps-engine/ui` 引入 CanvasSurface 和 SystemUI。前者统一画布缩放、裁切、命中与焦点，后者根据页面数据绘制菜单、手册、存档、装备箱与 HUD，返回操作意图。[Interface](../src/interface.js) 在场景上叠加 HUD 并分配指针，[页面与命令](../src/ui/) 负责更新游戏状态。
- **操作**　从 `web-fps-engine/items` 复用 GripInput 和机械行程组件。[Controls](../src/controls.js) 将场景输入和画布操作交给 GripInput 管理按住、释放与取消。[场景握持](../src/grip.js) 和 [器械手势](../src/fixture-grip.js) 决定操作目标、机关行程和提交时机。
- **镜头**　从 `web-fps-engine/motion` 复用 BodyCamera 的步态、姿态和镜头响应。[view.js](../src/view.js) 通过 CameraPose 和 CameraTransition 在移动、设备近景与藏匿视角之间过渡。[camera.js](../src/camera.js) 选择预设和视野，[comparison.js](../src/comparison.js) 驱动对照路线。独立使用界面时可直接参照 [Northbound](../vendor/web-fps-engine/example/system-ui/main.ts)。

|功能|使用到的引擎能力|模板补全的行为|
|---|---|---|
|运行与画面|Engine、RenderPipeline、AutoExposure、PlanarReflection、ViewLightMount、FlashlightRig、LightStyle|曝光与色彩、胶片颗粒、夜视、边缘色散、灯光散射、潮湿地面反射、世界空间尘埃|
|身体与镜头|BodyCamera、FirstPersonController、CameraRig、CameraTransition、ViewModel|加减速、蹲伏、凝视、呼吸、脚步和冲击叠加，灯具跟随、镜头转场与视野变化|
|画布与菜单|CanvasSurface、SystemUI、createUITheme|页面数据、命令、图像、存档和菜单栈，场景与界面的焦点切换|
|输入与握持|Input、GripInput、LinearTravel、RailStroke、DetentedDial、LeverStroke|备用键、失焦暂停、接触点、角色可达范围、机关阻挡与声音|
|交互与解谜|SpatialWorld、InteractionSystem、Inventory|移动碰撞体、拾取条件、带一维机械行程的拉门和抽屉、旋钮角位移、条件与物品事务、音序与显影|
|观察与背包|Inventory、Three.js 独立场景|同一套模型用于观察和箱内摆放。正交箱格、格子碰撞、旋转回退、自动整理、多点触控、四元数旋转|
|音频|AudioEngine、SoundLibrary|额外合成呼吸、双心音、敲击、风、滴水、摩擦、调音信号，位置声源、遮挡采样、混响和示波器|
|演出与遭遇|SequencePlayer、SeamlessLoopSystem、NavGraph、StalkerAI、Director|带字幕的四段轨道、重复走廊、黑暗幻视、追踪、衣柜屏息和安全区|
|存档|SaveStore|版本检查、双槽快照、布局和进度一致性校验、文件导入导出、演示隔离|

## 从哪里开始改

1. 随身记录的行为由 [BodyCamera](../vendor/web-fps-engine/src/motion/BodyCamera.ts) 提供，[camera.js](../src/camera.js) 选择两种镜头和视野，[comparison.js](../src/comparison.js) 在共享路线同步计算 A 和 B。[profile.js](../src/profile.js) 管理校准答案、原版镜头与步速、体力和压力、光源时长、追逐宽限、自动保存间隔与存档前缀。复用模板做新故事时，先更换 `SAVE.prefix`。
2. [state.js](../src/state.js) 管理物品、装备箱、谜题和可持久化数据。`ITEMS` 的每一行给出名称、描述、占格宽高、类别和标记。新增物品还要给 [objects.js](../src/objects.js) 的 `makeItem` 提供模型。箱体固定 8×5，改变尺寸时同步检查 [stage.js](../src/stage.js) 中的箱壁和镜头。
3. [lab.js](../src/lab.js) 搭场景、摆放说明卡、注册交互目标、碰撞和灯光。米制，Y 向上，北侧朝 −Z，从南面进入。`this.use` 的坐标是机关或道具的交互点。道具是否可见、是否可选要一起在 `sync` 里更新。移动的门板还要同步 AABB。
4. [game.js](../src/game.js) 连接输入、动作、谜题与界面。`use` 先发起操作或拖拽，`contact` 在接触时提交拾取或机关，`mechanics` 处理门板、抽屉和闭合保护。`capture` 读取角色当前位置，`restore` 整体验证后重建交互注册表。
5. [guide.js](../src/guide.js) 的 `STATIONS` 定义每个场内项目的标题、地点、说明、起步位置、完成条件和可展开的解法。`rehearsal` 为每个项目生成全新的状态与背包。将设备摆到新位置后，同步更新预置机位、[map.js](../src/map.js) 平面图和 [walkthrough.mjs](../scripts/walkthrough.mjs) 的步行路径。

## 如何加一组解谜条件

[puzzles.js](../src/puzzles.js) 的三个小类均可脱离渲染器使用。下面是可以在本模板直接执行的扩展示例。

```js
import { PuzzleRules, SequenceLock, HoldProgress } from './src/puzzles.js'
import { freshBag } from './src/state.js'

const flags = { connected: true }
const bag = freshBag()
const rules = new PuzzleRules(flags, bag, {
  wind: { requires: ['connected'], take: ['cell'], give: ['key'], once: 'charged' },
  unlock: { requires: ['charged'], take: ['key'], code: 'A3', once: 'open' },
})
rules.check('wind')         // ready
rules.resolve('wind')       // solved
rules.resolve('unlock','B') // wrong，钥匙仍在
rules.resolve('unlock','A3')// solved

const lock = new SequenceLock(['low','high','low'], { maxGap: 1.5 })
lock.push('low', 0)         // partial
lock.push('high', 0.5)      // partial
lock.push('low', 1.0)       // solved

const bath = new HoldProgress(2.6, 3.3)
bath.update(1/60, true)     // 按住增长，松开衰减
```

规则可用 `requires` 检查前置标记，`items` 只查持有，`take` 消耗，`give` 发放，`code` 或 `test(value, flags)` 校验输入。`once` 防止重复领取，`set` 一次改多个标记。奖励放置失败会恢复事务前的清单与格子。`SequenceLock` 的时间由调用者传入，暂停时保持不变。扩展示例中的物品关系若要写进正式故事，请相应更新 `validSave` 的一致性检查。

## 机关、接触和反馈

[travel.js](../src/travel.js) 从 WFE 转导出的 `LinearTravel` 只维护一根导轨的进度、目标、速度和反馈。在开门、拉抽屉或滑轨检修盖中可以复用。拖动时先 `grab()`，每帧传入归一方向的 `move(像素位移)`，松开用 `release()`，失焦用 `release(true)`。按钮操作直接调用 `toggle()`。每帧用 `step(秒数, 最小开度, 最大开度)` 取开度，`level` 控制连续摩擦声，`sound` 在触底、遇阻或声源变化时提供一次通知。存档只保留实际开度。

[door.js](../src/door.js) 对齐正反面的拖动方向、门缘与手轮的世界坐标、手轮与侧把手的命中范围和玩家碰撞空间。此版引擎的 `SpatialWorld.updateAABB` 在跨格时移除旧索引并注册新网格，缩小或展开碰撞箱后，射线、步行与交互都使用当前开度。`BodyCamera` 在测量本帧步行之前处理重叠，门把人推开的距离不计入脚步。

[device-motion.js](../src/device-motion.js) 管理保险管插入、闸柄回弹、铜钥匙推出和取走。先提交谜题与物品事务，再播放反馈。玩家快速返回、暂停、切到演示或从存档恢复都可直接使用已提交的结果。

## 相机、声音和输入

- 第一人称前景只显示启用的手电筒、煤油灯或打火机。门沿轨道移动，抽屉沿导轨运动，旋钮响应圆周拖拽或中心线性微调。WFE 提供导轨、握持、拨轮和拨杆约束，模板处理碰撞边界、限位反馈与机关音效。
- [carry.js](../src/carry.js) 从相机沿视线与灯具覆盖范围检测近墙、地面和凸出的机关。靠近时收回灯具，离开后平滑复位。
- 前景灯具与场景照明分别更新。手电、煤油灯和打火机靠墙收回时，场景光源由相机和障碍距离决定。手电的 `reflector` 生成中心亮斑、光圈和散光，`maxLagAngle` 以弧度限制转向滞后。
- WFE 的 RenderPipeline 默认使用手动曝光，可通过 `autoExposure` 选项启用自动测光。Echo Lab 示例默认开启自动曝光和 Bloom。内部场景使用 RGBA16F，经过 ACES 色调映射后输出到 8 位 sRGB。参阅 [近墙照明指南](../vendor/web-fps-engine/docs/VIEW-LIGHT.md) 和 [自动曝光指南](../vendor/web-fps-engine/docs/AUTO-EXPOSURE.md)。`effectiveExposure` 是基础曝光与自动增益的乘积。同机位光源对照调用 `autoExposure.lock(1)`，核对有效曝光为 1.14，结束后释放锁定。
- [optics.js](../src/optics.js) 在 HDR 阶段合并环境遮蔽、泛光和手电散射，再作 ACES 映射、暗角、色彩与显示空间噪点。[光束积分](../src/beam-air.js) 沿视线积分到首个可见表面，光束跟随灯光轴线，雾气纹理保留在场景空间。反射见 [surfaces.js](../src/surfaces.js)。[particles.js](../src/particles.js) 让浮尘贴近镜头时淡出，最大投影直径为画面高度的 0.6%。重播时重置粒子随机序列。画质切换调整内部渲染尺寸，流畅档停用地面镜像。
- [sound.js](../src/sound.js) 在用户首次操作时解锁 Web Audio。压力同时控制呼吸的速率和响度、双心音的节拍、屏幕边缘和噪点。遮挡用场景视线测试调节滤波和增益，混响按区域平滑切换。示波器从实际混音总线采样。
- [controls.js](../src/controls.js) 维护原始输入与备用键。`Input.lookRadians` 按设备速率分别转换锁定鼠标、拖动、触摸、手柄和方向键，返回弧度与原始拖动像素。`TouchPad.setStick` 适配屏幕旋转。新增可重绑操作时，应同步更新动作名、保留键集合和界面快捷键。手柄支持探索阶段的常用动作，设备和菜单的完整操作以键鼠与触屏为主。
- [tracks.js](../src/tracks.js) 的轨道含 `keys` 和 `events`。前者按时间指定位置、目标、视野和横滚，后者触发声音和对白。`intro`、`memory`、`film`、`ending` 分别对应开场、纸页回忆、监听回放和封存。对白通过文字字幕呈现。

## 状态与恢复语义

`SaveStore` 的版本为 1。自动槽在关键互动、稳定探索约 17 秒、页面隐藏等时机保存。手动槽只在玩家选择保存时更新。动作接触尚未提交、被抓或正在藏匿时跳过保存。恢复内容包括位置和朝向、蹲姿、资源、压力、门与抽屉行程、收音频率、谜题进度、文档和背包格子。临时手势、半段音序、正在播放的声音与中断的显影会重置。未归档母盘在危险区域恢复时重新生成追逐并给出起步时间。

`decodeSave` 在载入前检查外层文件标识、版本、大小、字段范围、关键物品与谜题关系。`Lab.canOccupy` 将两处可动碰撞体临时对齐到存档行程，以角色的半径和姿态检测落点，查询后同步恢复原边界。文件和本地槽共用落点检查。新版本应把迁移放在 SaveStore 的版本表，同时给导入文件提供对应的迁移或版本提示。存储受限时会退到内存，暂停菜单保留可移植的文件导出。

## 回放和中断

[tracks.js](../src/tracks.js) 中每条镜头轨道都带有按时间排序的事件。`Captions` 对对白和音效描述分别计时，过场优先显示对白。`boothWalk` 决定监听录像中脚步的声源位置和演员的步幅。闪回只调整可见模型和接触阴影，游戏物品清单与拾取目标保持原样。

打开手册、暂停或直接从配电箱和收音机检查磁带时，底层设备仍留在 `OverlayManager` 的栈内。返回时沿用原来的播放游标、频率和数字轮。退出收音机才会清空音序。检查模型只在 `Stage.examine` 被显式调用时重建，打开手册再返回时保留旋转角与缩放。

## 值得向引擎提供的接口

本次已把镜头运动、分设备角度输入、摇杆尺寸、视角模型重置、手电会聚和统一光学采样放进引擎。下面这些能力先在模板里落地，可据此划分后续引擎接口。

|建议接口|核心约定|现有参考|
|---|---|---|
|动作绑定增量更新|只更新指定设备的绑定，保留触屏、手柄和鼠标状态，处理按住时的释放|`Controls.applyKeys`|
|拖动机关|按轨道和碰撞边界限制行程，联动开度与音效|`LinearTravel`、`DoorGrip` 和 `Game.mechanics`|
|二维库存布局|逻辑库存和空间占位共用事务，移动、翻转、合成失败可回滚|`CaseGrid`|
|可暂停的解谜规则|前置标记、持有和消耗、顺序、持续操作、提交与恢复|`PuzzleRules`、`SequenceLock`、`HoldProgress`|
|空间混音与生理层|声源遮挡采样预算、区域混响、步态与呼吸驱动、波形读取|`Sound.update` 与 `tickBody`|
|观察视图栈|物件观察、设备近景和世界镜头的接管、恢复及输入所有权|`Stage.show`|
|可回放演示与存档|把场景预置、回到主线、检查点、分槽导入、结果记录分开|`rehearsal` 与 `Game.checkpoint`|
|跨后端画面验证|反射坐标约定、透明粒子尺寸、阴影更新与降档开关|`wetFloor`、`Dust` 及浏览器验收脚本|
