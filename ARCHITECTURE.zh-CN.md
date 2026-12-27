# 逐浪 · TIDEBREAKER — 架构设计文档

> 文档版本：1.1（2026-12-27）  
> 对应代码：`index.html`、`styles.css`（构建产物，内嵌 5 个字体）、`game.js`（构建产物，由 `src/` 下 10 个脚本模块合并，约 6,289 行 / 272.5 KB）；开发源码位于 `src/`，构建脚本 `tools/build.mjs`，端到端测试 `tests/game.test.mjs`（13 组），浏览器驱动 `tests/cdp-harness.mjs`，截图脚本 `tools/screenshots.mjs`。  
> 线上地址：<https://boat.lucumt.info>（GitHub Pages，备用 <https://flyfox-game.github.io/boat/>）  
> 语言：简体中文 | [English](./ARCHITECTURE.md)

---

## 1. 概述

### 1.1 项目目标

用纯 HTML、CSS 与原生 JavaScript 实现一个可直接双击 `index.html` 离线运行的 **3D 摩托艇竞速游戏**，并满足以下体验目标：

- **十艇同线竞速**：玩家与 9 艘 AI 摩托艇在 6 条不同风格、**有左有右的非圆环赛道**上同线起跑；先冲过终点者获胜并立即结束比赛，限时内无人冲线则按进度排名。
- **有速度感的动态驾驶**：长按加速键越久速度越快，加减速均按当前速度动态计算，最高达到 200 km/h；松油滑行、制动、转向均随速度变化。**轻点一次左右方向键只转一小步（0.045 rad ≈ 2.6°）**，按住才缓慢持续回转。
- **清晰的碰撞惩罚、弹开与恢复**：撞边 / 撞障碍原地打圈等待 2 秒，撞艇双方原地打圈等待 4 秒；**碰撞瞬间沿赛道弹开 2 个车身（7.8 m）**，避免重新起步后再次撞上同一物体；等待期间位置冻结、旋转等待、输入无效，结束后艇首自动回正到赛道方向。其余 9 艘 AI 之间绝不互相撞艇打圈。
- **修长艇身与专属 logo**：所有摩托艇宽度缩短为一半（0.8 m 宽、约 4.0 m 长），十艘赛艇各有一枚独立矢量 logo 徽章，出现在 3D 标签、导航小地图与结算名次表中。
- **完整的白昼与黑夜世界**：天空、日月、星空、云、海水、岸线生态、道具灯光、界面配色与配乐情绪在约 1.1 秒内整体切换并记住偏好。
- **全程序化 3D、音频与海报**：不引入 3D 引擎、音频文件或图片素材；3D 画面由 Canvas 2D 软件渲染，配乐 / 环境声 / 引擎声 / 音效由 Web Audio 实时合成，战报与档案海报由 Canvas 2D 实时绘制。
- **可统计、可分享、可验证**：本地保存至多 60 条历史，提供 KPI、名次分布、近期战绩、记录表与 1080×1440 海报分享；`window.__TIDE__` 暴露全部关键状态与确定性模拟接口，13 组零依赖端到端测试通过 DevTools 协议驱动本机浏览器验收。

### 1.2 关键约束与设计取舍

| 约束 | 架构决策 |
| --- | --- |
| 双击 HTML 即可运行，不经过构建工具 | 运行产物为 `index.html` + `styles.css` + `game.js`；`game.js` 是经典脚本 + 单一 IIFE，不使用受 `file://` CORS 限制的 ES Module。`tools/build.mjs` 只在开发期合并 `src/` 并内嵌字体 |
| 零第三方依赖、离线可用 | 无 Three.js、无游戏引擎、无 CDN、无音频 / 图片文件；全部画面、模型、粒子、天空、配乐、音效与海报由原生 API 实时生成；唯一外部素材为两套 OFL 字体，构建时以 base64 写入 `styles.css` |
| 仿照同级 `shooting` 的工程组织 | 保持“`src/` 编号模块 + 经典脚本合并 + 零依赖 Node 测试驱动 + 中英文四份文档 + 截图资产”的组织方式；测试驱动代码抽取到 `tests/cdp-harness.mjs` 复用 |
| 3D 场景展示且不引入 3D 库 | 自研 Canvas 2D 软件 3D：真实相机基向量、透视投影、近平面裁剪、画家算法、双面光照、距离雾化、加色发光精灵、3D 标签与射线天空投影 |
| 最高速度 200 km/h 且按加速键越久越快 | 以 km/h 定义上限 `MAX_SPEED_KMH = 200`，换算 55.56 m/s；引入 `accelHold` 油门深度与随速度衰减的加速度公式；制动与滑行阻力同样依赖当前速度。为容纳 200 km/h，赛道半宽、AI 速度系数与视角 FOV / 镜头推拉一并重新标定 |
| 十艘赛艇起跑线相同 | 取消两列错位发车格，改为 `s = 0` 单排横向 10 个发车位；起跑位间距由赛道半宽推导（2.88–4.43 m），大于 1.2 m 的碰撞距离；倒计时镜头拉远到 25.5 m / 高 10.4 m 展示整排赛艇，鸣笛后平滑推近 |
| 撞后等待结束艇首自动回正 | 打圈结束时把 `yaw` 设为当前投影位置赛道切线方向 `atan2(tx, tz)`，清空转向与 `accelHold`；玩家镜头同步对齐，AI 重置横向车道与恢复计时 |
| 撞后离开撞击物 2 个车身 | 统一以 `BOAT_LENGTH = 3.9 m` 定义“车身长度”，`2 × BOAT_LENGTH = 7.8 m`：撞边钳制到距边缘 7.8 m 内侧；撞障碍调用 `knockBackFromObstacle` 沿赛道后退并把落点向中线偏移 `r + 2.3 m`，使艇体与障碍物净距 ≥ 7.8 m 且不落在障碍正后方的碰撞走廊；撞艇调用 `separateBoatsAlongTrack` 把两艇放到碰撞锚点前后各 `D/2`（`D = 3 × 艇长 + 0.6 = 12.3 m`，艇体净距约 8.4 m） |
| 其余 9 艘 AI 不能互相撞击 | 碰撞判定中 AI–AI 对不触发 `triggerSpin`，只在间距小于 `AI_SEPARATE_DIST = 1.55 m` 时做无惩罚柔性分离并累加 `aiPairContacts`；AI 控制器使用候选横向位置评分与迟滞平滑，主动保持横向余量；玩家–AI 对仍按规则先分开再双方打圈 4 秒 |
| 前行时画面持续抖动 | 根因是碰撞设置的 `camState.shake` 只在开局 / 结束时清零、从未逐帧衰减；修复为 `updateCamera` 每帧按 `dt × (2.8 + shake × 3.2)` 衰减，正常前行时震屏恒为 0 |
| 赛道不能是圆环、要有左右转弯、每次按键只转一小部分 | 六条赛道改为 4–5 瓣极坐标 `radial[]` 非圆造型（到形心半径起伏比 0.50–0.62），每条同时包含 > 360° 左弯与 > 80° 右弯、6–11 段左右交替弯道；玩家轻点一次方向键立即附加 `steerTap = 0.045 rad`，按住只叠加 `0.56 × calcTurnFactor(v, vMax)` rad/s 的较慢偏航角速度（`calcTurnFactor = 0.78 + 0.22·v/vMax`），松手后 `steer` 以 9/s 指数回零 |
| 所有摩托艇宽度缩短一半 | 新增 `BOAT_WIDTH_SCALE = 0.5`，在 `buildBoatMesh` 的 `add()` 入口把所有顶点横向坐标乘以 0.5（艇宽 1.6 → 0.8 m，网格半宽 0.40 m），`BOAT_ANCHORS` 灯光锚点、尾迹横向偏移与 `BOAT_RADIUS / BOAT_COLLIDE_DIST` 同步缩小（1.15 → 0.45 m、2.25 → 1.2 m） |
| 不同赛艇不同 logo | `LOGOS` 定义 10 套矢量图案与墨色，`LIVERIES` 绑定 `logo / ink / logoKey`；`logoSvgMarkup` 生成结算名次行使用的 SVG 徽章，`drawBoatLogo`（`Path2D` 缓存）用于 3D 标签与小地图，取代原来的彩色圆点 |
| 导航视图显示当前位置与到终点时间 | 每帧重绘 Canvas 小地图（赛道带、中心线、起终点、分段门、障碍、十艇位置与玩家朝向），并由 `getNavigationInfo()` 计算进度、剩余米数与随速度变化的 ETA |
| 可测试、可复现 | 所有状态与操作通过 `window.__TIDE__` 暴露；`debugSimulate` 用固定 1/60 步长推进批次；`teleportBoat`、`forceSpin`、`addTestRecord` 支撑碰撞、AI、结束条件、统计与分享测试；`debugFreeze` 仅用于截图冻结画面 |

### 1.3 需求追踪矩阵

