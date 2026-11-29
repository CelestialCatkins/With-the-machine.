# 随机器 · 专业版

> 你的决定与操作，本身就是随机数的一部分。

一款离线运行的手机竖屏随机工具。它和常见「点一下就出数」的随机器不同：**结果必须由你先做完一次参与才会产生**。选哪种参与方式是决定，按住多久、连点间隔、划线的坐标与速度、甩动的峰值是操作；这些被逐条吸收进 256 位熵池，再和系统熵一起生成种子。结果出来后，结果本身回灌进池子，参与计数归零——下一次得重新动手。

界面按《界面视觉规范·凝练版》执行：先令牌、后界面；一屏一个焦点；可读与可用压过审美。浅色、深色、三套强调色，都只改语义层。

---

## 目录

```
randomizer-pro-android/
├─ README.md                 本文件
├─ .gitignore
├─ web/                     界面源码（单一真源，也是 Android 的 assets）
│  ├─ index.html             语义骨架 + 内嵌 SVG 图标库
│  ├─ css/tokens.css         基因卡、primitive → semantic → component 三层令牌
│  ├─ css/app.css            组件与全状态
│  └─ js/
│     ├─ prng.js             SHA-256、sfc32、拒绝采样、分布、格式化
│     ├─ entropy.js          参与式熵引擎（核心）
│     ├─ store.js            本机持久化、模板、预设、设置
│     ├─ stats.js            直方图、χ² 检验、指标
│     ├─ ui.js               浮层、按钮 6 态、三态、就近错误、反馈
│     ├─ views.js            配方集、四种参与区、四个页面、工具浮层
│     └─ app.js              唯一出结果入口、复现、主题、路由、启动
├─ android/                 安卓工程外壳（不打包 APK，交付源码）
│  ├─ settings.gradle / build.gradle / gradle-wrapper.properties
│  └─ app/
│     ├─ build.gradle        assets.srcDirs 直接指向 ../../web
│     ├─ proguard-rules.pro
│     └─ src/main/
│        ├─ AndroidManifest.xml
│        ├─ java/com/yuanbao/randomizer/MainActivity.java
│        └─ res/             主题、颜色、自适应图标、备份排除规则
└─ docs/
   ├─ 规范符合性自查.md      P0 14 项逐条证据
   └─ 算法与公平性.md        参与式熵与可复现边界
```

`web/` 只有一份，不往 `assets/` 里复制副本：`app/build.gradle` 用 `assets.srcDirs = ['../../web']` 把前端目录直接挂成 WebView 资源，改完前端立刻生效。

---

## 跑起来

### 只看界面

直接双击 `web/index.html`。全部脚本是普通 `script` 顺序加载，没有模块、没有构建、没有 CDN，`file://` 下也能用。想更贴近真机就起个静态服务：

```bash
cd randomizer-pro-android
python3 -m http.server 8765
# 打开 http://127.0.0.1:8765/web/index.html
```

浏览器里请把开发者工具切成手机竖屏（建议 390 × 844）。

### 安卓工程

用 Android Studio 打开 `android/` 目录，Sync 之后 Run 即可。

| 项 | 值 |
|---|---|
| JDK | 17 |
| Gradle Wrapper | 8.9 |
| Android Gradle Plugin | 8.7.3 |
| compileSdk / targetSdk | 35 |
| minSdk | 26 |
| 依赖 | `androidx.webkit:webkit:1.12.1` + `androidx.core:core:1.15.0` |

原生层只做承载，不画控件：`WebViewAssetLoader` 把 `web/` 映射成 `https://appassets.androidplatform.net/assets/`，请求在本地被 `shouldInterceptRequest` 应答，**manifest 里刻意没有 INTERNET 权限**。用虚拟 https 源而不是 `file://`，是为了让 `localStorage`、`navigator.clipboard`、`crypto.getRandomValues` 都处在正常的安全上下文里。

外壳还补了三件 WebView 默认做不好的事：`window.prompt` 的真实输入框（不然「新建清单 / 改名」是死控件）、导出到系统下载目录、系统栏图标跟随浅深主题切换。返回键按「关浮层 → 回生成页 → 退出」三层退，不一步丢掉上下文。锁竖屏。

### Android 15+ 边到边

`targetSdk 35` 会被强制启用 edge-to-edge，内容默认画到状态栏与导航栏后面；不处理 insets，sticky 的顶部栏和底部导航就会被盖住。这里按 Google 的长期方案主动适配，**没有**用 `windowOptOutEdgeToEdgeEnforcement`（那是过渡标志，对 targetSdk 35+ 的新应用早已不可用）：

