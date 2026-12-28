# GuideCam · 取景攻略

[在线使用](https://actrox.github.io/GuideCam/) · [下载 Android APK](https://github.com/actrox/GuideCam/releases/latest) · [设计与开发说明](./GuideCam-设计文档.md)

## 0.2.0 更新

手动对齐后可开启平移跟踪试用。固定参考帧只保留在内存中，适合小幅平移。画面缺乏纹理、旋转或偏移过大时请重新对齐。二维码跟踪增加了角度平滑，丢失目标会暂停叠加并阻止误拍，重新对准后恢复。

[下载 GuideCam-0.2.0.apk](https://github.com/actrox/GuideCam/releases/download/v0.2.0/GuideCam-0.2.0.apk) · [历史版本](https://github.com/actrox/GuideCam/releases)

本次 APK 使用上一版的原生容器、当前网页构建产物和原发布证书。安装前可在 Release 核对 SHA-256。仓库不包含签名材料。自行构建时可用环境变量 `TOK_SIGNING_PROPERTIES` 指向源码目录之外的签名配置，密钥库路径相对于配置文件。



> 打开相机就是攻略。
>
> 导入一个 `.guide` 包，走到现场，扫二维码或手动对齐参照图；作者留下的箭头、文字、笔迹和照片贴纸就会直接叠在相机取景画面上。拍一张“合影”，走人。

![GuideCam 攻略库](shots/feature-library.png)

**没有后端、没有账号、没有 AI 运行时、没有遥测。**  
GuideCam 是一个纯静态 PWA：相机、定位、二维码解码、2D 叠加、合影合成、攻略编辑和 `.guide` 导入导出全部在设备本地完成。Android APK 用 Capacitor 包装同一份页面，并补充原生保存/分享能力。

> 这是 **2D 相机叠加**，不是 AR：不做真实空间锁定、遮挡、6DoF 或自动特征匹配。摄影师/作者与游客的坐标都保存在各自锚点的平面局部坐标中；人移动后画面会漂移，需要重新对齐。

## 界面预览

下面截图来自自动化截图脚本（`npm run screenshots`）中的演示数据，只用于展示界面。

| 相机与对齐 | 合影预览 |
| --- | --- |
| ![相机叠加](shots/feature-camera.png) | ![合影预览](shots/feature-capture.png) |

| 手动对齐参照图 | 移动端取景 |
| --- | --- |
| ![手动对齐](shots/feature-align.png) | ![移动端](shots/feature-camera-mobile.png) |

| 攻略库 | 2D 编辑器 |
| --- | --- |
| ![攻略库](shots/feature-library.png) | ![2D 编辑器](shots/feature-editor.png) |

| 攻略点与锚点 | 空状态 |
| --- | --- |
| ![攻略点](shots/feature-detail.png) | ![空状态](shots/feature-library-empty.png) |

## 功能

### 看攻略（游客）

- 导入 `.guide`（ZIP），完整校验、哈希/签名检查后加入本地攻略库
- 攻略库：封面、标题、作者、攻略点数、媒体大小、更新时间、签名状态
- 相机第一界面：全屏取景，顶部显示攻略名和当前攻略点
- GPS：只做“附近”发现，Haversine 距离 + 精度提示；明确不做精确对齐
- 二维码对齐：纯前端 jsQR 解码，150ms 节流；严格核对攻略/锚点；可选连续跟踪
- 参照图手动对齐：单指拖动、双指缩放/旋转，或使用旋转/缩放/复位按钮和透明度滑块
- 2D 叠加：笔迹、箭头、文字、照片贴纸（透明 PNG/WebP）
- 未对齐时不显示攻略内容，避免误导；对齐后可隐藏叠加、随时重新对齐
- 拍照：当前相机帧 + 叠加层合成为 JPEG；不包含顶部/底部 UI
- 合影预览：重拍、保存图片、系统分享、存入“我的照片”（IndexedDB）
- 眼睛图标可暂时隐藏叠加；屏幕尺寸变化会提示重新对齐
- 离线：首次加载后由 Service Worker 提供 app shell 缓存；攻略/媒体本来就在 IndexedDB

### 做攻略（作者）

- 新建攻略：标题、描述、作者、许可；自动生成封面
- 攻略点：名称、说明、可选 GPS（读取当前位置/附近半径）
- 锚点：
  - 参照图：从相册选择或拍照，压缩并去除 EXIF/GPS，最长边 2048
  - 二维码：生成 `guide:<guideId>:anchor:<anchorId>` 的 PNG，可在攻略点列表中保存/导出打印
- 2D 编辑器：
  - 笔迹、箭头、文字（换行、颜色、字号、半透明底）
  - 照片贴纸（缩放、旋转、透明度、层级）
  - 画布选择、拖动对象、属性滑杆、删除、撤销/重做
  - 所有坐标归一化到参照图平面，不存屏幕像素
- 编辑攻略/攻略点/锚点；删除时清理不再被引用的媒体
- 导出 `.guide`：重新生成文件哈希、移除旧签名、带隐私提示
- 分享：Web Share / 系统分享；APK 中写入缓存后显式分享
- 接收方导入后可离线查看；无需账号

### 包格式与安全

`.guide` 是 ZIP：

```text
my-trip.guide
  manifest.json
  scene.json
  anchors/
    anchors.json
    qr/<anchorId>.png       # 可选：可打印二维码
  media/
    <reference / sticker>   # 参照图、照片贴纸
  map/                      # 预留；MVP 未实现静态示意图
  preview.jpg               # 封面（可选；缺省用第一张参照图）
```

导入时执行：

1. 包体 ≤ 100MB、文件数 ≤ 400、单图 ≤ 20MB
2. 路径必须是相对路径；拒绝 `..`、绝对路径、反斜杠、驱动器号、控制字符
3. 仅允许 `.json` / `.jpg` / `.jpeg` / `.png` / `.webp`；拒绝 SVG / HTML / JS / 可执行文件
4. `manifest` / `anchors` / `scene` 使用 Zod 校验；未知 `kind` 的注释只跳过并给出提示
5. 图片检查文件头（JPEG/PNG/WebP magic），浏览器中再解码一次并检查尺寸上限
6. 交叉引用检查：`guideId`、POI/锚点/注释、媒体路径、二维码 payload
7. 若 `manifest.files` 存在，逐文件校验 SHA-256
8. 可选签名：`ECDSA-P256-SHA256`，用 manifest 中的 SPKI 公钥验证；结果为“有效/无效/未签名”
9. 写入 IndexedDB 时使用事务；同一 id 默认拒绝，用户在界面确认后才覆盖

签名只证明“持有对应私钥”，不代表可信作者，也不代表内容安全；GuideCam 没有 PKI。导出时由于内容可能被修改，会移除旧签名并重新计算哈希。

### 2D 定位模型

- 每个锚点有局部平面坐标系：参照图左上角为原点，`u` 向右、`v` 向下，取值归一化到 `[0,1]`
- 相似变换：`{ cx, cy, scale, rotation }`
  - `cx/cy` 是参照图中心在取景画面中的归一化位置
  - `scale` 表示“参照图每像素占画面宽度的比例”
  - `rotation` 为顺时针角度
- 叠加与成片共用同一套 `drawAnnotations` 与 cover 裁剪映射，避免“预览准、成片偏”
- 相机尺寸变化会把变换按新的画面重新映射；UI 会提示建议重新对齐
- 二维码锚点的参照平面就是二维码方形本身；二维码的物理尺寸/透视畸变会影响精度

> **锚点语义说明**：设计文档里一个 POI 可以有多个锚点，注释按 `anchorId` 保存。本实现严格按锚点保存和渲染内容——参照图锚点上的内容不会自动出现在二维码锚点上，反之亦然。作者可以为两个锚点分别布置内容；游客在“攻略点”面板中直接选择要对齐的锚点。这样不引入设计文档之外的关系数据。

### 可选签名验证

`manifest.signature.algorithm` 支持 `ECDSA-P256-SHA256`。被签名消息是去掉 `signature` 后 manifest 核心字段的规范 JSON（字段顺序固定，`files` 按路径排序）。本项目实现验证和篡改检测，不提供签名生成 UI（设计文档将其列为可选/M1）。`files` 的 SHA-256 校验始终生效。

### 未包含 / 明确边界

- 不做 3D/AR、Unity、ARKit/ARCore、SLAM、6DoF、空间遮挡
- 不做自动特征匹配/视觉定位/VPS
- 不做四点透视/单应矩阵；只做相似变换
- 不做离线地图瓦片；`map/` 目录可保留，但 MVP 不读取静态示意图
- 不做自动抠图；支持作者直接导入透明 PNG/WebP
- 不做 AI 生成、云端同步、公开攻略平台、账号、审核、评论、遥测
- 不提供 UI 签名、手动模糊/马赛克笔刷
- 编辑器用属性滑杆调整字号/贴纸尺寸与旋转，未绘制画布上的拖拽手柄（功能等价；双指画布缩放也未做）
- 编辑器内没有单独的“相机预览”标签；保存后可直接回相机界面用真实取景验证
- 封面由创建攻略时自动生成，未提供手动选择封面；`preview.jpg` 可随包导入
- 不承诺“走动时内容锁在原地”；文案和 UI 都明确是 2D 叠加
- iOS Safari 未在本次环境中做真机测试；APK 已构建但未在具体机型上做人工验收
- 相机需要安全上下文（HTTPS / localhost）；PWA 与 APK 都遵循该限制

## 技术栈

| 层 | 选型 |
| --- | --- |
| 框架 | Vite 8 + React 19 + TypeScript |
| PWA | 自写最小 Service Worker（`scripts/build-sw.mjs` 生成预缓存清单）+ manifest |
| 相机 | `navigator.mediaDevices.getUserMedia` + `<video>` + Canvas 2D |
| 二维码 | `jsqr` 解码、`qrcode` 生成；纯本地 |
| 存储 | IndexedDB（Dexie）+ localStorage |
| ZIP | JSZip |
| 校验 | Zod |
| 图片 | Canvas 重编码、压缩、尺寸计算 |
| 测试 | Vitest + Playwright（Firefox，软件渲染 + fake camera） |
| Android | Capacitor 9 + Filesystem / Share 插件 |
| 部署 | 任意静态 HTTPS 站点；`dist/` 可放子路径 |

依赖清单见 [`package.json`](package.json)。

## 本地运行

需要 Node.js 24+。

```bash
npm install
npm run dev          # http://127.0.0.1:5175
```

相机在 `localhost` / HTTPS 下可用。生产构建与预览：

```bash
npm run build        # tsc -b + vite build + 生成 dist/sw.js
npm run preview      # http://127.0.0.1:4175
```

首次打开先进入攻略库。空状态可以：

- **导入 .guide**：选择文件或拖入窗口
- **新建攻略**：创建后添加攻略点、参照图和 2D 内容
- **试试示例攻略**：本地生成两层示例（老城区/河畔），不需要网络或二进制素材

## 测试

```bash
npm run typecheck
npm test             # Vitest：31 个单元测试
npm run test:e2e     # Playwright：7 个端到端测试
```

单元测试覆盖：

- `.guide` ZIP 导入/导出、路径穿越、白名单、缺失媒体、哈希、未知注释、签名与篡改
- IndexedDB 存储事务/覆盖确认/媒体清理
- 2D 相似变换映射、旋转、缩放与往返
- Haversine 距离、附近排序
- QR payload 生成/解析/跨攻略拒绝

端到端测试覆盖（Firefox + fake camera）：

- 空状态、示例攻略、无外部请求
- 打开相机、手动对齐、二维码对齐（用测试流注入真实 QR）、合影下载
- 导入/编辑/导出/覆盖再导入；保存可打印二维码 PNG
- 新建攻略 → 加 POI → 上传参照图 → 画笔迹/文字 → 保存 → 导出
- Service Worker 缓存后断网刷新、离线编辑

> 测试使用 Firefox 的软件渲染和 fake camera，因为当前容器里的 headless Chromium GPU 进程不可用；真实手机浏览器兼容性需要另做真机测试。

## 截图

```bash
npm run build
npm run screenshots
```

`screenshots` 脚本会启动临时静态服务器，用 Firefox 加载构建产物；它从本地示例攻略里取出参照图作为“相机画面”，以展示对齐/叠加/合影效果。截图为演示数据，不代表真实拍摄结果。

## Android APK

已提供签名 release 包：[GuideCam-0.2.0.apk](https://github.com/actrox/GuideCam/releases/download/v0.2.0/GuideCam-0.2.0.apk)。

```bash
npm run android:sync       # build + cap sync
npm run android:assets     # 生成启动图标/启动图（需要 Android 工程和字体）
npm run android:apk        # 签名 release APK
```

工程要素：

- `android/app/src/main/AndroidManifest.xml` 声明 `CAMERA`、精确/粗略位置权限（WebView 的 `getUserMedia` 与地理定位）
- Capacitor 的 `BridgeWebChromeClient` 负责相机/文件选择/定位的运行时权限；Android 9 及以下导出文件声明了 `WRITE_EXTERNAL_STORAGE`（`maxSdkVersion=28`）
- 原生下载：图片/`.guide` 写入 `Documents/GuideCam/`；分享通过系统文件分享面板
- 发布签名使用 `android/keystore.properties`（已加入 `.gitignore`；示例见 `android/keystore.properties.example`）
- Android 构建需要 `android/local.properties` 指向 Android SDK（`sdk.dir=/opt/android-sdk`），以及已安装的 Gradle / build-tools

APK 内的 WebView 仍遵循浏览器的安全上下文；Capacitor 的 `androidScheme: "https"` 使相机 API 可用。

## 目录结构

```text
src/
  App.tsx                     # 库 / 相机 / 详情 / 编辑器 状态切换
  main.tsx
  components/
    GuideLibrary.tsx          # 攻略库、导入、新建、导出/分享/删除
    CameraView.tsx            # 相机、GPS、对齐、二维码扫描、合影
    PoisSheet.tsx             # 攻略点/锚点选择
    GuideDetail.tsx           # 攻略信息、POI、锚点、GPS、导出
    GuideEditor.tsx           # 2D 画布编辑器
    CapturePreview.tsx        # 合影预览/保存/分享
    PhotosSheet.tsx           # 我的照片
    SettingsSheet.tsx         # 设置、存储、清除数据
    Shared UI（Sheet / Toast / Confirm / Icon）
  lib/
    guide/
      types.ts                # .guide 数据结构
      schema.ts               # Zod + 交叉引用校验
      package.ts              # ZIP 导入/导出、哈希、签名验证
      storage.ts              # Dexie 表与事务
    overlay.ts                # 相似变换、画布绘制、参考图
    qr.ts                     # 二维码生成/解码/匹配
    capture.ts                # 视频帧 + 叠加合成
    camera.ts                 # getUserMedia 与错误分类
    geo.ts                    # Haversine / 附近
    image.ts                  # 压缩、封面、示例画面
    demo.ts                   # 示例攻略生成
    deviceFiles.ts            # Web 下载 / Capacitor 原生保存与分享
    settings.ts               # localStorage 设置/上次攻略
    useGuideMedia.ts          # 媒体 Blob → object URL / Image
scripts/
  build-sw.mjs                # 预缓存 Service Worker
  build-icons.mjs             # PWA 图标
  build-android-assets.mjs    # Android 图标/启动图
  build-android.mjs           # release APK
  screenshots.mjs             # README 截图
tests/
  unit/                       # Vitest
  e2e/                        # Playwright
```

## PWA 与离线

- `dist/sw.js` 由构建后脚本生成，按构建内容哈希版本化，预缓存 app shell
- 导航请求优先网络，失败时回退 `index.html`；静态资源 cache-first
- 只缓存同源静态资源；不缓存用户数据到服务器
- 用户数据（攻略、媒体、照片）在 IndexedDB；设置/上次攻略在 localStorage
- 首次加载后可以离线打开、编辑、导出；不会发遥测或外部请求
- 浏览器 `navigator.storage.persist()` 可在设置里尝试请求；建议定期导出 `.guide` 备份

## 隐私

- 相机画面只在本机合成照片；不录像、不上传
- 位置仅在设备上用于附近提示，并可选写入攻略包
- 二维码只解析本地 payload，不打开 URL、不联网
- 导出前有隐私提示；不包含账号/密钥/遥测/其他攻略/设置
- 不自动上传、不自动同步；分享文件需要用户主动操作
- 作者/分享者对自己传播的内容负责

## 许可

MIT License。详见 [`LICENSE`](LICENSE)。