| # | 需求 | 主要实现位置 | 自动化验证（`tests/game.test.mjs`） |
| --- | --- | --- | --- |
| 1 | 白天 / 黑夜模式 | `00-config.js`（`THEMES`、`BIOMES`）、`40-world.js`（`getEnv`、`drawSky`、`renderWorld`）、`60-game.js`（`setTheme`、`updateTheme`）、`70-ui.js`（`applyThemeOnly`）、`10-audio.js`（`setMood`） | 02：按钮 / `N` 切换、`themeMix`、`data-theme`、音乐情绪、渲染数据差异、持久化 |
| 2 | 无额外依赖、浏览器直接运行 | `index.html`、`tools/build.mjs`、`game.js` / `styles.css` | 01：本地脚本样式、无外部资源、字体可用、无 http(s) 请求 |
| 3 | 玩家 + 9 艇在时限内竞速，先到终点 | `60-game.js`（`createBoats`、`checkFinish`、`finishRace`、`computeStandings`） | 04（十艇同线）、08（玩家 / AI 冲线即结束、时间到） |
| 4 | 默认 5 分钟、可调时限 | `00-config.js`（`DEFAULT_DURATION = 300` 等）、`60-game.js`（`setDuration`、`adjustDuration`）、`70-ui.js`、`index.html` | 01（默认 300 / 05:00）、03（加减 / 预设 / 夹取 / 持久化） |
| 5 | 简单 / 中等 / 困难三档难度与赛道复杂度 | `00-config.js`（`DIFFICULTIES`、`TRACKS`）、`40-world.js`（`TrackGeometry` 几何与障碍布置） | 03：卡片 / 数字键、六条赛道长度 / 宽度 / 最小半径 / 急弯占比 / 障碍数对比、岸线不折叠、非圆环与左右弯道专项断言 |
| 6 | 撞边 / 障碍打圈 2 秒，撞艇打圈 4 秒 | `60-game.js`（`stepBoatPhysics` 边缘判定、`resolveCollisions`、`knockBackFromObstacle`、`separateBoatsAlongTrack`、`triggerSpin`） | 06：2.0 / 4.0 秒、原地冻结、旋转、防重复计数、**2 个车身弹开**、自动回正、保护期、UI / 音效 |
| 7 | 任意一方到达终点即结束 | `60-game.js`（`checkFinish`、`finishRace`） | 08：玩家冠军、AI 冠军（玩家第 2）、时限到按进度 |
| 9 | 全程背景音乐 | `10-audio.js`（`MUSIC_SCORES`、`_scheduler`、`_scheduleStep`、`_applyMusicGain`）、`60-game.js`（`_setState`、`pause`、`resume`） | 04（调度推进、电平等）、11（菜单 / 倒计时 / 比赛 / 暂停 / 结算持续调度、暂停压低、静音调度继续） |
| 10 | 页面上要有链接按钮（原 GitHub 按钮，现为「在线版」按钮） | `index.html`（`#githubLink`） | 01：按钮文字「在线版」、`href = https://boat.lucumt.info`、target / rel / aria-label / title / 可见性 |
| 追加 | 顶栏「在线版」按钮、分享文案与海报使用线上地址 | `00-config.js`（`SITE_URL`）、`index.html`（`#githubLink`、分享说明）、`65-share.js`（`buildShareText`、`drawPosterFooter`） | 01：按钮文字为「在线版」，`href` 与 `aria-label` / `title` 为 `boat.lucumt.info`；09 / 10：单场、档案分享文案均含 `https://boat.lucumt.info` 且不含 `github.com` |
| 11 | 历史记录统计与分享 | `60-game.js`（`loadRecords` / `saveRecords` / `finishRace`）、`65-share.js`（`computeHistoryStats`、`buildShareText`、`renderShareCard`）、`70-ui.js`（`openHistory`、`renderHistory`、`openShare`） | 09（6 条种子记录统计、面板、两步清空、脏数据、60 条上限）、10（海报、复制、PNG、系统分享） |
| 12 | 3D 场景展示 | `20-render.js`、`30-models.js`、`40-world.js`、`50-effects.js`、`60-game.js`（`render`、`submitBoat`） | 01 / 02（渲染面片数与画面变化）、截图资产、13（无异常） |
| 13 | 仿照 `shooting` 的中英文文档 | `README.md`、`README.en.md`、`ARCHITECTURE.zh-CN.md`、`ARCHITECTURE.md`、`docs/superpowers/` | 文档审阅与截图脚本 `tools/screenshots.mjs` |
| 14 | 不主动提交 / 推送 | 开发期间无任何 git 操作；仅在用户手工要求后提交并推送至 <https://github.com/flyfox-game/boat>（`main` 分支，线上版 <https://boat.lucumt.info>） | — |
| 15 | 多种赛道 + 导航视图（当前位置、到终点时间） | `00-config.js`（6 条 `TRACKS`）、`70-ui.js`（`drawMinimap`、`drawTrackBase`、`syncHUD`）、`60-game.js`（`getNavigationInfo`） | 03（6 条不同赛道）、04（导航绘制、进度 / 剩余 / ETA、随位置变化） |
| 16 | 方向键加速 / 减速 / 转向与灯光提示 | `70-ui.js`（`KEY_MAP`、`updateLights`、`.keylight` 指针事件、`syncHUD`）、`60-game.js`（`submitBoatEffects`、`boat.accelLit` 等） | 04：四方向键、`WASD`、灯光 `.is-on` / `aria-pressed`、3D `accelLit / brakeLit / turnLeftLit / turnRightLit`、HUD 提示、触控按钮（12） |
| 追加 | 十艇同一起跑线 | `60-game.js`（`createBoats` 单排横向槽位）、`updateCamera`（倒计时拉远镜头） | 04：`raceDist = 0`、`s = 0`、横向间距 > `BOAT_COLLIDE_DIST`（1.2 m）、对称排布、镜头距离 > 20 |
| 追加 | 等待结束方向自动回正 | `60-game.js`（`stepBoatPhysics` 打圈结束分支） | 06：撞边、撞障碍、撞艇后玩家与 AI 艇首对齐赛道切线，镜头同步 |
| 追加 | 其余 9 艘 AI 不能互相撞击 | `60-game.js`（`resolveCollisions` AI–AI 柔性分离、`computeAI` 候选车道评分） | 07：直接重叠无惩罚；撞障碍弹回后不反复撞击的回归用例；两条困难赛道整场 AI `boatHits = 0`、无 `boat` 事件、最小间距 ≥ 1.5 m、撞边 / 障碍合计 ≤ 8（实测 0） |
| 追加 | 按加速键越久越快、动态加减速、最高 200 km/h | `00-config.js`（`PLAYER_PHYS`、`calcAccel` 等）、`60-game.js`（`stepBoatPhysics`） | 05：公式性质、积分 0→200 用时、游戏内 200 上限、HUD 200、实测 2.1 秒破百 |
| 追加 | 消除前行时的持续抖动 | `60-game.js`（`updateCamera` 震屏衰减） | 06：震屏 6 秒内归零（实际约 0.3 秒），随后 30 帧镜头漂移 < 1e-6 |
| 追加 | 赛道非圆环、有左右转弯；每次按左右只转一小部分 | `00-config.js`（`TRACKS.radial`、`PLAYER_PHYS.steerTap / turnRate / turnFactor*`）、`60-game.js`（`stepBoatPhysics` 轻点转向）、`computeAI`（转向能力限速） | 03：每条赛道左 / 右弯角度、弯道段数、半径起伏比；04：轻点一步 ≈ 0.045 rad、按住只缓慢回转、连续 5 次轻点 ≈ 5 步 |
| 追加 | 艇宽减半；撞后离开 2 个车身 | `00-config.js`（`BOAT_WIDTH_SCALE`、`BOAT_LENGTH`、`BOAT_RADIUS`、`BOAT_COLLIDE_DIST`）、`30-models.js`（`add()` 横向 × 0.5）、`50-effects.js`（尾迹 ±0.24）、`60-game.js`（撞边钳制、`knockBackFromObstacle`、`separateBoatsAlongTrack`） | 06：网格半宽 0.40 m、艇长不变、锚点减半；撞边 / 撞障碍净距 ≥ 7.8 m、撞艇中心距 ≈ 12.3 m 且艇体净距 ≥ 7.8 m、`raceDist` 后退、回正后不立即重撞 |
| 追加 | 不同赛艇不同 logo | `00-config.js`（`LOGOS`、`logoSvgMarkup`）、`20-render.js`（`drawBoatLogo`、logo 标签）、`60-game.js`（`addLabel` + 最近 5 艘错行）、`70-ui.js`（小地图徽章、结算行 SVG） | 06：3D 标签 `logo` 索引；08：结算 10 行 SVG logo、10 套图案两两不同 |

### 1.4 需求演进记录

开发过程中用户追加了九项关键调整，均已落入最终实现与测试，而非补丁式叠加：

1. **打圈后艇首回正**：`stepBoatPhysics` 在 `spinTimer <= 0` 的分支中根据 `geo.sample(b.s)` 的切线设置 `yaw`；玩家同步 `camState.yaw` 与 `wrongWay` 状态，AI 重置 `ai.lane / laneGoal / chosenLat / recover`。
2. **其余 9 艇不能互相撞击**：初版中 AI–AI 相撞会与玩家一样触发 4 秒打圈；现改为柔性分离（艇宽减半后目标间距 `AI_SEPARATE_DIST = 1.55 m`），且不作为 `triggerSpin` 的输入。`resolveCollisions` 中玩家–AI 对仍保持先分开再双方 4 秒惩罚。测试既验证直接重叠，也验证整场困难赛道比赛。
3. **十艇同一**起跑线**：从 5 排 × 2 列的错位发车格改为 `s = 0` 单排 10 槽位；为容纳十艇并排，6 条赛道半宽分别调整为 22 / 21.5 / 18.5 / 18 / 15.5 / 15 m，起跑位由 `startHalf = hw − 2.05` 等距分布；AI 前 14 秒保持在各自发车线，使车队自然拉开后再并入偏好车道。
4. **200 km/h 动态加减速**：初版为“线性加速 3 秒到 112 km/h”；随后引入 200 km/h 上限、`accelHold` 油门斜坡、随速度衰减的加速度、随速度增强的制动力与二次水阻。
5. **消除持续抖动**：初版碰撞后 `camState.shake` 从未衰减，任何一次碰撞都会导致之后全程左右抖动；修复为在 `updateCamera` 开头逐帧衰减震屏，且暂停时不衰减。测试验证震屏归零与稳定镜头。
6. **轻点小幅转向与左右弯非圆环赛道**：转向从 `ω = steer × 1.32 × tf(v)` 改为“轻点一步 + 缓慢按住回转”：`steerTap = 0.045 rad`，`turnRate = 0.56`，`tf(v) = 0.78 + 0.22·v/vMax`（200 km/h 满舵半径由约 42 m 放宽到约 99 m）；AI 同步改为先求期望偏航角速度再按 `maxYawRate` 归一化 steer，并按转向能力增加弯道限速 `v_steer(k)`。六条赛道全部重画为 4–5 瓣、带明显右弯的非圆造型，并重新验证最小半径大于岸线外缘 `hw + 7.9 m`、AI 陪跑 0 撞艇。
7. **艇宽减半与撞后弹开 2 个车身**：`BOAT_WIDTH_SCALE = 0.5` 在建模入口统一缩放横向坐标，锚点 / 尾迹 / 碰撞半径同步减半；新增 `knockBackFromObstacle`、`separateBoatsAlongTrack` 并把撞边钳制改成距边缘 7.8 m。调试中发现并修复了两个由此暴露的 AI 问题：① 撞障碍弹回时若落在障碍正后方，会与邻近障碍的绕行区叠加形成“无路可走”的碰撞走廊，导致 AI 每 4.6 秒反复撞同一障碍——修复为落点向中线一侧横向错开 `r + 2.3 m`；② 障碍收油判定改用规划器最终走线 `bestLat`，避免 `chosenLat` 横穿障碍带时低速爬行失去转向能力。
8. **十套专属 logo**：新增 `LOGOS` 矢量图案与 `ink`，`logoSvgMarkup` / `drawBoatLogo` 分别服务 DOM 与 Canvas，替换 3D 标签、小地图与结算名次表中的圆点。
9. **3D 标签防遮挡**：十艇同线发车时标签会叠加；改为只给最近 5 艘 AI 显示标签并按横向顺序上下错开 23 px。

---

## 2. 总体架构

### 2.1 分层视图

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                                浏览器运行时（file://）                              │
│                                                                                   │
│  index.html（Canvas #scene / 顶栏 / 主菜单 / HUD / 倒计时 / 暂停 / 结算 / 档案 / 分享）│
│       │ DOM 事件（click / pointerdown / keydown / visibilitychange）               │
│       ▼                                                                           │
│  src/70-ui.js — UI 控制器                                                          │
│       │ 调用状态动作（startRace / setTheme / pause / …）    ▲ 回调（onEvent）        │
│       ▼                                                    │                       │
│  src/60-game.js — Game（状态机 / 动态物理 / 碰撞与回正 / 候选车道 AI / 赛事进程 /     │
│       │            记录持久化 / 镜头 / 渲染提交 / 音频引擎联动）                     │
│       │            │                │                │                            │
│       ▼            ▼                ▼                ▼                            │
│  40-world.js   50-effects.js    30-models.js     20-render.js                     │
│  TrackGeometry  Effects         Boat/Prop/Gate   Renderer3D + Camera3D            │
│  drawSky        particles        meshes          addPolyFlat / flush / capture    │
│  renderWorld    wakes            submitBoat      sprites / labels / speed lines   │
│       │            │                │                ▲                            │
│       └────────────┴────────────────┴────────────────┘                            │
│                        同一帧多边形 / 精灵 / 标签队列                              │
│                                                                                   │
│  src/10-audio.js — AudioEngine（独立于渲染：配乐调度 / 环境声 / 引擎 / 音效 / 分析器）  │
│  src/65-share.js — 历史统计、分享文案、1080×1440 战报与档案海报 Canvas 绘制            │
│  src/00-config.js — 常量、赛道、难度、动态物理纯函数、昼夜与生态色板、涂装              │
│  src/80-main.js — 启动、resize、自适应画质、rAF 主循环、window.__TIDE__               │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 每帧运行时序