1. `WindowCompat.setDecorFitsSystemWindows(window, false)` 在所有版本上一致启用边到边，系统栏设为透明，浅深主题只切换图标明暗；
2. `ViewCompat.setOnApplyWindowInsetsListener` 每次分发实时取 `systemBars() | displayCutout()` 与 `ime()`，**不缓存、不硬编码栏高**，把 px 除以 density 换算成 CSS px 后注入 `--safe-top/right/bottom/left` 与 `--ime-bottom`；
3. Web 层消费：`app-shell` 让左右、`topbar` 让顶部、`tabbar` / `sheet` / `toast` 让底部；键盘弹起时 `data-ime-open="true"` 隐藏底部导航并给滚动区让位，输入框能滚进可视区；
4. `onPageFinished` 与 `onResume` 都调 `requestApplyInsets()` 重新分发，避免首次注入落在空白页上。

`--safe-*` 默认 `0px`，所以纯浏览器预览、`file://` 和截图里的布局不受影响。细节见 `docs/规范符合性自查.md`。

---

## 有什么

- **生成**：范围 / 步进 / 小数位 / 批量 / 排除值 / 允许重复；均匀、正态、指数、伯努利、按权重五种分布；全部带就近错误说明。
- **决策**：是或否，可调「是」的倾向，可选第三个出口「再想想」，写下的纠结会存档，事后能补一笔「后来我选了」。
- **清单**：自定义项目、权重、启用停用、排序、批量粘贴；抽几项 / 分成几组 / 打乱顺序；不放回与重置这一轮；六个模板、导入导出、多张清单。
- **更多工具**：骰子、硬币、转盘、口令、颜色、日期、时刻、号码组合、字符串、标识符、百分比，共 11 种，全部走同一个参与式引擎，可存成预设。
- **我的**：累计 / 近 7 天 / 参与熵估计、结果分布直方图、10,000 次 χ² 均匀性检验、审计记录搜索、逐位复现、JSON 与 CSV 导出、导入。
- **设置**：浅色 / 深色 / 跟随系统，墨青 / 赭石 / 松绿三套强调色，参与次数门槛、默认参与方式、减少动效、提示音、触感、千分位。

四种参与方式：蓄力（按住圆环，松手时长入池）、节奏（连点三下，间隔入池）、划一道（坐标与速度入池）、甩一下（拖动峰值，或设备运动峰值入池）。

---

## 界面预览

[浅色 · 生成](docs/preview/预览_浅色_生成.png) · [浅色 · 清单](docs/preview/预览_浅色_清单.png) · [深色 · 我的](docs/preview/预览_深色_我的.png) · [边到边安全区](docs/preview/预览_边到边_安全区.png)

四张都是 390 × 844 竖屏实拍。深色那张已经跑过 12 次生成，指标、直方图与审计列表都是真实数据，不是占位符；最后一张模拟注入了 24px 状态栏 + 16px 手势条 insets，用来看顶部栏与底部导航是否真的让开了系统栏。

## 验证

在 Chromium 390 × 844 下走完一整条路径：参与 → 出数 → 范围倒置报错 → 决策 → 抽清单 → 点遮罩关浮层 → 号码组合 → 深色切换 → 逐位复现。结果无控制台报错，无横向溢出（scrollWidth 390 = innerWidth 390），单页字号 12 / 14 / 16 / 32 四档，复现一致。逐条证据见 `docs/规范符合性自查.md`。

## 外观与数据

七类值全在 `css/tokens.css`：颜色、字号、间距、圆角、阴影、动效、层级。页面与组件不写散落色值和魔法数；暗色只覆盖语义层。正文 16px、输入框 16px、触控 44×44、相邻间隔 8、焦点环 2px + 2px offset，单页四档字号（12 / 14 / 16 / 32）。

数据只在本机：记录、清单、预设、设置都在 `localStorage`，原生侧 `allowBackup="false"` 且排除云备份与设备迁移。没有账号、没有网络请求、没有第三方前端库。清除数据前会复述对象并要你确认已备份。

---

## 需要说清的边界

- 界面按规范的**移动 Web** 列取 44×44 px 触控下限；原生层没有自绘可点控件，所以不存在 44 与 48dp 混用。
- 「参与熵 · 估计 bit」是参与程度的提示，不是密码学熵的证明。这个工具不用于生成加密密钥。
- 可复现 ≠ 可预测：复现要用到记录里的完整种子，而种子在下一次参与后就会改变。导出的 JSON 若勾选了审计记录就带着种子与参数，别当普通日志公开分享。
- LCP / INP / CLS 未在真机测量；静态条件是零网络请求、零图片、骨架与真实内容同形防漂移，全部资源 gzip 合计 54.2 KiB（其中 JS 39.1 KiB）。
- 交付物是源码，不含 APK / AAB。

逐条证据见 `docs/规范符合性自查.md`，算法细节见 `docs/算法与公平性.md`。
