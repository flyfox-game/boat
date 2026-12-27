# 逐浪 · TIDEBREAKER 实现与验证计划

> **For agentic workers:** 本计划对应一个已完成的项目（全部步骤已执行并验证）。保留 `- [x]` 勾选状态用于回溯实现顺序；如需复现，可按 Task 顺序执行每一步的验证命令。

**Goal:** 交付一个零依赖、双击 `index.html` 即可离线运行的 3D 摩托艇竞速游戏：十艇同线竞速、三档难度 × 六条非圆环左右弯赛道、动态加减速到 200 km/h、轻点小幅转向、碰撞弹开 2 个车身 + 2 s / 4 s 打圈 + 自动回正、AI 互不撞击、十套专属 logo、昼夜双模式、全程合成配乐、历史统计与海报分享。

**Architecture:** 经典脚本 + 单一 IIFE；`src/` 下 10 个编号模块按序合并为 `game.js`，`src/styles.css` 经字体 base64 替换生成 `styles.css`。`window.__TIDE__` 暴露全部关键状态与确定性模拟接口；`tests/cdp-harness.mjs` 用 Node 内置模块通过 DevTools 协议驱动本机 Edge / Chrome 跑 `file://` 页面。

**Tech Stack:** 原生经典脚本（无模块、无依赖）、Canvas 2D 软件 3D、Web Audio、DOM/CSS、`localStorage`；Node.js 内置 `node:test` + 自研 CDP 驱动。

**Spec:** `docs/superpowers/specs/2026-12-27-tidebreaker-design.md`

## Global Constraints

- 零第三方依赖、零外部资源请求，`file://` 离线直接运行必须可用。
- 仓库地址为 `https://github.com/flyfox-game/boat`（`GITHUB_URL`，保留在文档与调试接口中）；线上地址固定为 `https://boat.lucumt.info`（`SITE_URL`，用于页面顶栏「在线版」按钮、分享文案与海报页脚）。
- 源码改动位于 `src/` 与 `index.html`；每次改动后运行 `node tools/build.mjs` 生成 `game.js` / `styles.css`，再运行 `node --test tests/game.test.mjs`。
- 用户偏好（优先于技能默认）：**不执行 git init / commit / push**，各任务以“构建 + 测试通过”收尾。
- 画面、模型、音乐、音效、海报均由原生 API 实时生成，不新增图片或音频素材。

## Review Focus

- **物理与手感**：长按 `↑` 约 5.8 s 到 200 km/h 并被钳制；`↓` 与松油减速随速度增大；转向系数 `0.78 + 0.22·vN` 与轻点一步 `0.045 rad` 不被后续改动破坏（Task 2、Task 6 测试）。
- **碰撞边界**：撞边 / 撞障碍 / 撞艇都沿赛道弹开 ≥ 2 个车身（7.8 m），撞艇前后顺序由相对弧长决定、不越过终点线、不重撞；等待期间位置完全冻结（Task 6）。
- **AI 稳定性**：AI 之间不触发打圈；撞障碍弹回后能绕过同一障碍；十艇同线时 AI 前 14 s 保持发车线，静止陪跑整场 0 次撞艇、0–1 次撞障碍（Task 6、Task 7）。
- **赛道几何**：六条赛道同时具备明显左弯与右弯、6 段以上左右交替弯道、到形心半径起伏比 ≤ 0.65，且岸线最外偏移 `hw + 7.9` 小于最小曲率半径（Task 2、Task 8）。
- **logo 全链路**：10 套图案两两不同；3D 标签、导航小地图、结算名次行都使用 logo 而不是圆点；十艇同线发车时标签不互相遮挡（Task 4、Task 7、Task 8）。
- **离线与容错**：无外部请求、无未捕获异常；`localStorage` 坏数据与不可用自动降级；分享在 Clipboard / `navigator.share` 不可用时逐级回退（Task 8、Task 9）。

## 文件结构