```
requestAnimationFrame(now)
  │  dt = clamp((now - last) / 1000, 0, 0.12)；传给 game.frame 时再限制到 0.05
  ▼
Game.frame(dt)
  ├─ updateTheme(dt)               // themeMix 以 1 / 1.1 每秒趋近 themeTarget，并重建 env
  ├─ time += dt                    // 水面、天空、灯光闪烁、镜头晃动的时间基准
  ├─ debugFreeze ? 重建 env 后提前返回（仅截图冻结使用）
  ├─ state === 'menu'      → updateShowcase(dt) → effects.update → updateBoatVisualStates(showcase)
  ├─ state === 'countdown' → updateCountdown(dt)（3→2→1，归零调用 beginPlaying）→ effects.update → 视觉状态
  ├─ state === 'playing'   → simulate(dt)
  │      ├─ raceElapsed += dt
  │      ├─ updateBoats(dt)：玩家输入 / computeAI → stepBoatPhysics（动态加减速、轻点 + 按住转向、投影、边缘弹开）
  │      ├─ resolveCollisions()：障碍碰撞（弹开 2 车身 + 2s）→ 赛艇对（AI–AI 柔性分离 / 玩家–AI 弹开 2 车身 + 4s）
  │      ├─ effects.update(dt)
  │      ├─ updateBoatVisualStates(dt)
  │      ├─ updateRaceEvents()：名次与超车、分段门、最后冲刺、最后 30 秒
  │      └─ checkFinish()：任一赛艇 raceDist ≥ L 或 raceElapsed ≥ durationSec → finishRace
  ├─ state === 'paused'    → 不推进模拟、粒子、镜头（仅主题过渡与时间递增）
  ├─ state === 'finished'  → updateAfterFinish(dt)：所有艇减速滑行、特效继续、镜头轨道参数
  ├─ env = getEnv(trackDef, themeMix)
  ├─ updateCamera(dt)      // 震屏衰减 + 展示 / 倒计时拉远 / 追尾 / 结算环绕 镜头
  └─ _updateAudioEngine()  // 仅 playing 时驱动引擎声；其他状态静音引擎
  ▼
Game.render()
  ├─ renderer.beginFrame(time)（清空队列、重置变换与统计）
  ├─ drawSky(renderer, env, time)
  ├─ renderWorld(renderer, geo, env, time)        // 分块面片、水面、静态发光
  ├─ 菜单：submitBoat(showcase) + 发光 + effects.submit + flush + 速度线
  ├─ 比赛：submitBoat(全部可见艇) → effects.submit → 各艇灯光 / 推进光 / 3D 标签（90 m 内最近的 5 艘 AI，按横向顺序上下错行，带 logo 徽章）
  ├─ renderer.flush()                              // 多边形 → 精灵 → 标签
  ├─ drawSpeedLines(...)                           // 高速时屏幕边缘速度线
  └─ finished 且 finishTimer > 0.32 时捕获 960×600 JPEG 快照供海报使用
  ▼
UI.syncHUD()（主循环每帧调用）
  ├─ 名次 / 剩余时限 / 已用时 / 速度 / 极速 / 驾驶状态 / 速度晕影
  ├─ updateLights(mergedInput())
  ├─ 打圈提示面板（spinning 时更新标题、原因、剩余秒数、进度条）
  ├─ 导航文字（进度 / 距终点 / 预计到达）+ drawMinimap()
  ├─ 观察员提示（领跑 / 领奖台 / 紧咬前艇 / 打转恢复 / 逆行）
  └─ updatePauseButton()
```

### 2.3 模块职责与依赖

| 模块 | 主要导出 | 依赖 | 职责 |
| --- | --- | --- | --- |
| `src/00-config.js` | 常量、`DIFFICULTIES`、`TRACKS`、`BIOMES`、`THEMES`、`LIVERIES`、`LOGOS`、`logoSvgMarkup`、`PLAYER_PHYS`、`calcAccel / calcBrakeDecel / calcCoastDrag / calcTurnFactor`、颜色 / 格式化 / 随机工具 | 无 | 纯数据与纯函数；不含 DOM / Canvas / Audio 引用；`logoSvgMarkup` 仅返回字符串 |
| `src/10-audio.js` | `MUSIC_SCORES`、`AudioEngine`、`midiToFreq` | Web Audio API | 解锁、总线、配乐前瞻调度、环境声、引擎声、全部音效与 `sfxLog`、`debugInfo / getLevel` |
| `src/20-render.js` | 向量工具、`polyNormal`、`Camera3D`、`Renderer3D`、`getLogoPaths`、`drawBoatLogo` | 00 工具与 `LOGOS` | 相机基向量与投影、近平面裁剪、多边形排序绘制、发光贴图缓存、精灵 / 带 logo 的标签、速度线、`capture` |
| `src/30-models.js` | `createStaticSink`、`buildProp`、`buildEdgeMarker`、`buildObstacleModel`、`buildGate`、`buildBoatMesh`、`buildAllBoatMeshes`、`BOAT_ANCHORS`、`boatLocalToWorld`、`submitBoat` | 20 向量 / 工具 | 程序化模型；静态模型带昼夜双色，摩托艇网格为动态本地面片（横向 × `BOAT_WIDTH_SCALE`） |
| `src/40-world.js` | `buildCenterline`、`trackPointAtS`、`projectOnTrack`、`TrackGeometry`、`getEnv`、`drawSky`、`shadeStaticFace`、`renderWorld` | 00、30 | 赛道样条 / 投影、分块场景与障碍 / 门架 / 道具生成、昼夜环境混色、天空与远海、面片提交 |
| `src/50-effects.js` | `Effects` | 00、30（`boatLocalToWorld`） | 粒子池（水雾、水花、推进、彩带）、泡沫尾迹节点（半宽艇身 ±0.24 m）、投影提交 |
| `src/60-game.js` | `Game` | 00、20–50、10（依赖注入）、`computeHistoryStats`（运行时） | 状态机、物理与轻点转向、碰撞弹开 / 回正、AI、赛事进程、记录、镜头、渲染编排（含错行 logo 标签）、`getNavigationInfo`、`getState` |
| `src/65-share.js` | `computeHistoryStats`、`buildShareText`、`renderShareCard`、`createShareCanvas`、`loadShareImage`、`canvasToBlob`、`posterFileName`、`formatRaceTime` | 00 | 统计聚合、分享文案、1080×1440 战报 / 档案海报绘制、兜底场景 |
| `src/70-ui.js` | `UI` | 00、60、65、10（注入） | DOM 绑定、键盘与触控、灯光、菜单、HUD、小地图、暂停 / 结算 / 档案 / 分享弹层、通知 |
| `src/80-main.js` | `bootTidebreaker`、`window.__TIDE__` | 全部 | 实例化依赖、resize、自适应画质、rAF 循环、动画帧异常保护、调试接口 |

依赖方向单向：`80 → 70 → 60 → 40/30/20 → 00`，`10` 与 `65` 通过 `Game` / `UI` 调用；所有模块共享同一个 IIFE 作用域。

### 2.4 源码合并与交付产物

- `tools/build.mjs` 扫描 `src/` 中 `^\d+-.*\.js$` 并按字典序合并（`00 → 10 → 20 → 30 → 40 → 50 → 60 → 65 → 70 → 80`），包进 `(function () { 'use strict'; … })();` 写入 `game.js`（约 6,289 行 / 272.5 KB）。
- 读取 `src/styles.css`，将 5 个字体占位符替换为 `assets/fonts/*.woff2` 的 base64 数据，写入 `styles.css`（约 1.7 MB）。
- 运行期不需要 Node.js 或构建脚本；`index.html` 仅引用同目录 `styles.css` 与 `game.js`。

### 2.5 坐标、单位与时间

- 世界坐标：X 向右、Y 向上、Z 向前（右手系），水平面为 XZ；赛道前进偏航角 `yaw` 满足 `forward = (sin yaw, 0, cos yaw)`、右向量 `right = (cos yaw, 0, -sin yaw)`。局部坐标 +Z 为艇首、+X 为右舷。
- 赛道横向偏移 `lateral` 以中心线右法线为正：`x = cx + rx·lateral, z = cz + rz·lateral`，其中 `rx = tz, rz = −tx`。
- 内部速度单位为 m/s，显示为 `km/h = m/s × 3.6`；长度单位为米，时间单位为秒；`raceDist` 为从起点开始沿赛道累计的“展开弧长”（起跑为 0，冲线阈值等于赛道长度 `L`）。
- 物理更新步长：主循环 `dt = min(帧间隔, 0.05)`；`debugSimulate` 默认 1/60 秒并精确补偿尾步。

---

## 3. 配置与数值系统（`src/00-config.js`）

### 3.1 核心常量

| 名称 | 值 | 说明 |
| --- | --- | --- |
| `DEFAULT_DURATION` / `DURATION_MIN` / `DURATION_MAX` / `DURATION_STEP` | 300 / 60 / 900 / 60 秒 | 默认 5 分钟，可调 1–15 分钟，步进 1 分钟 |
| `DURATION_PRESETS` | [120, 180, 300, 480, 600] | 2′ / 3′ / 5′ / 8′ / 10′ 预设（界面展示前四个） |
| `BOAT_COUNT` | 10 | 玩家 + 9 AI |
| `MAX_RECORDS` | 60 | 历史记录上限 |
| `MAX_SPEED_KMH` | 200 | 最高速度（km/h） |
| `SPIN.EDGE` / `SPIN.OBSTACLE` / `SPIN.BOAT` / `SPIN.IMMUNITY` / `SPIN.RATE` | 2.0 / 2.0 / 4.0 / 1.2 / 10.5 | 打圈时长、玩家保护期、打圈角速度（rad/s） |
| `BOAT_RADIUS` / `BOAT_COLLIDE_DIST` | 0.45 / 1.2 m | 赛艇碰撞半径基准、玩家–AI 碰撞距离（艇宽减半后同步缩小） |
| `BOAT_LENGTH` / `BOAT_HALF_LENGTH` | 3.9 / 2.0 m | 车身长度基准；“2 个车身”弹开距离 = `2 × BOAT_LENGTH = 7.8 m` |
| `BOAT_WIDTH_SCALE` | 0.5 | 建模入口的横向缩放系数：所有摩托艇宽度缩短一半 |
| `AI_SEPARATE_DIST` | 1.55 m | AI–AI 柔性分离目标间距 |
| `LOGOS` | 10 套 `{ key, ink, paths[] }` | 每艘赛艇的专属矢量 logo 与墨色 |
| `GITHUB_URL` | `https://github.com/flyfox-game/boat` | 源码仓库地址：文档与调试接口中的仓库常量（页面按钮已改为指向 `SITE_URL`） |
| `SITE_URL` | `https://boat.lucumt.info` | 线上地址：顶栏「在线版」按钮（`#githubLink`）的 `href`、分享文案末行与战报 / 档案海报页脚（显示为 `SITE_URL.replace('https://', '')`） |

### 3.2 动态物理与纯函数

```js
calcAccel(v, vMax, accelHold) = 17.5 × (1 − 0.78 × clamp(v / vMax, 0, 1)^1.5) × (0.72 + 0.28 × clamp(accelHold / 2.6, 0, 1))
calcBrakeDecel(v, vMax)       = 12.5 + 21 × clamp(v / vMax, 0, 1)^0.85 + 2.6 × 0.55
calcCoastDrag(v, vMax)        = 2.6 + 9.5 × clamp(v / vMax, 0, 1)^1.6
calcTurnFactor(v, vMax)       = 0.78 + 0.22 × clamp(v / vMax, 0, 1)
```

- 每帧 `stepBoatPhysics` 中：加速时 `accelHold = min(6, accelHold + dt)`，否则 `accelHold = max(0, accelHold − 2.5·dt)`；打圈触发时 `accelHold = 0`。
- 上限处理：`maxSpeed = vMaxBase × speedFactor`（玩家 `speedFactor = 1`，AI 见 3.4）；若当前速度高于 `maxSpeed`（如 AI 被收紧追赶系数或玩家被测试置为超速），按 `calcBrakeDecel × 0.35` 平滑回落。
- 积分特性（dt = 1/60）：0→100 km/h 约 2.15 s；0→150 约 3.48 s；0→180 约 4.63 s；0→200 约 5.80 s（约 192 m）；200→0 km/h 制动约 2.33 s / 55 m；200→100 约 0.93 s。
- **转向模型（轻点 + 按住）**：`steerTarget = (right ? 1 : 0) − (left ? 1 : 0)`；当 `steerTarget ≠ 0` 且与上一帧 `prevSteer` 不同（即一次新的按下）时，立即给艇首附加 `tapSteer = steerTarget × steerTap = ±0.045 rad ≈ ±2.6°`；同时 `b.steer` 向 `steerTarget` 以 `clamp(dt × 9, 0, 1)` 指数逼近，松手后回零；每帧 `yaw += b.steer × turnRate × calcTurnFactor(v, vMaxBase) × dt`，其中 `turnRate = 0.56 rad/s`。因此 0 速时持续回转约 0.44 rad/s（25°/s），200 km/h 时约 0.56 rad/s（32°/s），满舵 200 km/h 转弯半径约 99 m。AI 不产生 `tapSteer`。
- **转向能力限速**：要让曲率 `k` 的弯道以速度 `v` 通过，需要 `k·v ≤ turnRate·(B + S·v/vMax)`，解得 `v_steer(k) = turnRate·B / (k − turnRate·S/vMax) = 0.4368 / (k − 0.002218)`；半径 112 / 91 / 68 / 53 / 44 / 50 m 对应约 53.0 / 43.6 / 32.8 / 25.6 / 21.3 / 24.2 m/s（191 / 157 / 118 / 92 / 77 / 87 km/h）。AI 用它和侧向加速度限速一起决定入弯速度。

### 3.3 三档难度与六条赛道

`DIFFICULTIES`：

