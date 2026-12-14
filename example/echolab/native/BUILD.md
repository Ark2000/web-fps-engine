# 回声实验室 07 · Windows 版

## 开始游戏

将 EchoLab-Win64.zip 完整解压，运行 EchoLab 文件夹中的 EchoLab.exe。游戏无需安装 Node.js、浏览器或网络服务。启动器使用 Windows 自带的 .NET Framework 4.x，游戏目录随附 x64 Node.js 和原生模块。SDL2 创建桌面无边框全屏窗口，Dawn 将 WGSL 渲染管线提交至 Direct3D 12。游戏逻辑由随包 V8 执行，音频走 node-web-audio-api，Skia 生成界面与文字。F3 显示帧率和主画面尺寸，F11 切换全屏。

## 从源码构建

使用 Windows x64、Node.js 26.13.0、npm 和系统 .NET Framework 4.x 的 csc.exe。保持 template 与 native 两个文件夹同级。首次安装会下载 npm 依赖与 SDL2、Dawn 对应版本的 Windows 预编译模块。在源码根目录的 PowerShell 中执行下列命令。

```powershell
npm.cmd ci --prefix template
npm.cmd ci --prefix native
Set-Location native
npm.cmd run build
npm.cmd test
node run.mjs --window --width 1440 --height 900
node portable.mjs ../build/windows
```

最后一步接收一个全新的输出目录，生成 EchoLab、EchoLab-Win64.zip 及 SHA-256 文件。C# 编译器和 zip 时间戳可使独立重打包的字节不同，运行时代码指纹由 benchmark.mjs 的 fingerprint() 计算。manifest.json 另行覆盖启动器、运行时、游戏代码、依赖和许可。ZIP 和构建页的 7z 归档来自同一份已核验文件夹。

## 光照与渲染

- template/src/room-light.js 提供实际门框两侧的平面和门洞范围。房间光线须穿过两侧的净开口，入射光受到相同可见性约束。此约束同时覆盖漫反射和镜面高光，并作用于反射视角。钢门跟随开度移动，旁边的观察窗仍允许透光。
- world.wgsl 与 lights.mjs 处理原生版光照、阴影和开口检查。固定灯具预先绘制静态深度，lightmap.mjs 把固定表面光照和各可切换灯的贡献分别保存在图集中。每帧计算视角相关的高光、活动门遮挡、反射和动态光源。renderer.mjs、packets.mjs 与 occlusion.mjs 复用静态批次并过滤不可见几何。游戏与全屏测试共享同一组模型、材质、光照、声音、输入逻辑和着色器。
- 主 HDR 颜色、深度和交换链使用窗口物理像素。自动画质的平面反射视图为宽高各 31.25%，1920×1080 时为 600×338，2560×1600 时为 800×500。高画质提高至各 50%。split.mjs 对辅助视图中的曲面按 5 毫米误差界限简化索引，把阴影按空间分组并合并相邻可见部分。主视图保留原始三角形。环境遮蔽和泛光使用独立中间纹理。主画面保持 100%，关闭动态分辨率、升频与插帧。
- 环境遮蔽固定为 10 个样本，避免负载变化造成明暗跳动。自动画质持续超出 9.15 毫秒帧预算且镜头仅小幅移动时，由 mirror.mjs 按上一帧的反射深度和本帧矩阵重投影一次。每次重投影后强制重画反射几何。快速运动、门扇移动、切灯与画面切换会使旧数据失效。主画面始终用当前帧几何和原生分辨率绘制，光照、阴影、曝光、泛光与操作仍然实时更新。高画质保留完整采样并逐帧重画反射几何。
- 测试中的 mirror 列按帧记录 0（物件检查）、1（完整反射）或 2（深度重投影）。mirrorBudget 标志表示当前允许使用深度重投影，是否执行取决于相机和灯光状态。verify.mjs 独立核对这些列及实际提交时间。
- post.wgsl、post.mjs 与 hud.mjs 将遮罩、转场和常动指示交给 GPU 合成。界面文字与控件有变化时才重画，上传变化区域。

## 本机回归

在 native 目录运行。窗口测试操作它自己创建的 SDL 窗口，并通过测试专用目录进行存档读写。

```powershell
node smoke.mjs ../qa/duty
node qa-reflections.mjs ../qa/reflections
node qa-controls.mjs ../qa/window --window
node qa-route.mjs ../qa/story
node qa-route.mjs ../qa/story --classic
```

smoke.mjs 在 1438×1104 的固定机位、固定曝光下比较开灯与关灯、湿地与干地，并断言墙外地面、室内桌面和门洞的像素差。两次 qa-route 使用共享的键盘通关脚本，按 60 Hz 推进模拟并稀疏绘制用于检查的画面，性能统计单独由全屏回放产生。网页版本在 template 目录执行 npm.cmd run check、npm.cmd run package 和 npm.cmd run validate-package。

## 原生全屏测试

在 1920×1080 桌面运行安装目录下的 Benchmark-1080p.cmd。测试使用独立的临时存档，按 Esc 可中止。希望指定输出路径时，在 EchoLab 目录中执行以下命令。

```powershell
.\bin\node.exe .\bin\measure.mjs --out ..\5700u --seconds 10 --extra
```

- 默认目标为 1920×1080、最低 100 FPS。另一档可运行 Benchmark-2560x1600.cmd，或在上面的命令中增加 `--rtx`，输出目录改用 `..\rtx`。此档要求使用 2560×1600 桌面与 NVIDIA 显卡，目标为 180 FPS。
- 每个主场景预热 2 秒并计时 10 秒。旋转、平移、角色、手电、提灯和打火机使用实际游戏逻辑和渲染器。夜视、连续切灯、配电箱和旋转物品各单测 4 秒，分别记录。场景起始图在计时前绘制到专用纹理，计时结束后回读并编码 PNG。
- 总帧率按六段主场景的总帧数除以总时间计算，包含输入、模拟、提交、交换链返回和末尾 GPU 队列排空。最低一秒取所有完整滑动一秒窗口内最少的交换链返回次数。1% Low 用最慢 1% 帧的平均耗时换算。单帧超过 10 毫秒或 5.56 毫秒的次数按档位分别统计。显示器刷新率单独记录。
- 程序检查硬件、窗口前台占比、客户区、渲染尺寸、实际图形帧、自动曝光与音频时钟。每一帧均读取 GPU 时间戳。隐藏窗口、静音与离屏运行仅供诊断。通过完整验收要求每个受测段的平均值、最慢连续一秒及最低一秒提交数全部达标。
- 在 native 目录运行 `node verify.mjs <发行目录>` 校验本项目 5700U 环境的原始数据。目录需包含 EchoLab 文件夹、EchoLab-Win64.zip、5700u-results.zip 及展开后的 5700u 文件夹。另一档使用 `--rtx` 与 rtx 目录。脚本复算帧时间并核实设备、清单与场景，输出 verified.json。