- Create: `src/00-config.js` — 常量、难度、赛道、动态物理与转向纯函数、生态与昼夜色板、涂装、`LOGOS`、`logoSvgMarkup`、格式化与 RNG 工具。
- Create: `src/10-audio.js` — `AudioEngine`：解锁、总线、昼夜配乐调度、环境声、引擎声、全部音效。
- Create: `src/20-render.js` — `Camera3D`、`Renderer3D`、发光缓存、带 logo 的 3D 标签、速度线、`capture`、`getLogoPaths`、`drawBoatLogo`。
- Create: `src/30-models.js` — 摩托艇网格（横向 × `BOAT_WIDTH_SCALE`）、道具 / 障碍 / 浮标 / 门架模型、静态面片收集器、灯光锚点与 `submitBoat`。
- Create: `src/40-world.js` — 闭合 Catmull-Rom 中心线、等弧长重采样、`TrackGeometry`、分块场景、障碍 / 门架 / 道具生成、天空与水面渲染。
- Create: `src/50-effects.js` — 粒子池、碰撞水花、冲线彩带、柔和泡沫尾迹。
- Create: `src/60-game.js` — 状态机、动态物理与轻点转向、碰撞弹开 / 回正、候选车道 AI、赛事进程、镜头、持久化、渲染编排。
- Create: `src/65-share.js` — 历史统计、分享文案、1080×1440 战报 / 档案海报绘制。
- Create: `src/70-ui.js` — 菜单、HUD、操作灯光、logo 小地图、暂停 / 结算 / 档案 / 分享弹层。
- Create: `src/80-main.js` — 启动、resize、自适应画质、主循环、`window.__TIDE__`。
- Create: `src/styles.css`、`index.html` — 视觉系统与页面骨架。
- Create: `tools/build.mjs`、`tools/screenshots.mjs` — 零依赖构建与截图脚本。
- Create: `tests/cdp-harness.mjs`、`tests/game.test.mjs` — CDP 驱动与 13 组端到端测试。
- Create: `README.md`、`README.en.md`、`ARCHITECTURE.zh-CN.md`、`ARCHITECTURE.md`、`docs/superpowers/specs/2026-12-27-tidebreaker-design.md`、`docs/superpowers/plans/2026-12-27-tidebreaker.md`。
- Generated: `game.js`、`styles.css`、`assets/screenshots/*`、`tidebreaker-game-page.png`。

---

### Task 1: 配置、纯函数与构建脚本

**Files:**
- Create: `src/00-config.js`、`tools/build.mjs`

**Interfaces:**
- Produces：`GITHUB_URL`、`SITE_URL`（`https://boat.lucumt.info`，分享文案与海报页脚使用）、`DEFAULT_DURATION = 300`、`DURATION_MIN/MAX/STEP`、`SPIN`、`BOAT_COUNT`、`MAX_RECORDS`、`MAX_SPEED_KMH = 200`、`BOAT_RADIUS`、`BOAT_COLLIDE_DIST`、`BOAT_LENGTH`、`BOAT_HALF_LENGTH`、`BOAT_WIDTH_SCALE`、`AI_SEPARATE_DIST`、`PLAYER_PHYS`、`calcAccel / calcBrakeDecel / calcCoastDrag / calcTurnFactor`、`DIFFICULTIES`、`TRACKS`（6 条）、`BIOMES`、`THEMES`、`LIVERIES`、`LOGOS`、`logoSvgMarkup`、`formatDurationLabel`、`makeRng` 等。

- [x] 定义三档难度 `aiTop / aiLatAccel / aiWobble` 与六条 4–5 瓣极坐标赛道；半宽 22 / 21.5 / 18.5 / 18 / 15.5 / 15 m。
- [x] 定义动态物理：油门斜坡 `accelHold`、随速度衰减的加速度、随速度增强的制动与二次水阻，极速 200 km/h。
- [x] 定义转向参数 `turnRate = 0.56`、`turnFactorBase = 0.78`、`turnFactorSpeed = 0.22`、`steerTap = 0.045`，以及 `calcTurnFactor = 0.78 + 0.22·v/vMax`。
- [x] 定义艇身常量：`BOAT_LENGTH = 3.9`、`BOAT_HALF_LENGTH = 2.0`、`BOAT_WIDTH_SCALE = 0.5`、`BOAT_RADIUS = 0.45`、`BOAT_COLLIDE_DIST = 1.2`、`AI_SEPARATE_DIST = 1.55`。
- [x] 定义 10 套 `LOGOS`（surge / whale / dragon / shark / petrel / orca / flyfish / gale / flame / thunder）与 `logoSvgMarkup(id, extraClass)`。
- [x] 编写 `tools/build.mjs`：按编号合并 `src/[0-9][0-9]-*.js` 为 `game.js`（单一 IIFE），并替换 5 个字体占位符为 base64 生成 `styles.css`。
- [x] 验证：`node tools/build.mjs && node --check game.js`。