| 难度 | AI 最高速度系数 `aiTop` | AI 过弯侧向加速度 `aiLatAccel` | AI 摆动 `aiWobble` | 说明 |
| --- | --- | --- | --- | --- |
| easy 简单 | 0.79 – 0.85 | 16.5 m/s² | 0.85 | 宽阔水道 · 左右缓弯 |
| medium 中等 | 0.87 – 0.93 | 21.5 m/s² | 0.5 | 左右连弯 · 浮标与礁石 |
| hard 困难 | 0.94 – 0.995 | 27 m/s² | 0.28 | 急弯回旋 · 九艇紧咬 |

`TRACKS`（极坐标配置：`baseRadius`、`radial[]`（20 个径向系数，4–5 个波瓣）、`scaleX`、`scaleZ`、`rotation`、`halfWidth`、`obstacleCount`、`biome`）：

| id | 名称 | 难度 | biome | 半宽 | 长度 | 最小半径 | 急弯占比 | 左弯 / 右弯角度 | 弯道段 | 障碍 | 半径起伏比 | 岸线内缘需求 `hw+7.9` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `sunrise-cove` | 晨湾环线 | easy | coral | 22.0 | 3,255 m | 112 m | 0% | 456.6° / 96.6° | 6 | 12 | 0.541 | 29.9 < 112 |
| `coral-lagoon` | 珊瑚潟湖 | easy | coral | 21.5 | 3,300 m | 91 m | 0% | 502.3° / 142.3° | 8 | 14 | 0.619 | 29.4 < 91 |
| `emerald-fjord` | 翡翠峡湾 | medium | fjord | 18.5 | 4,478 m | 68 m | 0.2% | 669.0° / 309.0° | 8 | 20 | 0.508 | 26.4 < 68 |
| `mangrove-maze` | 红树林迷宫 | medium | fjord | 18.0 | 4,082 m | 53 m | 1.9% | 685.3° / 325.3° | 11 | 22 | 0.603 | 25.9 < 53 |
| `volcano-gauntlet` | 熔岩回廊 | hard | volcano | 15.5 | 4,834 m | 44 m | 5.4% | 793.9° / 433.9° | 11 | 30 | 0.531 | 23.4 < 44 |
| `storm-strait` | 风暴海峡 | hard | storm | 15.0 | 4,817 m | 50 m | 2.1% | 760.0° / 400.0° | 10 | 32 | 0.496 | 22.9 < 50 |

> 「左弯 / 右弯角度」由有符号曲率累计：`left = Σ max(0, −κ)·ds`、`right = Σ max(0, κ)·ds`（测试中换算为角度）；「弯道段」按 `|κ| > 1/260` 且符号变化计数；「半径起伏比」为中心线上采样点到形心距离的最小 / 最大值之比（圆为 1，圆环或椭圆环接近 1，本表 0.50–0.62 说明全部是非圆的多瓣造型，且同时拥有长距离左弯与明显右弯）。最后列验证“急弯内侧岸线不会自身折叠”：岸线最外偏移 `hw + 7.9` 必须小于最小曲率半径。赛道长度只与 `baseRadius`、`radial` 有关，宽度独立配置。

### 3.4 生态色板与昼夜主题

- `BIOMES` 四个生态（`coral`、`fjord`、`volcano`、`storm`）各自提供白天 / 黑夜两套 20 个色键：`bankTop / bankSlope / bankLow / cliff / trunk / leaf1–3 / accent1–3 / waterDeep / waterMid / waterHi / foam / rock / rockDark / wood / misc`，以及道具列表 `props[]` 与地标类型 `landmark`。
- `THEMES.day / night` 提供天空、太阳 / 月亮方向与颜色、云、雾（`fogStart 50 / fogEnd 178` 白天，`44 / 164` 夜晚）、`ambient / diffuse`、光照方向、远海颜色、`starAlpha`、`glowAlpha`。
- `initEnvTables()` 首次调用时将十六进制颜色解析为 RGB 数组并归一化光照方向；`getEnv(trackDef, themeMix)` 对昼夜两套 env 逐字段线性插值，输出当前帧环境对象（水色 / 雾 / 光照 / 太阳方向等均已是数值）。
- `LIVERIES`：10 套涂装（主色 / 副色 / 强调色 / 骑行服 / 头盔 + 中文名、英文名、编号标签）。0 号为玩家「你 / YOU」，其余 1–9 号为蓝鲸、蛟龙、白鲨、海燕、虎鲸、飞鱼、疾风、赤焰、雷鸟。每套涂装经 `LIVERIES.forEach` 绑定 `logo = i`、`ink = LOGOS[i].ink`、`logoKey = LOGOS[i].key`。
- `LOGOS`：10 套 `{ key, ink, paths[] }`，每套 1–3 条 SVG 路径（24×24 视口内绘制，`logoSvgMarkup` 缩放到 `translate(3.2 3.2) scale(0.733)` 并填充 `ink`）：

| id | 赛艇 | key | 图案 | ink |
| --- | --- | --- | --- | --- |
| 0 | 你 YOU | `surge` | 向上箭头 + 波浪 | 白 |
| 1 | 蓝鲸 | `whale` | 鲸尾 + 喷泉水柱 | 白 |
| 2 | 蛟龙 | `dragon` | 盘曲龙形 | 深色 |
| 3 | 白鲨 | `shark` | 背鳍 + 浪线 | 白 |
| 4 | 海燕 | `petrel` | 展翅海鸟 | 白 |
| 5 | 虎鲸 | `orca` | 虎鲸侧影 + 尾鳍 | 深色 |
| 6 | 飞鱼 | `flyfish` | 飞鱼 + 尾鳍 + 胸鳍 | 深色 |
| 7 | 疾风 | `gale` | 三道风纹 | 深色 |
| 8 | 赤焰 | `flame` | 火焰 | 白 |
| 9 | 雷鸟 | `thunder` | 闪电 + 双翼 | 深色 |

  `logoSvgMarkup(id, extraClass)` 生成 `<svg class="team-logo …"><circle fill=主色/><g fill=ink>paths</g></svg>`；`drawBoatLogo(ctx, id, cx, cy, r, opts)` 在 Canvas 上画主色圆底 + 墨色 `Path2D` 路径（`getLogoPaths` 缓存），小地图与 3D 标签共用。

---

## 4. 赛道几何与场景构造（`src/40-world.js`）

### 4.1 中心线生成（`buildCenterline`）

1. 由 `radial[]`、`baseRadius`、`scaleX`、`scaleZ`、`rotation` 生成 `n` 个极坐标控制点。
2. 用闭合 Catmull-Rom 样条对每段做 `sub = 40` 次密集采样。
3. 计算累计弧长，等弧长重采样为 `N = round(total / 4)` 个采样点（间距 `ds = 4 m`）。
4. 计算中心差分切向量 `tx, tz` 与右法向量 `rx = tz, rz = −tx`；有符号曲率 `kappa[i] = wrapAngle(yaw[i+1] − yaw[i−1]) / (2·ds)`。
5. 以 ±6 采样窗口平滑 `|kappa|`，选择曲率最小处作为 `s = 0`（起终点）并旋转数组；这样发车直道最平缓、适合十艇同线列队。

### 4.2 投影与采样

- `trackPointAtS(cl, s, lateral)`：按 `f = mod(s, L) / ds` 在相邻采样点间线性插值中心与切线并归一化，返回中心、切向量、右法向与 `lateral` 偏移后的世界坐标。
- `projectOnTrack(cl, px, pz, hintIdx)`：将位置投影到最近线段，返回 `s, lateral, idx, t, qx, qz, tx, tz`；`hintIdx < 0` 时全量扫描（用于初始化 / 传送），否则只搜索 `hint ± 6` 段（24 m 范围），足以覆盖单帧 200 km/h（≤ 2.78 m）的运动；`_placeBoatAt` 等定点放置会传入目标采样点的 `sm.idx` 作为提示，因此长距离弹开后也能正确定位。
- `TrackGeometry` 还提供 `sample(s)`、`pointAt(s, lateral)`、`maxCurvatureAhead(s, dist, step=2)`（供 AI 预判弯道）和 `stats`（长度、半宽、最小半径、急弯占比、包围盒、分块 / 面片统计）。

### 4.3 障碍物生成

```text
frac_k   = 0.16 + ((k + 0.5) / obstacleCount) × 0.78 + (rng − 0.5) × 0.014     // 0.16L … 0.94L
side     = (k 为偶数 ? +1 : −1)
lateral  = side × hw × (0.14 + rng × 0.22)                                     // |lateral| ≤ 0.36·hw
type     = rng < 0.42 ? rock : rng < 0.68 ? pylon : crate
rock: radius 2.0, scale 1.00   pylon: radius 1.6, scale 1.15   crate: radius 1.85, scale 1.20
```

- 起点前 16% 与终点前 6% 不放置障碍，保证发车与冲线区域干净；障碍交替位于左右半区，始终留出充足的超车通道。
- 每个障碍的 3D 模型、周围 6 段提示浮环（自发光）与顶部灯光挂到所在分块。

### 4.4 分块（Chunk）构造

- 每块 4 段 = 16 m，共 204–303 块（整条赛道 22,000–29,500 个静态面片）；每块保存 `faces`（静态面片）、`water`（水面片）、`glows`（发光点）、`center`。
- 岸线横截面（每段每侧）：水线外缘 `hw+0.15, y=0.04` → 岸坡顶 `hw+2.25, y=1.35` → 岸顶外缘 `hw+6.05, y=1.72` → 外崖底 `hw+7.9, y=−1.6`；对应 `bankSlope/bankLow`、`bankTop`、`cliff` 三个面片，并标记 `seam` 消除填充接缝。
- 水线泡沫带：`hw−0.62 → hw+0.18`、`y=0.075`，颜色 `foam`、透明度 0.56、自发光 0.3。
- 水面：每段横向 4 列，存储中心世界坐标、弧长 `ms`、横向 `mlat` 与是否贴边，渲染时按 5.4 计算颜色。
- 岸线浮标：每两段在两侧各放一个红白交替的小浮标，并附带夜间发光点。
- 岸上道具：每块每侧 1 个，55% 概率再放 1 个；位置在岸顶 `hw+3.15 … hw+5.2`（地标 `hw+4.15`），距起点 / 分段门 8.5 m 内跳过；每 13 块在交替一侧放置地标（灯塔或火盆塔）。道具与生态对应：`coral` 棕榈 / 遮阳伞 / 小屋 / 礁石 / 灯塔；`fjord` 松树 / 礁石 / 小屋 / 灯塔；`volcano` 火盆 / 礁石 / 枯树 / 石柱 / 火盆塔；`storm` 旗帜 / 礁石 / 浮木 / 松树 / 灯塔。
- 起终点门（`s = 0`）与三座分段门（`0.25L / 0.5L / 0.75L`）：两根立柱（白 / 珊瑚 / 白三段 + 顶部灯箱）与横梁；起终点门带 8 列 × 2 行棋盘格横幅与水面棋盘格起跑线（`s ∈ [−1.7, +1.7]`，自发光 0.62），分段门带青色横幅。
- 确定性：每个分块的随机数由 `hashString(trackId + ':chunk:' + c)` 生成，每次加载外观完全一致。

### 4.5 天空、远海与水面着色

- `drawSky(renderer, env, time)`：用相机 `horizonY = h/2 + focal·(f.y / |f.xz|)` 绘制天空渐变与远海渐变；15 万级…实际 150 颗方向星（`SKY_STARS`）与 16 朵方向云（`SKY_CLOUDS`，每朵多椭圆合并为单一路径一次填充）通过 `cam.dirToScreen` 投影，并随 `time` 缓慢漂移；太阳 / 月亮由 `sunDir` 方向投影，径向光晕 + 圆盘 + 夜间月牙遮罩；海面叠加 14 层椭圆月 / 日倒影光带与 12 条碎光。
- 水面着色（`renderWorld`）沿 `q.ms` 推进涌浪带：

```text
w1 = sin(ms·0.19 − t·1.85 + 0.9·sin(mlat·0.17 + ms·0.035 + t·0.5))
w2 = sin(ms·0.065 + t·0.75 + mlat·0.2)
wv = clamp(0.5 + 0.34·w1 + 0.16·w2, 0, 1)
base = mix(waterDeep, waterMid, 0.28 + 0.72·wv)
base = mix(base, waterHi, smoothstep(0.66, 0.98, wv) × (0.42 + 0.2·(1−themeMix)))
夜间 wv > 0.76 时再向白色叠加月光碎光；贴边列向 foam 混合 0.16 + 0.16·wv
```

