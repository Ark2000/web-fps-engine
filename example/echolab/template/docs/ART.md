# 回声实验室 · 美术与还原

场景先用内置 ImageGen 建立分区、光源位置、器材比例和第一人称构图参考，再做可步行的三维空间。原始 10 张概念图、6 张材质图和 [完整生成提示](../concepts/PROMPTS.md) 作为模板参考保留。

## 入口方向

![入口概念图](../concepts/01-lab.png)

![入口实机](../reports/screenshots/release-room.webp)

门楣的暖色警示灯和巨大 07 字号是入口的第一视觉锚点，左前方的暖灯把视线引向第一件可检物。荧光灯从观察窗侧照亮示波器、电缆和湿地面。黄色地标把进门、撤离和回头巡视串成一条直线。主室以旧灰泥、半高绿瓷砖和金属漆为主，值班室保留暖光提示安全区。

## 分区和道具对照

07 原稿描绘戴手套握轮和持灯的早期构图。新版第一人称画面保留三种灯具，移除了玩家手模与手臂。图册的 07、08 项按 R 可查看这张历史概念图，再按 R 返回实拍。

|概念图|本版场景与操作|本轮实机截图|
|---|---|---|
|[01 实验室](../concepts/01-lab.png)|侧滑隔音门、钢窗、吊灯、黄色通道和镜面反射|[主室](../reports/screenshots/release-room.webp)|
|[02 记录台](../concepts/02-console.png)|双盘录音机、台灯、纸页、磁带、铜制端子与弯曲导线|[序幕](../reports/screenshots/intro.webp)|
|[03 隔音廊](../concepts/03-chamber.png)|吸音楔块、重复钢架、红色地脚灯和干扰雾气|[走廊](../reports/screenshots/passage.webp)|
|[04 值班室](../concepts/04-duty.png)|南面暖光、档案架、木地板与归档机|[值班台](../reports/screenshots/duty.webp)|
|[05 东墙](../concepts/05-east.png)|木色调音台、刻度和指针、示波器、琴键、衣柜|[调谐](../reports/screenshots/tuning.webp)|
|[06 门锁](../concepts/06-lock.png)|配电箱、保险管、三位滚轮、指示灯、老化铭牌|[配电](../reports/screenshots/breaker.webp)|
|[07 持灯与手轮 · 早期概念图](../concepts/07-hand.png)|手轮转动、门锁释放和灯具照明|[手电](../reports/screenshots/light-torch.webp) · [手轮](../reports/screenshots/wheel-grip.webp) · [转锁](../reports/screenshots/lock-action.webp)|
|[08 箱体](../concepts/08-case.png)|外框、内衬、格子阴影及独立物品模型|[装备箱](../reports/screenshots/equipment.webp)|
|[09 检修台](../concepts/09-service.png)|仪表、抽屉、工具台和嵌入式操作卡|[抽屉](../reports/screenshots/grab-drawer.webp)|
|[10 暗房](../concepts/10-darkroom.png)|红灯、相纸、显影液、悬挂照片与计时器|[底片](../reports/screenshots/developed.webp)|

## 运行时资产

- 标题背景和手册插图使用选定的美术素材，场内暗房相纸也引用图像。主室、走廊、值班室、机关、手电筒、煤油灯、打火机、追踪者、装备和反射均在三维场景中渲染。检查磁带时能直接看到背面材质上的动态编号。
- [灰泥](../concepts/mat-plaster.png)、[墙砖](../concepts/mat-jade.png)、[湿地砖](../concepts/mat-floor.png)、[金属](../concepts/mat-steel.png)、[皮革原稿](../concepts/mat-hide.png) 和 [旧搪漆](../concepts/mat-enamel.png) 经构建步骤压成 WebP，嵌入单文件。铭牌、仪表、纸页和划痕用 Canvas 纹理，静态网格先按室内分区，再按材质合批。合并时保留顶点索引，移动部件保留独立变换。隔音门关闭时，站在主室的一侧会略过门后暗房和走廊的绘制，推开门缝即可看到里面。
- 实机截图由浏览器直接捕获。发行版和诊断版对应的取景方式见 [验收说明](VERIFICATION.md)。概念图与实机截图分目录保留。

## 系统界面

[8 张系统设计稿](../concepts/system/) 与 [逐图提示词](../concepts/system/briefs/) 对应图册 S1 至 S8。标题使用 [独立背景](../concepts/system/art-laboratory.png)。标题控件、读数、提示与交互由 WFE 根据页面数据绘制。早期的 [界面探索](../concepts/ui/) 与 [提示词](../concepts/ui/briefs/) 保留供改造参考。请按 [实拍索引](SYSTEM-UI.md) 查看成品。