### Task 2: 赛道几何与场景构造

**Files:**
- Create: `src/40-world.js`、`src/30-models.js`、`src/50-effects.js`

**Interfaces:**
- `buildCenterline(def)`、`trackPointAtS(cl, s, lateral)`、`projectOnTrack(cl, px, pz, hintIdx)`、`TrackGeometry`（`sample / pointAt / project / maxCurvatureAhead / stats`）、`getEnv`、`drawSky`、`renderWorld`。
- `buildBoatMesh(livery)` → `{ faces, anchors, livery }`、`BOAT_ANCHORS`、`boatLocalToWorld`、`submitBoat`、`createStaticSink`、`buildObstacleModel`、`buildGate`、`buildProp`、`buildEdgeMarker`；`Effects`。

- [x] 用临时校验脚本验证六条新赛道：左右弯角度、弯道段数、最小半径 > `hw + 7.9`、非相邻路段最小间距充足（校验脚本验证后删除）。
- [x] 岸线横截面、水线泡沫、4 列水面、浮标、生态道具、起终点门与三座分段门写入 16 m 分块。
- [x] 障碍按 `frac = 0.16 + ((k+0.5)/n)·0.78 ± jitter`、`lateral = side·hw·(0.14…0.36)` 生成，三类半径 2.0 / 1.6 / 1.85。
- [x] `buildBoatMesh.add()` 入口统一 `x × BOAT_WIDTH_SCALE`，灯光锚点、手臂、车把、尾迹偏移（±0.24 m）同步减半。
- [x] 云朵合并为单路径、泡沫尾迹改为柔和精灵、发光贴图按颜色缓存以控制绘制开销。
- [x] 验证：`TrackGeometry.stats` 输出六条赛道长度 / 最小半径 / 急弯占比 / 分块数；第 03、06 组测试覆盖。

### Task 3: 软件 3D 渲染器与 logo 绘制

**Files:**
- Create: `src/20-render.js`

**Interfaces:**
- `Camera3D`（`setLookAt / worldToScreen / dirToScreen / horizonY`）、`Renderer3D`（`beginFrame / addPolyFlat / addGlow / addSprite / addLabel / flush / drawSpeedLines / capture`）。
- `getLogoPaths(id)`、`drawBoatLogo(ctx, id, cx, cy, r, opts)`；`addLabel` 接受 `logo` 选项并在底板左端绘制徽章。

- [x] 透视投影、单平面近裁剪、屏幕外剔除、平均深度排序、`seam` 描边、加色发光精灵、3D 标签、高速速度线、JPEG 快照。
- [x] `drawBoatLogo` 使用 `Path2D` 缓存 10 套矢量图案；缩放正确、支持描边圆环（小地图玩家高亮）。
- [x] 验证：第 02 组渲染数据差异、截图目视、10 套 logo 大图检查。

### Task 4: 音频引擎

**Files:**
- Create: `src/10-audio.js`

**Interfaces:**
- `AudioEngine`：`ensureContext / unlock / setMuted / setMood / setScene / setPaused / play* / setEngine / debugInfo / getLevel`，`sfxLog` 记录每次音效名称与参数。

- [x] `master → DynamicsCompressor → Analyser → destination`，下分 `musicBus / sfxBus / engineBus`。
- [x] 昼夜两套 16 步配乐（112 / 96 BPM）前瞻调度；暂停压低到 0.11 但继续调度；静音只改主增益。
- [x] 海浪环境声、随速度 / 油门 / 打转变化的引擎声；倒计时、撞边 / 障碍 / 艇、旋转结束、超车、逆行、冲线、点击音效。
- [x] 验证：第 04、11 组测试（电平、调度推进、暂停压低、静音）。

### Task 5: 游戏核心 — 状态机、物理、碰撞弹开与回正

**Files:**
- Create: `src/60-game.js`（前半：状态机、物理、碰撞、弹开、回正、赛事进程、持久化、镜头、渲染编排）

**Interfaces:**
- `Game`：`startRace / skipCountdown / beginPlaying / pause / resume / toMenu / setPlayerInput / debugSimulate / frame / render / getState / getNavigationInfo / getGeo`；`triggerSpin`、`_placeBoatAt`、`knockBackFromObstacle`、`separateBoatsAlongTrack`、`resolveCollisions`、`checkFinish`、`finishRace`、`computeStandings`。