- 静态面片着色 `shadeStaticFace`：昼夜双色按 `themeMix` 插值；自发光面片按 `e` 提亮；其余面片翻转法线朝向相机，`light = ambient + diffuse·max(0, n·lightDir) + (n.y > 0)·0.08`；再按相机距离做线性雾化（`fogStart → fogEnd`）。
- 分块剔除：水平距离 > 160 m 或位于镜头后方 30 m 以外跳过；距离超过 128 m 后 32 m 内线性淡出；发光点按 `day → night` 的亮度混合并随分块淡出。

---

## 5. 3D 渲染管线（`src/20-render.js`、`30-models.js`、`50-effects.js`）

### 5.1 相机模型（`Camera3D`）

- `setLookAt(pos, target, fovDeg, roll)`：`f = norm(target − pos)`；`r0 = norm(cross(worldUp, f))`；`u0 = cross(f, r0)`；滚转时 `r = r0·cos + u0·sin`、`u = u0·cos − r0·sin`；`focal = (h/2) / tan(fov/2)`；`horizonY = cy + focal · (f.y / |f.xz|)`。
- `worldToScreen` 与 `dirToScreen` 分别用于实体 / 发光点 / 标签与天空方向投影。
- 视角与镜头（`updateCamera`）：
  - 主菜单展示：跟随展示艇，距离 15.5 m、高 6.4 m、前视 9 m、FOV 55、轻微滚转。
  - 发令倒计时：`zoom → 0`，距离插值到 25.5 m、高度 10.4 m、前视 3.2 m、FOV 61，可完整容纳 ±19.95 m 的十艇横排；鸣笛进入 `playing` 后 `zoom → 1`（速率 1.9/s），推近到追尾距离 `11.4 + 1.1·速度比`、高度 `4.65 + 0.25·速度比`、前视 `7.2 + 3.2·速度比`，FOV `61 + 7·速度比·ez + 1.5·油门·ez`，轻微侧倾 `−steer·速度比·0.045·ez`。
  - 追尾偏航角：倒计时 `3.2/s`、比赛中 `4.6/s` 平滑追向艇首方向；`paused` 时保持不变。
  - 结束环绕：角速度 0.42 rad/s，半径 13.5 m、高 5.4 m、FOV 54，绕玩家缓慢旋转。
  - 震屏：`cs.shake` 每帧按 `dt·(2.8 + shake·3.2)` 衰减；仅在 `shake > 0` 时叠加 `sin(time·61)·shake·0.45` 等偏移，正常行驶为 0。

### 5.2 多边形提交流程（`Renderer3D.addPolyFlat`）

1. 逐顶点变换到相机空间（`right / up / forward` 点积）。
2. 若全部在近平面 `near = 0.55` 之后则丢弃。
3. 单平面 Sutherland–Hodgman 裁剪（仅对 `z ≥ near` 一侧），最多 4 → 5 个顶点。
4. 投影到屏幕像素（扁平数组 `p`），统计屏幕包围盒（留 60 px 余量）剔除屏幕外多边形。
5. 计算平均相机深度 `z`（可加 `bias`）、透明度 `a`、`seam` 标记后入队。

`flush()` 先按 `z` 降序排序并填充所有多边形；`seam` 多边形再以同色描边 1.05 px 遮盖相邻面片之间的抗锯齿细缝。随后处理 `fx` 列表（发光与粒子）：投影到屏幕、按世界尺寸 × 投影缩放限制在 `[min, max]` 像素、按深度排序，用 64×64 缓存径向渐变贴图绘制；`add: true` 使用 `lighter` 合成，否则 `source-over`。最后绘制 3D 标签（圆角底板 + 可选的该艇 logo 徽章 `drawBoatLogo` + 文字），标签宽度按 `文字宽 + 14 + (size + 4) + 4` 计算，徽章绘制在底板左端。`Game.render` 只给 90 m 内距离最近的 5 艘 AI 赛艇添加标签（`{ logo: b.id, dy, alpha }`），并按横向顺序把第 1、3、5 艘的 `dy` 设为 `−23 px` 错开一行。

### 5.3 模型清单（`30-models.js`）

| 模型 | 构造方式 | 约面片数 | 备注 |
| --- | --- | --- | --- |
| 摩托艇 `buildBoatMesh` | 4 个横截面 × 6 条纵向面片带放样艇体 + 首尾封板 + 防撞条 + 座椅 / 靠背 + 梯形骑手躯干 + 背部号码条 + 头盔 / 面罩 / 顶部条纹 + 两条定向盒手臂 + 车把立柱 / 横把 / 握把 + 推进器 | 79 | 10 套涂装预生成；**`add()` 入口把所有顶点 `x × BOAT_WIDTH_SCALE (0.5)`**：艇宽 0.8 m、网格半宽 0.40 m、艇长约 4.02 m；每帧按位置、视觉偏航（含打圈角）、横摇、纵摇、浮沉变换并逐面双面光照 + 雾化 |
| 障碍 `buildObstacleModel` | `rock` 六棱锥礁石 + 次级小礁石；`pylon` 红白警戒桩 + 顶灯；`crate` 漂浮货箱 + 警示条 + 顶灯 | 12–20 | 静态世界面片，挂入所在分块 |
| 岸上道具 | 棕榈（4 面棱柱树干 + 7 片叶）、松树（3 层四棱锥）、礁石、小屋、遮阳伞、灯塔（灯室自发光）、火盆 / 火盆塔、枯树、石柱、旗帜、浮木 | 4–22 | 通过 `sink` 以 `[dayHex, nightHex]` 双色记录 |
| 起终点门 / 分段门 | 立柱三段、灯箱、上下横梁、棋盘格 / 青色横幅、起点水线棋盘格 | 40–90 | 起点棋格 8×2×2 面 + 水线 2×10 面 |
| 浮标 | 四棱锥 + 顶部自发光小帽 | 5 | 每两段一对 |

**赛艇灯光锚点**（`BOAT_ANCHORS`，横向坐标随艇宽一起减半）：`boost [0, 0.56, −2.08]`、`bow [0, 1.0, 1.88]`、`brakeL / brakeR (±0.18, 0.82, −1.82)`、`turnL / turnR (±0.43, 0.94, 0.35)`、`headTop [0, 2.55, −0.1]`、`sternL / sternR (±0.26, 0.08, −1.7)`。`submitBoatEffects` 根据视觉状态绘制：

- 加速：船头绿光（世界尺寸 0.8–1.15）与推进器光焰（0.95–1.5）；
- 制动：船尾两侧红灯（1.05）；
- 转向：对应一侧琥珀色闪烁灯（1.35，频率 24 rad/s，占空比亮多暗少）；
- 夜间（`themeMix > 0.25`）：左红右绿舷灯；
- 打圈中：艇顶警示光呼吸闪烁。

### 5.4 粒子与尾迹（`50-effects.js`）

- 粒子池上限 520，字段 `x,y,z,vx,vy,vz,life,maxLife,size,grow,color,alpha,gravity,drag,add`；每帧积分、受重力与阻力、落到水面（y < 0.05）停止并衰减。
- `emitSpray`（水雾 / 水花）、`emitSplash`、`emitBoost`、`emitCrashRing`（白色水环 + 原因强调色）、`emitConfetti`（6 色冲线彩带）。
- 尾迹：速度 > 4.5 m/s 且未打圈时每 0.085–0.13 s 在船尾两侧各生成一个泡沫节点（横向偏移 ±0.24 m，随艇身减半；寿命 1.05 s，上限 34 个），向两侧外扩并衰减；提交为 `add: false` 的柔和发光精灵（世界尺寸随陈旧度变大、透明度按 `k²` 衰减），不再使用方块面片。

### 5.5 性能预算

- 典型比赛视角：12–15 个分块，静态面片 + 水面约 1,100–1,900 个多边形，叠加 4–9 艘可见赛艇（每艘约 60 面）与 20–80 个精灵 / 标签。
- 主循环在连续 90 帧平均帧间隔 > 34 ms 时逐级把 `qualityScale` 下调 0.16（最低 0.68）并重新 `resize` 以降低渲染分辨率；高分辨率屏幕 DPR 上限 1.5，超过 1080p 时上限 1.25。
- 发光贴图按颜色字符串缓存（64×64 离屏 canvas），避免每帧创建径向渐变。

---

## 6. 音频系统（`src/10-audio.js`）

### 6.1 音频图

```
osc / noise / buffers ─┬─ musicBus (0.34；暂停 0.11；结算 0.36) ─┐
                       ├─ sfxBus (0.62) ─────────────────────────┼─ master (0.9；静音 0.0001)
                       └─ engineBus (1.0；内部增益随速度/油门) ───┘        │
                                                                 DynamicsCompressor（阈值 −16 dB，比率 4）
                                                                          │
                                                                 Analyser（fftSize 1024，供 getLevel）
                                                                          │
                                                                      destination
ambience（三段 LFO 调制白噪声）──────────────────────────────────────────────┘
```

### 6.2 解锁与状态控制

- `ensureContext()` 首次点击 / 按键时创建 `AudioContext`、总线、白噪声缓冲（2 s）与 `Analyser`。
- `unlock()` 若处于 `suspended` 则 `resume()` 并在完成后启动配乐调度器（`setInterval 36 ms`）、环境声与引擎声节点；已解锁后重复调用立即返回。
- `setMuted(bool)` 只改变 `master.gain`；`setMood('day' | 'night')` 切换谱面与 BPM；`setScene(scene)` 记录阶段；`setPaused(bool)` 切换暂停压低（`_applyMusicGain`，时间常数 0.09 s）。
- 即使静音或暂停，调度器仍持续推进 `step` 与 `scheduledNotes`，界面恢复 / 取消静音时无需重新对齐节拍。

### 6.3 自适应配乐调度

| 项目 | 白天 `day` | 夜晚 `night` |
| --- | --- | --- |
| BPM | 112 | 96 |
| 和弦进行（每小节一个，循环 4 小节） | Fmaj7 `[53,57,60,64]` → G6 `[55,59,62,66]` → Am7 `[57,60,64,67]` → Cmaj7 `[48,52,55,59]` | Am7 `[45,48,52,55]` → Fmaj7 `[41,45,48,52]` → Cmaj7 `[48,52,55,59]` → G7 `[43,47,50,53]` |
| Pad | 每小节起点触发，双失谐锯齿 / 三角经低通，0.42 s 起音、0.55 s 释放 | 同左，较低滤波与略高增益 |
| Bass | 16 步贝斯型 `[1,0,1,0,1,0,2,0,1,0,1,0,1,0,2,0]`，锯齿 + 低八度正弦经带共振低通 | `[1,0,0,1,0,1,0,0,1,0,1,0,0,1,2,0]` |
| 琶音 / 拨弦 | `[0,-1,1,2,3,-1,2,1,0,-1,1,2,4,-1,3,2]`，方波经衰减低通 | `[0,-1,-1,2,-1,3,-1,1,0,-1,2,-1,4,-1,3,-1]`，正弦 + 高八度三角钟琴感 |
| 鼓组 | 底鼓 0/4/8/12，军鼓 4/12，开镲 2/6/10/14，闭镲全部奇数步 | 底鼓 0/7/8/10，军鼓 8，开镲 6/14，闭镲 2/4/10/12 |
| 高音点缀 | 奇数小节第 10 步高音钟琴 | 偶数小节第 6 / 14 步高音钟琴 |

调度器 `_scheduler` 每次最多提前 0.16 s 排程，单次循环保护上限 8 步；页面后台节流后若 `nextNoteTime` 落后超过 0.4 s 则重置到 `now + 0.05`，避免恢复时一次性补发大量音符。

### 6.4 环境声与引擎

- 环境声：`lowpass 460 Hz`（增益 0.052，LFO 0.12 Hz）、`bandpass 1350 Hz`（0.013，0.19 Hz）、`lowpass 1900 Hz`（0.008，0.07 Hz）三段循环白噪声叠加。
- 引擎声：`sawtooth` + `triangle` 经低通 + `bandpass` 噪声；`setEngine(active, speedRatio, throttle, spinning)` 以 0.06–0.08 s 时间常数调节增益与频率（打转时频率降到 44 Hz、增益降低）。主循环每帧调用 `_updateAudioEngine`，仅 `playing` 时开启。

### 6.5 音效配方（`sfxLog` 记录名称与参数）

