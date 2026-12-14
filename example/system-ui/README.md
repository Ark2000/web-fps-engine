# 雾线以北 · Northbound

仅用 `web-fps-engine/ui` 的独立消费者。出发前选好测点顺序，每一程的分钟数由上一站决定。六十分钟内测完三处就能赶上早班渡船。航行中可暂停、写入记录，刷新后从标题页接着走。

**运行**　在 WFE 仓库根目录先运行 `npm ci` 和 `npm run build`，再执行

```sh
npx tsc -p example/system-ui/tsconfig.json
node example/system-ui/build.mjs
```

双击生成的 `example/system-ui/Northbound.html` 即可离线运行。鼠标或触摸选择，Tab 或方向键移动焦点，Enter 确定，Esc 暂停或返回，T 切换晨雾和海图。偏好设置可调整文字比例、对比度与动态效果。手动记录使用本地存储，浏览器禁止写入时仍可在当前会话读取。

**接入**　查看 [main.ts](main.ts)。宿主给 `CanvasSurface` 传入一张画布，把标准指针、键盘、滚轮和手柄输入转交给它。每帧在 `surface.begin()` 和 `surface.end()` 之间调用 `ui.draw(screen, seconds)`。页面只返回 `UIScreen` 数据，布局、光标、控件与热区由 `SystemUI` 处理。切页先执行 `surface.cancel()` 与 `ui.reset()`。游戏通过 `UIAction` 更新自己的路线、存档和偏好。[art.ts](art.ts) 只生成背景插图和航迹图，可替换成自己的图片。

**包外验证**　在 WFE 根目录运行 `npm pack`，把生成的 tgz 和本目录的四个源文件复制到一个空目录。使用支持 ES 模块的 Node.js 22.12 以上环境。

```sh
npm init -y
npm pkg set type=module
npm install ./web-fps-engine-0.3.0.tgz
npm install -D typescript esbuild
npx tsc -p tsconfig.json
npx tsc -p tsconfig.json --module NodeNext --moduleResolution NodeNext
node build.mjs
```

按实际包名替换 tgz 文件名。示例无需初始化 3D 场景。若只使用 UI，可在单独的空目录为两次 `npm install` 都追加 `--omit=peer`，省去对等依赖。编译脚本同时检查输出依赖图，并随 HTML 内嵌许可。

**接收输入**　`ui.draw` 用当前页面的 `back` 配置 Esc 和手柄 B。暂停页复用「继续航行」条目，绘制后将 `surface.backId` 指向它，切页时清空该覆盖值。任务列表的耗时放在 `hint` 中，地图标记与列表项使用不同 ID，触发同一次选站。