- [x] 同线起跑：`startHalf = hw − 2.05`，10 槽位，玩家槽 4，AI 槽 `[0,1,2,3,5,6,7,8,9]`，`s = 0`、`raceDist = 0`。
- [x] 动态加减速与轻点转向：新按下追加 `tapSteer`，按住 `steer × turnRate × turnFactor × dt`，松手回零。
- [x] 撞边钳制到距边缘 7.8 m；撞障碍 `knockBackFromObstacle`（向后 + 靠中线错开 `r + 2.3 m`，净距 ≥ 7.8 m，`raceDist` 回退）；撞艇 `separateBoatsAlongTrack`（中心距 12.3 m，前后顺序由 `rel` 决定，钳制 `[0, L − 0.8]`）。
- [x] 打圈分支：位置冻结、持续旋转、速度 / 转向 / 灯光清零；结束时艇首对齐切线，玩家镜头与 AI 车道 / 恢复同步重置。
- [x] 震屏衰减 `cs.shake -= dt·(2.8 + cs.shake·3.2)`（暂停时不衰减），正常行驶为 0。
- [x] 渲染编排：只给最近 5 艘 AI 加 3D 标签并按横向顺序上下错行 `dy = (i % 2) × −23`；结束 0.32 s 后捕获 960×600 JPEG 快照。
- [x] 验证：第 04、05、06、08 组测试。

### Task 6: AI 控制器与互不撞击

**Files:**
- Modify: `src/60-game.js`（`computeAI`、`resolveCollisions`）

**Interfaces:**
- `computeAI(b, dt)`：追赶系数、车道意图、候选横向位置评分、迟滞平滑、速度约束、期望偏航角速度归一化转向、弯道限速。

- [x] 候选：`baseLat / curLat / chosenLat` ±1.65·d、25 点网格、绕障线 `o.lat ± (r + 2.25 / 2.65)`、邻艇空位 `±1.7 / ±3.4`；障碍需求 `r + 2.2`，赛艇需求慢车 2.0 / 正常 1.55。
- [x] 转向：`maxYawRate = max(0.2, 0.56·calcTurnFactor(v, maxSpeed))`；`wantYawRate = 2v·sin(diff)/max(4, look) + clamp(eLat·0.35, ±0.16)`；`steer = clamp(want / maxYawRate, ±1)`。
- [x] 弯道限速：`vSteer = 0.4368 / (k − 0.002218)`，`vLat = sqrt(0.92·latAccel / k)`，`vCorner = min(vLat, vSteer·0.96)`。
- [x] 障碍收油判定使用 `bestLat`（规划器最终走线）而非过渡中的 `desiredLat`，避免变道途中低速爬行。
- [x] AI–AI 只做柔性分离（1.55 m），不触发 `triggerSpin`；`aiPairContacts` 计数。
- [x] 回归修复：撞障碍弹回落点靠中线错开 `r + 2.3 m`，解决火山回廊 1218 m 处与 1308 m 警戒桩夹道导致的“每 4.6 s 重复撞同一障碍”循环。
- [x] 验证：六条赛道静止陪跑 0 撞艇、0 障碍 / 边缘（撞障碍落点修正后）；外置自动驾驶六条赛道 0 碰撞夺冠（晨湾 61.3 s、珊瑚 63.6 s、翡翠 92.1 s、红树林 89.6 s、熔岩 112.8 s、风暴 106.2 s）；第 07 组测试。

### Task 7: 界面层 — 菜单、HUD、灯光、logo 小地图、结算、档案与分享

**Files:**
- Create: `index.html`、`src/70-ui.js`、`src/65-share.js`、`src/styles.css`、`src/80-main.js`

**Interfaces:**
- `UI`：`init / syncHUD / handleGameEvent / applyGameToUI / showCountdown / showResult / openHistory / renderHistory / openShare / closeShare / drawMinimap / updateLights`。
- `computeHistoryStats / buildShareText / renderShareCard / createShareCanvas / loadShareImage / canvasToBlob / posterFileName`。
- `window.__TIDE__`：`game / audio / ui / renderer / effects / config / share / logoSvgMarkup / drawBoatLogo / getState / getGeo / getNavigationInfo / startRaceNow / teleportBoat / setBoatSpeed / getBoatMesh / forceSpin / debugSimulate / addTestRecord / getEventLog`。