| 名称 | 触发 | 合成层次 |
| --- | --- | --- |
| `click` | 界面按钮 | 三角波 760 → 1180 Hz，0.07 s |
| `count` / `go` | 倒计时 / 鸣笛 | 方波 620 Hz + 正弦 310 Hz；GO 为 660 / 880 / 1320 Hz 三连方波 + 高八度三角波 |
| `crash` `edge` | 撞边 | 低通噪声 1100 → 320 Hz（0.55 s）+ 正弦 130 → 42 Hz + 三角波 240 → 140 Hz + 带通水花 |
| `crash` `obstacle` | 撞障碍 | 带通 420 Hz 木 / 岩撞击 + 方波 190 → 110 Hz + 高通 2200 Hz 碎屑 |
| `crash` `boat` | 撞艇 | 宽带噪声 + 正弦 170 → 42 Hz + 三角波 412 → 335 Hz + 方波 613 → 540 Hz + 正弦 1040 Hz + 带通 2600 Hz 水雾 |
| `spinEnd` | 打圈结束 | 正弦 440 → 880 Hz + 三角波 880 Hz |
| `overtake` | 名次上升 / 下降 | 上行 880 → 1320 Hz；下行 660 → 440 Hz |
| `warn` | 逆行 | 520 Hz 方波双响 |
| `finish` | 冲线结算 | 胜利：C 大调上行 `[60,64,67,72,76,79,84]` 方波 + 高八度三角波 + C 大三和弦铺底；失败：`[69,67,64,60,57]` 三角波 + 低八度正弦 |

---

## 7. 游戏循环、状态机、物理与 AI（`src/60-game.js`）

### 7.1 状态机

```
            click start / Enter / 重开
   ┌──────────────┐  startRace()   ┌───────────┐ countdown 归零 ┌──────────┐
   │     menu     │ ─────────────▶ │ countdown │ ─────────────▶ │ playing  │
   └──────────────┘                └───────────┘                └────┬─────┘
        ▲   ▲                                                       │ P / Esc / 按钮
        │   │ toMenu()                                    pause()   ▼   resume()
        │   │                                               ┌──────────┐
        │   │                                               │  paused  │
        │   │                                               └────┬─────┘
        │   │                            finishRace()            │ startRace()（重开）
        │   └──────── menu ◀── toMenu() ── finished ◀───────────┘
        └──────────────────────────────────┘
```

- `_setState(next)` 更新 `audio.setScene(next)` 并派发 `'state'` 事件；`UI.handleGameEvent` 据此切换 `#app[data-state]`、`hidden` 属性、焦点与 HUD。
- 事件日志 `game.eventLog` 最多保留 260 条，事件类型：`state / countdown / go / spin / spinEnd / aiSpin / overtake / gate / finalSprint / timeLow / wrongWay / theme / mute / pause / resume / finish / menu`。

### 7.2 输入抽象

- `game.input = { up, down, left, right }` 为玩家唯一输入源；`UI` 合并 `keyState`（键盘 `Arrow*` / `WASD`）与 `pointerState`（屏幕「操作灯光」按键的 pointerdown / up / cancel / lostpointercapture）后调用 `game.setPlayerInput()`。
- 窗口失焦、页面隐藏、进入暂停、完赛、开新局都会释放输入；标签页隐藏时若正在比赛会自动暂停。
- 键盘逻辑（`UI.onKeyDown`）：模态层打开时仅响应 `Escape`；输入框聚焦时不拦截；`N` / `M` 在任意非模态状态生效；主菜单支持 `Enter / 1 2 3 / [ ] / H`；发令倒计时期间不可暂停；`P / Esc` 暂停 / 继续；结算界面焦点不在按钮上时 `Enter` 再战一局。

### 7.3 赛艇创建与同线起跑

```text
startHalf = hw − 2.05
slotLat(slot) = −startHalf + 2·startHalf·slot / 9          (slot = 0…9)
slotOf = { player 0 → 4, AI 1..9 → 0,1,2,3,5,6,7,8,9 }
s = 0, raceDist = 0, yaw = atan2(sm.tx, sm.tz)（起点切线方向）
```

- 间距 = `2·startHalf / 9`：简单 4.43 / 4.32 m，中等 3.66 / 3.54 m，困难 2.99 / 2.88 m，均远大于 `BOAT_COLLIDE_DIST = 1.2 m`（最小余量 1.68 m）。
- 初始状态：速度 0、`accelHold = 0`、`spinTimer = 0`、`immunity = 0`、`rank` 按 `computeStandings` 初始化。
- AI 个体差异：第 `id` 号艇（1–9）的 `baseTop = lerp(aiTop[0], aiTop[1], (id−1)/8) ± 0.006`，`latAccel = aiLatAccel × (0.93 + rng×0.14)`，`wobble = aiWobble × (0.42 + rng×0.5)`；`lane = laneGoal = chosenLat = startLat`，`laneTimer = 14 + rng×6`。

### 7.4 物理步进（`stepBoatPhysics`）

- **打圈分支**（`spinTimer > 0`）：`spinTimer −= dt`；`spinAngle += 10.5 × spinDir × dt`；速度、转向清零，输入灯熄灭；每 0.16 s 原地溅起水花。当计时 ≤ 0：
  ```js
  const sm = geo.sample(b.s);
  b.yaw = Math.atan2(sm.tx, sm.tz);      // 自动回正到赛道前进方向
  b.steer = 0; b.visYaw = b.yaw;
  b.immunity = b.ai ? 1.9 : 1.2; b.ai && (b.ai.recover = 1.05);
  // AI 重置 lane / laneGoal / chosenLat 到当前安全横向位置，laneTimer = 4 + rand×4
  // 玩家：camState.yaw = b.yaw；wrongWay 清零；播放 spinEnd 音效并派发 spinEnd
  ```
- 正常分支：读取输入或 AI 指令 → 平滑 `steer`（玩家 9/s，AI 8.5/s）；玩家新按下左 / 右时追加 `tapSteer = ±0.045 rad` → 动态加减速（见 3.2）→ 转向（`yaw += tapSteer + steer × turnRate × turnFactor × dt`）→ 位移 → `geo.project(x, z, idx)` 更新 `s / lateral / idx`。
- `raceDist` 累加弧度差（跨越 `s = L→0` 时自动 ±L 修正）；`distance` 只累加正增量；更新 `progress`、`topSpeed`、`etaSpeed`。
- 玩家逆行：艇首与切线前向夹角余弦 < −0.25 且速度 > 3.5 且 `d < −0.001` 时累计 `wrongWayTimer`，超过 0.75 s 触发）。
- 边缘碰撞：当 `|lateral| > hw − BOAT_RADIUS`（`limit = hw − 0.45`），把位置钳制到 `±(limit − 2·BOAT_LENGTH)`（即距边缘 **7.8 m** 内侧），重新投影并同步 `raceDist / progress`，若未处于打圈 / 保护期则 `triggerSpin(b, 2.0, 'edge')`。回正后再起步距边缘仍有 7.8 m，不会贴着岸线连续触发。

### 7.5 碰撞弹开与柔性分离（`resolveCollisions`、`knockBackFromObstacle`、`separateBoatsAlongTrack`）

1. **障碍物**：对未打圈且无保护的赛艇，检查 `|forwardDelta(s, obs.s)| ≤ 12` 的障碍；当中心距离 < `obs.radius + BOAT_RADIUS × 0.9`（= `obs.radius + 0.405`）时，先调用 `knockBackFromObstacle(b, obs)`，再 `triggerSpin(b, 2.0, 'obstacle')`，每艇每步最多一次。
   - `knockBackFromObstacle`：目标弹开净距 `gap = 2·BOAT_LENGTH = 7.8 m`，沿赛道向后所需最小弧长 `need = obs.radius + gap + BOAT_HALF_LENGTH + 0.45`；落点横向位置 `latT = clamp(obs.lateral + passSide × (obs.radius + 2.3), ±(hw − 2.2))`，其中 `passSide` 指向赛道中线一侧——这样艇体落在障碍物靠中线一侧的通道里，而不是障碍正后方的碰撞走廊。随后从 `baseDist − (need + extra)`（`extra = 0, 1.5, 3, … ≤ 96 m`）逐级向后搜索第一个满足以下条件的展开弧长并 `_placeBoatAt`：与本次障碍物中心距离 ≥ `obs.radius + gap + BOAT_HALF_LENGTH`；与 10 m 内其他障碍物中心距离 ≥ `o.radius + gap + BOAT_HALF_LENGTH − 0.6`；与任何其他赛艇距离 ≥ `2·BOAT_LENGTH + 0.6`。`_placeBoatAt` 同时把 `raceDist` 回退到落点弧长（进度随之减少）。若全部候选都不满足，则兜底沿远离障碍物的径向推到 `obs.radius + gap + BOAT_HALF_LENGTH + 0.3` 处并按投影差修正 `raceDist`。
   - 调试中发现的反例：若落点取 `obs.lateral × 0.35`（正后方），在熔岩回廊 1218 m 处与 1308 m 处的相邻障碍组合下，左、右两侧绕行区被两障碍共同封死，AI 恢复期低速横移不足，会每 4.6 秒撞同一障碍一次。改为靠中线错开并修正收油判定（见 7.6 第 7 条）后，该回归用例只撞 1 次即可绕过并继续前进。
2. **赛艇之间**：对每对未处于打圈的赛艇 `(a, c)`：
   - 若双方均为 AI：使用安全距离 `AI_SEPARATE_DIST = 1.55 m`；小于该距离时各向外推 `(1.55 − d) × 0.55 + 0.03`、重新投影、`aiPairContacts++`，**绝不调用 `triggerSpin`**，继续下一对；
   - 若一方为玩家：使用碰撞距离 `BOAT_COLLIDE_DIST = 1.2 m`；若任一方处于保护期则跳过；否则先调用 `separateBoatsAlongTrack(a, c)`，再对双方调用 `triggerSpin(b, 4.0, 'boat')`（`boatHits++`，记录 `spin` / `aiSpin` 事件，玩家触发 `playCrash('boat')` 与 `camState.shake = 1.0`）。
   - `separateBoatsAlongTrack`：`rel = forwardDelta(a.s, c.s, L)` 表示 `c` 相对 `a` 的展开弧长；`anchor = a.raceDist + rel / 2`；中心距 `D = 3·BOAT_LENGTH + 0.6 = 12.3 m`（艇体净距 `D − 艇长 ≈ 8.4 m ≥ 7.8 m`）；`front = anchor + D/2`、`rear = anchor − D/2`，分别钳制 `front ≤ L − 0.8` 与 `rear ≥ 0`（避免被弹过终点线）；`rel ≥ 0` 时 `c` 在前、`a` 在后，否则相反；两艇各自保留原横向位置并用 `_placeBoatAt` 放置。由于 `c` 只是碰撞帧里恰好位于前方（哪怕只领先几厘米），并不保证“玩家总在后”，测试只断言两艇分居碰撞点前后两侧。
   - 碰撞发生时若艇在障碍物 / 边缘判定后已经进入打圈，则不再参与赛艇对判定。

> 打圈中的赛艇对后续碰撞对直接跳过（视为让行），避免连锁重复惩罚；`_placeBoatAt` 通过 `trackPointAtS + geo.project` 同步 `x, z, idx, s, lateral, raceDist, progress`。

### 7.6 AI 控制器（`computeAI`）

每帧对每艘 AI 执行：

1. **追赶系数**：`rubber = clamp((player.raceDist − b.raceDist) / 520, −0.032, 0.038)`；`speedFactor = clamp(baseTop + rubber, 0.55, 1.02)`。
2. **车道意图**：`safeMax = hw − 1.65`；前 14 秒 `laneGoal = startLat`；之后每 5.5–10.5 s 以 66% 概率留在原侧，选择 `±hw·(0.12…0.34)` 车道目标，`lane` 以 0.9/s（前 14 秒）或 0.34/s 追踪；`baseLat = lane + wobble·sin(raceElapsed·0.52 + phase)`（`recovering` 时取 `curLat`）。
3. **环境收集**：障碍（前方 1.6–88 m）；赛艇（前后 −2.8–44 m，`slow = spinTimer > 0 || immunity > 0 || recover > 0`）。
4. **候选横向位置**：`baseLat / curLat / chosenLat`，各自 ±1.65·d（d=1..4），25 点均匀网格（±safeMax），每个障碍两侧 `obs.lat ± (r + 2.25 / 2.65)`，每艘附近赛艇周围 `o.lat ± 1.7 / 3.4`；按 0.04 m 去重后约 60–100 个候选。
5. **评分**：
   ```text
   score = −0.55·|lat − baseLat| − 0.95·|lat − chosenLat| − 0.20·|lat − curLat|
           − 2.4·smoothstep(safeMax−1.7, safeMax, |lat|)
   障碍（需求 req = r + 2.2）：
     若 gap < req：−950·w·(1 + (req−gap)/req)，w = clamp(1.35 − ahead/96, 0.45, 1.25)
   赛艇（ahead < −2.4 跳过；req = slow ? 2.0 : 1.55；closing = b.speed − o.speed）：
     w = 0，除非 slow、closing ≥ 1.5 或 ahead ≤ 4.2；若 ahead < 0.8 则 w = 1.25
     否则 w = clamp(0.4 + max(0, closing)/11, 0.4, 1.3) · clamp(1.3 − max(0, ahead)/48, 0.4, 1.15)
     若 gap < req：−680·w·(1 + (req−gap)/req) − (ahead ∈ (−2.4, 5.5) ? 190·w : 0)
     若当前横向已重叠且 ahead ∈ (−2.4, 0.8]：再 −320
   ```