- [x] 主菜单：难度三钮、2 张赛道缩略图卡片、时限 − / + 与预设、鸣笛出发；`Enter / 1 2 3 / [ ] / H / N / M` 快捷键；设置持久化。
- [x] HUD：名次、计时、导航小地图（AI 与玩家均用 `drawBoatLogo` 徽章；玩家半径 13 + 白环 + 呼吸光环 + 朝向指针）、速度 `/ 200 km/h`、四键灯光面板、打圈横幅（含“弹开 2 个车身与自动回正”文案）、观察员提示。
- [x] 结算：10 行名次均带 `logoSvgMarkup(s.id, 'team-logo--row')`；分享 / 档案 / 再战按钮与键盘流程。
- [x] 分享：1080×1440 战报与档案海报、快照嵌入与兜底、复制（Clipboard → `execCommand` → 提示）、保存 PNG、系统分享回退链。
- [x] 响应式：1240 / 980 / 800 / 560 px 断点与短屏适配；手机端 HUD 不重叠、触控灯光键可用。
- [x] 验证：第 01、02、03、04、08–12 组测试与截图目视。

### Task 8: 端到端测试

**Files:**
- Create: `tests/cdp-harness.mjs`、`tests/game.test.mjs`

- [x] CDP 驱动：探测 Edge / Chrome、无头启动、`evaluate / waitFor / screenshot / keyDown / keyUp / press / click / setViewport`、下载目录、错误与请求收集。
- [x] 13 组测试：离线与零依赖；昼夜；难度 / 赛道 / 时限（含非圆环与左右弯断言）；同线起跑与操控（含轻点转向逐帧断言）；动态物理 200 km/h；碰撞惩罚（2 s / 4 s、2 车身弹开、自动回正、网格半宽 0.40 m、3D 标签 logo、震屏归零）；AI 互不撞击（直接重叠、弹回恢复回归、两条困难赛道整场陪跑）；结束条件与 10 套结算 logo；历史统计；分享；暂停 / 静音 / 全程音乐；手机竖屏；全程无异常。
- [x] 验证：`node --test tests/game.test.mjs` → 13/13 通过（约 100 秒）。

### Task 9: 截图与文档

**Files:**
- Create: `tools/screenshots.mjs`、`README.md`、`README.en.md`、`ARCHITECTURE.zh-CN.md`、`ARCHITECTURE.md`、`docs/superpowers/specs/2026-12-27-tidebreaker-design.md`、`docs/superpowers/plans/2026-12-27-tidebreaker.md`

- [x] 截图脚本：菜单昼 / 夜、倒计时、白天竞速、黑夜右转、熔岩回廊黑夜、自动驾驶真实完赛产出的结算 / 分享 / 海报 / 档案，以及根目录主图；自动驾驶改用候选走线评分 + 纯追踪轻点转向 + 弯前收油，输出冠军 61.3 s / 0 次打转 / 199 km/h。
- [x] 中英文 README 与两份架构文档同步：转向模型、碰撞弹开算法、新赛道数据、AI 参数、logo、调试接口、测试覆盖、截图与构建统计。
- [x] `docs/superpowers/` 设计文档与实现计划（记录九项追加需求的设计演进）。
- [x] 删除临时校验脚本（`tools/_trackcheck.mjs`），确认无 `node_modules` / `package.json` 残留。
- [x] 文档补充线上访问地址 <https://boat.lucumt.info>（GitHub Pages 分支部署 + `CNAME` + `.nojekyll`，备用 <https://flyfox-game.github.io/boat/>），移除自定义 Actions 工作流。

### Task 10: 最终验证清单

- [x] `node tools/build.mjs` → `game.js` 272.5 KB（10 个模块）、`styles.css` 1,673.3 KB。
- [x] `node --check game.js` 通过。
- [x] `node --test tests/game.test.mjs` 13/13 通过。
- [x] 分享文案末行与战报 / 档案海报页脚地址由仓库地址改为线上地址 `https://boat.lucumt.info`，并重新生成 `share.png` / `share-poster.png` 等截图；游戏内顶栏按钮的 `href`（及 `aria-label` / `title`）同步改为线上地址，按钮文字改为「在线版」、图标改为地球（沿用 `#githubLink` 标识与 `.github-link` 样式）。
- [x] `node tools/screenshots.mjs` 无错误输出，截图与海报已更新。
- [x] 应用户要求提交并推送至 <https://github.com/flyfox-game/boat>（`main` 分支，提交者为 `lucumt`），GitHub Pages 已发布线上版 <https://boat.lucumt.info>。