6. **迟滞平滑**：`chosenLat` 每帧最多移动 `6.0·dt`（恢复期 `2.8·dt`），`desiredLat = chosenLat`。记录本帧原始最优候选为 `bestLat`。
7. **速度约束**：障碍收油改为看规划器最终选定的走线——若 `|bestLat − obs.lat| < r + 1.55` 且 `ahead < 34` → `speedCap = max(3.2, (ahead − 2.6)·0.7)`。若按过渡中的 `desiredLat` 判断，`chosenLat` 横穿障碍带时会被一路刹车到 3–4 m/s，低速下转向能力不足，反而无法在到达障碍前完成变道。被慢车 / 打转车挡住（`|desiredLat − o.lat| < 2.0`，前方 < 25 m）→ `max(0.2, (ahead − 5.8)·0.8)`；被正常前车挡住（阈值 1.5）：前方 < 11 m 且 `closing > −0.5` → `max(4, o.speed × (ahead < 6.5 ? 0.8 : 0.92))`；前方 < 18 m 且 `closing > 2.0` → `max(5, o.speed + closing·(ahead − 8.5)/10)`；恢复期限制在 `6.5 + (1 − recover)·15`。
8. **转向（轻点转向模型）**：`kNow = maxCurvatureAhead(s + 2, 15 + 0.85·v)`；半径 `R = 1/kNow`；`look = clamp(10 + 0.42·v, 11, 25)`，若 `R < 120` 则 `look = min(look, max(9, 0.5·R))`，恢复期 `look ≤ 12`。目标点 `trackPointAtS(cl, s + look) + right·desiredLat`；`diff = wrapAngle(desiredYaw − yaw)`；`eLat = desiredLat − lateral`。当前速度下的最大偏航角速度 `maxYawRate = max(0.2, turnRate·calcTurnFactor(v, maxSpeed))`，期望偏航角速度 `wantYawRate = 2·v·sin(diff)/max(4, look) + clamp(eLat·0.35, ±0.16)`，`steerTarget = clamp(wantYawRate / maxYawRate, −1, 1)`。`stepBoatPhysics` 再以 8.5/s 把 `b.steer` 平滑到 `steerTarget`，所以 AI 的实际转向能力与玩家按住方向键完全一致。
9. **弯道限速**：若 `kNow > 1e-5`，`denom = kNow − turnRate·turnFactorSpeed / maxSpeed`，`vSteer = denom > 1e-4 ? turnRate·turnFactorBase / denom : 999`，`vLat = sqrt(ai.latAccel·0.92 / kNow)`，`vCorner = min(vLat, vSteer·0.96)`；`|diff| > 0.28` 时再除以 `1 + (|diff| − 0.28)·1.2`；`maxSpeed = PLAYER_PHYS.maxSpeed × speedFactor`；`targetSpeed = max(4.2, min(maxSpeed, vCorner, speedCap))`；速度低于目标 −0.7 加速，高于目标 +0.9 制动，否则滑行。

### 7.7 名次、事件与结束流程

- `computeStandings()`：按 `raceDist` 降序、相同则 `id` 升序。`updateRaceEvents()` 更新 `playerRank`，玩家名次上升且 `raceElapsed > 0.8` 时派发 `overtake { up: true }`（UI 以 460 ms 防抖合并连续超车提示）；通过 25% / 50% / 75% 时派发 `gate`；86% 派发 `finalSprint`；剩余 30 秒派发 `timeLow`。
- `checkFinish()`：存在 `raceDist ≥ L` 的赛艇时选出进度最大者；否则 `raceElapsed ≥ durationSec` 时以 `timeout` 结束。
- `finishRace(reason, winnerBoat)`：
  1. 计算排序与每艇 `rank`，冠军（`reason = 'finish'` 时为冲线者，`timeout` 时为进度领跑者）`finishTime = raceTime = round(raceElapsed × 10) / 10`。
  2. 生成记录（见第 9 节），与旧记录合并后调用 `computeHistoryStats` 计算 `isNewBest`（刷新最快夺冠）与 `isFirstWin`（首胜），写入 `localStorage` 并截断到 60 条。
  3. 组装 `result`：`record / standings[10] / reason / winnerId / winnerIsPlayer / winnerNameZh / raceTime / playerRank / resultKind('win'|'lose') / 赛道与难度信息 / snapshot: null`。
  4. 切换 `finished`，`audio.playFinish(win)`，在冠军位置喷发彩带，派发 `finish` 事件；`UI.showResult` 渲染结算面板。
  5. `render()` 在 `finishTimer > 0.32` 后捕获 960×600 JPEG 快照；`updateAfterFinish` 让所有赛艇缓慢减速滑行，镜头绕玩家环绕。
- **记录字段**：`id, date, trackId, difficulty, durationSec, outcome, result, rank, total, raceTime, finishTime, progress, topSpeed, avgSpeed, distance, edgeHits, obstacleHits, boatHits, spins, winnerId, winnerName, winnerIsPlayer, theme`；`timeout` 时 `finishTime = null`。读取时 `normalizeRecord` 补齐缺省字段、夹取名次并过滤非法项。

### 7.8 导航信息（`getNavigationInfo`）

```text
remaining = max(0, L − player.raceDist)
progress  = clamp(player.raceDist / L, 0, 1)
speedMs   = player.speed > 5 ? player.speed : max(player.etaSpeed, 22)
eta       = remaining / max(6, speedMs)           // 秒，UI 显示为“约 mm:ss”
```

`etaSpeed` 在速度 > 5 m/s 时以 0.6/s 的速率做指数平滑，因此打转结束后 ETA 能平滑过渡。

---

## 8. 界面层（`src/70-ui.js`、`index.html`、`src/styles.css`）

### 8.1 DOM 分区

| 区域 | 关键节点 | 说明 |
| --- | --- | --- |
| 舞台 | `#scene`、`.scene-vignette`、`#speedVignette`、`#flashLayer` | 全屏 Canvas、菜单 / 比赛双套渐晕、高速速度晕影、碰撞 / 胜利闪光 |
| 顶栏 `.topbar` | `#brandHome`、`#themeDay/#themeNight`、`#soundBtn`、`#historyBtn`、`#pauseBtn`、`#githubLink` | 固定顶部；比赛中显示暂停按钮；`#githubLink` 现为「在线版」按钮（地球图标 + 文字「在线版」，沿用原 id / `.github-link` 样式），`href` 指向线上地址 <https://boat.lucumt.info>；移动端保留按钮文字 |
| 主菜单 `#menuScreen` | `.hero`（大标题、玩法速览、`#menuRecord`）、`.setup-panel`（`#diffRow`、`#trackRow`、`#duration*`、`#startBtn`） | 桌面双栏（左标题 / 右设置面板），≤ 980px 纵向堆叠并可滚动 |
| HUD `#hud` | `.hud-tl`（名次 / 赛道）、`.hud-tc`（计时）、`.hud-nav`（`#navCanvas` 与三项读数）、`.hud-bl`（速度盘）、`.hud-bc`（`#lightpad` 四键）、`.hud-br`（观察员提示与按键提示）、`#wrongWay`、`#spinBanner`、`#raceToasts` | 发令 / 比赛 / 暂停时可见；`aria-hidden` 随状态切换 |
| 倒计时 `#countdownOverlay` | `#countdownTrack`、`#countdownNum`、`#countdownLabel` | 3 → 2 → 1 → GO!，`GO!` 停留 0.82 s；移动端隐藏顶部赛道胶囊以免遮挡 |
| 暂停 `#pauseOverlay` | 暂停卡片、`#pauseRank/#pauseTime/#pauseLeft`、`#resumeBtn/#pauseRestartBtn/#pauseMenuBtn` | 点击遮罩恢复比赛（无模态时） |
| 结算 `#resultOverlay` | `.result-card`（`is-win / is-lose`）、`#resultTitle/#resultSubtitle/#resultBadges/#resultTime*`、`#resultStats`（6 磁贴）、`#resultStandings`（10 行，每行 `data-boat-id` + `<svg class="team-logo team-logo--row">` 徽章）、`#resultRestartBtn/#resultShareBtn/#resultHistoryBtn/#resultMenuBtn` | 冠金色标题与条纹背景；冠军行金色、玩家行青色高亮；行网格为 `22px 22px minmax(0,1fr) auto`（名次 / logo / 艇名 / 成绩） |
| 档案 `#historyOverlay` | `#historyBody`（KPI、名次分布、近期战绩、各难度、记录表）、`#historyShareBtn`、`#historyClearBtn`、`#historyClose*` | 空状态引导；两步清空 |
| 分享 `#shareOverlay` | `#shareCanvas`、`#shareText`、`#shareSaveBtn/#shareCopyBtn/#shareSystemBtn`、`#sharePosterTag` | z-index 高于档案弹层，可从档案单条记录叠开并在关闭后回到档案 |
| 通知 `#notice` | 全局提示条 | 复制成功 / 失败、保存、清空等反馈 |

### 8.2 模态与焦点

- `UI.activeModal` 仅取 `null / 'history' / 'share'`；模态打开时键盘只处理 `Escape`，避免误触重开、暂停或导航。
- 打开分享时 `share.token` 自增；异步加载快照图像（`loadShareImage`）与字体就绪（`document.fonts.ready`，450 ms 超时兜底）后校验 token 再绘制与 `toBlob`，关闭弹层会使旧任务失效。
- 结算弹出后 60 ms 将焦点移到 `#resultRestartBtn`；关闭分享若档案仍打开则聚焦 `#historyClose`。

### 8.3 操作灯光（`lightpad`）

- 四个 `.keylight` 按 T 字排布：上排「加速」，下排「左转 / 减速 / 右转」，各自角标显示对应方向键。
- 共享 `KEY_LIGHTS = ['up','down','left','right']`；`mergedInput()` 合并键盘与指针按住状态；`applyInputs()` 同时调用 `game.setPlayerInput()` 与 `updateLights()`，即时切换 `.is-on` 与 `aria-pressed`，无需等待下一帧。
- CSS 激活色变量：`--light-up #4cf2b4`、`--light-down #ff5d57`、`--light-turn #ffc542`，带同色外发光阴影与 1 px 位移反馈。
- 3D 与 HUD 对应：`b.accelLit / b.brakeLit / b.turnLeftLit / b.turnRightLit` 由物理步进写入；`submitBoatEffects` 转换为船头绿光、推进光焰、船尾双红灯、左右琥珀灯；`syncHUD` 根据合并输入给出「加速灯亮 · 绿色」「加速灯亮 · 右转灯闪」「原地打转中…」「逆行警告」等提示。

### 8.4 小地图（`drawMinimap` / `drawTrackBase`）

- 缓存键 `${geo.id}:${w}x${h}:${pad}`：把赛道包围盒等比映射进 Canvas（导航 480×360、内边距 30；卡片缩略图 156×140、内边距 18），预计算 240 个采样点的屏幕坐标与法向。
- 绘制顺序：点阵背景 → 水道带（半透明填充 + 描边）→ 中心虚线 → 分段门刻度 → 起终点棋盘格刻度与终点棋子 → 水中障碍点 → 9 艘 AI 的专属 logo 徽章（`drawBoatLogo(ctx, b.id, …, 10.5, { lineWidth: 2.1 })`）→ 玩家的橙色 logo 徽章（半径 13，外圈白色描边 + 呼吸光环 + 艇首朝向指针）。先画 9 艘 AI 的徽章，再画玩家徽章，玩家始终在最上层。
- 导航视图每帧用当前 `themeMix` 切换配色，并同时更新 `#navPercent`（`Math.min(100, round(progress×100))%`）、`#navRemaining`（`1,234 m` 格式，≤ 0.5 m 时 `0 m`）、`#navEta`（`约 mm:ss` / `即将冲线`）与 `#navProgressFill`。

### 8.5 视觉与响应式

- 设计令牌：`:root / [data-theme="day"]` 与 `[data-theme="night"]` 两套 CSS 变量（`--panel`、`--line`、`--text`、`--muted`、`--accent`、`--accent-2`、`--gold`、`--scene-shade` 等），`#app[data-theme]` 与 `<html data-theme>` 同步；首屏前内联脚本提前恢复 `data-theme` 避免闪烁。
- 字体：`Smiley Sans`（中文展示，倾斜手写感）用于标题 / 按钮 / 艇名，`Barlow Condensed` 500–800 用于数字、英文与 `kbd`；正文使用系统无衬线中文字体栈。
- 断点：1240 / 980 / 800 / 560 px 以及 `(max-height: 800px) and (min-width: 981px)` 短屏适配：
  - ≤ 980px：主菜单纵向堆叠滚动，设置面板最大宽度 640px；
  - ≤ 800px：HUD 重排——计时左上、导航右上、名次 / 赛道在计时下方、速度盘左下、灯光面板右下，观察员提示隐藏，倒计时顶部赛道胶囊隐藏，打圈横幅移到底部；
  - ≤ 560px：顶栏隐藏品牌文字与按钮文字（保留图标、在线版链接与 `aria-label`），主菜单四项数据改为 4 列网格。
- 支持 `prefers-reduced-motion`：动画时长压缩到 0.001 ms；按钮与链接统一 `:focus-visible` 2 px 青色描边。

---

## 9. 数据持久化与调试接口

### 9.1 `localStorage`

| 键 | 结构 | 读取 / 容错 |
| --- | --- | --- |
| `tidebreaker-prefs-v1` | `{ theme, difficulty, trackId, durationSec, muted, lastTrackByDiff }` | `loadPrefs` 逐项校验；难度 / 赛道不合法时回退到该难度第一条赛道；时长取整到 60 秒并夹在 60–900 |
| `tidebreaker-history-v1` | 记录数组（新 → 旧，≤ 60） | `loadRecords` 解析失败或非数组视为空；仅保留 `rank` 为 1–10 数字且 `raceTime` 为数字的对象，经 `normalizeRecord` 补全字段 |

所有读写均包裹 `try/catch`，在隐私模式或 `file://` 限制下自动失效而不影响游戏。

### 9.2 `window.__TIDE__`

| 成员 | 说明 |
| --- | --- |
| `game / audio / ui / renderer / effects` | 运行时实例 |
| `config` | 全部常量、`DIFFICULTIES`、`TRACKS`、`LIVERIES`、`LOGOS`、`PLAYER_PHYS`、`MAX_SPEED_KMH`、`BOAT_LENGTH / BOAT_HALF_LENGTH / BOAT_WIDTH_SCALE / AI_SEPARATE_DIST`、`physics.{calcAccel, calcBrakeDecel, calcCoastDrag, calcTurnFactor}` |
| `logoSvgMarkup(id, extraClass)` / `drawBoatLogo(ctx, id, cx, cy, r, opts)` | 生成 SVG logo 徽章字符串 / 在 Canvas 上绘制 logo 徽章（供测试与调试） |
| `getBoatMesh(id)` | 返回指定涂装的摩托艇网格（含 `faces` 与 `anchors`），测试用它验证艇宽减半 |
| `share` | `POSTER_W/H`、`computeHistoryStats`、`buildShareText`、`renderShareCard`、`createShareCanvas`、`loadShareImage`、`posterFileName`、`canvasToBlob`、`formatRaceTime`、`resultLabel`、`trackNameFor` |
| `getState()` | 返回状态、主题、主题混合、难度 / 赛道 / 时限、倒计时、已用时、剩余时间、玩家名次、详细玩家状态、十艇进度摘要与结果摘要 |
| `getGeo(id)` / `getNavigationInfo()` | 取指定赛道几何 / 当前导航信息 |
| `startRaceNow(opts)` | 可选 `{ difficulty, trackId, durationSec }`；必要时先回主菜单，再开始并跳过倒计时 |
| `teleportBoat(id, s, lateral, yawOffset, speed)` | 把指定赛艇放到赛道上（重置位置、朝向、`raceDist = s`、速度、打圈 / 保护状态） |
| `setBoatSpeed(id, speed)` / `forceSpin(id, cause)` | 设置速度 / 强制触发打圈（`boat` 4 秒，其余 2 秒） |
| `debugSimulate(seconds, input)` | 以 1/60 步长同步推进；`input` 省略时沿用当前输入；在完赛 / 暂停 / 菜单时提前退出；结束时更新主题环境、镜头与引擎声 |
| `addTestRecord(rec)` / `getEventLog()` | 注入并归一化一条历史记录（同步保存与菜单 / 档案刷新）/ 取事件日志副本 |

`game.debugFreeze` 为截图脚本提供冻结标记：`frame` 在主题更新与 `time` 递增后提前返回，主循环仍执行 `render()` 与 `syncHUD()`，保证整页截图稳定。

---

## 10. 构建、资源与交付

- `node tools/build.mjs`：零依赖（仅 `node:fs`、`node:path`、`node:url`），合并 10 个脚本模块 → `game.js`；替换 5 个字体占位符 → `styles.css`。
- 字体资源：`assets/fonts/SmileySans-Oblique.ttf.woff2`（约 1.1 MB，完整字库，保证海报与界面任意汉字不缺字）、`BarlowCondensed-500/600/700/800.woff2`、`LICENSE.txt`（OFL 1.1）。
- `node tools/screenshots.mjs`：启动本机无头浏览器，按固定脚本生成 `assets/screenshots/` 下 10 张桌面截图（`menu-day / menu-night / countdown / race-day / race-night / race-volcano-night / result / share / share-poster / history`）与根目录 `tidebreaker-game-page.png`，并用 `debugSimulate` 驱动外置自动驾驶（候选走线评分避障避艇 + 纯追踪轻点方向 + 弯前收油）以 1/60 s 步长、仅通过方向键输入跑完一场真实的晨湾环线比赛（约 61.3 秒、0 次打转、极速 199 km/h 夺冠）以产出 `result.png / share.png / share-poster.png / history.png`；手机截图（`mobile*.png`）由测试 12 生成。
- **在线访问**：站点由 GitHub Pages 的「分支部署」直接发布 `main` 分支根目录——根目录的 `CNAME` 指向自定义域名 `boat.lucumt.info`，`.nojekyll` 跳过 Jekyll 按原始静态文件发布，不使用任何自定义 Actions 工作流。线上地址为 <https://boat.lucumt.info>（备用 <https://flyfox-game.github.io/boat/>），推送到 `main` 后 GitHub 自动重新构建并发布。
- 仓库根目录的 `deepseek.svg` 仅用于 README 顶部的「代码与文档由 DeepSeek 生成」声明，`tidebreaker-game-page.png` 与 `assets/screenshots/` 仅用于文档展示，均不会被游戏页面加载。
- 交付目录不包含任何 `node_modules`、`package.json` 或构建缓存；源码托管在 <https://github.com/flyfox-game/boat>（`main` 分支）。

---

## 11. 测试策略与验收

### 11.1 零依赖测试驱动（`tests/cdp-harness.mjs`）

- 探测本机 Edge / Chrome（或 `BROWSER_PATH`），以 `--headless=new --disable-gpu --autoplay-policy=no-user-gesture-required --remote-debugging-port=0` 启动独立用户数据目录。
- 读取 `DevToolsActivePort` 连接页面，启用 `Page` / `Runtime` / `Network`，设置 `Browser.setDownloadBehavior` 到临时下载目录以便校验保存的 PNG。
- 提供 `evaluate`（`returnByValue`、`awaitPromise`、`userGesture`）、`waitFor`、`waitApp`、`navigate`、`reload`、`screenshot`、`keyDown / keyUp / press`（使用 `Input.dispatchKeyEvent` 真实键盘事件）、`click / clickAt`（真实鼠标事件触发 pointerdown / click / 焦点 / 用户激活）、`setViewport`；实时收集 `pageErrors`、`consoleErrors`、`requests`。

### 11.2 测试分组与覆盖

共 13 组测试（`node --test tests/game.test.mjs`，约 100 秒），逐项覆盖见 README「自动化测试」一节。测试中的关键隔离手法：

- `isolate(s, lateral, yawOffset, speed)` 把 9 艘 AI 移到远处并把玩家放到指定位置，确保操控与碰撞断言不受 AI 干扰；
- 撞边 / 撞障碍 / 撞艇分别重新开一局以重置计数；
- 等待结束与自动回正通过 `while (p.spinTimer > 0) debugSimulate(1/60)` 精确停在回正帧；
- 轻点转向在隔离场景中逐帧读取 `yaw` 增量：首帧在 0.85–1.0 步（≈ 0.045 rad）之间、随后只按住的帧 < 0.25 步、松开后再次按下再增 ≈ 1 步、连续 5 次轻点累计在 4.5–6.2 步之间；
- 撞艇弹开用 `p` / `a` 两艇 `raceDist` 验证前后分居 900 m 两侧、中心距 12.3 m ± 0.05、艇体净距 ≥ 7.8 m，并断言回正起步 0.5 秒内两艇间距 > 11 m；
- 艇宽通过 `getBoatMesh(id)` 遍历 10 套网格全部顶点验证 `max |x| = 0.40 m`、艇长 ~4.02 m、`BOAT_ANCHORS` 减半；3D 标签通过临时包装 `renderer.addLabel` 并调用 `game.render()` 捕获 `logo` 索引；
- AI 不互相撞击同时用「直接重叠测试」「撞障碍弹回恢复回归测试」与「两条困难赛道整场静止陪跑」验证；
- 结束条件分别使用「玩家冲线」「AI 冲线」「60 秒时限到」三种场景；结算 10 行 logo 从 DOM 中读取每行 `<svg class="team-logo team-logo--row">` 的 `circle fill`、`g fill` 与 `path d`，断言 10 套图案两两不同；
- 下载 PNG 通过读取下载目录文件头与 IHDR 宽高验证真实 1080×1440；
- 声音通过 `audio.debugInfo()`、`getLevel()`、`sfxLog` 与总线增益验证，不依赖人耳。

### 11.3 手工验证补充

- 在真实桌面浏览器中游玩：长按 `↑` 冲上 200 km/h、弯前制动、撞击后观察 2 / 4 秒打圈与自动回正、切换昼夜、暂停时背景音乐压低、首次手势后开始播放。
- 观察多局 AI 竞争：其余 9 艘赛艇在发车、并线与超车中不发生撞艇打圈。
- 手机竖屏：主菜单滚动、触控按住四个灯光键、HUD 不重叠。
- 运行 `node tools/screenshots.mjs` 后目视检查全部截图与海报。

---

## 12. 已知约束与后续演进方向

### 12.1 现状约束

- 纯前端单机游戏，无后端、无在线排行榜、无多人联机；历史记录只保存在当前浏览器。
- 比赛采用单圈制，首位冲线立即结束；未冲线赛艇的最终名次按「冲线瞬间 / 时限到时的已赛进度」排定，不模拟其余赛艇继续完赛。
- 3D 为 Canvas 2D 画家算法渲染：水面 / 岸线由 4 m 分段面片构成，超近特写能看到低多边形风格；不支持透明物体间的精确逐像素深度。
- 背景音乐与音效为浏览器实时合成，不同浏览器 / 设备的合成音色与音量略有差异；首次播放必须经过一次用户交互。
- 自动化测试面向桌面 Chromium 内核（Edge / Chrome）的 DevTools 协议，不覆盖 Firefox / Safari 的音色差异。

### 12.2 演进方向

- 增加多圈 / 检查点模式、幽灵回放与每日种子挑战；
- WebGL 着色器水面与更精细的摩托艇 / 骑手动画（尾流法线、反射、动态阴影）；
- 在线排行榜与可配置后端（在保持离线可玩的前提下渐进增强）；
- 手柄、体感与更多触控手势；赛道编辑器（复用极坐标样条与分块生成器）；
- 更多语言包与可切换的游戏内语言。
