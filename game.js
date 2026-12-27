/* ==========================================================================
   逐浪 · TIDEBREAKER — 合并后的游戏脚本（经典脚本，无模块、无第三方依赖）
   纯原生 JavaScript + Canvas 2D 软件 3D 渲染 + Web Audio API 实时合成音频。
   本文件由 src/ 源码合并生成；修改源码后运行 node tools/build.mjs 重新生成。
   直接双击 index.html 即可离线运行，无需构建或联网。
   ========================================================================== */
(function () {
  'use strict';

  /* ───────────── 00-config.js ───────────── */
/* ==========================================================================
   00-config.js — 全局常量、赛道定义、物理参数、难度、昼夜与生态色板
   ========================================================================== */

const GAME_NAME_ZH = '逐浪';
const GAME_NAME_EN = 'TIDEBREAKER';
// 源码仓库地址：保留为文档与调试接口中的仓库常量（页面顶栏 GitHub 按钮已改为指向 SITE_URL）
const GITHUB_URL = 'https://github.com/flyfox-game/boat';
// 线上地址（GitHub Pages 自定义域名）：顶栏 GitHub 按钮的 href、分享文案末行与海报页脚都使用它
const SITE_URL = 'https://boat.lucumt.info';
const SHARE_HASHTAG = '#Tidebreaker #逐浪';

const STORAGE_KEYS = {
  prefs: 'tidebreaker-prefs-v1',
  records: 'tidebreaker-history-v1',
};

const DEFAULT_DURATION = 300;       // 默认比赛时限：5 分钟（秒）
const DURATION_MIN = 60;            // 最短 1 分钟
const DURATION_MAX = 900;           // 最长 15 分钟
const DURATION_STEP = 60;
const DURATION_PRESETS = [120, 180, 300, 480, 600];

const BOAT_COUNT = 10;
const MAX_RECORDS = 60;

// 碰撞惩罚：撞边 / 撞障碍原地打圈 2 秒；撞其他赛艇原地打圈 4 秒
const SPIN = {
  EDGE: 2.0,
  OBSTACLE: 2.0,
  BOAT: 4.0,
  IMMUNITY: 1.2,       // 旋转结束后的短暂保护，避免连续触发
  RATE: 10.5,          // 原地打圈的角速度（弧度 / 秒）
};

// 赛艇尺寸：长度约 3.9 m，宽度已缩短为原来的一半（艇体最宽约 0.8 m）
const BOAT_LENGTH = 3.9;            // 艇身长度（m），“两个车身” = 7.8 m
const BOAT_HALF_LENGTH = 2.0;       // 艇身半长（用于计算撞后分离距离）
const BOAT_WIDTH_SCALE = 0.5;       // 艇体横向缩放：所有摩托艇宽度缩短一半
const BOAT_RADIUS = 0.45;           // 艇体半宽基准（碰撞 / 贴边判定）
const BOAT_COLLIDE_DIST = 1.2;      // 玩家与 AI 赛艇中心碰撞距离（m）
const AI_SEPARATE_DIST = 1.55;      // 其余 9 艘 AI 之间的柔性安全间距（m）

// 玩家摩托艇物理（单位：米、秒；1 m/s = 3.6 km/h；最高速度 200 km/h）
// 加速与减速都按“当前速度”动态计算：
//   · 按住加速键越久，油门越深、速度越快；速度越高，加速度越小，最终稳定在 200 km/h；
//   · 松开后按当前速度的水阻自然减速；按住减速键时，制动减速度也随当前速度变化。
const MAX_SPEED_KMH = 200;
const PLAYER_PHYS = {
  maxSpeed: MAX_SPEED_KMH / 3.6,   // ≈ 55.56 m/s
  maxSpeedKmh: MAX_SPEED_KMH,
  accelBase: 17.5,                 // 低速基础加速度（m/s²）
  accelFloor: 0.72,                // 刚按下加速键时的油门比例
  accelHoldRamp: 2.6,              // 长按加速键后油门由 0.72 线性升至 1.0 的秒数
  accelSpeedFalloff: 0.78,         // 高速时加速度的衰减幅度
  accelFalloffExp: 1.5,            // 衰减曲线指数
  brakeBase: 12.5,                 // 减速基础减速度
  brakeDynamic: 21,                // 随速度增加的动态制动力
  brakeExp: 0.85,                  // 制动力随速度变化的指数
  coastDrag: 2.6,                  // 松油门后的基础水阻
  coastQuad: 9.5,                  // 高速时的二次水阻项
  coastExp: 1.6,
  turnRate: 0.56,                  // 按住方向键时的最大偏航角速度（弧度 / 秒，约 32°/s）
  turnFactorBase: 0.78,            // 低速转向系数
  turnFactorSpeed: 0.22,           // 随速度提升的转向系数
  steerTap: 0.045,                 // 每次新按下左 / 右方向键额外转动的一小步（弧度，约 2.6°）
};

// 动态加速 / 减速纯函数（便于测试与复用）
function calcAccel(v, vMax, accelHold) {
  const vN = clamp(v / vMax, 0, 1);
  const throttle = PLAYER_PHYS.accelFloor + (1 - PLAYER_PHYS.accelFloor) * clamp(accelHold / PLAYER_PHYS.accelHoldRamp, 0, 1);
  return PLAYER_PHYS.accelBase * (1 - PLAYER_PHYS.accelSpeedFalloff * Math.pow(vN, PLAYER_PHYS.accelFalloffExp)) * throttle;
}
function calcBrakeDecel(v, vMax) {
  const vN = clamp(v / vMax, 0, 1);
  return PLAYER_PHYS.brakeBase + PLAYER_PHYS.brakeDynamic * Math.pow(vN, PLAYER_PHYS.brakeExp) + PLAYER_PHYS.coastDrag * 0.55;
}
function calcCoastDrag(v, vMax) {
  const vN = clamp(v / vMax, 0, 1);
  return PLAYER_PHYS.coastDrag + PLAYER_PHYS.coastQuad * Math.pow(vN, PLAYER_PHYS.coastExp);
}
function calcTurnFactor(v, vMax) {
  return clamp(PLAYER_PHYS.turnFactorBase + PLAYER_PHYS.turnFactorSpeed * clamp(v / vMax, 0, 1.15), PLAYER_PHYS.turnFactorBase, 1);
}

const DIFFICULTIES = {
  easy: {
    id: 'easy', labelZh: '简单', labelEn: 'EASY',
    descZh: '宽阔水道 · 左右缓弯', descEn: 'Wide channels, alternating sweepers',
    aiTop: [0.79, 0.85], aiLatAccel: 16.5, aiWobble: 0.85,
    trackTagZh: '2 条宽湾赛道', trackTagEn: '2 wide lagoon courses',
  },
  medium: {
    id: 'medium', labelZh: '中等', labelEn: 'MEDIUM',
    descZh: '左右连弯 · 浮标与礁石', descEn: 'Linked left–right bends and reef markers',
    aiTop: [0.87, 0.93], aiLatAccel: 21.5, aiWobble: 0.5,
    trackTagZh: '2 条峡湾赛道', trackTagEn: '2 fjord circuit courses',
  },
  hard: {
    id: 'hard', labelZh: '困难', labelEn: 'HARD',
    descZh: '急弯回旋 · 九艇紧咬', descEn: 'Tight left–right bends, relentless rivals',
    aiTop: [0.94, 0.995], aiLatAccel: 27, aiWobble: 0.28,
    trackTagZh: '2 条险峡赛道', trackTagEn: '2 narrow gauntlet courses',
  },
};

const DIFFICULTY_ORDER = ['easy', 'medium', 'hard'];

// 六条赛道：每条赛道由极坐标控制点经闭合 Catmull-Rom 样条与等弧长重采样生成。
// 半径缩放（baseRadius）与弯折深度（radial）决定长度与曲率：简单宽缓、中等连续弯、困难急弯窄道。
const TRACKS = [
  {
    id: 'sunrise-cove',
    difficulty: 'easy',
    nameZh: '晨湾环线', nameEn: 'SUNRISE COVE',
    biome: 'coral',
    halfWidth: 22,
    baseRadius: 470, scaleX: 1.1, scaleZ: 0.9, rotation: 0.2,
    radial: [1.216, 1.091, 0.892, 0.781, 0.851, 1.044, 1.2, 1.192, 1.025, 0.838, 0.784, 0.909, 1.108, 1.219, 1.149, 0.956, 0.8, 0.808, 0.975, 1.162],
    obstacleCount: 12,
    characterZh: '三湾相连的宽阔水道：左右弯交替、节奏舒缓，适合熟悉轻点转向与 200 km/h 加速',
    characterEn: 'A broad three-bay circuit with alternating left and right sweepers — ideal for learning gentle tap steering and 200 km/h acceleration.',
    difficultyZh: '简单', difficultyEn: 'EASY',
    tagZh: '三湾回环',
  },
  {
    id: 'coral-lagoon',
    difficulty: 'easy',
    nameZh: '珊瑚潟湖', nameEn: 'CORAL LAGOON',
    biome: 'coral',
    halfWidth: 21.5,
    baseRadius: 480, scaleX: 1.12, scaleZ: 0.88, rotation: 0.42,
    radial: [1.153, 1.002, 0.849, 0.904, 1.092, 1.153, 1.002, 0.849, 0.904, 1.092, 1.153, 1.002, 0.849, 0.904, 1.092, 1.153, 1.002, 0.849, 0.904, 1.092],
    obstacleCount: 14,
    characterZh: '四瓣珊瑚潟湖，左右弯成对交替，水域宽阔、视野通透',
    characterEn: 'A four-lobed coral lagoon with paired left–right bends, wide water and open sight lines.',
    difficultyZh: '简单', difficultyEn: 'EASY',
    tagZh: '四瓣潟湖',
  },
  {
    id: 'emerald-fjord',
    difficulty: 'medium',
    nameZh: '翡翠峡湾', nameEn: 'EMERALD FJORD',
    biome: 'fjord',
    halfWidth: 18.5,
    baseRadius: 555, scaleX: 1.06, scaleZ: 0.94, rotation: 0.35,
    radial: [1.287, 1.004, 0.716, 0.82, 1.173, 1.287, 1.004, 0.716, 0.82, 1.173, 1.287, 1.004, 0.716, 0.82, 1.173, 1.287, 1.004, 0.716, 0.82, 1.173],
    obstacleCount: 20,
    characterZh: '连续九次左右换向的峡湾弯道，松林与峭壁夹道，需要提前收油',
    characterEn: 'Nine alternating left and right turns between pine ridges and cliffs — lift off early.',
    difficultyZh: '中等', difficultyEn: 'MEDIUM',
    tagZh: '左右连弯',
  },
  {
    id: 'mangrove-maze',
    difficulty: 'medium',
    nameZh: '红树林迷宫', nameEn: 'MANGROVE MAZE',
    biome: 'fjord',
    halfWidth: 18,
    baseRadius: 550, scaleX: 1.07, scaleZ: 0.93, rotation: 0.25,
    radial: [1.182, 0.944, 0.818, 1.056, 1.182, 0.944, 0.818, 1.056, 1.182, 0.944, 0.818, 1.056, 1.182, 0.944, 0.818, 1.056, 1.182, 0.944, 0.818, 1.056],
    obstacleCount: 22,
    characterZh: '五瓣回环、十一次左右换向，弯心内外线频繁变化，浮标与沉木密布',
    characterEn: 'A five-lobed loop with eleven alternating bends that constantly change the racing line, dotted with buoys and driftwood.',
    difficultyZh: '中等', difficultyEn: 'MEDIUM',
    tagZh: '五瓣回环',
  },
  {
    id: 'volcano-gauntlet',
    difficulty: 'hard',
    nameZh: '熔岩回廊', nameEn: 'VOLCANO GAUNTLET',
    biome: 'volcano',
    halfWidth: 15.5,
    baseRadius: 585, scaleX: 1.06, scaleZ: 0.94, rotation: 0.25,
    radial: [1.252, 0.936, 0.748, 1.064, 1.252, 0.936, 0.748, 1.064, 1.252, 0.936, 0.748, 1.064, 1.252, 0.936, 0.748, 1.064, 1.252, 0.936, 0.748, 1.064],
    obstacleCount: 30,
    characterZh: '十一次急弯左右回旋，贴着玄武岩壁穿过火山口，考验点按转向与制动',
    characterEn: 'Eleven tight left and right turns wrap around basalt walls through the caldera — tap steering and braking are everything.',
    difficultyZh: '困难', difficultyEn: 'HARD',
    tagZh: '急弯回旋',
  },
  {
    id: 'storm-strait',
    difficulty: 'hard',
    nameZh: '风暴海峡', nameEn: 'STORM STRAIT',
    biome: 'storm',
    halfWidth: 15,
    baseRadius: 575, scaleX: 1.12, scaleZ: 0.9, rotation: 0.5,
    radial: [1.223, 0.848, 0.777, 1.152, 1.223, 0.848, 0.777, 1.152, 1.223, 0.848, 0.777, 1.152, 1.223, 0.848, 0.777, 1.152, 1.223, 0.848, 0.777, 1.152],
    obstacleCount: 32,
    characterZh: '最窄的风暴水道，左右急弯叠加密集残骸，出弯立即迎来下一次换向',
    characterEn: 'The narrowest storm channel: tight left and right bends stacked with wrecks — one exit leads straight into the next change of direction.',
    difficultyZh: '困难', difficultyEn: 'HARD',
    tagZh: '风暴窄道',
  },
];

const BIOMES = {
  coral: {
    day: {
      bankTop: '#efd7a3', bankSlope: '#d2a067', bankLow: '#f5e6c4', cliff: '#94684a',
      trunk: '#8a5a34', leaf1: '#1c9860', leaf2: '#3cc47b', leaf3: '#127353',
      accent1: '#ff5a36', accent2: '#ffd447', accent3: '#18b7c9',
      waterDeep: '#087c9b', waterMid: '#16a9ba', waterHi: '#8cece3', foam: '#f8fffe',
      rock: '#8a7b6c', rockDark: '#5b524a', wood: '#a97645', misc: '#f7efe0',
    },
    night: {
      bankTop: '#29445c', bankSlope: '#1b3248', bankLow: '#427386', cliff: '#102434',
      trunk: '#182a38', leaf1: '#0d5d55', leaf2: '#158379', leaf3: '#083f43',
      accent1: '#ff7c5f', accent2: '#ffe29a', accent3: '#48e6dc',
      waterDeep: '#031a34', waterMid: '#062d4e', waterHi: '#1f7b93', foam: '#a9e9ed',
      rock: '#283b4e', rockDark: '#121f2c', wood: '#273645', misc: '#b8d7dd',
    },
    props: ['palm', 'palm', 'palm', 'umbrella', 'hut', 'rock', 'palm', 'rock'],
    landmark: 'lighthouse',
  },
  fjord: {
    day: {
      bankTop: '#6ea85c', bankSlope: '#7d8b70', bankLow: '#c7d6a4', cliff: '#586966',
      trunk: '#5c4531', leaf1: '#1c6f4e', leaf2: '#2e9165', leaf3: '#124f3e',
      accent1: '#f2b84b', accent2: '#e9f5ff', accent3: '#3cc9a8',
      waterDeep: '#0a6777', waterMid: '#169698', waterHi: '#93e6d2', foam: '#f3fffb',
      rock: '#7e8b89', rockDark: '#4a5758', wood: '#7a5d42', misc: '#dfe9df',
    },
    night: {
      bankTop: '#1d4348', bankSlope: '#1b303a', bankLow: '#39656a', cliff: '#0e2029',
      trunk: '#152329', leaf1: '#0c4d43', leaf2: '#147066', leaf3: '#073432',
      accent1: '#ffd06e', accent2: '#bfe9ff', accent3: '#4bf0cc',
      waterDeep: '#03172c', waterMid: '#06293f', waterHi: '#1b7080', foam: '#aff0e9',
      rock: '#263c44', rockDark: '#101f27', wood: '#26333a', misc: '#a9d0d5',
    },
    props: ['pine', 'pine', 'pine', 'rock', 'pine', 'hut', 'rock', 'pine'],
    landmark: 'lighthouse',
  },
  volcano: {
    day: {
      bankTop: '#4a393b', bankSlope: '#392d33', bankLow: '#6d4b3f', cliff: '#251f27',
      trunk: '#2b2225', leaf1: '#5e382a', leaf2: '#7a4a30', leaf3: '#3a2420',
      accent1: '#ff6a2a', accent2: '#ffcf5a', accent3: '#ff8b3d',
      waterDeep: '#143c59', waterMid: '#1d5b74', waterHi: '#73b9c4', foam: '#e6f2f0',
      rock: '#4c4146', rockDark: '#282227', wood: '#4a352b', misc: '#9b8a82',
    },
    night: {
      bankTop: '#2a2030', bankSlope: '#1c1622', bankLow: '#53333a', cliff: '#100c15',
      trunk: '#160f14', leaf1: '#4a1d1a', leaf2: '#6a2a1c', leaf3: '#2a1214',
      accent1: '#ff7a30', accent2: '#ffe08a', accent3: '#ff9a45',
      waterDeep: '#070c28', waterMid: '#10183f', waterHi: '#473a7c', foam: '#e9c9bb',
      rock: '#2d2433', rockDark: '#140f1b', wood: '#221922', misc: '#d6a586',
    },
    props: ['torch', 'rock', 'deadTree', 'rock', 'torch', 'rock', 'deadTree', 'stone'],
    landmark: 'torchTower',
  },
  storm: {
    day: {
      bankTop: '#758789', bankSlope: '#5f6f72', bankLow: '#b5c3c0', cliff: '#3f4d51',
      trunk: '#4a3b31', leaf1: '#32585c', leaf2: '#467175', leaf3: '#234145',
      accent1: '#ff5a48', accent2: '#f4e3b2', accent3: '#7bd6e0',
      waterDeep: '#0b455f', waterMid: '#176a84', waterHi: '#a7d9de', foam: '#eff9f9',
      rock: '#778486', rockDark: '#465255', wood: '#665244', misc: '#cfd9d8',
    },
    night: {
      bankTop: '#203744', bankSlope: '#172933', bankLow: '#365562', cliff: '#0b1922',
      trunk: '#161f26', leaf1: '#0f3d4a', leaf2: '#165566', leaf3: '#082a35',
      accent1: '#ff705c', accent2: '#ffeab8', accent3: '#7ff0ea',
      waterDeep: '#03162c', waterMid: '#06263e', waterHi: '#246b82', foam: '#bfe9ee',
      rock: '#253744', rockDark: '#101d27', wood: '#25313b', misc: '#a9c4cd',
    },
    props: ['flag', 'rock', 'driftwood', 'pine', 'rock', 'flag', 'driftwood', 'rock'],
    landmark: 'lighthouse',
  },
};

// 昼夜天空 / 光照 / 雾气调色板（sRGB）
const THEMES = {
  day: {
    skyTop: '#156fae', skyMid: '#4fb8da', skyHorizon: '#ffdfb0',
    sun: '#fff7dc', sunGlow: '#ffcc75', sunDir: [0.42, 0.46, 0.62],
    cloud: '#ffffff', cloudShade: '#cfe6ee',
    fog: '#bfe5e3', fogStart: 50, fogEnd: 178,
    ambient: 0.66, diffuse: 0.55, lightDir: [0.42, 0.78, 0.46],
    seaFar: '#4fb3c4', seaNear: '#0f8fa5',
    starAlpha: 0, glowAlpha: 0.25, hudMood: 'day',
  },
  night: {
    skyTop: '#020612', skyMid: '#081a36', skyHorizon: '#1a3157',
    sun: '#f5f2df', sunGlow: '#9fc7ff', sunDir: [-0.38, 0.42, 0.64],
    cloud: '#31445f', cloudShade: '#18253c',
    fog: '#0b1b30', fogStart: 44, fogEnd: 164,
    ambient: 0.58, diffuse: 0.36, lightDir: [-0.35, 0.72, -0.4],
    seaFar: '#12294b', seaNear: '#05182f',
    starAlpha: 1, glowAlpha: 1, hudMood: 'night',
  },
};

// 十艘赛艇涂装（0 号为玩家）
const LIVERIES = [
  { primary: '#ff5a36', secondary: '#fff6ea', accent: '#ffd447', suit: '#1b2730', helmet: '#fff6ea', nameZh: '你', nameEn: 'YOU', tag: 'YOU' },
  { primary: '#2f7df6', secondary: '#eef5ff', accent: '#8fd3ff', suit: '#15253d', helmet: '#eef5ff', nameZh: '蓝鲸', nameEn: 'BLUE WHALE', tag: '01' },
  { primary: '#11b588', secondary: '#effff9', accent: '#b9ffe6', suit: '#12302b', helmet: '#f6fffb', nameZh: '蛟龙', nameEn: 'DRAGON', tag: '02' },
  { primary: '#8a5cf6', secondary: '#f4efff', accent: '#d5c4ff', suit: '#241a3f', helmet: '#f4efff', nameZh: '白鲨', nameEn: 'GREAT WHITE', tag: '03' },
  { primary: '#e24b9a', secondary: '#fff0f7', accent: '#ffbfdc', suit: '#371b2b', helmet: '#fff0f7', nameZh: '海燕', nameEn: 'PETREL', tag: '04' },
  { primary: '#f0c62e', secondary: '#2a2c30', accent: '#ffe98a', suit: '#2b2a20', helmet: '#2a2c30', nameZh: '虎鲸', nameEn: 'ORCA', tag: '05' },
  { primary: '#7fbf2a', secondary: '#f7ffe9', accent: '#d8ff9a', suit: '#22311a', helmet: '#f7ffe9', nameZh: '飞鱼', nameEn: 'FLYING FISH', tag: '06' },
  { primary: '#12b4d6', secondary: '#effbff', accent: '#9eefff', suit: '#12303a', helmet: '#effbff', nameZh: '疾风', nameEn: 'GALE', tag: '07' },
  { primary: '#e0433a', secondary: '#fff1ed', accent: '#ffb4a6', suit: '#3a1c1a', helmet: '#fff1ed', nameZh: '赤焰', nameEn: 'CRIMSON', tag: '08' },
  { primary: '#75879c', secondary: '#f4f7fb', accent: '#c8d6e6', suit: '#1e2833', helmet: '#f4f7fb', nameZh: '雷鸟', nameEn: 'THUNDER', tag: '09' },
];

// 十支赛艇的专属队徽（24×24 视图框的矢量图形；同时用于 SVG 排名列表、导航小地图与 3D 标签）
const LOGOS = [
  { key: 'surge', ink: '#ffffff', paths: [
    'M12 2.6l5.6 6.6h-3.5v3.9H9.9v-3.9H6.4z',
    'M2.4 15.2c2.2-2.6 4.4-2.6 6.6 0s4.4 2.6 6.6 0 4.3-2.6 6 0v3.1c-1.7-2.2-3.7-2.2-6 0s-4.4 2.2-6.6 0-4.4-2.2-6.6 0z',
  ] },
  { key: 'whale', ink: '#ffffff', paths: [
    'M12 14.6c-3.3 0-6-2.3-6.9-5.6 1.9.6 3.4 1.9 4.2 3.6.2-2.3 1.1-4.6 2.7-6.5 1.7 1.9 2.5 4.2 2.7 6.5.8-1.7 2.3-3 4.2-3.6-.9 3.3-3.6 5.6-6.9 5.6z',
    'M10.4 14.8h3.2v5.1c0 1.1-.7 1.9-1.6 1.9s-1.6-.8-1.6-1.9z',
    'M11.6 5.9c.8-1.5 2-2.6 3.7-3.1-.8 1.1-1.1 2.2-.9 3.1z',
  ] },
  { key: 'dragon', ink: '#062019', paths: [
    'M4.8 20c-.2-3.7 2.7-4.7 5.6-5.4 2.5-.6 4.2-1.4 4.2-3.2 0-1.6-1.3-2.6-3.1-2.6-1.5 0-2.5.6-3.2 1.7l-3-1.5c1.2-2.2 3.5-3.6 6.6-3.6 4 0 6.8 2.4 6.8 6 0 3.7-2.8 5.6-6.2 6.3-1.7.4-2.8.8-2.8 2.3z',
    'M15.6 3.4l3.8-.9-1.6 3.3z',
    'M6 3.2c1.8.2 3.2 1 4.2 2.4l-2.6 1.2C6.9 5.6 6.2 4.6 6 3.2z',
  ] },
  { key: 'shark', ink: '#ffffff', paths: [
    'M12 2.8c3.4 3.4 5.2 7.4 5.8 11H6.2C6.8 10.2 8.6 6.2 12 2.8z',
    'M2.6 17c2.4-1.9 4.8-1.9 7.2 0s4.8 1.9 7.2 0 3.6-1.5 3.6-1.5v3.2c-1.2.5-2.4.9-3.6.9-2.4 0-4.8-.8-7.2-2.1-2.4 1.3-4.8 2.1-7.2 2.1-1.2 0-2.4-.4-3.6-.9v-3.2s1.2-.4 3.6 1.5z',
  ] },
  { key: 'petrel', ink: '#ffffff', paths: [
    'M2.4 13.4c3.6-.2 6.3-1.7 8.2-4.6L12 6.8l1.4 2c1.9 2.9 4.6 4.4 8.2 4.6-2.8 1.8-5.5 2.4-8.1 1.6L12 18.6l-1.5-3.6c-2.6.8-5.3.2-8.1-1.6z',
    'M12 3.2l1.9 2.6h-3.8z',
  ] },
  { key: 'orca', ink: '#231a06', paths: [
    'M3.2 14.6c1.3-3.8 4.5-6 8.5-6.1-.2-2 .7-3.9 2.6-5.2-.1 1.8.3 3.2 1.3 4.1 1.8.6 3.3 1.8 4.3 3.5-2 .2-3.7.1-5-.3-.8 2.3-2.8 4-5.7 4.6-1.8.4-4.8.6-6-.6z',
    'M18.6 14.1l3.2-2.5-.7 4 2 2.4-3.6-.9z',
  ] },
  { key: 'flyfish', ink: '#0c240b', paths: [
    'M3.8 13.2c2.8-3.2 6.3-4.4 10.4-3.7L18.2 5c.8 2.6.3 5-1.3 7.2l3.6 2-4 .6-1.1 3-2.9-2.5c-3.4.5-6.3-.2-8.7-2.1z',
    'M4 13.2L1.4 10l.9 3.2-1.1 3.4z',
    'M10.4 10.6l4.2-3.7 1.1 4.4z',
  ] },
  { key: 'gale', ink: '#04202a', paths: [
    'M2.6 7.6h12c1.8 0 3-1 3-2.5S16.5 2.6 15 2.6c-1.3 0-2.3.8-2.7 2H9.7c.5-2.6 2.5-4.1 5.3-4.1 3.2 0 5.5 2 5.5 4.7 0 2.7-2.3 4.6-5.5 4.6H2.6z',
    'M2.6 12.9h14.2c1.7 0 2.9 1 2.9 2.5 0 1.6-1.3 2.7-3 2.7-1.4 0-2.4-.7-2.8-1.9h-2.6c.5 2.5 2.6 4 5.4 4 3.2 0 5.6-2 5.6-4.8 0-2.7-2.2-4.5-5.3-4.5H2.6z',
    'M2.6 17.8h7.2c1.1 0 1.9.6 1.9 1.5s-.8 1.5-1.9 1.5H8c-.4-.9-1.2-1.4-2.3-1.4H2.6z',
  ] },
  { key: 'flame', ink: '#ffffff', paths: [
    'M12.6 2.2c.5 3-.4 5-2 6.9-1.8 2.1-3.8 4.1-3.8 7.2 0 3.6 2.7 5.9 5.7 5.9s5.7-2.3 5.7-5.9c0-1.8-.6-3.4-1.5-4.8-.5 1.2-1.1 1.9-2 2.4.1-4-.8-8-2.1-11.7z',
  ] },
  { key: 'thunder', ink: '#101c28', paths: [
    'M13.4 2.2L6.2 13.2h4.6l-1.2 8.8 11.2-11.6h-5.6l1.9-8.2z',
    'M2.4 7.4c2.7-.9 5-.4 6.7 1.3-2.3.2-4 1-5.3 2.5z',
    'M21.6 7.4c-2.7-.9-5-.4-6.7 1.3 2.3.2 4 1 5.3 2.5z',
  ] },
];
LIVERIES.forEach((lv, i) => { lv.logo = i; lv.ink = LOGOS[i].ink; lv.logoKey = LOGOS[i].key; });

function logoSvgMarkup(id, extraClass = '') {
  const i = clamp(Math.round(Number(id) || 0), 0, BOAT_COUNT - 1);
  const lv = LIVERIES[i], lg = LOGOS[i];
  const paths = lg.paths.map((d) => `<path d="${d}"/>`).join('');
  return `<svg class="team-logo ${extraClass}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="11" fill="${lv.primary}" stroke="rgba(3,14,22,0.86)" stroke-width="1.4"/><g transform="translate(3.2 3.2) scale(0.733)" fill="${lg.ink}">${paths}</g></svg>`;
}

// 小型可复现随机数（mulberry32）
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function lerp(a, b, t) { return a + (b - a) * t; }
function smoothstep(a, b, v) { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
function forwardDelta(a, b, length) {
  let d = b - a;
  if (d < -length / 2) d += length;
  if (d > length / 2) d -= length;
  return d;
}
function mod(v, m) { return ((v % m) + m) % m; }

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbCss(r, g, b, a) {
  const rr = clamp(Math.round(r), 0, 255), gg = clamp(Math.round(g), 0, 255), bb = clamp(Math.round(b), 0, 255);
  return a === undefined || a >= 1 ? `rgb(${rr},${gg},${bb})` : `rgba(${rr},${gg},${bb},${Math.max(0, a).toFixed(3)})`;
}
function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function mixHexRgb(hexA, hexB, t) {
  return mixRgb(hexToRgb(hexA), hexToRgb(hexB), t);
}

function formatClock(seconds, tenths) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  const base = `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  if (!tenths) return base;
  return `${base}.${Math.floor((s * 10) % 10)}`;
}
function formatDurationLabel(seconds) {
  const m = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function formatDistance(meters) {
  const m = Math.max(0, Math.round(meters));
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${m} m`;
}
function formatMeters(meters) {
  return `${Math.max(0, Math.round(meters)).toLocaleString('en-US')} m`;
}

function getTrackById(id) {
  return TRACKS.find((t) => t.id === id) || null;
}
function getTracksByDifficulty(diff) {
  return TRACKS.filter((t) => t.difficulty === diff);
}

  /* ───────────── 10-audio.js ───────────── */
/* ==========================================================================
   10-audio.js — Web Audio 实时合成音频引擎
   自适应昼夜配乐（菜单 / 比赛 / 暂停 / 结算全程播放）、海浪环境声、引擎声与音效
   ========================================================================== */

const MUSIC_SCORES = {
  day: {
    bpm: 112,
    chords: [
      [53, 57, 60, 64], // Fmaj7
      [55, 59, 62, 66], // G6
      [57, 60, 64, 67], // Am7
      [48, 52, 55, 59], // Cmaj7
    ],
    bass: [1, 0, 1, 0, 1, 0, 2, 0, 1, 0, 1, 0, 1, 0, 2, 0],
    arp: [0, -1, 1, 2, 3, -1, 2, 1, 0, -1, 1, 2, 4, -1, 3, 2],
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    openHat: [2, 6, 10, 14],
    closedHat: [1, 3, 5, 7, 9, 11, 13, 15],
  },
  night: {
    bpm: 96,
    chords: [
      [45, 48, 52, 55], // Am7
      [41, 45, 48, 52], // Fmaj7
      [48, 52, 55, 59], // Cmaj7
      [43, 47, 50, 53], // G7-ish
    ],
    bass: [1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 2, 0],
    arp: [0, -1, -1, 2, -1, 3, -1, 1, 0, -1, 2, -1, 4, -1, 3, -1],
    kick: [0, 7, 8, 10],
    snare: [8],
    openHat: [6, 14],
    closedHat: [2, 4, 10, 12],
  },
};

function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.engineBus = null;
    this.analyser = null;
    this.noiseBuffer = null;
    this.unlocked = false;
    this.muted = false;
    this.mood = 'day';
    this.scene = 'menu';
    this.paused = false;
    this.musicRunning = false;
    this.schedulerId = null;
    this.step = 0;
    this.nextNoteTime = 0;
    this.scheduledNotes = 0;
    this.barCount = 0;
    this.sfxLog = [];
    this.engine = null;
    this.ambience = null;
    this._levelBuf = null;
    this._unlockResolvers = [];
  }

  get bpm() { return MUSIC_SCORES[this.mood].bpm; }

  ensureContext() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0.0001 : 0.9;
      const comp = this.ctx.createDynamicsCompressor ? this.ctx.createDynamicsCompressor() : null;
      if (comp) {
        comp.threshold.value = -16; comp.knee.value = 18; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.18;
        this.master.connect(comp);
        this.analyser = this.ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        comp.connect(this.analyser);
        this.analyser.connect(this.ctx.destination);
      } else {
        this.master.connect(this.ctx.destination);
      }
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = 0.34;
      this.musicBus.connect(this.master);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = 0.62;
      this.sfxBus.connect(this.master);
      this.engineBus = this.ctx.createGain();
      this.engineBus.gain.value = 1;
      this.engineBus.connect(this.master);
      // 白噪声缓冲
      const len = Math.floor(this.ctx.sampleRate * 2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buf;
      this._levelBuf = new Uint8Array(this.analyser ? this.analyser.fftSize : 1024);
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  }

  unlock() {
    if (!this.ensureContext()) return Promise.resolve(false);
    const finish = () => {
      if (this.unlocked) return true;
      this.unlocked = true;
      this._startMusic();
      this._startAmbience();
      this._startEngine();
      this._applyMusicGain();
      const rs = this._unlockResolvers.splice(0);
      rs.forEach((fn) => fn(true));
      return true;
    };
    if (this.ctx.state === 'suspended') {
      try {
        const p = this.ctx.resume();
        if (p && p.then) return p.then(finish, finish);
      } catch (e) { /* 忽略 */ }
    }
    return Promise.resolve(finish());
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this.muted ? 0.0001 : 0.9, t, 0.03);
    }
  }

  setMood(mood) {
    if (!MUSIC_SCORES[mood]) return;
    this.mood = mood;
  }

  setScene(scene) {
    this.scene = scene;
    this._applyMusicGain();
  }

  setPaused(paused) {
    this.paused = !!paused;
    this._applyMusicGain();
  }

  _applyMusicGain() {
    if (!this.ctx || !this.musicBus) return;
    const target = this.paused ? 0.11 : (this.scene === 'finished' ? 0.36 : 0.34);
    const t = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(target, t, 0.09);
  }

  _startMusic() {
    if (this.musicRunning || !this.ctx) return;
    this.musicRunning = true;
    this.nextNoteTime = this.ctx.currentTime + 0.08;
    this.schedulerId = setInterval(() => this._scheduler(), 36);
  }

  _scheduler() {
    if (!this.ctx || !this.musicRunning) return;
    const now = this.ctx.currentTime;
    // 标签页后台节流后避免一次性追赶过多音符
    if (this.nextNoteTime < now - 0.4) this.nextNoteTime = now + 0.05;
    let guard = 0;
    while (this.nextNoteTime < now + 0.16 && guard++ < 8) {
      const score = MUSIC_SCORES[this.mood];
      const stepDur = 60 / score.bpm / 4;
      this._scheduleStep(this.step, this.nextNoteTime, score, stepDur);
      this.step++;
      this.nextNoteTime += stepDur;
    }
  }

  /* ----------------------------- 配乐分步编排 ----------------------------- */

  _scheduleStep(step, t, score, stepDur) {
    const pos = step % 16;
    const bar = Math.floor(step / 16) % 4;
    const chord = score.chords[bar];
    if (pos === 0) {
      this.barCount++;
      this._pad(chord, t, stepDur * 16, this.mood === 'night');
    }
    // 贝斯
    const bassSel = score.bass[pos];
    if (bassSel) {
      const root = chord[0] - 24 + (bassSel === 2 ? 12 : bassSel === 3 ? 7 : 0);
      this._bass(midiToFreq(root), t, stepDur * 1.55, this.mood === 'night' ? 0.21 : 0.19);
      this._bass(midiToFreq(root + 12), t, stepDur * 1.2, 0.045);
    }
    // 琶音 / 拨弦
    const arpSel = score.arp[pos];
    if (arpSel >= 0) {
      const ext = [chord[0], chord[1], chord[2], chord[3], chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[3] + 12, chord[0] + 24, chord[1] + 24];
      const octave = (bar === 1 || bar === 3) && pos >= 8 ? 12 : 0;
      const note = ext[arpSel % ext.length] + octave;
      this._pluck(midiToFreq(note), t, stepDur, this.mood);
    }
    // 鼓组
    if (score.kick.includes(pos)) this._kick(t, this.mood === 'night' ? 0.42 : 0.4);
    if (score.snare.includes(pos)) this._snare(t, this.mood === 'night' ? 0.22 : 0.18);
    if (score.openHat.includes(pos)) this._hat(t, 0.085, 0.14, 5200);
    if (score.closedHat.includes(pos)) this._hat(t, 0.045, 0.036, 7600);
    // 夜间钟琴点缀
    if (this.mood === 'night' && (pos === 6 || pos === 14) && bar % 2 === 0) {
      const top = [chord[2] + 24, chord[3] + 24, chord[1] + 24, chord[2] + 24][bar];
      this._bell(midiToFreq(top), t, stepDur * 3.2, 0.05);
    }
    // 白天高音闪光
    if (this.mood === 'day' && pos === 10 && bar % 2 === 1) {
      this._bell(midiToFreq(chord[3] + 24), t, stepDur * 2.4, 0.04);
    }
    this.scheduledNotes++;
  }

  _pad(notes, t, dur, dark) {
    const ctx = this.ctx;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(dark ? 560 : 880, t);
    filt.frequency.linearRampToValueAtTime(dark ? 760 : 1280, t + dur * 0.5);
    filt.frequency.linearRampToValueAtTime(dark ? 520 : 760, t + dur + 0.5);
    filt.Q.value = 0.7;
    const g = ctx.createGain();
    const peak = dark ? 0.075 : 0.06;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.42);
    g.gain.setValueAtTime(peak, t + dur * 0.72);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.55);
    filt.connect(g); g.connect(this.musicBus);
    for (let i = 0; i < notes.length; i++) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = midiToFreq(notes[i]);
        o.detune.value = det + (i - 1.5) * 1.5;
        const og = ctx.createGain();
        og.gain.value = i === 0 ? 0.24 : 0.11;
        o.connect(og); og.connect(filt);
        o.start(t); o.stop(t + dur + 0.65);
      }
    }
  }

  _bass(freq, t, dur, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq / 2, t);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(170, t + dur);
    f.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.06); o2.start(t); o2.stop(t + dur + 0.06);
  }

  _pluck(freq, t, stepDur, mood) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    if (mood === 'night') {
      o.type = 'sine';
      o.frequency.setValueAtTime(freq, t);
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.setValueAtTime(freq * 2.003, t);
      const g2 = ctx.createGain();
      g2.gain.value = 0.22;
      f.type = 'lowpass'; f.frequency.value = 3600;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.105, t + 0.014);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 3.4);
      o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + stepDur * 3.6); o2.start(t); o2.stop(t + stepDur * 3.6);
    } else {
      o.type = 'square';
      o.frequency.setValueAtTime(freq, t);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(2600, t);
      f.frequency.exponentialRampToValueAtTime(1100, t + stepDur * 2.2);
      f.Q.value = 1.5;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.062, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + stepDur * 2.1);
      o.connect(f); f.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + stepDur * 2.2);
    }
  }

  _bell(freq, t, dur, gain) {
    const ctx = this.ctx;
    for (const [mult, gk] of [[1, 1], [2.76, 0.32], [5.4, 0.14]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * gk, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.musicBus);
      o.start(t); o.stop(t + dur + 0.03);
    }
  }

  _kick(t, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(44, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.27);
  }

  _noiseBurst(t, dur, gain, type, freq, q, dest, sweepTo) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q || 0.8;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.012, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(dest);
    const off = Math.random() * 1.2;
    src.start(t, off, dur + 0.05); src.stop(t + dur + 0.06);
  }

  _snare(t, gain) {
    const ctx = this.ctx;
    this._noiseBurst(t, 0.17, gain, 'bandpass', 1900, 0.9, this.musicBus);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(130, t + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.7, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + 0.13);
  }

  _hat(t, gain, dur, cutoff) {
    this._noiseBurst(t, dur, gain, 'highpass', cutoff, 0.7, this.musicBus);
  }

  /* ----------------------------- 环境声与引擎 ----------------------------- */

  _startAmbience() {
    if (!this.ctx || this.ambience) return;
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 1;
    bus.connect(this.master);
    const mk = (type, freq, q, gain, lfoRate, lfoDepth) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer; src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain;
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoRate;
      const lg = ctx.createGain(); lg.gain.value = lfoDepth;
      lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(bus);
      src.start(); lfo.start();
    };
    mk('lowpass', 460, 0.4, 0.052, 0.12, 0.024);
    mk('bandpass', 1350, 0.6, 0.013, 0.19, 0.008);
    mk('lowpass', 1900, 0.3, 0.008, 0.07, 0.004);
    this.ambience = { bus };
  }

  _startEngine() {
    if (!this.ctx || this.engine) return;
    const ctx = this.ctx;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 58;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 87;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 460; f.Q.value = 1.2;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    const oscMix = ctx.createGain(); oscMix.gain.value = 0.5;
    o1.connect(oscMix); o2.connect(oscMix); oscMix.connect(f); f.connect(g); g.connect(this.engineBus);
    o1.start(); o2.start();
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer; src.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 760; nf.Q.value = 0.6;
    const ng = ctx.createGain(); ng.gain.value = 0.0001;
    src.connect(nf); nf.connect(ng); ng.connect(this.engineBus);
    src.start();
    this.engine = { o1, o2, f, g, ng, nf, gain: 0.0001, noiseGain: 0.0001 };
  }

  setEngine(active, speedRatio, throttle, spinning) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const sr = clamp(speedRatio, 0, 1.1), th = clamp(throttle, 0, 1);
    const targetG = active ? (spinning ? 0.025 : 0.038 + th * 0.05 + sr * 0.018) : 0.0001;
    const targetN = active ? (spinning ? 0.012 : 0.018 + sr * 0.055) : 0.0001;
    const f1 = spinning ? 44 : 52 + sr * 92 + th * 16;
    if (Math.abs(e.gain - targetG) > 0.002) {
      e.gain = targetG;
      e.g.gain.setTargetAtTime(targetG, t, 0.06);
      e.o1.frequency.setTargetAtTime(f1, t, 0.07);
      e.o2.frequency.setTargetAtTime(f1 * 1.5, t, 0.07);
      e.f.frequency.setTargetAtTime(380 + sr * 820 + th * 260, t, 0.08);
    }
    if (Math.abs(e.noiseGain - targetN) > 0.002) {
      e.noiseGain = targetN;
      e.ng.gain.setTargetAtTime(targetN, t, 0.07);
      e.nf.frequency.setTargetAtTime(620 + sr * 900, t, 0.08);
    }
  }

  /* ----------------------------- 音效 ----------------------------- */

  _log(name, extra) {
    const item = Object.assign({ name, t: this.ctx ? +this.ctx.currentTime.toFixed(3) : 0 }, extra || {});
    this.sfxLog.push(item);
    if (this.sfxLog.length > 120) this.sfxLog.shift();
  }

  _sfxTone(type, freq, dur, gain, opts = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = opts.t !== undefined ? opts.t : ctx.currentTime + (opts.delay || 0);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (opts.slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + dur);
    let node = o;
    if (opts.cutoff) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.setValueAtTime(opts.cutoff, t); f.Q.value = opts.q || 0.8;
      o.connect(f); node = f;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + (opts.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g); g.connect(this.sfxBus);
    o.start(t); o.stop(t + dur + 0.04);
  }

  _sfxNoise(dur, gain, type, freq, q, opts = {}) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (opts.delay || 0);
    this._noiseBurst(t, dur, gain, type, freq, q, this.sfxBus, opts.sweepTo);
  }

  playClick() {
    this._log('click');
    this._sfxTone('triangle', 760, 0.07, 0.09, { slideTo: 1180 });
  }

  playCountdown(isGo) {
    this._log(isGo ? 'go' : 'count', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    if (isGo) {
      [0, 0.07, 0.14].forEach((d, i) => {
        this._sfxTone('square', [660, 880, 1320][i], 0.28, 0.11, { t: t + d, cutoff: 2800 });
        this._sfxTone('triangle', [1320, 1760, 2640][i], 0.24, 0.07, { t: t + d });
      });
    } else {
      this._sfxTone('square', 620, 0.16, 0.11, { t, cutoff: 2000 });
      this._sfxTone('sine', 310, 0.16, 0.1, { t });
    }
  }

  playCrash(cause) {
    this._log('crash', { cause });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.005;
    // 通用：落水冲击 + 低频闷响
    this._noiseBurst(t, cause === 'edge' ? 0.55 : 0.45, 0.32, 'lowpass', cause === 'boat' ? 1800 : 1100, 0.6, this.sfxBus, 320);
    this._sfxTone('sine', cause === 'boat' ? 170 : 130, 0.32, 0.3, { t, slideTo: 42 });
    if (cause === 'boat') {
      // 船体金属撞击：非谐波泛音
      this._sfxTone('triangle', 412, 0.42, 0.16, { t, slideTo: 335 });
      this._sfxTone('square', 613, 0.32, 0.09, { t, slideTo: 540, cutoff: 2400 });
      this._sfxTone('sine', 1040, 0.25, 0.08, { t });
      this._noiseBurst(t + 0.03, 0.22, 0.16, 'bandpass', 2600, 2.2, this.sfxBus);
    } else if (cause === 'obstacle') {
      // 礁石 / 木箱：开裂木响
      this._noiseBurst(t, 0.2, 0.26, 'bandpass', 420, 1.6, this.sfxBus);
      this._sfxTone('square', 190, 0.16, 0.13, { t, slideTo: 110, cutoff: 900 });
      this._noiseBurst(t + 0.08, 0.3, 0.13, 'highpass', 2200, 0.7, this.sfxBus);
    } else {
      // 撞岸：长水花 + 沙石
      this._noiseBurst(t + 0.02, 0.42, 0.15, 'bandpass', 1500, 0.8, this.sfxBus, 700);
      this._sfxTone('triangle', 240, 0.18, 0.12, { t, slideTo: 140 });
    }
  }

  playFinish(win) {
    this._log('finish', { win: !!win });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02;
    if (win) {
      const seq = [[60, 0], [64, 0.11], [67, 0.22], [72, 0.33], [76, 0.46], [79, 0.6], [84, 0.78]];
      seq.forEach(([m, d]) => {
        this._sfxTone('square', midiToFreq(m), 0.36, 0.085, { t: t + d, cutoff: 3200 });
        this._sfxTone('triangle', midiToFreq(m + 12), 0.42, 0.055, { t: t + d });
      });
      this._sfxTone('triangle', midiToFreq(48), 1.1, 0.1, { t, attack: 0.04 });
      this._sfxTone('triangle', midiToFreq(55), 1.1, 0.08, { t, attack: 0.04 });
      this._sfxTone('triangle', midiToFreq(64), 1.1, 0.08, { t, attack: 0.04 });
    } else {
      const seq = [[69, 0], [67, 0.18], [64, 0.36], [60, 0.56], [57, 0.8]];
      seq.forEach(([m, d]) => {
        this._sfxTone('triangle', midiToFreq(m), 0.4, 0.09, { t: t + d });
        this._sfxTone('sine', midiToFreq(m - 12), 0.5, 0.07, { t: t + d });
      });
    }
  }

  playOvertake(up) {
    this._log('overtake', { up: !!up });
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    if (up) {
      this._sfxTone('sine', 880, 0.12, 0.08, { t });
      this._sfxTone('sine', 1320, 0.16, 0.08, { t: t + 0.07 });
    } else {
      this._sfxTone('sine', 660, 0.12, 0.05, { t });
      this._sfxTone('sine', 440, 0.16, 0.05, { t: t + 0.07 });
    }
  }

  playWarn() {
    this._log('warn', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._sfxTone('square', 520, 0.11, 0.07, { t, cutoff: 1800 });
    this._sfxTone('square', 520, 0.11, 0.07, { t: t + 0.18, cutoff: 1800 });
  }

  playSpinEnd() {
    this._log('spinEnd', {});
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.01;
    this._sfxTone('sine', 440, 0.14, 0.09, { t, slideTo: 880 });
    this._sfxTone('triangle', 880, 0.16, 0.06, { t: t + 0.08 });
  }

  getLevel() {
    if (!this.analyser || !this._levelBuf) return 0;
    try {
      this.analyser.getByteTimeDomainData(this._levelBuf);
      let sum = 0;
      for (let i = 0; i < this._levelBuf.length; i++) {
        const v = (this._levelBuf[i] - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / this._levelBuf.length);
    } catch (e) { return 0; }
  }

  debugInfo() {
    return {
      unlocked: this.unlocked,
      ctxState: this.ctx ? this.ctx.state : 'none',
      musicRunning: this.musicRunning,
      step: this.step,
      barCount: this.barCount,
      scheduledNotes: this.scheduledNotes,
      mood: this.mood,
      bpm: this.bpm,
      scene: this.scene,
      paused: this.paused,
      muted: this.muted,
      level: +this.getLevel().toFixed(4),
      sfxCount: this.sfxLog.length,
    };
  }
}

  /* ───────────── 20-render.js ───────────── */
/* ==========================================================================
   20-render.js — 三维数学、相机、软件 3D 渲染器（Canvas 2D）
   透视投影、近平面裁剪、画家算法深度排序、平面光照、雾化、发光精灵与标签
   ========================================================================== */

function v3sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function v3add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function v3scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function v3dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function v3cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function v3len(a) { return Math.hypot(a[0], a[1], a[2]); }
function v3norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function v3lerp(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

// 多边形法线（Newell 方法，对四边形/三角形均稳定）
function polyNormal(v) {
  const n = v.length / 3;
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const x1 = v[i * 3], y1 = v[i * 3 + 1], z1 = v[i * 3 + 2];
    const x2 = v[j * 3], y2 = v[j * 3 + 1], z2 = v[j * 3 + 2];
    nx += (y1 - y2) * (z1 + z2);
    ny += (z1 - z2) * (x1 + x2);
    nz += (x1 - x2) * (y1 + y2);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

class Camera3D {
  constructor() {
    this.pos = [0, 5, -10];
    this.forward = [0, 0, 1];
    this.right = [1, 0, 0];
    this.up = [0, 1, 0];
    this.fov = 60;
    this.near = 0.55;
    this.w = 1280;
    this.h = 720;
    this.focal = 600;
    this.cx = 640;
    this.cy = 360;
    this.horizonY = 220;
    this.pitch = 0;
    this.roll = 0;
  }

  setLookAt(pos, target, fovDeg, roll = 0) {
    this.pos[0] = pos[0]; this.pos[1] = pos[1]; this.pos[2] = pos[2];
    const f = v3norm([target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]]);
    const r0 = v3norm(v3cross([0, 1, 0], f));
    const u0 = v3cross(f, r0);
    let r = r0, u = u0;
    if (roll) {
      const c = Math.cos(roll), s = Math.sin(roll);
      r = [r0[0] * c + u0[0] * s, r0[1] * c + u0[1] * s, r0[2] * c + u0[2] * s];
      u = [u0[0] * c - r0[0] * s, u0[1] * c - r0[1] * s, u0[2] * c - r0[2] * s];
    }
    this.forward = f; this.right = r; this.up = u;
    this.fov = fovDeg;
    this.roll = roll;
    this.focal = (this.h * 0.5) / Math.tan((fovDeg * Math.PI) / 360);
    this.cx = this.w * 0.5;
    this.cy = this.h * 0.5;
    const hlen = Math.hypot(f[0], f[2]) || 0.0001;
    this.pitch = Math.atan2(-f[1], hlen);
    this.horizonY = this.cy + this.focal * (f[1] / hlen);
  }

  // 将世界方向投影到屏幕（用于天空、太阳、月亮、星空）
  dirToScreen(dx, dy, dz) {
    const f = this.forward, r = this.right, u = this.up;
    const x = dx * r[0] + dy * r[1] + dz * r[2];
    const y = dx * u[0] + dy * u[1] + dz * u[2];
    const z = dx * f[0] + dy * f[1] + dz * f[2];
    if (z <= 0.02) return null;
    return { x: this.cx + (x / z) * this.focal, y: this.cy - (y / z) * this.focal, z };
  }

  // 返回世界坐标在屏幕上的位置；depth 为相机空间前向距离
  worldToScreen(x, y, z) {
    const dx = x - this.pos[0], dy = y - this.pos[1], dz = z - this.pos[2];
    const f = this.forward, r = this.right, u = this.up;
    const cz = dx * f[0] + dy * f[1] + dz * f[2];
    if (cz <= this.near) return null;
    const cxv = dx * r[0] + dy * r[1] + dz * r[2];
    const cyv = dx * u[0] + dy * u[1] + dz * u[2];
    const k = this.focal / cz;
    return { x: this.cx + cxv * k, y: this.cy - cyv * k, scale: k, z: cz };
  }
}

// 解析 CSS 颜色为 rgb 数组（支持 #hex 与 rgb()）
function cssToRgb(css) {
  if (Array.isArray(css)) return css;
  if (css.charCodeAt(0) === 35) return hexToRgb(css);
  const m = css.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map(Number);
    return [p[0], p[1], p[2]];
  }
  return [255, 255, 255];
}

// 队徽 Canvas 绘制（与 SVG 排名列表使用同一套 LOGOS 路径）
const _logoPathCache = new Map();
function getLogoPaths(id) {
  let p = _logoPathCache.get(id);
  if (!p) {
    p = LOGOS[id].paths.map((d) => new Path2D(d));
    _logoPathCache.set(id, p);
  }
  return p;
}

function drawBoatLogo(ctx, id, cx, cy, r, opts = {}) {
  const i = clamp(Math.round(Number(id) || 0), 0, BOAT_COUNT - 1);
  const lv = LIVERIES[i], lg = LOGOS[i];
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = lv.primary;
  ctx.fill();
  ctx.lineWidth = opts.lineWidth || Math.max(1.1, r * 0.17);
  ctx.strokeStyle = opts.ring || 'rgba(3, 13, 21, 0.9)';
  ctx.stroke();
  const sc = (r * 1.42) / 24;
  ctx.translate(cx - 12 * sc, cy - 12 * sc);
  ctx.scale(sc, sc);
  ctx.fillStyle = lg.ink;
  const paths = getLogoPaths(i);
  for (let k = 0; k < paths.length; k++) ctx.fill(paths[k]);
  ctx.restore();
}

class Renderer3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 1280; this.height = 720; this.dpr = 1;
    this.camera = new Camera3D();
    this.faces = [];
    this.fx = [];
    this.labels = [];
    this.glowCache = new Map();
    this.stats = { faces: 0, lights: 0, labels: 0, chunks: 0 };
    this.time = 0;
    // 近平面裁剪暂存区
    this._cx = new Float64Array(16);
    this._cy = new Float64Array(16);
    this._cz = new Float64Array(16);
    this._ox = new Float64Array(20);
    this._oy = new Float64Array(20);
    this._oz = new Float64Array(20);
  }

  resize(w, h, dpr) {
    this.width = w; this.height = h; this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.camera.w = w; this.camera.h = h;
  }

  beginFrame(time) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    this.time = time;
    this.faces.length = 0;
    this.fx.length = 0;
    this.labels.length = 0;
    this.stats.faces = 0; this.stats.lights = 0; this.stats.labels = 0; this.stats.chunks = 0;
    this.camera.w = this.width; this.camera.h = this.height;
  }

  // 提交平面多边形：v 为扁平世界坐标 [x,y,z,...]，fill 为 CSS 颜色
  addPolyFlat(v, fill, opts) {
    const cam = this.camera;
    const n = v.length / 3;
    if (n < 3) return;
    const px = cam.pos[0], py = cam.pos[1], pz = cam.pos[2];
    const rx = cam.right[0], ry = cam.right[1], rz = cam.right[2];
    const ux = cam.up[0], uy = cam.up[1], uz = cam.up[2];
    const fx = cam.forward[0], fy = cam.forward[1], fz = cam.forward[2];
    const cxA = this._cx, cyA = this._cy, czA = this._cz;
    const near = cam.near;
    let anyFront = false;
    for (let i = 0; i < n; i++) {
      const dx = v[i * 3] - px, dy = v[i * 3 + 1] - py, dz = v[i * 3 + 2] - pz;
      cxA[i] = dx * rx + dy * ry + dz * rz;
      cyA[i] = dx * ux + dy * uy + dz * uz;
      const czv = dx * fx + dy * fy + dz * fz;
      czA[i] = czv;
      if (czv > near) anyFront = true;
    }
    if (!anyFront) return;
    // 近平面裁剪（Sutherland–Hodgman，单平面）
    const oxA = this._ox, oyA = this._oy, ozA = this._oz;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const az = czA[i], bz = czA[j];
      const ain = az >= near, bin = bz >= near;
      if (ain) {
        oxA[m] = cxA[i]; oyA[m] = cyA[i]; ozA[m] = az; m++;
      }
      if (ain !== bin) {
        const t = (near - az) / (bz - az);
        oxA[m] = cxA[i] + (cxA[j] - cxA[i]) * t;
        oyA[m] = cyA[i] + (cyA[j] - cyA[i]) * t;
        ozA[m] = near; m++;
      }
    }
    if (m < 3) return;
    const w = this.width, h = this.height;
    const focal = cam.focal, ccx = cam.cx, ccy = cam.cy;
    const p = new Array(m * 2);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, sumZ = 0;
    for (let i = 0; i < m; i++) {
      const z = ozA[i];
      const inv = focal / z;
      const sx = ccx + oxA[i] * inv;
      const sy = ccy - oyA[i] * inv;
      p[i * 2] = sx; p[i * 2 + 1] = sy;
      if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
      sumZ += z;
    }
    const pad = 60;
    if (maxX < -pad || minX > w + pad || maxY < -pad || minY > h + pad) return;
    const alpha = opts && opts.alpha !== undefined ? opts.alpha : 1;
    if (alpha <= 0.004) return;
    this.faces.push({
      p, z: sumZ / m + ((opts && opts.bias) || 0), f: fill, a: alpha,
      seam: !!(opts && opts.seam),
    });
  }

  // 提交由世界坐标点数组构成的多边形
  addPoly(points, fill, opts) {
    const flat = [];
    for (let i = 0; i < points.length; i++) flat.push(points[i][0], points[i][1], points[i][2]);
    this.addPolyFlat(flat, fill, opts);
  }

  // 发光精灵 / 粒子（在世界坐标处绘制，按深度排序）
  addSprite(x, y, z, colorCss, sizeWorld, opts) {
    this.fx.push({
      x, y, z, c: colorCss, s: sizeWorld,
      a: opts && opts.alpha !== undefined ? opts.alpha : 1,
      add: opts ? opts.add !== false : true,
      min: (opts && opts.min) || 1.5, max: (opts && opts.max) || 140,
      stretch: (opts && opts.stretch) || 0, yaw: (opts && opts.yaw) || 0,
    });
  }

  // 世界空间标签（对手编号等）
  addLabel(x, y, z, text, opts = {}) {
    this.labels.push({
      x, y, z, text, color: opts.color || '#ffffff', bg: opts.bg || 'rgba(4,20,30,0.78)',
      border: opts.border || null, size: opts.size || 11, alpha: opts.alpha !== undefined ? opts.alpha : 1,
      minZ: opts.minZ || 0, maxZ: opts.maxZ || 999, dy: opts.dy || 0, accent: opts.accent || null,
      logo: opts.logo === undefined || opts.logo === null ? null : opts.logo,
    });
  }

  getGlow(colorCss) {
    let g = this.glowCache.get(colorCss);
    if (g) return g;
    const rgb = cssToRgb(colorCss);
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    const [r, gg, b] = rgb;
    const wr = Math.round(r + (255 - r) * 0.42), wg = Math.round(gg + (255 - gg) * 0.42), wb = Math.round(b + (255 - b) * 0.42);
    gr.addColorStop(0, `rgba(${wr},${wg},${wb},0.92)`);
    gr.addColorStop(0.2, `rgba(${r},${gg},${b},0.8)`);
    gr.addColorStop(0.52, `rgba(${r},${gg},${b},0.32)`);
    gr.addColorStop(1, `rgba(${r},${gg},${b},0)`);
    x.fillStyle = gr;
    x.fillRect(0, 0, 64, 64);
    g = c;
    this.glowCache.set(colorCss, g);
    return g;
  }

  flush() {
    const ctx = this.ctx;
    const cam = this.camera;
    const faces = this.faces;
    faces.sort((a, b) => b.z - a.z);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    let drawn = 0;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const p = f.p;
      ctx.globalAlpha = f.a;
      ctx.fillStyle = f.f;
      ctx.beginPath();
      ctx.moveTo(p[0], p[1]);
      for (let k = 2; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
      ctx.closePath();
      ctx.fill();
      if (f.seam) {
        ctx.strokeStyle = f.f;
        ctx.lineWidth = 1.05;
        ctx.stroke();
      }
      drawn++;
    }
    ctx.globalAlpha = 1;
    this.stats.faces = drawn;

    // 精灵、灯光
    const fx = this.fx;
    const projected = [];
    for (let i = 0; i < fx.length; i++) {
      const s = fx[i];
      const pt = cam.worldToScreen(s.x, s.y, s.z);
      if (!pt) continue;
      const r = clamp(s.s * pt.scale, s.min, s.max);
      if (pt.x < -r * 2 || pt.x > this.width + r * 2 || pt.y < -r * 2 || pt.y > this.height + r * 2) continue;
      projected.push({ s, x: pt.x, y: pt.y, r, z: pt.z });
    }
    projected.sort((a, b) => b.z - a.z);
    let lights = 0;
    for (let i = 0; i < projected.length; i++) {
      const p = projected[i], s = p.s;
      const img = this.getGlow(s.c);
      ctx.globalCompositeOperation = s.add ? 'lighter' : 'source-over';
      ctx.globalAlpha = clamp(s.a, 0, 1);
      ctx.drawImage(img, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      if (s.add) lights++;
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    this.stats.lights = lights;

    // 标签
    if (this.labels.length) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < this.labels.length; i++) {
        const L = this.labels[i];
        const pt = cam.worldToScreen(L.x, L.y, L.z);
        if (!pt || pt.z < L.minZ || pt.z > L.maxZ) continue;
        const fade = L.maxZ < 900 ? clamp(1 - (pt.z - L.maxZ * 0.7) / (L.maxZ * 0.3), 0.15, 1) : 1;
        const alpha = L.alpha * fade;
        if (alpha <= 0.03) continue;
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${L.size}px "Barlow Condensed", "Smiley Sans", sans-serif`;
        const tw = ctx.measureText(L.text).width;
        const hasLogo = L.logo !== null && L.logo !== undefined;
        const padX = 7, logoD = L.size + 4, extra = hasLogo ? logoD + 4 : (L.accent ? 8 : 0);
        const bw = tw + padX * 2 + extra, bh = L.size + 8;
        const bx = pt.x - bw / 2, by = pt.y - bh / 2 + L.dy;
        const r = Math.min(6, bh / 2);
        ctx.fillStyle = L.bg;
        ctx.beginPath();
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + bw - r, by);
        ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
        ctx.lineTo(bx + bw, by + bh - r);
        ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
        ctx.lineTo(bx + r, by + bh);
        ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
        ctx.lineTo(bx, by + r);
        ctx.quadraticCurveTo(bx, by, bx + r, by);
        ctx.closePath();
        if (L.border) { ctx.strokeStyle = L.border; ctx.lineWidth = 1; ctx.stroke(); }
        ctx.fill();
        if (hasLogo) {
          const lr = logoD / 2;
          drawBoatLogo(ctx, L.logo, bx + 4 + lr, pt.y + L.dy, lr, { lineWidth: 1.2 });
        } else if (L.accent) {
          ctx.fillStyle = L.accent;
          ctx.beginPath();
          ctx.arc(bx + 6, pt.y + L.dy, 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = L.color;
        ctx.fillText(L.text, pt.x + (hasLogo ? (logoD + 4) / 2 : (L.accent ? 4 : 0)), pt.y + L.dy + 0.5);
        this.stats.labels++;
      }
      ctx.globalAlpha = 1;
    }
  }

  // 屏幕空间速度线（高速时的边缘流线）
  drawSpeedLines(amount, colorRgb, time) {
    if (amount <= 0.02) return;
    const ctx = this.ctx, w = this.width, h = this.height;
    const cx = w * 0.5, cy = h * 0.46;
    const maxR = Math.hypot(w, h) * 0.62;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    const count = Math.round(18 + amount * 26);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.sin(i * 12.9898) * 0.18;
      const phase = (time * (0.9 + (i % 5) * 0.13) + i * 0.618) % 1;
      const r0 = maxR * (0.56 + phase * 0.5);
      const len = (26 + (i % 4) * 18) * (0.5 + amount) * (0.4 + phase * 0.8);
      const x0 = cx + Math.cos(a) * r0, y0 = cy + Math.sin(a) * r0 * 0.72;
      const x1 = cx + Math.cos(a) * (r0 + len), y1 = cy + Math.sin(a) * (r0 + len) * 0.72;
      ctx.strokeStyle = `rgba(${colorRgb[0]},${colorRgb[1]},${colorRgb[2]},${(0.05 + 0.2 * phase) * amount})`;
      ctx.lineWidth = 1 + (i % 3) * 0.6;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 截取当前画布为 JPEG 数据（用于分享海报）
  capture(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d');
    const sw = this.canvas.width, sh = this.canvas.height;
    const scale = Math.max(w / sw, h / sh);
    const dw = sw * scale, dh = sh * scale;
    x.drawImage(this.canvas, (w - dw) / 2, (h - dh) / 2, dw, dh);
    return c.toDataURL('image/jpeg', 0.86);
  }
}

  /* ───────────── 30-models.js ───────────── */
/* ==========================================================================
   30-models.js — 摩托艇、道具、障碍物、浮标与起终点门的程序化 3D 模型
   ========================================================================== */

function darkenRgb(rgb, f) { return [rgb[0] * f, rgb[1] * f, rgb[2] * f]; }
function lightenRgb(rgb, f) { return [rgb[0] + (255 - rgb[0]) * f, rgb[1] + (255 - rgb[1]) * f, rgb[2] + (255 - rgb[2]) * f]; }

// 局部坐标 -> 世界坐标（绕 Y 轴偏航 yaw，与赛道前进 yaw 约定一致：+Z 为船头）
function localToWorld(lx, ly, lz, ox, oy, oz, yaw, scale = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [ox + (lx * c + lz * s) * scale, oy + ly * scale, oz + (-lx * s + lz * c) * scale];
}

// 收集静态世界面片（带昼夜双色），供 TrackGeometry 分块复用
function createStaticSink(paletteDay, paletteNight) {
  const faces = [];
  const resolve = (key) => {
    if (typeof key === 'string') {
      if (key.charCodeAt(0) === 35) { const c = hexToRgb(key); return [c, c]; }
      return [hexToRgb(paletteDay[key] || '#888888'), hexToRgb(paletteNight[key] || paletteDay[key] || '#888888')];
    }
    if (Array.isArray(key)) {
      if (typeof key[0] === 'number') return [key, key];
      return [hexToRgb(key[0]), hexToRgb(key[1] || key[0])];
    }
    return [hexToRgb(key.d), hexToRgb(key.n || key.d)];
  };
  const sink = {
    faces,
    add(verts, colorKey, opts = {}) {
      const flat = [];
      let cx = 0, cy = 0, cz = 0;
      const n = Array.isArray(verts[0]) ? verts.length : verts.length / 3;
      for (let i = 0; i < n; i++) {
        const x = Array.isArray(verts[0]) ? verts[i][0] : verts[i * 3];
        const y = Array.isArray(verts[0]) ? verts[i][1] : verts[i * 3 + 1];
        const z = Array.isArray(verts[0]) ? verts[i][2] : verts[i * 3 + 2];
        flat.push(x, y, z); cx += x; cy += y; cz += z;
      }
      if (n < 3) return;
      const [cd, cn] = resolve(colorKey);
      const nrm = polyNormal(flat);
      const face = {
        v: flat, n: nrm, c: [cx / n, cy / n, cz / n],
        cd, cn, e: opts.emissive || 0, a: opts.alpha === undefined ? 1 : opts.alpha,
        s: !!opts.seam,
      };
      if (opts.glow) face.glow = opts.glow;
      faces.push(face);
    },
    addLocal(pts, ox, oy, oz, yaw, scale, colorKey, opts = {}) {
      const out = [];
      for (let i = 0; i < pts.length; i++) out.push(localToWorld(pts[i][0], pts[i][1], pts[i][2], ox, oy, oz, yaw, scale));
      sink.add(out, colorKey, opts);
    },
  };
  return sink;
}

// 便捷：带偏航的盒子（底面在 y0，中心位于 x,z），仅生成顶面与四个侧面
function sinkBox(sink, x, y0, z, w, h, d, yaw, colorKey, opts = {}) {
  const hw = w / 2, hd = d / 2;
  const y1 = y0 + h;
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y0, z, yaw, 1);
  const a = P(-hw, 0, -hd), b = P(hw, 0, -hd), c = P(hw, 0, hd), dd = P(-hw, 0, hd);
  const e = P(-hw, h, -hd), f = P(hw, h, -hd), g = P(hw, h, hd), hh = P(-hw, h, hd);
  const topKey = opts.topKey || colorKey;
  sink.add([e, f, g, hh], topKey, opts);
  sink.add([a, b, f, e], colorKey, opts);
  sink.add([b, c, g, f], opts.sideKey || colorKey, opts);
  sink.add([c, dd, hh, g], colorKey, opts);
  sink.add([dd, a, e, hh], opts.sideKey || colorKey, opts);
  if (opts.bottom) sink.add([a, dd, c, b], colorKey, opts);
}

// 四棱锥（树冠层、屋顶、伞盖）
function sinkPyramid(sink, x, y0, z, halfW, height, yaw, colorKey, opts = {}) {
  const base = [[-halfW, 0, -halfW], [halfW, 0, -halfW], [halfW, 0, halfW], [-halfW, 0, halfW]].map((p) => localToWorld(p[0], p[1], p[2], x, y0, z, yaw, 1));
  const apex = [x, y0 + height, z];
  for (let i = 0; i < 4; i++) sink.add([base[i], base[(i + 1) % 4], apex], colorKey, opts);
}

// 细四棱柱 / 倾斜树干
function sinkPrism(sink, x, z, y0, y1, r0, r1, leanX, leanZ, yaw, colorKey, opts = {}) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const ring = (y, r, ox, oz) => [[-r, 0, -r], [r, 0, -r], [r, 0, r], [-r, 0, r]].map((p) => [
    x + ox + p[0] * c + p[2] * s, y, z + oz - p[0] * s + p[2] * c,
  ]);
  const A = ring(y0, r0, 0, 0), B = ring(y1, r1, leanX, leanZ);
  for (let i = 0; i < 4; i++) sink.add([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]], colorKey, opts);
}

/* ----------------------------- 场景道具模型 ----------------------------- */

function modelPalm(sink, x, y, z, yaw, scale) {
  const h = 4.4 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.55, 0.25 * scale, 0.2 * scale, 0.18 * scale, 0.05 * scale, yaw + 0.4, 'trunk');
  const tx = x + 0.38 * scale, tz = z + 0.1 * scale;
  sinkPrism(sink, tx, tz, y + h * 0.55, y + h, 0.2 * scale, 0.13 * scale, 0.16 * scale, 0.06 * scale, yaw + 0.9, 'trunk');
  const cx = tx + 0.2 * scale, cy = y + h, cz = tz + 0.08 * scale;
  const fronds = 7;
  for (let k = 0; k < fronds; k++) {
    const a = yaw + k * (Math.PI * 2 / fronds) + 0.25;
    const dx = Math.cos(a), dz = Math.sin(a);
    const px = -dz, pz = dx;
    const L = (2.1 + (k % 3) * 0.22) * scale;
    const inner = [cx + dx * 0.12 * scale, cy + 0.03 * scale, cz + dz * 0.12 * scale];
    const left = [cx + dx * 0.62 * L + px * 0.38 * L, cy + 0.34 * scale, cz + dz * 0.62 * L + pz * 0.38 * L];
    const tip = [cx + dx * L, cy - 0.62 * scale, cz + dz * L];
    const right = [cx + dx * 0.62 * L - px * 0.38 * L, cy + 0.34 * scale, cz + dz * 0.62 * L - pz * 0.38 * L];
    sink.add([inner, left, tip, right], k % 3 === 0 ? 'leaf2' : 'leaf1');
  }
  sinkBox(sink, cx, cy - 0.16 * scale, cz, 0.34 * scale, 0.22 * scale, 0.34 * scale, yaw, 'trunk');
}

function modelPine(sink, x, y, z, yaw, scale) {
  const h = 5.2 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.42, 0.24 * scale, 0.18 * scale, 0, 0, yaw, 'trunk');
  sinkPyramid(sink, x, y + h * 0.26, z, 1.55 * scale, h * 0.38, yaw, 'leaf1');
  sinkPyramid(sink, x, y + h * 0.5, z, 1.22 * scale, h * 0.36, yaw + Math.PI / 4, 'leaf2');
  sinkPyramid(sink, x, y + h * 0.72, z, 0.86 * scale, h * 0.36, yaw, 'leaf1');
}

function modelRock(sink, x, y, z, yaw, scale, colorKey = 'rock') {
  const r = makeRng(Math.floor((x * 13.1 + z * 7.7) * 100) >>> 0);
  const pts = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a = yaw + i * Math.PI * 2 / n + r() * 0.3;
    const rr = (0.95 + r() * 0.45) * scale;
    pts.push([x + Math.cos(a) * rr, y + (r() * 0.35) * scale, z + Math.sin(a) * rr]);
  }
  const top = [x + (r() - 0.5) * 0.4 * scale, y + (1.55 + r() * 0.5) * scale, z + (r() - 0.5) * 0.4 * scale];
  for (let i = 0; i < n; i++) {
    sink.add([pts[i], pts[(i + 1) % n], top], i % 2 ? colorKey : 'rockDark');
  }
}

function modelHut(sink, x, y, z, yaw, scale) {
  sinkBox(sink, x, y, z, 3.6 * scale, 2.1 * scale, 2.8 * scale, yaw, 'wood', { sideKey: 'trunk' });
  sinkPyramid(sink, x, y + 2.1 * scale, z, 2.65 * scale, 1.75 * scale, yaw + Math.PI / 4, 'accent1');
  // 门口
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const fz = 1.41 * scale, hw = 0.5 * scale;
  const P = (lx, ly, lz) => [x + (lx * c + lz * s), y + ly, z + (-lx * s + lz * c)];
  sink.add([P(-hw, 0.05, fz), P(hw, 0.05, fz), P(hw, 1.35 * scale, fz), P(-hw, 1.35 * scale, fz)], 'rockDark');
}

function modelUmbrella(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 2.6 * scale, 0.08 * scale, 0.07 * scale, 0, 0, yaw, 'misc');
  sinkPyramid(sink, x, y + 2.25 * scale, z, 1.85 * scale, 0.95 * scale, yaw + Math.PI / 4, 'accent1');
}

function modelLighthouse(sink, x, y, z, yaw, scale) {
  const h = 10.5 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.36, 1.08 * scale, 0.86 * scale, 0, 0, yaw, 'misc');
  sinkPrism(sink, x, z, y + h * 0.36, y + h * 0.48, 0.9 * scale, 0.86 * scale, 0, 0, yaw, 'accent1');
  sinkPrism(sink, x, z, y + h * 0.48, y + h * 0.86, 0.84 * scale, 0.62 * scale, 0, 0, yaw, 'misc');
  sinkPrism(sink, x, z, y + h * 0.86, y + h * 0.9, 0.88 * scale, 0.88 * scale, 0, 0, yaw, 'rockDark');
  // 灯室（自发光）
  sinkPrism(sink, x, z, y + h * 0.9, y + h * 0.985, 0.56 * scale, 0.56 * scale, 0, 0, yaw, ['#fff2b0', '#ffe08a'], { emissive: 0.95 });
  sinkPyramid(sink, x, y + h * 0.985, z, 0.86 * scale, 1.15 * scale, yaw, 'accent1');
  return [x, y + h * 0.945, z];
}

function modelTorchTower(sink, x, y, z, yaw, scale) {
  const h = 8.5 * scale;
  sinkPrism(sink, x, z, y, y + h * 0.55, 1.25 * scale, 0.92 * scale, 0, 0, yaw, 'rockDark');
  sinkPrism(sink, x, z, y + h * 0.55, y + h * 0.86, 0.92 * scale, 0.64 * scale, 0, 0, yaw, 'rock');
  sinkPrism(sink, x, z, y + h * 0.86, y + h * 0.95, 0.82 * scale, 0.82 * scale, 0, 0, yaw, 'rockDark');
  sinkPyramid(sink, x, y + h * 0.95, z, 0.55 * scale, 1.3 * scale, yaw, 'accent1', { emissive: 0.9 });
  return [x, y + h * 1.08, z];
}

function modelTorch(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 2.0 * scale, 0.12 * scale, 0.09 * scale, 0, 0, yaw, 'rockDark');
  sinkPyramid(sink, x, y + 1.95 * scale, z, 0.44 * scale, 0.95 * scale, yaw + 0.5, 'accent1', { emissive: 0.85 });
  sinkPyramid(sink, x, y + 2.15 * scale, z, 0.28 * scale, 0.7 * scale, yaw + 1.2, 'accent2', { emissive: 0.95 });
  return [x, y + 2.55 * scale, z];
}

function modelDeadTree(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 3.4 * scale, 0.2 * scale, 0.1 * scale, 0.1 * scale, 0, yaw, 'trunk');
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(-0.12, 2.0, 0), P(-1.3, 4.2, 0.2), P(-1.0, 4.35, 0.2), P(0.06, 2.3, 0)], 'trunk');
  sink.add([P(0.08, 2.4, 0.05), P(1.25, 3.9, -0.25), P(1.0, 4.15, -0.25), P(-0.04, 2.7, 0.05)], 'trunk');
}

function modelStone(sink, x, y, z, yaw, scale) {
  sinkBox(sink, x, y, z, 1.1 * scale, 2.6 * scale, 1.1 * scale, yaw, 'rock', { topKey: 'rockDark' });
  sinkBox(sink, x, y + 2.6 * scale, z, 1.5 * scale, 0.35 * scale, 1.5 * scale, yaw, 'misc');
}

function modelFlag(sink, x, y, z, yaw, scale) {
  sinkPrism(sink, x, z, y, y + 4.2 * scale, 0.07 * scale, 0.05 * scale, 0, 0, yaw, 'misc');
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(0.05, 4.15, 0), P(1.85, 3.85, 0.12), P(0.05, 3.4, 0), P(1.85, 3.15, 0.12)], 'accent1');
  sink.add([P(0.05, 3.4, 0), P(1.85, 3.15, 0.12), P(0.05, 2.85, 0), P(1.85, 2.45, 0.12)], 'accent2');
}

function modelDriftwood(sink, x, y, z, yaw, scale) {
  const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, y, z, yaw, scale);
  sink.add([P(-1.3, 0.15, 0), P(1.3, 0.25, 0), P(1.3, 0.5, 0), P(-1.3, 0.4, 0)], 'wood');
  sink.add([P(-1.0, 0.1, 0.35), P(0.9, 0.2, 0.35), P(0.9, 0.38, 0.35), P(-1.0, 0.28, 0.35)], 'rockDark');
  sink.add([P(-0.3, 0.45, -0.12), P(0.75, 0.95, -0.12), P(0.75, 1.1, -0.12), P(-0.3, 0.6, -0.12)], 'wood');
}

// 根据主题与随机数在岸上生成道具，返回需要发光的点
function buildProp(sink, type, x, y, z, yaw, scale, track) {
  switch (type) {
    case 'palm': modelPalm(sink, x, y, z, yaw, scale); return [];
    case 'pine': modelPine(sink, x, y, z, yaw, scale); return [];
    case 'rock': modelRock(sink, x, y, z, yaw, scale); return [];
    case 'hut': modelHut(sink, x, y, z, yaw, scale); return [];
    case 'umbrella': modelUmbrella(sink, x, y, z, yaw, scale); return [];
    case 'lighthouse': return [modelLighthouse(sink, x, y, z, yaw, scale)];
    case 'torchTower': return [modelTorchTower(sink, x, y, z, yaw, scale)];
    case 'torch': return [modelTorch(sink, x, y, z, yaw, scale)];
    case 'deadTree': modelDeadTree(sink, x, y, z, yaw, scale); return [];
    case 'stone': modelStone(sink, x, y, z, yaw, scale); return [];
    case 'flag': modelFlag(sink, x, y, z, yaw, scale); return [];
    case 'driftwood': modelDriftwood(sink, x, y, z, yaw, scale); return [];
    default: modelRock(sink, x, y, z, yaw, scale); return [];
  }
}

/* ----------------------------- 浮标与障碍物 ----------------------------- */

function buildEdgeMarker(sink, x, y, z, yaw, colorKey) {
  // 浮标：四棱锥 + 顶部小灯
  sinkPyramid(sink, x, y - 0.05, z, 0.42, 1.25, yaw + Math.PI / 4, colorKey);
  sinkPyramid(sink, x, y + 0.78, z, 0.2, 0.45, yaw, 'misc', { emissive: 0.6 });
  return [x, y + 1.45, z];
}

function buildObstacleModel(sink, type, x, z, yaw, scale, seed) {
  const r = makeRng(seed);
  const glows = [];
  if (type === 'rock') {
    const n = 6; const pts = [];
    for (let i = 0; i < n; i++) {
      const a = yaw + i * Math.PI * 2 / n + r() * 0.26;
      const rr = (1.55 + r() * 0.5) * scale;
      pts.push([x + Math.cos(a) * rr, 0.15 + r() * 0.3, z + Math.sin(a) * rr]);
    }
    const top = [x + 0.15, 2.7 * scale + r() * 0.5, z - 0.12];
    for (let i = 0; i < n; i++) sink.add([pts[i], pts[(i + 1) % n], top], i % 2 ? 'rock' : 'rockDark');
    // 次级小礁石
    const sx = x + Math.cos(yaw + 1.2) * 2.1 * scale, sz = z + Math.sin(yaw + 1.2) * 2.1 * scale;
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + yaw;
      const p1 = [sx + Math.cos(a) * 0.7 * scale, 0.05, sz + Math.sin(a) * 0.7 * scale];
      const p2 = [sx + Math.cos(a + Math.PI / 2) * 0.7 * scale, 0.05, sz + Math.sin(a + Math.PI / 2) * 0.7 * scale];
      sink.add([p1, p2, [sx, 0.95 * scale, sz]], i % 2 ? 'rockDark' : 'rock');
    }
  } else if (type === 'pylon') {
    // 红白相间的警戒桩
    sinkPrism(sink, x, z, -0.15, 0.9 * scale, 1.05 * scale, 0.98 * scale, 0, 0, yaw, 'accent1');
    sinkPrism(sink, x, z, 0.9 * scale, 1.65 * scale, 0.96 * scale, 0.9 * scale, 0, 0, yaw, 'misc');
    sinkPrism(sink, x, z, 1.65 * scale, 2.25 * scale, 0.88 * scale, 0.8 * scale, 0, 0, yaw, 'accent1');
    sinkPrism(sink, x, z, 2.25 * scale, 2.5 * scale, 0.84 * scale, 0.4 * scale, 0, 0, yaw, 'rockDark');
    sinkPyramid(sink, x, 2.45 * scale, z, 0.3 * scale, 0.55 * scale, yaw + 0.4, 'accent2', { emissive: 0.95 });
    glows.push([x, 2.95 * scale, z, 'accent2']);
  } else {
    // 漂浮货箱与油桶
    const P = (lx, ly, lz) => localToWorld(lx, ly, lz, x, 0, z, yaw, scale);
    const hw = 1.05, hd = 1.05, y0 = 0.12, y1 = 1.72;
    const b = [P(-hw, y0, -hd), P(hw, y0, -hd), P(hw, y0, hd), P(-hw, y0, hd)];
    const t = [P(-hw, y1, -hd), P(hw, y1, -hd), P(hw, y1, hd), P(-hw, y1, hd)];
    sink.add([t[0], t[1], t[2], t[3]], 'wood');
    for (let i = 0; i < 4; i++) sink.add([b[i], b[(i + 1) % 4], t[(i + 1) % 4], t[i]], i % 2 ? 'wood' : 'trunk');
    // 警示条
    const s0 = P(-hw * 1.01, 1.25, hd * 1.01), s1 = P(hw * 1.01, 1.25, hd * 1.01), s2 = P(hw * 1.01, 1.5, hd * 1.01), s3 = P(-hw * 1.01, 1.5, hd * 1.01);
    sink.add([s0, s1, s2, s3], 'accent2', { emissive: 0.3 });
    sinkPyramid(sink, x, y1 + 0.0, z, 0.34, 0.6, yaw + 0.3, 'accent1', { emissive: 0.85 });
    glows.push([x, 2.65 * scale, z, 'accent2']);
  }
  return glows;
}

/* ----------------------------- 起终点门 ----------------------------- */

// 在指定弧长 s 处架设跨越水道的门架（start 为起终点门，split 为分段计时门）
function buildGate(sink, geo, s, kind, glowsOut) {
  const hw = geo.halfWidth;
  const sample = geo.sample(s);
  const c = sample.x, cz = sample.z, rx = sample.rx, rz = sample.rz;
  const fx = sample.tx, fz = sample.tz;
  const yaw = Math.atan2(fx, fz);
  const isStart = kind === 'start';
  const span = hw + 1.9;
  const height = isStart ? 8.6 : 7.2;
  const pillarW = isStart ? 1.15 : 0.85;
  const baseY = 0.25;
  const mk = (lat, y, ahead) => [c + rx * lat + fx * ahead, y, cz + rz * lat + fz * ahead];
  const sideSigns = [-1, 1];
  for (const side of sideSigns) {
    const lat = side * span;
    const cx = c + rx * lat, czp = cz + rz * lat;
    sinkBox(sink, cx, baseY, czp, pillarW, height * 0.45, pillarW, yaw, 'misc');
    sinkBox(sink, cx, baseY + height * 0.45, czp, pillarW, height * 0.2, pillarW, yaw, 'accent1');
    sinkBox(sink, cx, baseY + height * 0.65, czp, pillarW, height * 0.35, pillarW, yaw, 'misc');
    // 柱顶灯
    sinkBox(sink, cx, baseY + height, czp, pillarW * 0.8, 0.5, pillarW * 0.8, yaw, 'accent2', { emissive: 0.95 });
    glowsOut.push({ x: cx, y: baseY + height + 0.25, z: czp, color: isStart ? 'accent2' : 'accent3', size: 1.9, kind: 'gate' });
  }
  // 横梁：上弦杆与下弦杆 + 中央横幅
  const beamY = baseY + height - 0.25;
  const t = 0.55; // 横梁前后厚度
  const mkQuad = (side, yTop, yBot, lat0, lat1, colorKey, opts) => {
    const a0 = mk(lat0, yTop, side * t * 0.5), a1 = mk(lat1, yTop, side * t * 0.5);
    const b1 = mk(lat1, yBot, side * t * 0.5), b0 = mk(lat0, yBot, side * t * 0.5);
    sink.add(side > 0 ? [a0, a1, b1, b0] : [a1, a0, b0, b1], colorKey, opts);
  };
  // 顶梁
  for (const side of [-1, 1]) mkQuad(side, beamY + 1.0, beamY + 0.2, -span, span, 'rockDark');
  sink.add([mk(-span, beamY + 1.0, -t / 2), mk(span, beamY + 1.0, -t / 2), mk(span, beamY + 1.0, t / 2), mk(-span, beamY + 1.0, t / 2)], 'rockDark');
  sink.add([mk(-span, beamY + 0.2, -t / 2), mk(span, beamY + 0.2, -t / 2), mk(span, beamY + 0.2, t / 2), mk(-span, beamY + 0.2, t / 2)], 'misc');
  // 横幅
  const bannerTop = beamY + 0.2, bannerBot = beamY - 1.25;
  if (isStart) {
    // 棋盘格终点横幅（横跨水道的 8 列 × 2 行）
    const cols = 8, rows = 2;
    for (const side of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        for (let cI = 0; cI < cols; cI++) {
          const lat0 = -span + 0.6 + (2 * span - 1.2) * cI / cols;
          const lat1 = -span + 0.6 + (2 * span - 1.2) * (cI + 1) / cols;
          const yT = bannerTop - (bannerTop - bannerBot) * r / rows;
          const yB = bannerTop - (bannerTop - bannerBot) * (r + 1) / rows;
          const light = (r + cI) % 2 === 0;
          mkQuad(side, yT, yB, lat0, lat1, light ? ['#ffffff', '#e9f2ff'] : ['#101820', '#0a1220'], { emissive: 0.45 });
        }
      }
    }
    // 横幅下方居中红条
    for (const side of [-1, 1]) mkQuad(side, bannerBot + 0.62, bannerBot + 0.05, -4.2, 4.2, 'accent1', { emissive: 0.5 });
    for (const side of [-1, 1]) mkQuad(side, bannerBot + 0.05, bannerBot - 0.35, -span, span, 'rockDark');
  } else {
    for (const side of [-1, 1]) {
      mkQuad(side, bannerTop, bannerBot, -span * 0.55, span * 0.55, 'accent3', { emissive: 0.45 });
      mkQuad(side, bannerTop, bannerBot, -span, -span * 0.55, 'rockDark');
      mkQuad(side, bannerTop, bannerBot, span * 0.55, span, 'rockDark');
    }
  }
  // 横梁中央灯
  glowsOut.push({ x: c, y: beamY + 0.3, z: cz, color: isStart ? 'accent2' : 'accent3', size: 2.3, kind: 'gate' });
  // 起点棋盘格水线（s=0 前后两排）
  if (isStart) {
    const cols = Math.max(8, Math.round(hw * 0.8));
    const cellW = (2 * hw) / cols;
    for (let row = 0; row < 2; row++) {
      const sA = -1.7 + row * 1.7, sB = sA + 1.7;
      const sa = geo.sample(sA), sb = geo.sample(sB);
      for (let col = 0; col < cols; col++) {
        const l0 = -hw + col * cellW, l1 = l0 + cellW;
        const P = (sm, lat) => [sm.x + sm.rx * lat, 0.105, sm.z + sm.rz * lat];
        const light = (row + col) % 2 === 0;
        sink.add([P(sa, l0), P(sa, l1), P(sb, l1), P(sb, l0)], light ? ['#ffffff', '#eaf3ff'] : ['#0b141c', '#07101c'], { emissive: 0.62 });
      }
    }
  }
}

/* ----------------------------- 玩家与 AI 摩托艇 ----------------------------- */

function orientedBoxFacesM(a, b, w, h) {
  const axis = v3norm(v3sub(b, a));
  let upRef = [0, 1, 0];
  if (Math.abs(v3dot(axis, upRef)) > 0.95) upRef = [0, 0, 1];
  const side = v3norm(v3cross(axis, upRef));
  const up2 = v3cross(side, axis);
  const corners = (p) => [
    v3add(v3add(p, v3scale(side, w / 2)), v3scale(up2, h / 2)),
    v3add(v3add(p, v3scale(side, -w / 2)), v3scale(up2, h / 2)),
    v3add(v3add(p, v3scale(side, -w / 2)), v3scale(up2, -h / 2)),
    v3add(v3add(p, v3scale(side, w / 2)), v3scale(up2, -h / 2)),
  ];
  const A = corners(a), B = corners(b);
  const quads = [];
  for (let i = 0; i < 4; i++) quads.push([A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]]);
  return quads;
}

function buildBoatMesh(livery) {
  const faces = [];
  const primary = hexToRgb(livery.primary);
  const secondary = hexToRgb(livery.secondary);
  const accent = hexToRgb(livery.accent);
  const suit = hexToRgb(livery.suit);
  const helmet = hexToRgb(livery.helmet);
  const dark = [18, 25, 32];
  const add = (pts, rgb, opts = {}) => {
    const flat = [];
    let cx = 0, cy = 0, cz = 0;
    // 所有摩托艇宽度缩短一半：横向坐标统一乘以 BOAT_WIDTH_SCALE
    for (let i = 0; i < pts.length; i++) { const sx = pts[i][0] * BOAT_WIDTH_SCALE; flat.push(sx, pts[i][1], pts[i][2]); cx += sx; cy += pts[i][1]; cz += pts[i][2]; }
    faces.push({ v: flat, n: polyNormal(flat), c: [cx / pts.length, cy / pts.length, cz / pts.length], col: rgb, e: opts.emissive || 0 });
  };
  const box = (cx, cy, cz, w, h, d, rgb, skipBottom = true, topRgb = null) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    add([p[4], p[5], p[6], p[7]], topRgb || rgb);
    add([p[0], p[1], p[5], p[4]], rgb);
    add([p[1], p[2], p[6], p[5]], rgb);
    add([p[2], p[3], p[7], p[6]], rgb);
    add([p[3], p[0], p[4], p[7]], rgb);
    if (!skipBottom) add([p[0], p[3], p[2], p[1]], rgb);
  };

  // 1) 艇体放样：四个横截面，六条纵向面片带
  const SEC = [
    { z: -1.80, hw: 0.54, yb: 0.36, yc: 0.50, yt: 0.78 },
    { z: -0.45, hw: 0.80, yb: 0.12, yc: 0.39, yt: 0.86 },
    { z: 0.85, hw: 0.60, yb: 0.25, yc: 0.47, yt: 0.90 },
    { z: 1.98, hw: 0.05, yb: 0.62, yc: 0.70, yt: 0.94 },
  ];
  const rings = SEC.map((s) => [
    [-s.hw * 0.88, s.yt, s.z], // 0 左甲板缘
    [-s.hw, s.yc, s.z],        // 1 左舷折线
    [0, s.yb, s.z],            // 2 龙骨
    [s.hw, s.yc, s.z],         // 3 右舷折线
    [s.hw * 0.88, s.yt, s.z],  // 4 右甲板缘
    [0, s.yt + 0.05, s.z],     // 5 甲板中线
  ]);
  const deckCol = darkenRgb(primary, 0.82);
  for (let i = 0; i < rings.length - 1; i++) {
    const A = rings[i], B = rings[i + 1];
    const front = i === rings.length - 2;
    const sideCol = front ? accent : primary;
    const dkCol = front ? darkenRgb(accent, 0.85) : deckCol;
    add([A[2], A[1], B[1], B[2]], secondary);
    add([A[2], A[3], B[3], B[2]], secondary);
    add([A[1], A[0], B[0], B[1]], sideCol);
    add([A[3], A[4], B[4], B[3]], sideCol);
    add([A[0], A[5], B[5], B[0]], dkCol);
    add([A[5], A[4], B[4], B[5]], dkCol);
  }
  // 艇尾封板与船首封板
  add([rings[0][0], rings[0][5], rings[0][4], rings[0][3], rings[0][2], rings[0][1]], darkenRgb(primary, 0.55));
  add([rings[3][1], rings[3][2], rings[3][3], rings[3][4], rings[3][5], rings[3][0]], accent);
  // 船头防撞条
  add([[-0.3, 0.93, 1.15], [0.3, 0.93, 1.15], [0.06, 0.96, 1.95], [-0.06, 0.96, 1.95]], secondary, { emissive: 0.1 });

  // 2) 座椅与靠背
  box(0, 1.03, -0.55, 0.48, 0.26, 1.32, dark, true, [32, 42, 52]);
  box(0, 1.23, -1.12, 0.44, 0.2, 0.16, dark, true);
  // 3) 骑手躯干（梯形截面）
  const torsoB = [[-0.2, 1.13, -0.5], [0.2, 1.13, -0.5], [0.2, 1.13, -0.24], [-0.2, 1.13, -0.24]];
  const torsoT = [[-0.3, 1.74, -0.4], [0.3, 1.74, -0.4], [0.27, 1.74, -0.14], [-0.27, 1.74, -0.14]];
  add([torsoB[3], torsoB[2], torsoT[2], torsoT[3]], suit);
  add([torsoB[1], torsoB[0], torsoT[0], torsoT[1]], suit);
  add([torsoB[0], torsoB[3], torsoT[3], torsoT[0]], suit);
  add([torsoB[2], torsoB[1], torsoT[1], torsoT[2]], suit);
  add([torsoT[0], torsoT[1], torsoT[2], torsoT[3]], accent);
  // 背部号码条
  add([[-0.12, 1.28, -0.245], [0.12, 1.28, -0.245], [0.15, 1.62, -0.155], [-0.15, 1.62, -0.155]], secondary, { emissive: 0.08 });
  // 4) 头盔与面罩
  box(0, 1.97, -0.16, 0.38, 0.36, 0.42, helmet, false, lightenRgb(helmet, 0.2));
  add([[-0.15, 1.9, 0.052], [0.15, 1.9, 0.052], [0.14, 2.05, 0.052], [-0.14, 2.05, 0.052]], [20, 28, 38]);
  // 头盔顶部条纹
  add([[-0.05, 2.155, -0.32], [0.05, 2.155, -0.32], [0.05, 2.155, 0.0], [-0.05, 2.155, 0.0]], primary);
  // 5) 手臂（握把）
  for (const s of [-1, 1]) {
    const quads = orientedBoxFacesM([s * 0.33, 1.66, -0.22], [s * 0.44, 1.34, 0.42], 0.14, 0.14);
    for (const q of quads) add(q, suit);
  }
  // 6) 车把立柱与横把
  for (const q of orientedBoxFacesM([0, 0.92, 0.42], [0, 1.34, 0.46], 0.1, 0.1)) add(q, dark);
  for (const q of orientedBoxFacesM([-0.52, 1.34, 0.46], [0.52, 1.34, 0.46], 0.1, 0.1)) add(q, dark);
  // 把手末端
  box(-0.52, 1.34, 0.46, 0.13, 0.14, 0.14, accent, false);
  box(0.52, 1.34, 0.46, 0.13, 0.14, 0.14, accent, false);
  // 7) 艇尾推进器
  box(0, 0.56, -1.9, 0.38, 0.32, 0.28, [20, 27, 34], false);
  return { faces, anchors: BOAT_ANCHORS, livery };
}

const BOAT_ANCHORS = {
  boost: [0, 0.56, -2.08],
  bow: [0, 1.0, 1.88],
  brakeL: [-0.18, 0.82, -1.82],
  brakeR: [0.18, 0.82, -1.82],
  turnL: [-0.43, 0.94, 0.35],
  turnR: [0.43, 0.94, 0.35],
  headTop: [0, 2.55, -0.1],
  sternL: [-0.26, 0.08, -1.7],
  sternR: [0.26, 0.08, -1.7],
};

function buildAllBoatMeshes() {
  return LIVERIES.map((lv) => buildBoatMesh(lv));
}

// 船体局部坐标 → 世界坐标（含横摇、纵摇、打圈旋转、浮沉）
function boatLocalToWorld(boat, lx, ly, lz) {
  const roll = boat.visRoll || 0, pitch = boat.visPitch || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const x1 = lx * cr - ly * sr;
  const y1 = lx * sr + ly * cr;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y2 = y1 * cp + lz * sp;
  const z2 = -y1 * sp + lz * cp;
  return localToWorld(x1, y2, z2, boat.x, boat.visY || 0, boat.z, boat.visYaw, 1);
}

// 提交一艘赛艇的网格到渲染器
function submitBoat(renderer, boat, mesh, env, time) {
  const faces = mesh.faces;
  const roll = boat.visRoll || 0, pitch = boat.visPitch || 0;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cy = Math.cos(boat.visYaw), sy = Math.sin(boat.visYaw);
  const ox = boat.x, oy = boat.visY || 0, oz = boat.z;
  const camX = renderer.camera.pos[0], camY = renderer.camera.pos[1], camZ = renderer.camera.pos[2];
  const ld = env.lightDir;
  const amb = env.ambient, dif = env.diffuse;
  const fog = env.fog, fogStart = env.fogStart, fogEnd = env.fogEnd;
  const visited = {};
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    // 旋转法线：roll(Z) -> pitch(X) -> yaw(Y)
    let n = face.n;
    let nx = n[0] * cr - n[1] * sr, ny = n[0] * sr + n[1] * cr, nz = n[2];
    const ny2 = ny * cp + nz * sp, nz2 = -ny * sp + nz * cp;
    const wnx = nx * cy + nz2 * sy, wny = ny2, wnz = -nx * sy + nz2 * cy;
    // 旋转顶点
    const v = face.v;
    const out = [];
    for (let i = 0; i < v.length; i += 3) {
      const lx = v[i], ly = v[i + 1], lz = v[i + 2];
      const x1 = lx * cr - ly * sr, y1 = lx * sr + ly * cr;
      const y2 = y1 * cp + lz * sp, z2 = -y1 * sp + lz * cp;
      out.push(ox + x1 * cy + z2 * sy, oy + y2, oz - x1 * sy + z2 * cy);
    }
    // 面中心（约等于原点 + 旋转中心）
    const c = face.c;
    const c1x = c[0] * cr - c[1] * sr, c1y = c[0] * sr + c[1] * cr;
    const c2y = c1y * cp + c[2] * sp, c2z = -c1y * sp + c[2] * cp;
    const ccx = ox + c1x * cy + c2z * sy, ccy = oy + c2y, ccz = oz - c1x * sy + c2z * cy;
    // 双面光照：法线翻向相机
    const vx = camX - ccx, vy = camY - ccy, vz = camZ - ccz;
    const vb = Math.hypot(vx, vy, vz) || 1;
    const facing = (wnx * vx + wny * vy + wnz * vz) / vb;
    const sgn = facing >= 0 ? 1 : -1;
    const ndl = Math.max(0, (wnx * sgn) * ld[0] + (wny * sgn) * ld[1] + (wnz * sgn) * ld[2]);
    const light = face.e > 0 ? 1 : amb + dif * ndl;
    const col = face.col;
    let r = col[0] * light, g = col[1] * light, b = col[2] * light;
    if (face.e > 0) {
      const k = face.e;
      r = r * (1 - k) + (col[0] + 18) * k; g = g * (1 - k) + (col[1] + 18) * k; b = b * (1 - k) + (col[2] + 18) * k;
    }
    const fogT = clamp((vb - fogStart) / (fogEnd - fogStart), 0, 0.82);
    r = r * (1 - fogT) + fog[0] * fogT; g = g * (1 - fogT) + fog[1] * fogT; b = b * (1 - fogT) + fog[2] * fogT;
    const fill = rgbCss(r, g, b);
    renderer.addPolyFlat(out, fill, { seam: false });
  }
}

  /* ───────────── 40-world.js ───────────── */
/* ==========================================================================
   40-world.js — 赛道几何、分块网格、障碍/门架/道具布置、天空与水面渲染
   ========================================================================== */

const TRACK_DS = 4;
const CHUNK_SEGS = 4;
const WATER_COLS = 4;
const CHUNK_CULL_DIST = 160;

function buildCenterline(def) {
  const n = def.radial.length;
  const controls = [];
  for (let i = 0; i < n; i++) {
    const a = (def.rotation || 0) + (i * Math.PI * 2) / n;
    const r = def.baseRadius * def.radial[i];
    controls.push([Math.cos(a) * r * def.scaleX, Math.sin(a) * r * def.scaleZ]);
  }
  // 闭合 Catmull-Rom 密集采样
  const sub = 40;
  const dense = [];
  const cr = (p0, p1, p2, p3, t) => {
    const t2 = t * t, t3 = t2 * t;
    const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    return [f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])];
  };
  for (let i = 0; i < n; i++) {
    const p0 = controls[(i - 1 + n) % n], p1 = controls[i], p2 = controls[(i + 1) % n], p3 = controls[(i + 2) % n];
    for (let k = 0; k < sub; k++) dense.push(cr(p0, p1, p2, p3, k / sub));
  }
  const dn = dense.length;
  const cum = new Float64Array(dn + 1);
  for (let i = 0; i < dn; i++) {
    const a = dense[i], b = dense[(i + 1) % dn];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const total = cum[dn];
  const N = Math.round(total / TRACK_DS);
  const ds = total / N;
  // 等弧长重采样
  const cx = new Float64Array(N), cz = new Float64Array(N);
  let j = 0;
  for (let k = 0; k < N; k++) {
    const target = k * ds;
    while (j < dn - 1 && cum[j + 1] < target) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = (target - cum[j]) / seg;
    const a = dense[j], b = dense[(j + 1) % dn];
    cx[k] = a[0] + (b[0] - a[0]) * t;
    cz[k] = a[1] + (b[1] - a[1]) * t;
  }
  const compute = () => {
    const tx = new Float64Array(N), tz = new Float64Array(N), rx = new Float64Array(N), rz = new Float64Array(N);
    const kappa = new Float64Array(N), absK = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      let dx = cx[b] - cx[a], dz = cz[b] - cz[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l; dz /= l;
      tx[i] = dx; tz[i] = dz; rx[i] = dz; rz[i] = -dx;
    }
    for (let i = 0; i < N; i++) {
      const a = (i - 1 + N) % N, b = (i + 1) % N;
      const da = wrapAngle(Math.atan2(tx[b], tz[b]) - Math.atan2(tx[a], tz[a]));
      kappa[i] = da / (2 * ds);
      absK[i] = Math.abs(kappa[i]);
    }
    return { tx, tz, rx, rz, kappa, absK };
  };
  let frame = compute();
  // 将起终点旋转到最平直的路段（平滑后 |曲率| 最小处）
  const smoothK = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    let s = 0;
    for (let k = -6; k <= 6; k++) s += frame.absK[(i + k + N) % N];
    smoothK[i] = s;
  }
  let bestI = 0;
  for (let i = 1; i < N; i++) if (smoothK[i] < smoothK[bestI]) bestI = i;
  if (bestI !== 0) {
    const rcx = new Float64Array(N), rcz = new Float64Array(N);
    for (let i = 0; i < N; i++) { rcx[i] = cx[(i + bestI) % N]; rcz[i] = cz[(i + bestI) % N]; }
    cx.set(rcx); cz.set(rcz);
    frame = compute();
  }
  return { N, length: total, ds, cx, cz, tx: frame.tx, tz: frame.tz, rx: frame.rx, rz: frame.rz, kappa: frame.kappa, absK: frame.absK };
}

function trackPointAtS(cl, s, lateral = 0) {
  const L = cl.length, N = cl.N, ds = cl.ds;
  const f = mod(s, L) / ds;
  const i0 = Math.floor(f) % N, i1 = (i0 + 1) % N, t = f - Math.floor(f);
  let tx = cl.tx[i0] + (cl.tx[i1] - cl.tx[i0]) * t;
  let tz = cl.tz[i0] + (cl.tz[i1] - cl.tz[i0]) * t;
  const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
  const x = cl.cx[i0] + (cl.cx[i1] - cl.cx[i0]) * t;
  const z = cl.cz[i0] + (cl.cz[i1] - cl.cz[i0]) * t;
  return {
    x: x + tz * lateral, z: z - tx * lateral,
    cx: x, cz: z, tx, tz, rx: tz, rz: -tx, idx: i0,
  };
}

function projectOnTrack(cl, px, pz, hintIdx = -1) {
  const N = cl.N, ds = cl.ds, L = cl.length;
  let start = 0, count = N;
  if (hintIdx >= 0) {
    start = hintIdx - 6;
    count = 13;
  }
  let bestD = Infinity, bestI = 0, bestT = 0, bestQx = 0, bestQz = 0, bestTx = 0, bestTz = 0;
  for (let k = 0; k < count; k++) {
    const i = mod(start + k, N), j = (i + 1) % N;
    const ax = cl.cx[i], az = cl.cz[i];
    const abx = cl.cx[j] - ax, abz = cl.cz[j] - az;
    const len2 = abx * abx + abz * abz || 1;
    let t = ((px - ax) * abx + (pz - az) * abz) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + abx * t, qz = az + abz * t;
    const dx = px - qx, dz = pz - qz;
    const d = dx * dx + dz * dz;
    if (d < bestD) {
      bestD = d; bestI = i; bestT = t; bestQx = qx; bestQz = qz;
      const l = Math.sqrt(len2);
      bestTx = abx / l; bestTz = abz / l;
    }
  }
  const rx = bestTz, rz = -bestTx;
  const lateral = (px - bestQx) * rx + (pz - bestQz) * rz;
  return {
    s: mod((bestI + bestT) * ds, L), lateral, idx: bestI, t: bestT,
    qx: bestQx, qz: bestQz, tx: bestTx, tz: bestTz, rx, rz,
  };
}

class TrackGeometry {
  constructor(def) {
    this.def = def;
    this.id = def.id;
    this.halfWidth = def.halfWidth;
    this.hw = def.halfWidth;
    const cl = buildCenterline(def);
    this.cl = cl;
    this.N = cl.N; this.ds = cl.ds; this.length = cl.length; this.L = cl.length;
    this.cullDist = CHUNK_CULL_DIST;
    this.chunks = [];
    this.obstacles = [];
    this.gates = [];
    this.stats = this._computeStats();
    this._build();
  }

  _computeStats() {
    const cl = this.cl, N = this.N;
    let minR = Infinity, tight = 0;
    for (let i = 0; i < N; i++) {
      const k = cl.absK[i];
      const R = k > 1e-6 ? 1 / k : 1e9;
      if (R < minR) minR = R;
      if (R < 70) tight++;
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    const pad = this.hw + 8;
    for (let i = 0; i < N; i++) {
      minX = Math.min(minX, cl.cx[i] - pad); maxX = Math.max(maxX, cl.cx[i] + pad);
      minZ = Math.min(minZ, cl.cz[i] - pad); maxZ = Math.max(maxZ, cl.cz[i] + pad);
    }
    return {
      length: Math.round(this.length),
      halfWidth: this.hw,
      minRadius: Math.round(minR),
      tightFraction: +(tight / N).toFixed(3),
      samples: N,
      obstacles: this.def.obstacleCount,
      bbox: { minX, maxX, minZ, maxZ },
    };
  }

  sample(s) { return trackPointAtS(this.cl, s); }
  pointAt(s, lateral) { const p = trackPointAtS(this.cl, s, lateral); return [p.x, p.z]; }
  project(x, z, hintIdx = -1) { return projectOnTrack(this.cl, x, z, hintIdx); }
  projectGlobal(x, z) { return projectOnTrack(this.cl, x, z, -1); }

  maxCurvatureAhead(s, dist, step = 2) {
    let m = 0;
    const n = Math.max(1, Math.round(dist / step));
    for (let k = 1; k <= n; k++) {
      const idx = mod(Math.floor(mod(s + k * step, this.length) / this.ds), this.N);
      const v = this.cl.absK[idx];
      if (v > m) m = v;
    }
    return m;
  }

  // 距离赛道中心线的最近点（用于调试/测试）
  signedLateral(x, z) { return this.projectGlobal(x, z).lateral; }

  _build() {
    const def = this.def, hw = this.hw, cl = this.cl, N = this.N, ds = this.ds, L = this.length;
    const biome = BIOMES[def.biome];
    const sink = createStaticSink(biome.day, biome.night);
    const rngObs = makeRng(hashString(def.id + ':obs'));
    // ---------- 障碍物 ----------
    const OBS_TYPES = [
      { type: 'rock', radius: 2.0, scale: 1.0 },
      { type: 'pylon', radius: 1.6, scale: 1.15 },
      { type: 'crate', radius: 1.85, scale: 1.2 },
    ];
    const obsCount = def.obstacleCount;
    for (let k = 0; k < obsCount; k++) {
      const frac = 0.16 + ((k + 0.5) / obsCount) * 0.78 + (rngObs() - 0.5) * 0.014;
      const s = mod(frac, 1) * L;
      const side = k % 2 === 0 ? 1 : -1;
      const lateral = side * hw * (0.14 + rngObs() * 0.22);
      const pickR = rngObs();
      const kind = pickR < 0.42 ? OBS_TYPES[0] : pickR < 0.68 ? OBS_TYPES[1] : OBS_TYPES[2];
      const p = trackPointAtS(cl, s, lateral);
      this.obstacles.push({
        id: k, s, lateral, x: p.x, z: p.z, radius: kind.radius, type: kind.type, scale: kind.scale,
        yaw: rngObs() * Math.PI * 2, seed: Math.floor(rngObs() * 0x7fffffff),
        chunk: Math.floor((s / ds) / CHUNK_SEGS) % Math.max(1, Math.ceil(N / CHUNK_SEGS)),
      });
    }
    // ---------- 分块 ----------
    const chunkCount = Math.ceil(N / CHUNK_SEGS);
    const bankY = (lat) => {
      const d = Math.abs(lat) - (hw + 2.25);
      return 1.35 + clamp(d / 3.8, 0, 1) * 0.37;
    };
    for (let c = 0; c < chunkCount; c++) {
      const cSink = createStaticSink(biome.day, biome.night);
      const segStart = c * CHUNK_SEGS;
      const segEnd = Math.min(N, segStart + CHUNK_SEGS);
      const water = [];
      const glows = [];
      for (let i = segStart; i < segEnd; i++) {
        const j = (i + 1) % N;
        const ax = cl.cx[i], az = cl.cz[i], bx = cl.cx[j], bz = cl.cz[j];
        const arx = cl.rx[i], arz = cl.rz[i], brx = cl.rx[j], brz = cl.rz[j];
        // 岸坡、岸顶、外崖（两侧）
        for (const side of [-1, 1]) {
          const P = (x, z, rx, rz, lat, y) => [x + rx * lat * side, y, z + rz * lat * side];
          const lat0 = hw + 0.15, lat1 = hw + 2.25, lat2 = hw + 6.05, lat3 = hw + 7.9;
          const a0 = P(ax, az, arx, arz, lat0, 0.04), b0 = P(bx, bz, brx, brz, lat0, 0.04);
          const a1 = P(ax, az, arx, arz, lat1, 1.35), b1 = P(bx, bz, brx, brz, lat1, 1.35);
          const a2 = P(ax, az, arx, arz, lat2, 1.72), b2 = P(bx, bz, brx, brz, lat2, 1.72);
          const a3 = P(ax, az, arx, arz, lat3, -1.6), b3 = P(bx, bz, brx, brz, lat3, -1.6);
          cSink.add(side > 0 ? [a0, b0, b1, a1] : [b0, a0, a1, b1], i % 2 ? 'bankSlope' : 'bankLow', { seam: true });
          cSink.add(side > 0 ? [a1, b1, b2, a2] : [b1, a1, a2, b2], i % 3 === 0 ? 'bankTop' : 'bankTop', { seam: true });
          cSink.add(side > 0 ? [a2, b2, b3, a3] : [b2, a2, a3, b3], 'cliff', { seam: true });
          // 水线泡沫带
          const f0 = P(ax, az, arx, arz, hw - 0.62, 0.075), f1 = P(bx, bz, brx, brz, hw - 0.62, 0.075);
          const f2 = P(bx, bz, brx, brz, hw + 0.18, 0.075), f3 = P(ax, az, arx, arz, hw + 0.18, 0.075);
          cSink.add([f0, f1, f2, f3], 'foam', { seam: true, alpha: 0.56, emissive: 0.3 });
        }
        // 水面分列面片
        for (let col = 0; col < WATER_COLS; col++) {
          const l0 = -hw + (2 * hw * col) / WATER_COLS;
          const l1 = -hw + (2 * hw * (col + 1)) / WATER_COLS;
          const v = [
            ax + arx * l0, 0.02, az + arz * l0,
            bx + brx * l0, 0.02, bz + brz * l0,
            bx + brx * l1, 0.02, bz + brz * l1,
            ax + arx * l1, 0.02, az + arz * l1,
          ];
          const midLat = (l0 + l1) / 2;
          water.push({
            v, mx: (ax + bx) / 2 + ((arx + brx) / 2) * midLat, mz: (az + bz) / 2 + ((arz + brz) / 2) * midLat,
            ms: (i + 0.5) * ds, mlat: midLat, edge: col === 0 || col === WATER_COLS - 1, col, seg: i,
          });
        }
        // 岸线浮标：每两段一对，红白交替
        if (i % 2 === 0) {
          const sm = trackPointAtS(cl, i * ds);
          for (const side of [-1, 1]) {
            const lat = side * (hw + 0.82);
            const bx2 = sm.cx + sm.rx * lat, bz2 = sm.cz + sm.rz * lat;
            const key = ((i / 2 + (side > 0 ? 1 : 0)) % 2 === 0) ? 'accent1' : 'misc';
            const g = buildEdgeMarker(cSink, bx2, 0.06, bz2, Math.atan2(sm.tx, sm.tz), key);
            glows.push({ x: g[0], y: g[1], z: g[2], color: 'accent2', size: 1.35, kind: 'buoy', day: 0.18, night: 0.9 });
          }
        }
      }
      // 障碍物模型（挂到对应分块）
      for (const obs of this.obstacles) {
        if (obs.chunk !== c) continue;
        const gs = buildObstacleModel(cSink, obs.type, obs.x, obs.z, obs.yaw, obs.scale, obs.seed);
        for (const g of gs) glows.push({ x: g[0], y: g[1], z: g[2], color: g[3], size: 2.1, kind: 'obstacle', day: 0.35, night: 1.0 });
        // 障碍周围浪花提示环（无碰撞的小型水面浮圈）
        const ringR = obs.radius + 0.75;
        const ringCol = 'accent2';
        for (let q = 0; q < 6; q++) {
          const a0 = (q / 6) * Math.PI * 2, a1 = ((q + 0.62) / 6) * Math.PI * 2;
          const rr0 = ringR - 0.16, rr1 = ringR + 0.16;
          const v = [
            obs.x + Math.cos(a0) * rr0, 0.09, obs.z + Math.sin(a0) * rr0,
            obs.x + Math.cos(a0) * rr1, 0.09, obs.z + Math.sin(a0) * rr1,
            obs.x + Math.cos(a1) * rr1, 0.09, obs.z + Math.sin(a1) * rr1,
            obs.x + Math.cos(a1) * rr0, 0.09, obs.z + Math.sin(a1) * rr0,
          ];
          cSink.add(v, ringCol, { emissive: 0.55, alpha: 0.75 });
        }
      }
      // 岸边道具
      const rng = makeRng(hashString(def.id + ':chunk:' + c));
      const chunkS0 = segStart * ds;
      const gateSList = [0, 0.25 * L, 0.5 * L, 0.75 * L];
      const nearGate = (s) => gateSList.some((g) => Math.abs(forwardDelta(g, s, L)) < 8.5);
      const props = biome.props;
      const landmarkEvery = 13;
      for (const side of [-1, 1]) {
        let count = 1 + (rng() < 0.55 ? 1 : 0);
        const isLandmark = (c % landmarkEvery === 5) && ((c % 2 === 0) ? side === 1 : side === -1);
        for (let pI = 0; pI < count; pI++) {
          const sOff = (rng() * 0.84 + 0.08) * (segEnd - segStart) * ds;
          const sProp = mod(chunkS0 + sOff, L);
          if (nearGate(sProp)) continue;
          let type;
          let scale = 0.9 + rng() * 0.42;
          if (isLandmark && pI === 0) {
            if (biome.landmark === 'lighthouse') { type = 'lighthouse'; scale = 0.95 + rng() * 0.1; }
            else { type = 'torchTower'; scale = 0.95 + rng() * 0.1; }
          } else {
            type = props[Math.floor(rng() * props.length)];
          }
          const lat = side * (hw + (type === 'lighthouse' || type === 'torchTower' ? 4.15 : 3.15 + rng() * 2.05));
          const sm = trackPointAtS(cl, sProp);
          const px = sm.cx + sm.rx * lat, pz = sm.cz + sm.rz * lat;
          const py = bankY(lat) - 0.06;
          const yaw = rng() * Math.PI * 2;
          const gs = buildProp(cSink, type, px, py, pz, yaw, scale, def);
          for (const g of gs) {
            const isBig = type === 'lighthouse' || type === 'torchTower';
            glows.push({
              x: g[0], y: g[1], z: g[2], color: def.biome === 'volcano' ? 'accent1' : 'accent2',
              size: isBig ? 5.2 : 2.2, kind: 'prop', day: 0.25, night: 1.0,
            });
          }
        }
      }
      const midS = (segStart + (segEnd - segStart) / 2) * ds;
      const mid = trackPointAtS(cl, midS);
      this.chunks.push({
        c, segStart, segEnd,
        center: [mid.cx, 0, mid.cz],
        faces: cSink.faces, water, glows,
      });
    }
    // ---------- 起终点门与分段门 ----------
    const gateDefs = [
      { s: 0, kind: 'start' },
      { s: 0.25 * L, kind: 'split' },
      { s: 0.5 * L, kind: 'split' },
      { s: 0.75 * L, kind: 'split' },
    ];
    for (const gd of gateDefs) {
      const gSink = createStaticSink(biome.day, biome.night);
      const gGlows = [];
      buildGate(gSink, this, gd.s, gd.kind, gGlows);
      const ci = Math.floor((mod(gd.s, L) / ds) / CHUNK_SEGS) % chunkCount;
      const ch = this.chunks[ci];
      for (const f of gSink.faces) ch.faces.push(f);
      for (const g of gGlows) {
        ch.glows.push({
          x: g.x, y: g.y, z: g.z, color: g.color, size: g.size, kind: g.kind,
          day: gd.kind === 'start' ? 0.45 : 0.3, night: 1.0,
        });
      }
      this.gates.push({ s: gd.s, kind: gd.kind, x: trackPointAtS(cl, gd.s).cx, z: trackPointAtS(cl, gd.s).cz });
    }
    this.stats.gates = this.gates.length;
    this.stats.chunks = this.chunks.length;
    this.stats.trackFaces = this.chunks.reduce((a, ch) => a + ch.faces.length, 0);
    this.stats.waterFaces = this.chunks.reduce((a, ch) => a + ch.water.length, 0);
  }
}

/* ----------------------------- 环境调色板 ----------------------------- */

function envTableFrom(theme, biome) {
  const out = {};
  for (const key of Object.keys(theme)) {
    const v = theme[key];
    out[key] = typeof v === 'string' ? hexToRgb(v) : v;
  }
  for (const key of Object.keys(biome)) {
    if (typeof biome[key] === 'string') out[key] = hexToRgb(biome[key]);
  }
  const ld = out.lightDir;
  const l = Math.hypot(ld[0], ld[1], ld[2]) || 1;
  out.lightDir = [ld[0] / l, ld[1] / l, ld[2] / l];
  const sd = out.sunDir;
  const sl = Math.hypot(sd[0], sd[1], sd[2]) || 1;
  out.sunDir = [sd[0] / sl, sd[1] / sl, sd[2] / sl];
  return out;
}

const ENV_RGB_TABLE = {};
function initEnvTables() {
  if (ENV_RGB_TABLE.ready) return;
  for (const biomeId of Object.keys(BIOMES)) {
    ENV_RGB_TABLE[biomeId] = {
      day: envTableFrom(THEMES.day, BIOMES[biomeId].day),
      night: envTableFrom(THEMES.night, BIOMES[biomeId].night),
    };
  }
  ENV_RGB_TABLE.ready = true;
}

function getEnv(trackDef, themeMix) {
  initEnvTables();
  const table = ENV_RGB_TABLE[trackDef.biome] || ENV_RGB_TABLE.coral;
  const A = table.day, B = table.night, t = clamp(themeMix, 0, 1);
  const out = { mix: t };
  for (const key of Object.keys(A)) {
    const a = A[key], b = B[key];
    if (Array.isArray(a)) out[key] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    else out[key] = a + (b - a) * t;
  }
  return out;
}

/* ----------------------------- 天空与远海 ----------------------------- */

const SKY_STARS = (() => {
  const r = makeRng(20261227);
  const arr = [];
  for (let i = 0; i < 150; i++) {
    const az = r() * Math.PI * 2;
    const el = 0.05 + r() * 1.2;
    arr.push({ dx: Math.cos(el) * Math.sin(az), dy: Math.sin(el), dz: Math.cos(el) * Math.cos(az), size: 0.7 + r() * 1.5, ph: r() * 6.28, sp: 0.6 + r() * 1.4 });
  }
  return arr;
})();

const SKY_CLOUDS = (() => {
  const r = makeRng(77123);
  const arr = [];
  for (let i = 0; i < 16; i++) {
    const az = (i / 16) * Math.PI * 2 + r() * 0.3;
    const el = 0.1 + r() * 0.36;
    const puffs = [];
    const n = 4 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) puffs.push({ ox: (k - (n - 1) / 2) * 0.8 + (r() - 0.5) * 0.4, oy: (r() - 0.5) * 0.35, rx: 0.7 + r() * 0.6, ry: 0.32 + r() * 0.22 });
    arr.push({ az, el, scale: 0.045 + r() * 0.035, puffs, speed: 0.004 + r() * 0.006, shade: r() * 0.5 });
  }
  return arr;
})();

function drawSky(renderer, env, time, opts = {}) {
  const ctx = renderer.ctx, w = renderer.width, h = renderer.height, cam = renderer.camera;
  const hy = clamp(cam.horizonY, -h * 0.2, h * 0.85);
  const skyBottom = Math.max(hy, 0);
  // 天空渐变
  const sky = ctx.createLinearGradient(0, 0, 0, Math.max(skyBottom, 1));
  sky.addColorStop(0, rgbCss(env.skyTop[0], env.skyTop[1], env.skyTop[2]));
  sky.addColorStop(0.55, rgbCss(env.skyMid[0], env.skyMid[1], env.skyMid[2]));
  sky.addColorStop(1, rgbCss(env.skyHorizon[0], env.skyHorizon[1], env.skyHorizon[2]));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, Math.max(0, skyBottom + 2));

  // 星空
  if (env.starAlpha > 0.02) {
    for (let i = 0; i < SKY_STARS.length; i++) {
      const st = SKY_STARS[i];
      const pt = cam.dirToScreen(st.dx, st.dy, st.dz);
      if (!pt) continue;
      if (pt.y > skyBottom - 2 || pt.x < -5 || pt.x > w + 5) continue;
      const tw = 0.55 + 0.45 * Math.sin(time * st.sp + st.ph);
      ctx.globalAlpha = env.starAlpha * tw * clamp(st.dy * 2.2, 0.1, 1);
      ctx.fillStyle = i % 7 === 0 ? '#ffe9c4' : '#e8f3ff';
      const sz = st.size * (0.8 + env.starAlpha * 0.3);
      ctx.fillRect(pt.x, pt.y, sz, sz);
    }
    ctx.globalAlpha = 1;
  }

  // 云层
  const cloudAlpha = lerp(0.78, 0.34, env.mix);
  for (let i = 0; i < SKY_CLOUDS.length; i++) {
    const cl = SKY_CLOUDS[i];
    const az = cl.az + time * cl.speed * (opts.cloudSpeed || 1);
    const ce = Math.cos(cl.el), se = Math.sin(cl.el);
    const pt = cam.dirToScreen(Math.sin(az) * ce, se, Math.cos(az) * ce);
    if (!pt) continue;
    const base = (cl.scale * cam.focal * 1.6);
    if (pt.x < -base * 4 || pt.x > w + base * 4 || pt.y > skyBottom) continue;
    // 每朵云所有云团合并为一条路径并只填充一次，避免重叠处出现半透明斑块
    ctx.globalAlpha = cloudAlpha * (0.72 + 0.2 * Math.sin(cl.az * 3.1));
    ctx.fillStyle = rgbCss(
      lerp(env.cloud[0], env.cloudShade[0], cl.shade),
      lerp(env.cloud[1], env.cloudShade[1], cl.shade),
      lerp(env.cloud[2], env.cloudShade[2], cl.shade),
    );
    ctx.beginPath();
    for (let k = 0; k < cl.puffs.length; k++) {
      const pf = cl.puffs[k];
      ctx.moveTo(pt.x + pf.ox * base + pf.rx * base, pt.y + pf.oy * base);
      ctx.ellipse(pt.x + pf.ox * base, pt.y + pf.oy * base, pf.rx * base, pf.ry * base, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 太阳 / 月亮
  const sd = env.sunDir;
  const body = cam.dirToScreen(sd[0], sd[1], sd[2]);
  const refX = body ? body.x : w * 0.2;
  if (body) {
    const night = env.mix;
    const R = Math.min(w, h) * (0.036 - night * 0.006);
    const gr = ctx.createRadialGradient(body.x, body.y, R * 0.2, body.x, body.y, R * 7.5);
    gr.addColorStop(0, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0.72 - night * 0.2));
    gr.addColorStop(0.35, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0.24));
    gr.addColorStop(1, rgbCss(env.sunGlow[0], env.sunGlow[1], env.sunGlow[2], 0));
    ctx.fillStyle = gr;
    ctx.fillRect(body.x - R * 8, body.y - R * 8, R * 16, R * 16);
    ctx.fillStyle = rgbCss(env.sun[0], env.sun[1], env.sun[2]);
    ctx.beginPath();
    ctx.arc(body.x, body.y, R, 0, Math.PI * 2);
    ctx.fill();
    if (night > 0.35) {
      // 月牙遮罩
      ctx.fillStyle = rgbCss(env.skyTop[0], env.skyTop[1], env.skyTop[2], clamp((night - 0.35) / 0.5, 0, 0.92));
      ctx.beginPath();
      ctx.arc(body.x + R * 0.42, body.y - R * 0.22, R * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 远海
  const seaTop = Math.max(0, skyBottom);
  const sea = ctx.createLinearGradient(0, seaTop, 0, h);
  sea.addColorStop(0, rgbCss(env.seaFar[0], env.seaFar[1], env.seaFar[2]));
  sea.addColorStop(0.35, rgbCss(lerp(env.seaFar[0], env.seaNear[0], 0.55), lerp(env.seaFar[1], env.seaNear[1], 0.55), lerp(env.seaFar[2], env.seaNear[2], 0.55)));
  sea.addColorStop(1, rgbCss(env.seaNear[0], env.seaNear[1], env.seaNear[2]));
  ctx.fillStyle = sea;
  ctx.fillRect(0, seaTop, w, h - seaTop);

  // 地平线雾带
  const haze = ctx.createLinearGradient(0, seaTop - 26, 0, seaTop + 34);
  haze.addColorStop(0, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0));
  haze.addColorStop(0.5, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0.6));
  haze.addColorStop(1, rgbCss(env.fog[0], env.fog[1], env.fog[2], 0));
  ctx.fillStyle = haze;
  ctx.fillRect(0, seaTop - 26, w, 60);

  // 日月倒影光带
  if (body) {
    const glow = env.sunGlow;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const reflH = Math.min(h - seaTop, h * 0.34);
    for (let k = 0; k < 14; k++) {
      const t = k / 13;
      const yy = seaTop + 4 + t * t * reflH;
      const halfW = (14 + t * 90) * (0.55 + 0.45 * Math.sin(time * 1.6 + k * 1.9));
      ctx.fillStyle = rgbCss(glow[0], glow[1], glow[2], (0.34 - t * 0.27) * (0.45 + 0.55 * env.glowAlpha));
      ctx.beginPath();
      ctx.ellipse(refX + Math.sin(time * 0.8 + k) * 10, yy, Math.max(4, halfW), 1.6 + t * 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 水面碎光
    for (let k = 0; k < 12; k++) {
      const tt = (k + 0.5) / 12;
      const yy = seaTop + 10 + tt * reflH * 0.9;
      const xx = refX + Math.sin(k * 12.3 + time * 0.5) * (60 + 130 * tt);
      const ww = 10 + 34 * tt * (0.6 + 0.4 * Math.sin(time * 2.1 + k));
      ctx.fillStyle = rgbCss(glow[0], glow[1], glow[2], 0.12 * (0.4 + env.glowAlpha));
      ctx.fillRect(xx - ww / 2, yy, ww, 1.5);
    }
    ctx.restore();
  }
}

/* ----------------------------- 世界面片提交 ----------------------------- */

function shadeStaticFace(face, env, camX, camY, camZ) {
  const t = env.mix;
  const br = face.cd[0] + (face.cn[0] - face.cd[0]) * t;
  const bg = face.cd[1] + (face.cn[1] - face.cd[1]) * t;
  const bb = face.cd[2] + (face.cn[2] - face.cd[2]) * t;
  const c = face.c;
  const dx = camX - c[0], dy = camY - c[1], dz = camZ - c[2];
  const dist = Math.hypot(dx, dy, dz) || 1;
  let r, g, b;
  if (face.e > 0) {
    const k = face.e;
    r = br * (1 - k * 0.25) + 20 * k;
    g = bg * (1 - k * 0.25) + 20 * k;
    b = bb * (1 - k * 0.25) + 20 * k;
  } else {
    const n = face.n;
    const facing = n[0] * dx + n[1] * dy + n[2] * dz;
    const sgn = facing >= 0 ? 1 : -1;
    const ld = env.lightDir;
    const ndl = Math.max(0, sgn * (n[0] * ld[0] + n[1] * ld[1] + n[2] * ld[2]));
    const half = Math.max(0, sgn * n[1]) * 0.08; // 朝上的面略亮
    const light = env.ambient + env.diffuse * ndl + half;
    r = br * light; g = bg * light; b = bb * light;
  }
  const fogT = clamp((dist - env.fogStart) / (env.fogEnd - env.fogStart), 0, 1);
  r = r + (env.fog[0] - r) * fogT;
  g = g + (env.fog[1] - g) * fogT;
  b = b + (env.fog[2] - b) * fogT;
  return rgbCss(r, g, b);
}

function renderWorld(renderer, geo, env, time) {
  const cam = renderer.camera;
  const camX = cam.pos[0], camY = cam.pos[1], camZ = cam.pos[2];
  const fx = cam.forward[0], fz = cam.forward[2];
  const t = env.mix;
  const glowA = lerp(0.3, 1.0, t);
  const wDeep = env.waterDeep, wMid = env.waterMid, wHi = env.waterHi, foam = env.foam;
  const cull = geo.cullDist;
  const fadeStart = cull * 0.8;
  for (let ci = 0; ci < geo.chunks.length; ci++) {
    const ch = geo.chunks[ci];
    const dx = ch.center[0] - camX, dz = ch.center[2] - camZ;
    const dist = Math.hypot(dx, dz);
    if (dist > cull) continue;
    const fwd = dx * fx + dz * fz;
    if (fwd < -30) continue;
    renderer.stats.chunks++;
    const fade = 1 - clamp((dist - fadeStart) / (cull - fadeStart), 0, 1);
    const faces = ch.faces;
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i];
      const fill = shadeStaticFace(face, env, camX, camY, camZ);
      renderer.addPolyFlat(face.v, fill, { seam: !!face.s, alpha: face.a * fade });
    }
    const water = ch.water;
    for (let i = 0; i < water.length; i++) {
      const q = water[i];
      // 沿赛道弧长推进的柔和涌浪带，横向扰动很小，避免出现明显棋盘格
      const w1 = Math.sin(q.ms * 0.19 - time * 1.85 + Math.sin(q.mlat * 0.17 + q.ms * 0.035 + time * 0.5) * 0.9);
      const w2 = Math.sin(q.ms * 0.065 + time * 0.75 + q.mlat * 0.2);
      const wv = clamp(0.5 + 0.34 * w1 + 0.16 * w2, 0, 1);
      const k1 = clamp(0.28 + wv * 0.72, 0, 1);
      let r = wDeep[0] + (wMid[0] - wDeep[0]) * k1;
      let g = wDeep[1] + (wMid[1] - wDeep[1]) * k1;
      let b = wDeep[2] + (wMid[2] - wDeep[2]) * k1;
      // 浪峰高光
      const hf = smoothstep(0.66, 0.98, wv);
      const hk = hf * (0.42 + 0.2 * (1 - t));
      r += (wHi[0] - r) * hk; g += (wHi[1] - g) * hk; b += (wHi[2] - b) * hk;
      // 夜间月光碎光
      if (t > 0.05 && wv > 0.76) {
        const k = ((wv - 0.76) / 0.24) * t * 0.42;
        r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k;
      }
      if (q.edge) {
        const k = 0.16 + 0.16 * wv;
        r += (foam[0] - r) * k; g += (foam[1] - g) * k; b += (foam[2] - b) * k;
      }
      renderer.addPolyFlat(q.v, rgbCss(r, g, b), { seam: true, alpha: fade });
    }
    const glows = ch.glows;
    for (let i = 0; i < glows.length; i++) {
      const gl = glows[i];
      const col = env[gl.color] || env.accent2;
      const a = (gl.day + (gl.night - gl.day) * t) * fade;
      if (a <= 0.02) continue;
      renderer.addSprite(gl.x, gl.y, gl.z, rgbCss(col[0], col[1], col[2]), gl.size, { alpha: a, add: true, min: 2, max: 90 });
    }
  }
}

  /* ───────────── 50-effects.js ───────────── */
/* ==========================================================================
   50-effects.js — 水花粒子、尾迹泡沫、碰撞飞溅与冲线彩带
   ========================================================================== */

class Effects {
  constructor() {
    this.particles = [];
    this.wakes = new Map();
    this.wakeTimers = new Map();
    this.maxParticles = 520;
  }

  reset() {
    this.particles.length = 0;
    this.wakes.clear();
    this.wakeTimers.clear();
  }

  resetBoat(boatId) {
    this.wakes.delete(boatId);
    this.wakeTimers.delete(boatId);
  }

  _push(p) {
    if (this.particles.length >= this.maxParticles) this.particles.shift();
    this.particles.push(p);
  }

  // 船尾 / 船侧水雾
  emitSpray(x, y, z, vx, vy, vz, count, opts = {}) {
    const color = opts.color || '#f4fffe';
    const spread = opts.spread || 1.6;
    for (let i = 0; i < count; i++) {
      const life = (opts.life || 0.55) * (0.65 + Math.random() * 0.6);
      this._push({
        x: x + (Math.random() - 0.5) * 0.5, y: y + Math.random() * 0.3, z: z + (Math.random() - 0.5) * 0.5,
        vx: vx + (Math.random() - 0.5) * spread, vy: vy * (0.6 + Math.random() * 0.7), vz: vz + (Math.random() - 0.5) * spread,
        life, maxLife: life, size: (opts.size || 0.3) * (0.6 + Math.random() * 0.8),
        grow: opts.grow === undefined ? 1.8 : opts.grow, color, alpha: opts.alpha === undefined ? 0.8 : opts.alpha,
        gravity: opts.gravity === undefined ? 7.5 : opts.gravity, drag: opts.drag === undefined ? 0.6 : opts.drag,
        add: !!opts.add,
      });
    }
  }

  emitBoost(x, y, z, yaw, power = 1, night = 0) {
    const bx = -Math.sin(yaw), bz = -Math.cos(yaw);
    const count = power > 0.85 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const life = 0.22 + Math.random() * 0.22;
      this._push({
        x: x + (Math.random() - 0.5) * 0.26, y: y + (Math.random() - 0.5) * 0.2, z: z + (Math.random() - 0.5) * 0.26,
        vx: bx * (3.5 + Math.random() * 3.5) * power, vy: 0.3 + Math.random() * 0.9, vz: bz * (3.5 + Math.random() * 3.5) * power,
        life, maxLife: life, size: (0.34 + Math.random() * 0.28) * (0.7 + power * 0.5), grow: 1.2,
        color: i === 0 ? '#8ff4ff' : (night > 0.5 ? '#9ff7ff' : '#fff2b8'), alpha: 0.85, gravity: -0.4, drag: 1.2, add: true,
      });
    }
  }

  emitSplash(x, z, power = 1, accent = '#ffffff') {
    const n = Math.round(22 + power * 10);
    this.emitSpray(x, 0.3, z, 0, 3.2 + power * 2, 0, n, {
      color: '#f6fffe', spread: 5.2 * power + 1.4, life: 0.85, size: 0.34, grow: 1.4, alpha: 0.9, gravity: 9.5,
    });
    this.emitSpray(x, 0.5, z, 0, 1.6, 0, Math.round(6 + power * 4), {
      color: accent, spread: 2.6, life: 0.65, size: 0.3, grow: 0.8, alpha: 0.95, gravity: 5, add: true,
    });
  }

  emitConfetti(x, y, z, count = 46) {
    const colors = ['#ffd447', '#ff5a36', '#37e6d0', '#ffffff', '#7fb8ff', '#ff8fc8'];
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.2 + Math.random() * 5.2;
      const life = 1.3 + Math.random() * 1.1;
      this._push({
        x, y: y + Math.random() * 1.5, z,
        vx: Math.cos(a) * sp, vy: 4 + Math.random() * 5.5, vz: Math.sin(a) * sp,
        life, maxLife: life, size: 0.22 + Math.random() * 0.2, grow: 0.5,
        color: colors[i % colors.length], alpha: 0.95, gravity: 7.2, drag: 0.35, add: true,
      });
    }
  }

  // 玩家撞击提示：环绕水花
  emitCrashRing(x, z, accent) {
    this.emitSpray(x, 0.2, z, 0, 2.6, 0, 16, { color: '#f6fffe', spread: 4.4, life: 0.7, size: 0.36, grow: 1.5, alpha: 0.85, gravity: 8.5 });
    this.emitSpray(x, 0.4, z, 0, 1.4, 0, 8, { color: accent, spread: 2.2, life: 0.55, size: 0.3, grow: 0.7, alpha: 0.9, gravity: 4, add: true });
  }

  emitWake(boat, dt) {
    if (!boat || boat.spinTimer > 0 || boat.speed < 4.5) return;
    const timer = (this.wakeTimers.get(boat.id) || 0) + dt;
    const interval = clamp(0.14 - boat.speed * 0.0016, 0.085, 0.13);
    if (timer < interval) { this.wakeTimers.set(boat.id, timer); return; }
    this.wakeTimers.set(boat.id, timer - interval);
    let list = this.wakes.get(boat.id);
    if (!list) { list = []; this.wakes.set(boat.id, list); }
    const life = 1.05;
    const size = 0.5 + clamp(boat.speed / 31, 0, 1) * 0.42;
    // 船尾两侧各留一条泡沫带，向外后方散开
    const sx = Math.sin(boat.visYaw || boat.yaw), sz = Math.cos(boat.visYaw || boat.yaw);
    const bobY = (boat.visY || 0) * 0.2 + 0.1;
    const pl = boatLocalToWorld(boat, -0.24, bobY, -1.95);
    const pr = boatLocalToWorld(boat, 0.24, bobY, -1.95);
    list.push({ x: pl[0], z: pl[2], life, maxLife: life, size, vx: -sx * 0.6, vz: -sz * 0.6 });
    list.push({ x: pr[0], z: pr[2], life, maxLife: life, size, vx: -sx * 0.6, vz: -sz * 0.6 });
    if (list.length > 34) list.splice(0, list.length - 34);
  }

  update(dt) {
    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= dt;
      if (p.life <= 0) { ps.splice(i, 1); continue; }
      const dr = Math.max(0, 1 - p.drag * dt);
      p.vx *= dr; p.vz *= dr;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.05 && p.gravity > 0) { p.y = 0.05; p.vy = 0; p.vx *= 0.7; p.vz *= 0.7; }
    }
    for (const [id, list] of this.wakes) {
      for (let i = list.length - 1; i >= 0; i--) {
        const n = list[i];
        n.life -= dt;
        if (n.life <= 0) { list.splice(i, 1); continue; }
        // 泡沫向两侧缓缓扩散
        n.x += (n.vx || 0) * dt; n.z += (n.vz || 0) * dt;
        n.vx = (n.vx || 0) * Math.max(0, 1 - dt * 2.2); n.vz = (n.vz || 0) * Math.max(0, 1 - dt * 2.2);
      }
      if (!list.length) this.wakes.delete(id);
    }
  }

  submit(renderer, env) {
    const foam = env.foam;
    // 尾迹泡沫：柔和的水面白色泡沫光斑，沿船尾向后渐渐消散
    const fr = lerp(foam[0], 255, 0.3), fg = lerp(foam[1], 255, 0.3), fb = lerp(foam[2], 255, 0.3);
    const foamCss = rgbCss(fr, fg, fb);
    for (const [, list] of this.wakes) {
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        const k = clamp(n.life / n.maxLife, 0, 1);
        const age = 1 - k;
        const size = n.size * (1.1 + age * 1.25);
        const a = k * k * 0.5 * (0.55 + 0.45 * env.ambient);
        renderer.addSprite(n.x, 0.14, n.z, foamCss, size, { alpha: a, add: false, min: 2, max: 30 });
      }
    }
    // 粒子
    const ps = this.particles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      const k = clamp(p.life / p.maxLife, 0, 1);
      const size = p.size * (1 + (1 - k) * p.grow);
      renderer.addSprite(p.x, p.y, p.z, p.color, size, { alpha: clamp(p.alpha * (k < 0.35 ? k / 0.35 : 1), 0, 1), add: p.add, min: 1, max: 46 });
    }
  }
}

  /* ───────────── 60-game.js ───────────── */
/* ==========================================================================
   60-game.js — 游戏状态机、物理、AI、碰撞惩罚、赛事进程、记录持久化与渲染编排
   ========================================================================== */

class Game {
  constructor(renderer, audio, effects) {
    this.renderer = renderer;
    this.audio = audio;
    this.effects = effects;
    this.meshes = buildAllBoatMeshes();
    this.geos = new Map();
    this.state = 'menu';
    this.time = 0;
    this.theme = 'day';
    this.themeMix = 0;
    this.themeTarget = 0;
    this.difficulty = 'easy';
    this.trackId = 'sunrise-cove';
    this.trackDef = getTrackById(this.trackId);
    this.durationSec = DEFAULT_DURATION;
    this.muted = false;
    this.lastTrackByDiff = { easy: 'sunrise-cove', medium: 'emerald-fjord', hard: 'volcano-gauntlet' };
    this.countdown = 0;
    this.raceElapsed = 0;
    this.boats = [];
    this.player = null;
    this.showcase = null;
    this.geo = null;
    this.env = null;
    this.result = null;
    this.records = [];
    this.input = { up: false, down: false, left: false, right: false };
    this.playerRank = 1;
    this.prevPlayerRank = 1;
    this.finishTimer = 0;
    this.aiPairContacts = 0;
    this.nextGateIndex = 0;
    this.lowTimeWarned = false;
    this.camState = { yaw: 0, shake: 0, fov: 58, orbit: 0, orbitYaw: 0, zoom: 0 };
    this.eventLog = [];
    this.onEvent = null;
    this.frameCount = 0;
    this.lastInputActive = false;
    this.debugFreeze = false;
    this.loadPrefs();
    this.loadRecords();
    this.themeMix = this.theme === 'night' ? 1 : 0;
    this.themeTarget = this.themeMix;
    this._applyTrack(this.trackId);
    this.audio.setMood(this.theme);
    this.audio.setMuted(this.muted);
    this.audio.setScene('menu');
    this.setupShowcase();
  }

  /* ----------------------------- 偏好与记录持久化 ----------------------------- */

  loadPrefs() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(STORAGE_KEYS.prefs) || 'null'); } catch (e) { p = null; }
    if (!p || typeof p !== 'object') return;
    if (p.theme === 'day' || p.theme === 'night') this.theme = p.theme;
    if (p.difficulty && DIFFICULTIES[p.difficulty]) this.difficulty = p.difficulty;
    if (typeof p.durationSec === 'number' && isFinite(p.durationSec)) {
      this.durationSec = clamp(Math.round(p.durationSec / DURATION_STEP) * DURATION_STEP, DURATION_MIN, DURATION_MAX);
    }
    if (typeof p.muted === 'boolean') this.muted = p.muted;
    if (p.trackId && getTrackById(p.trackId)) {
      const td = getTrackById(p.trackId);
      this.lastTrackByDiff[td.difficulty] = td.id;
      if (td.difficulty === this.difficulty) this.trackId = td.id;
    }
    if (p.lastTrackByDiff && typeof p.lastTrackByDiff === 'object') {
      for (const d of DIFFICULTY_ORDER) {
        const id = p.lastTrackByDiff[d];
        const td = id && getTrackById(id);
        if (td && td.difficulty === d) this.lastTrackByDiff[d] = td.id;
      }
    }
    const tracksForDiff = getTracksByDifficulty(this.difficulty);
    if (!tracksForDiff.some((t) => t.id === this.trackId)) this.trackId = this.lastTrackByDiff[this.difficulty] || tracksForDiff[0].id;
  }

  savePrefs() {
    const data = {
      theme: this.theme, difficulty: this.difficulty, trackId: this.trackId,
      durationSec: this.durationSec, muted: this.muted, lastTrackByDiff: this.lastTrackByDiff,
    };
    try { localStorage.setItem(STORAGE_KEYS.prefs, JSON.stringify(data)); } catch (e) { /* 忽略 */ }
  }

  loadRecords() {
    let arr = null;
    try { arr = JSON.parse(localStorage.getItem(STORAGE_KEYS.records) || '[]'); } catch (e) { arr = []; }
    if (!Array.isArray(arr)) arr = [];
    this.records = arr.filter((r) => r && typeof r === 'object' && typeof r.rank === 'number' && r.rank >= 1 && r.rank <= BOAT_COUNT && typeof r.raceTime === 'number')
      .slice(0, MAX_RECORDS)
      .map((r) => this.normalizeRecord(r));
  }

  normalizeRecord(r) {
    const track = getTrackById(r.trackId);
    const nid = typeof r.id === 'string' && r.id ? r.id : ('r' + Math.random().toString(36).slice(2, 9));
    return Object.assign({
      id: nid,
      date: typeof r.date === 'number' ? r.date : Date.now(),
      trackId: r.trackId || 'sunrise-cove',
      difficulty: DIFFICULTIES[r.difficulty] ? r.difficulty : (track ? track.difficulty : 'easy'),
      durationSec: typeof r.durationSec === 'number' ? r.durationSec : DEFAULT_DURATION,
      outcome: r.outcome === 'timeout' ? 'timeout' : 'finish',
      result: r.result === 'win' ? 'win' : 'lose',
      rank: clamp(Math.round(r.rank), 1, BOAT_COUNT),
      total: BOAT_COUNT,
      raceTime: Math.max(0, Number(r.raceTime) || 0),
      finishTime: r.outcome === 'timeout' ? null : (typeof r.finishTime === 'number' ? r.finishTime : Math.max(0, Number(r.raceTime) || 0)),
      progress: clamp(Number(r.progress) || 0, 0, 100),
      topSpeed: Math.max(0, Math.round(Number(r.topSpeed) || 0)),
      avgSpeed: Math.max(0, Math.round(Number(r.avgSpeed) || 0)),
      distance: Math.max(0, Math.round(Number(r.distance) || 0)),
      edgeHits: Math.max(0, Math.round(Number(r.edgeHits) || 0)),
      obstacleHits: Math.max(0, Math.round(Number(r.obstacleHits) || 0)),
      boatHits: Math.max(0, Math.round(Number(r.boatHits) || 0)),
      spins: Math.max(0, Math.round(Number(r.spins) || 0)),
      winnerId: typeof r.winnerId === 'number' ? r.winnerId : 1,
      winnerName: typeof r.winnerName === 'string' ? r.winnerName : '蓝鲸',
      winnerIsPlayer: !!r.winnerIsPlayer,
      theme: r.theme === 'night' ? 'night' : 'day',
    });
  }

  saveRecords() {
    try { localStorage.setItem(STORAGE_KEYS.records, JSON.stringify(this.records)); } catch (e) { /* 忽略 */ }
  }

  clearRecords() {
    this.records = [];
    try { localStorage.removeItem(STORAGE_KEYS.records); } catch (e) { /* 忽略 */ }
  }

  /* ----------------------------- 菜单配置 ----------------------------- */

  _applyTrack(trackId) {
    const def = getTrackById(trackId) || TRACKS[0];
    this.trackId = def.id;
    this.trackDef = def;
    this.difficulty = def.difficulty;
    this.lastTrackByDiff[def.difficulty] = def.id;
    if (!this.geos.has(def.id)) this.geos.set(def.id, new TrackGeometry(def));
    this.geo = this.geos.get(def.id);
    this.env = getEnv(this.trackDef, this.themeMix);
  }

  getGeo(trackId) {
    if (!this.geos.has(trackId)) this.geos.set(trackId, new TrackGeometry(getTrackById(trackId)));
    return this.geos.get(trackId);
  }

  selectDifficulty(diff) {
    if (!DIFFICULTIES[diff]) return false;
    if (this.state !== 'menu') return false;
    this.difficulty = diff;
    const trackId = this.lastTrackByDiff[diff] || getTracksByDifficulty(diff)[0].id;
    this._applyTrack(trackId);
    this.setupShowcase();
    this.savePrefs();
    return true;
  }

  selectTrack(trackId) {
    const def = getTrackById(trackId);
    if (!def) return false;
    if (this.state !== 'menu') return false;
    this._applyTrack(def.id);
    this.setupShowcase();
    this.savePrefs();
    return true;
  }

  setDuration(sec) {
    const v = clamp(Math.round((Number(sec) || DEFAULT_DURATION) / DURATION_STEP) * DURATION_STEP, DURATION_MIN, DURATION_MAX);
    this.durationSec = v;
    this.savePrefs();
    return v;
  }

  adjustDuration(delta) { return this.setDuration(this.durationSec + delta); }

  setTheme(theme, immediate) {
    this.theme = theme === 'night' ? 'night' : 'day';
    this.themeTarget = this.theme === 'night' ? 1 : 0;
    if (immediate) this.themeMix = this.themeTarget;
    this.audio.setMood(this.theme);
    this.savePrefs();
    this._emit('theme', { theme: this.theme, immediate: !!immediate });
  }

  toggleTheme() { this.setTheme(this.theme === 'day' ? 'night' : 'day'); }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.setMuted(this.muted);
    this.savePrefs();
    this._emit('mute', { muted: this.muted });
    return this.muted;
  }

  setMuted(m) {
    this.muted = !!m;
    this.audio.setMuted(this.muted);
    this.savePrefs();
    this._emit('mute', { muted: this.muted });
  }

  _emit(type, payload) {
    const ev = { type, payload, t: Date.now() };
    this.eventLog.push(ev);
    if (this.eventLog.length > 260) this.eventLog.shift();
    if (typeof this.onEvent === 'function') {
      try { this.onEvent(type, payload); } catch (e) { /* 界面回调异常不影响主循环 */ }
    }
  }

  _setState(next) {
    const prev = this.state;
    this.state = next;
    this.audio.setScene(next);
    if (prev !== next) this._emit('state', { prev, next });
  }

  updateTheme(dt) {
    if (this.themeMix === this.themeTarget) return;
    const step = dt / 1.1;
    if (this.themeMix < this.themeTarget) this.themeMix = Math.min(this.themeTarget, this.themeMix + step);
    else this.themeMix = Math.max(this.themeTarget, this.themeMix - step);
    this.env = getEnv(this.trackDef, this.themeMix);
  }

  /* ----------------------------- 展示（主菜单背景） ----------------------------- */

  setupShowcase() {
    const geo = this.geo;
    const L = geo.L;
    const s0 = 0.42 * L;
    const sm = geo.sample(s0);
    const livery = LIVERIES[0];
    this.showcase = {
      id: 0, isPlayer: true, livery, mesh: this.meshes[0],
      x: sm.x, z: sm.z, yaw: Math.atan2(sm.tx, sm.tz), speed: 15.5, steer: 0,
      s: s0, idx: sm.idx, lateral: 0, raceDist: s0,
      spinTimer: 0, spinAngle: 0, spinDir: 1, spinCause: null, spinDuration: 0, immunity: 0,
      input: { up: true, down: false, left: false, right: false },
      accelLit: true, brakeLit: false, turnLeftLit: false, turnRightLit: false,
      visYaw: Math.atan2(sm.tx, sm.tz), visRoll: 0, visPitch: 0, visY: 0, visAccel: 0.6, visBrake: 0, visSteer: 0,
      sprayT: 0, crashes: 0, edgeHits: 0, obstacleHits: 0, boatHits: 0,
    };
    this.camState.yaw = this.showcase.yaw;
    this.camState.fov = 56;
    this.camState.shake = 0;
    this.camState.orbit = 0;
    if (this.state === 'menu') this.effects.reset();
  }

  updateShowcase(dt) {
    const sh = this.showcase, geo = this.geo;
    if (!sh) return;
    const hw = geo.hw;
    const lane = Math.sin(this.time * 0.19) * hw * 0.24;
    const tp = trackPointAtS(geo.cl, sh.s + 17 + sh.speed * 0.5, lane);
    const desiredYaw = Math.atan2(tp.x - sh.x, tp.z - sh.z);
    const diff = wrapAngle(desiredYaw - sh.yaw);
    sh.steer += (clamp(diff * 1.7, -0.62, 0.62) - sh.steer) * Math.min(1, dt * 1.8);
    const wantSpeed = 15.5 + Math.sin(this.time * 0.21) * 1.9;
    sh.speed += (wantSpeed - sh.speed) * Math.min(1, dt * 0.7);
    sh.speed = clamp(sh.speed, 8, 19);
    sh.yaw = wrapAngle(sh.yaw + sh.steer * 1.05 * dt);
    sh.x += Math.sin(sh.yaw) * sh.speed * dt;
    sh.z += Math.cos(sh.yaw) * sh.speed * dt;
    let pr = geo.project(sh.x, sh.z, sh.idx);
    if (Math.abs(pr.lateral) > hw - 3.2) {
      const lim = clamp(pr.lateral, -(hw - 3.2), hw - 3.2);
      const sm = geo.sample(pr.s);
      sh.x = sm.cx + sm.rx * lim; sh.z = sm.cz + sm.rz * lim;
      pr = geo.project(sh.x, sh.z, pr.idx);
    }
    sh.idx = pr.idx; sh.s = pr.s; sh.lateral = pr.lateral; sh.raceDist = sh.s;
    sh.accelLit = true; sh.brakeLit = false; sh.turnLeftLit = sh.steer < -0.16; sh.turnRightLit = sh.steer > 0.16;
    // 尾迹与水雾
    this.effects.emitWake(sh, dt);
    sh.sprayT = (sh.sprayT || 0) + dt;
    if (sh.sprayT > 0.07) {
      sh.sprayT = 0;
      const st = boatLocalToWorld(sh, (Math.random() - 0.5) * 0.6, 0.12, -1.9);
      const bx = -Math.sin(sh.yaw), bz = -Math.cos(sh.yaw);
      this.effects.emitSpray(st[0], 0.15, st[2], bx * 2.2, 1.2 + Math.random() * 1.2, bz * 2.2, 1, {
        size: 0.26, life: 0.5, alpha: 0.62, spread: 1.0, gravity: 5.5,
      });
    }
  }

  /* ----------------------------- 赛艇创建与比赛开始 ----------------------------- */

  createBoats() {
    const geo = this.geo, hw = geo.hw, def = this.trackDef, diff = DIFFICULTIES[def.difficulty];
    const boats = [];
    // 十艘赛艇在同一条起跑线上横向一字排开（s = 0），玩家位于中线偏左的第 5 道
    const startHalf = hw - 2.05;
    const slotLat = (slot) => -startHalf + (2 * startHalf * slot) / (BOAT_COUNT - 1);
    const slotOf = { 0: 4, 1: 0, 2: 1, 3: 2, 4: 3, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9 };
    const sm = geo.sample(0);
    const baseYaw = Math.atan2(sm.tx, sm.tz);
    for (let id = 0; id < BOAT_COUNT; id++) {
      const livery = LIVERIES[id];
      const slot = slotOf[id];
      const lateral = slotLat(slot);
      const x = sm.cx + sm.rx * lateral, z = sm.cz + sm.rz * lateral;
      const yaw = baseYaw;
      const rng = makeRng(4242 + id * 97);
      let ai = null;
      if (id !== 0) {
        const k = (id - 1) / 8;
        const baseTop = lerp(diff.aiTop[0], diff.aiTop[1], k) + (rng() - 0.5) * 0.012;
        const sideSign = lateral >= 0 ? 1 : -1;
        ai = {
          baseTop, topFactor: baseTop, latAccel: diff.aiLatAccel * (0.93 + rng() * 0.14),
          wobble: diff.aiWobble * (0.42 + rng() * 0.5),
          side: sideSign, startLat: lateral, slot,
          lane: lateral, laneGoal: lateral, laneTimer: 14 + rng() * 6,
          phase: rng() * 6.28, rand: rng, steer: 0, accel: false, brake: false, targetSpeed: 0, desiredLat: lateral, chosenLat: lateral,
          avoidLateral: null, avoidDist: 0, recover: 0,
        };
      }
      const b = {
        id, isPlayer: id === 0, livery, mesh: this.meshes[id], nameZh: livery.nameZh, nameEn: livery.nameEn,
        x, z, yaw, speed: 0, speedFactor: 1, accelHold: 0, steer: 0, input: { up: false, down: false, left: false, right: false },
        spinTimer: 0, spinDuration: 0, spinAngle: 0, spinDir: 1, spinCause: null, spinFxT: 0, immunity: 0,
        s: 0, idx: sm.idx, lateral, raceDist: 0, startDist: 0, progress: 0, distance: 0, startSlot: slot,
        topSpeed: 0, crashes: 0, edgeHits: 0, obstacleHits: 0, boatHits: 0, finishTime: null, rank: 0,
        accelLit: false, brakeLit: false, turnLeftLit: false, turnRightLit: false,
        visYaw: yaw, visRoll: 0, visPitch: 0, visY: 0, visAccel: 0, visBrake: 0, visSteer: 0,
        wrongWayTimer: 0, wrongWay: false, etaSpeed: 0, ai,
      };
      boats.push(b);
    }
    return boats;
  }

  startRace() {
    if (!this.geo) return;
    this.geo = this.getGeo(this.trackId);
    this.env = getEnv(this.trackDef, this.themeMix);
    this.effects.reset();
    this.boats = this.createBoats();
    this.player = this.boats[0];
    this.result = null;
    this.raceElapsed = 0;
    this.countdown = 3.0;
    this.finishTimer = 0;
    this.aiPairContacts = 0;
    this.nextGateIndex = 0;
    this.lowTimeWarned = false;
    this.finalSprintWarned = false;
    this.input = { up: false, down: false, left: false, right: false };
    this.player.input = this.input;
    const initStandings = this.computeStandings();
    initStandings.forEach((b, i) => { b.rank = i + 1; });
    this.playerRank = initStandings.findIndex((b) => b.isPlayer) + 1;
    this.prevPlayerRank = this.playerRank;
    this.camState.yaw = this.player.yaw;
    this.camState.fov = 61;
    this.camState.shake = 0;
    this.camState.orbit = 0;
    this.camState.zoom = 0;
    this.audio.setPaused(false);
    this._setState('countdown');
    this.audio.setEngine(true, 0, 0, false);
    this.savePrefs();
    this.audio.playCountdown(false);
    this._emit('countdown', { value: 3 });
  }

  beginPlaying() {
    if (this.state !== 'countdown') return;
    this.countdown = 0;
    this.raceElapsed = 0;
    this._setState('playing');
    this.playerRank = this.computeStandings().findIndex((b) => b.isPlayer) + 1;
    this.prevPlayerRank = this.playerRank;
    this.audio.setPaused(false);
    this.audio.playCountdown(true);
    this._emit('go', { rank: this.playerRank });
  }

  skipCountdown() {
    if (this.state === 'countdown') this.beginPlaying();
  }

  pause() {
    if (this.state !== 'playing') return false;
    this._setState('paused');
    this.audio.setPaused(true);
    this.clearInputs();
    this.effects.wakeTimers.clear();
    this._emit('pause', {});
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this._setState('playing');
    this.audio.setPaused(false);
    this._emit('resume', {});
    return true;
  }

  togglePause() {
    if (this.state === 'playing') return this.pause();
    if (this.state === 'paused') return this.resume();
    return false;
  }

  toMenu() {
    this._setState('menu');
    this.audio.setPaused(false);
    this.audio.setEngine(false, 0, 0, false);
    this.countdown = 0;
    this.result = null;
    this.clearInputs();
    this.effects.reset();
    this.geo = this.getGeo(this.trackId);
    this.setupShowcase();
    this._emit('menu', {});
  }

  setPlayerInput(input) {
    const inp = this.input;
    inp.up = !!input.up; inp.down = !!input.down; inp.left = !!input.left; inp.right = !!input.right;
    if (this.player) this.player.input = inp;
  }

  clearInputs() {
    this.input.up = false; this.input.down = false; this.input.left = false; this.input.right = false;
  }

  /* ----------------------------- 主循环入口 ----------------------------- */

  frame(dt) {
    const step = clamp(dt || 0, 0, 0.05);
    this.frameCount++;
    this.updateTheme(step);
    this.time += step;
    if (this.debugFreeze) { this.env = getEnv(this.trackDef, this.themeMix); return; }
    if (this.state === 'menu') {
      this.updateShowcase(step);
      this.effects.update(step);
      this.updateBoatVisualStates(step, true);
    } else if (this.state === 'countdown') {
      this.updateCountdown(step);
      this.effects.update(step);
      this.updateBoatVisualStates(step);
    } else if (this.state === 'playing') {
      this.simulate(step);
    } else if (this.state === 'finished') {
      this.updateAfterFinish(step);
    }
    this.env = getEnv(this.trackDef, this.themeMix);
    this.updateCamera(step);
    this._updateAudioEngine();
  }

  updateCountdown(dt) {
    const prev = Math.ceil(this.countdown);
    this.countdown -= dt;
    if (this.countdown <= 0) {
      this.beginPlaying();
      return;
    }
    const now = Math.ceil(this.countdown);
    if (now !== prev && now >= 1) {
      this.audio.playCountdown(false);
      this._emit('countdown', { value: now });
    }
  }

  simulate(dt) {
    this.raceElapsed += dt;
    this.updateBoats(dt);
    this.resolveCollisions();
    this.effects.update(dt);
    this.updateBoatVisualStates(dt);
    this.updateRaceEvents();
    this.checkFinish();
  }

  // 供测试与调试的确定性快速推进
  debugSimulate(seconds, input, stepDt = 1 / 60) {
    const total = Math.max(0, seconds);
    const n = Math.ceil(total / stepDt);
    for (let i = 0; i < n; i++) {
      const dt = Math.min(stepDt, total - i * stepDt);
      if (dt <= 0) break;
      if (input !== undefined) this.setPlayerInput(input);
      this.updateTheme(dt);
      this.time += dt;
      if (this.state === 'countdown') { this.updateCountdown(dt); this.updateBoatVisualStates(dt); }
      else if (this.state === 'playing') this.simulate(dt);
      else if (this.state === 'finished') { this.updateAfterFinish(dt); break; }
      else break;
    }
    this.env = getEnv(this.trackDef, this.themeMix);
    this.updateCamera(1 / 60);
    this._updateAudioEngine();
    return this.getState();
  }

  _updateAudioEngine() {
    const active = this.state === 'playing' && this.player;
    if (!active) {
      this.audio.setEngine(false, 0, 0, false);
      return;
    }
    const p = this.player;
    const sp = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1.1);
    const th = (this.input.up && !this.input.down && p.spinTimer <= 0) ? 1 : 0;
    this.audio.setEngine(true, sp, th, p.spinTimer > 0);
  }

  /* ----------------------------- 物理与碰撞 ----------------------------- */

  updateBoats(dt) {
    for (let i = 0; i < this.boats.length; i++) {
      const b = this.boats[i];
      if (b.isPlayer) {
        b.input = this.input;
        b.accelLit = !!this.input.up && !this.input.down;
        b.brakeLit = !!this.input.down;
        b.turnLeftLit = !!this.input.left;
        b.turnRightLit = !!this.input.right;
      } else {
        this.computeAI(b, dt);
      }
      this.stepBoatPhysics(b, dt);
    }
  }

  stepBoatPhysics(b, dt) {
    const geo = this.geo;
    if (b.spinTimer > 0) {
      b.spinTimer -= dt;
      b.spinAngle += SPIN.RATE * b.spinDir * dt;
      b.speed = 0; b.steer = 0;
      b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
      // 打圈时原地溅起水花
      b.spinFxT = (b.spinFxT || 0) + dt;
      if (b.spinFxT > 0.16) {
        b.spinFxT = 0;
        this.effects.emitSpray(b.x + (Math.random() - 0.5) * 1.8, 0.25, b.z + (Math.random() - 0.5) * 1.8, 0, 1.6 + Math.random() * 1.2, 0, 2, {
          size: 0.3, life: 0.6, alpha: 0.75, spread: 1.8, gravity: 7,
        });
      }
      if (b.spinTimer <= 0) {
        b.spinTimer = 0; b.spinAngle = 0; b.spinCause = null; b.spinDuration = 0;
        // 等待结束后：艇首自动回正到当前赛道前进方向
        const sm = geo.sample(b.s);
        b.yaw = Math.atan2(sm.tx, sm.tz);
        b.steer = 0; b.prevSteer = 0;
        b.visYaw = b.yaw;
        b.immunity = b.ai ? 1.9 : SPIN.IMMUNITY;
        if (b.ai) {
          const safeLat = geo.hw - 2.05;
          const lat = clamp(b.lateral, -safeLat, safeLat);
          b.ai.lane = lat; b.ai.laneGoal = lat; b.ai.laneTimer = 4 + b.ai.rand() * 4;
          b.ai.chosenLat = lat;
          b.ai.recover = 1.05;
        }
        if (b.isPlayer) {
          this.camState.yaw = b.yaw;
          b.wrongWayTimer = 0; b.wrongWay = false;
          this.audio.playSpinEnd();
          this._emit('spinEnd', {});
        }
      }
      return;
    }
    if (b.immunity > 0) b.immunity = Math.max(0, b.immunity - dt);

    let accel, brake, steerTarget, tapSteer = 0;
    if (b.isPlayer) {
      accel = !!this.input.up && !this.input.down;
      brake = !!this.input.down;
      steerTarget = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      // 每次新按下左 / 右方向键只额外转动一小步（steerTap ≈ 2.6°）；按住时再以较慢角速度持续转向
      if (steerTarget !== 0 && steerTarget !== (b.prevSteer || 0)) tapSteer = steerTarget * PLAYER_PHYS.steerTap;
      b.prevSteer = steerTarget;
      b.steer += (steerTarget - b.steer) * clamp(dt * 9, 0, 1);
      b.accelLit = accel; b.brakeLit = brake; b.turnLeftLit = !!this.input.left && !b.input.down; b.turnRightLit = !!this.input.right && !b.input.down;
      if (b.brakeLit) { b.turnLeftLit = false; b.turnRightLit = false; }
      b.speedFactor = 1;
    } else {
      const ai = b.ai;
      accel = !!ai.accel; brake = !!ai.brake;
      b.prevSteer = 0;
      b.steer += (ai.steer - b.steer) * clamp(dt * 8.5, 0, 1);
      if (ai.recover > 0) ai.recover = Math.max(0, ai.recover - dt);
      b.accelLit = accel; b.brakeLit = brake;
      b.turnLeftLit = b.steer < -0.28; b.turnRightLit = b.steer > 0.28;
    }
    // 动态加减速：长按加速键油门逐步加深；加速、制动与滑行减速度都取决于当前速度
    if (accel) b.accelHold = Math.min(6, (b.accelHold || 0) + dt);
    else b.accelHold = Math.max(0, (b.accelHold || 0) - dt * 2.5);
    const baseMax = PLAYER_PHYS.maxSpeed;
    const maxSpeed = baseMax * b.speedFactor;
    if (brake) {
      b.speed = Math.max(0, b.speed - calcBrakeDecel(b.speed, baseMax) * dt);
    } else if (accel) {
      const a = calcAccel(b.speed, maxSpeed, b.accelHold);
      b.speed = Math.min(maxSpeed, b.speed + a * dt);
    } else {
      b.speed = Math.max(0, b.speed - calcCoastDrag(b.speed, baseMax) * dt);
    }
    if (b.speed > maxSpeed) {
      b.speed = Math.max(maxSpeed, b.speed - calcBrakeDecel(b.speed, baseMax) * 0.35 * dt);
    }

    const turnFactor = calcTurnFactor(b.speed, baseMax);
    if (tapSteer) b.yaw = wrapAngle(b.yaw + tapSteer);
    b.yaw = wrapAngle(b.yaw + b.steer * PLAYER_PHYS.turnRate * turnFactor * dt);
    b.x += Math.sin(b.yaw) * b.speed * dt;
    b.z += Math.cos(b.yaw) * b.speed * dt;

    // 赛道投影与进度
    const prevS = b.s;
    const pr = geo.project(b.x, b.z, b.idx);
    let d = pr.s - prevS;
    if (d > geo.L / 2) d -= geo.L; else if (d < -geo.L / 2) d += geo.L;
    b.idx = pr.idx; b.s = pr.s; b.lateral = pr.lateral;
    b.raceDist += d;
    if (d > 0) b.distance += d;
    b.progress = clamp(b.raceDist / geo.L, 0, 1);
    if (b.speed > b.topSpeed) b.topSpeed = b.speed;
    if (b.speed > 5) b.etaSpeed = b.etaSpeed > 0 ? b.etaSpeed + (b.speed - b.etaSpeed) * clamp(dt * 0.6, 0, 1) : b.speed;

    // 逆行检测（仅玩家）
    if (b.isPlayer) {
      const cosA = Math.sin(b.yaw) * pr.tx + Math.cos(b.yaw) * pr.tz;
      const wrong = cosA < -0.25 && b.speed > 3.5 && d < -0.001;
      if (wrong) b.wrongWayTimer += dt; else b.wrongWayTimer = Math.max(0, b.wrongWayTimer - dt * 2.5);
      const flag = b.wrongWayTimer > 0.75;
      if (flag !== b.wrongWay) {
        b.wrongWay = flag;
        if (flag) { this.audio.playWarn(); this._emit('wrongWay', { on: true }); }
        else this._emit('wrongWay', { on: false });
      }
    }

    // 撞击赛道边缘：向水道内侧弹开 2 个车身长度（7.8 m），再原地打圈 2 秒
    const limit = geo.hw - BOAT_RADIUS;
    if (Math.abs(pr.lateral) > limit) {
      const inside = Math.max(0, limit - 2 * BOAT_LENGTH);
      const lat = clamp(pr.lateral, -inside, inside);
      const sm = geo.sample(pr.s);
      b.x = sm.cx + sm.rx * lat; b.z = sm.cz + sm.rz * lat;
      const pr2 = geo.project(b.x, b.z, pr.idx);
      b.idx = pr2.idx; b.s = pr2.s; b.lateral = pr2.lateral;
      b.progress = clamp(b.raceDist / geo.L, 0, 1);
      if (b.spinTimer <= 0 && b.immunity <= 0) this.triggerSpin(b, SPIN.EDGE, 'edge');
    }
  }

  triggerSpin(b, duration, cause) {
    if (b.spinTimer > 0) return false;
    this.spinSeq = (this.spinSeq || 0) + 1;
    b.spinTimer = duration; b.spinDuration = duration; b.spinCause = cause; b.spinAngle = 0;
    b.spinDir = (this.spinSeq + b.id) % 2 === 0 ? 1 : -1;
    b.spinFxT = 0;
    b.speed = 0; b.steer = 0; b.accelHold = 0; b.prevSteer = 0;
    b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
    b.crashes++;
    if (cause === 'edge') b.edgeHits++;
    else if (cause === 'obstacle') b.obstacleHits++;
    else if (cause === 'boat') b.boatHits++;
    this.effects.emitCrashRing(b.x, b.z, cause === 'boat' ? '#ffd447' : '#ff7a54');
    if (b.isPlayer) {
      this.camState.shake = Math.max(this.camState.shake, cause === 'boat' ? 1.0 : 0.72);
      this.audio.playCrash(cause);
      this._emit('spin', { cause, duration, boatId: b.id });
    } else {
      const p = this.player;
      if (p && Math.hypot(p.x - b.x, p.z - b.z) < 55) this.audio.playCrash(cause);
      this._emit('aiSpin', { boatId: b.id, cause, duration });
    }
    return true;
  }

  // 把赛艇放到展开弧长对应的赛道位置（允许负的展开弧长表示起跑线后方）
  _placeBoatAt(boat, unwrappedDist, lateral) {
    const geo = this.geo, L = geo.L;
    const sm = trackPointAtS(geo.cl, mod(unwrappedDist, L), lateral);
    boat.x = sm.x; boat.z = sm.z;
    const pr = geo.project(boat.x, boat.z, sm.idx);
    boat.idx = pr.idx; boat.s = pr.s; boat.lateral = pr.lateral;
    boat.raceDist = unwrappedDist;
    boat.progress = clamp(unwrappedDist / L, 0, 1);
    boat.visYaw = boat.yaw;
    boat.etaSpeed = 0;
  }

  // 撞到障碍物后：沿赛道向后弹开，保证艇体与障碍物之间至少留出 2 个车身长度（2 × 3.9 m = 7.8 m）
  knockBackFromObstacle(boat, obs) {
    const geo = this.geo, L = geo.L, hw = geo.hw;
    const gap = 2 * BOAT_LENGTH;
    const need = obs.radius + gap + BOAT_HALF_LENGTH + 0.45;
    const safeLat = Math.max(0.5, hw - 2.2);
    // 落点选在障碍物靠赛道中线的一侧（与障碍物横向错开 2.3 m 以上），避免弹回后被放在障碍物正后方的碰撞走廊里
    const passSide = obs.lateral >= 0 ? -1 : 1;
    const latT = clamp(obs.lateral + passSide * (obs.radius + 2.3), -safeLat, safeLat);
    const baseDist = boat.raceDist;
    for (let extra = 0; extra <= 96; extra += 1.5) {
      const targetDist = baseDist - (need + extra);
      const sm = trackPointAtS(geo.cl, mod(targetDist, L), latT);
      if (Math.hypot(sm.x - obs.x, sm.z - obs.z) < obs.radius + gap + BOAT_HALF_LENGTH) continue;
      let ok = true;
      for (let k = 0; k < geo.obstacles.length; k++) {
        const o = geo.obstacles[k];
        if (o === obs) continue;
        if (Math.abs(forwardDelta(mod(targetDist, L), o.s, L)) > 10) continue;
        if (Math.hypot(sm.x - o.x, sm.z - o.z) < o.radius + gap + BOAT_HALF_LENGTH - 0.6) { ok = false; break; }
      }
      if (ok) {
        for (let k = 0; k < this.boats.length; k++) {
          const other = this.boats[k];
          if (other === boat) continue;
          if (Math.hypot(sm.x - other.x, sm.z - other.z) < 2 * BOAT_LENGTH + 0.6) { ok = false; break; }
        }
      }
      if (!ok) continue;
      this._placeBoatAt(boat, Math.max(0, targetDist), latT);
      return true;
    }
    // 兜底：沿远离障碍方向径向推出 2 个车身
    let ux = boat.x - obs.x, uz = boat.z - obs.z; const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    const tx = obs.x + ux * (obs.radius + gap + BOAT_HALF_LENGTH + 0.3), tz = obs.z + uz * (obs.radius + gap + BOAT_HALF_LENGTH + 0.3);
    const pr = geo.project(tx, tz, boat.idx);
    boat.x = tx; boat.z = tz; boat.idx = pr.idx; boat.s = pr.s; boat.lateral = pr.lateral;
    const dd = forwardDelta(mod(baseDist, L), pr.s, L);
    boat.raceDist = Math.max(0, baseDist + dd);
    boat.progress = clamp(boat.raceDist / L, 0, 1);
    boat.etaSpeed = 0;
    return false;
  }

  // 撞艇后：两艇沿赛道一前一后分开，中心距离至少 3 个车身（艇体净距 ≥ 2 个车身长度 7.8 m），且不越过终点线
  separateBoatsAlongTrack(a, c) {
    const geo = this.geo, L = geo.L, hw = geo.hw;
    const D = 3 * BOAT_LENGTH + 0.6;
    const safeLat = Math.max(0, hw - 1.6);
    const latA = clamp(a.lateral, -safeLat, safeLat), latC = clamp(c.lateral, -safeLat, safeLat);
    const rel = forwardDelta(a.s, c.s, L); // c 相对 a 的展开弧长
    const anchor = a.raceDist + rel / 2;
    let front = anchor + D / 2, rear = anchor - D / 2;
    if (front > L - 0.8) { front = L - 0.8; rear = front - D; }
    if (rear < 0) { rear = 0; front = Math.min(L - 0.8, D); }
    let frontBoat, rearBoat, frontLat, rearLat;
    if (rel >= 0) { frontBoat = c; rearBoat = a; frontLat = latC; rearLat = latA; }
    else { frontBoat = a; rearBoat = c; frontLat = latA; rearLat = latC; }
    this._placeBoatAt(frontBoat, front, frontLat);
    this._placeBoatAt(rearBoat, rear, rearLat);
  }

  resolveCollisions() {
    const geo = this.geo, boats = this.boats, L = geo.L;
    const reproject = (b) => {
      const pr = geo.project(b.x, b.z, b.idx);
      b.idx = pr.idx; b.s = pr.s; b.lateral = pr.lateral;
    };
    // 障碍物（礁石 / 警戒桩 / 货箱）：先弹开 2 个车身距离，再原地打圈 2 秒
    for (let i = 0; i < boats.length; i++) {
      const b = boats[i];
      if (b.spinTimer > 0 || b.immunity > 0) continue;
      for (let k = 0; k < geo.obstacles.length; k++) {
        const obs = geo.obstacles[k];
        if (Math.abs(forwardDelta(b.s, obs.s, L)) > 12) continue;
        const dx = b.x - obs.x, dz = b.z - obs.z;
        const minD = obs.radius + BOAT_RADIUS * 0.9;
        if (dx * dx + dz * dz < minD * minD) {
          this.knockBackFromObstacle(b, obs);
          this.triggerSpin(b, SPIN.OBSTACLE, 'obstacle');
          break;
        }
      }
    }
    // 赛艇之间的接触：
    //   · 玩家与 AI 相撞：两艇沿赛道弹开 2 个车身净距，随后双方原地打圈 4 秒；
    //   · 其余 9 艘 AI 赛艇彼此之间绝不触发撞击打圈，只做无惩罚的柔性分离（保证它们互不撞击）。
    for (let i = 0; i < boats.length; i++) {
      const a = boats[i];
      if (a.spinTimer > 0) continue;
      for (let j = i + 1; j < boats.length; j++) {
        const c = boats[j];
        if (c.spinTimer > 0) continue;
        const dx = c.x - a.x, dz = c.z - a.z;
        const d2 = dx * dx + dz * dz;
        const aiPair = !a.isPlayer && !c.isPlayer;
        const minD = aiPair ? AI_SEPARATE_DIST : BOAT_COLLIDE_DIST;
        if (d2 >= minD * minD) continue;
        if (aiPair) {
          const d = Math.sqrt(d2) || 0.001;
          const ux = dx / d, uz = dz / d;
          const push = (minD - d) * 0.55 + 0.03;
          a.x -= ux * push; a.z -= uz * push;
          c.x += ux * push; c.z += uz * push;
          reproject(a); reproject(c);
          this.aiPairContacts++;
          continue;
        }
        if (a.immunity > 0 || c.immunity > 0) continue;
        // 玩家与 AI 相撞：先分开至少 2 个车身净距，再双方打圈 4 秒
        this.separateBoatsAlongTrack(a, c);
        this.triggerSpin(a, SPIN.BOAT, 'boat');
        this.triggerSpin(c, SPIN.BOAT, 'boat');
      }
    }
  }

  computeAI(b, dt) {
    const ai = b.ai, geo = this.geo, hw = geo.hw, L = geo.L, cl = geo.cl;
    const p = this.player;
    // 轻微追赶系数：落后玩家时略提速，领先过多时略收油，保持竞争张力
    let rubber = 0;
    if (p) rubber = clamp((p.raceDist - b.raceDist) / 520, -0.032, 0.038);
    b.speedFactor = clamp(ai.baseTop + rubber, 0.55, 1.02);

    const safeMax = hw - 1.65;
    const recovering = ai.recover > 0;
    // 车道目标：前 14 秒保持各自发车线，待车队拉开后再缓慢并入偏好的内线车道
    ai.laneTimer -= dt;
    if (ai.laneTimer <= 0) {
      ai.laneTimer = 5.5 + ai.rand() * 5;
      if (this.raceElapsed < 14) {
        ai.laneGoal = clamp(ai.startLat, -safeMax, safeMax);
      } else {
        const pickSide = ai.rand() < 0.66 ? ai.side : -ai.side;
        ai.laneGoal = clamp(pickSide * hw * (0.12 + ai.rand() * 0.22), -safeMax, safeMax);
      }
    }
    ai.lane += (ai.laneGoal - ai.lane) * Math.min(1, dt * (this.raceElapsed < 14 ? 0.9 : 0.34));
    const curLat = clamp(b.lateral, -safeMax, safeMax);
    const baseLat = recovering ? curLat : clamp(ai.lane + Math.sin(this.raceElapsed * 0.52 + ai.phase) * ai.wobble, -safeMax, safeMax);
    if (ai.chosenLat === undefined || !isFinite(ai.chosenLat)) ai.chosenLat = curLat;

    // 收集前方障碍与附近赛艇（艇宽减半后横向安全间距相应缩小）
    const nearObs = [];
    for (let k = 0; k < geo.obstacles.length; k++) {
      const obs = geo.obstacles[k];
      const ahead = forwardDelta(b.s, obs.s, L);
      if (ahead < 1.6 || ahead > 88) continue;
      nearObs.push({ lat: obs.lateral, r: obs.radius, ahead });
    }
    const nearBoats = [];
    for (let k = 0; k < this.boats.length; k++) {
      const o = this.boats[k];
      if (o === b) continue;
      const ahead = forwardDelta(b.s, o.s, L);
      if (ahead < -2.8 || ahead > 44) continue;
      const slow = o.spinTimer > 0 || o.immunity > 0 || (o.ai && o.ai.recover > 0);
      nearBoats.push({ lat: o.lateral, ahead, speed: o.speed, slow });
    }

    // 候选横向位置：偏好车道、当前横向位置及其左右错位、均匀网格、障碍绕行线与邻艇空位
    const cands = [];
    const pushCand = (v) => {
      v = clamp(v, -safeMax, safeMax);
      for (let q = 0; q < cands.length; q++) if (Math.abs(cands[q] - v) < 0.04) return;
      cands.push(v);
    };
    pushCand(baseLat); pushCand(curLat); pushCand(ai.chosenLat);
    for (let d = 1; d <= 4; d++) {
      const off = d * 1.65;
      pushCand(baseLat - off); pushCand(baseLat + off);
      pushCand(curLat - off); pushCand(curLat + off);
      pushCand(ai.chosenLat - off); pushCand(ai.chosenLat + off);
    }
    for (let i = 0; i <= 24; i++) pushCand(-safeMax + (2 * safeMax * i) / 24);
    for (let k = 0; k < nearObs.length; k++) {
      const o = nearObs[k];
      pushCand(o.lat - (o.r + 2.25)); pushCand(o.lat + (o.r + 2.25));
      pushCand(o.lat - (o.r + 2.65)); pushCand(o.lat + (o.r + 2.65));
    }
    for (let k = 0; k < nearBoats.length; k++) {
      const o = nearBoats[k];
      pushCand(o.lat - 1.7); pushCand(o.lat + 1.7);
      pushCand(o.lat - 3.4); pushCand(o.lat + 3.4);
    }

    // 为每个候选位置打分：越接近偏好车道 / 当前横向位置越好；压到障碍或与赛艇过近则施加大幅惩罚
    let bestLat = ai.chosenLat, bestScore = -Infinity;
    for (let ci = 0; ci < cands.length; ci++) {
      const lat = cands[ci];
      let score = -Math.abs(lat - baseLat) * 0.55 - Math.abs(lat - ai.chosenLat) * 0.95 - Math.abs(lat - curLat) * 0.2;
      score -= smoothstep(safeMax - 1.7, safeMax, Math.abs(lat)) * 2.4;
      for (let k = 0; k < nearObs.length; k++) {
        const o = nearObs[k];
        const req = o.r + 2.2;
        const gap = Math.abs(lat - o.lat);
        if (gap < req) {
          const w = clamp(1.35 - o.ahead / 96, 0.45, 1.25);
          score -= 950 * w * (1 + (req - gap) / req);
        }
      }
      for (let k = 0; k < nearBoats.length; k++) {
        const o = nearBoats[k];
        if (o.ahead < -2.4) continue;
        const req = o.slow ? 2.0 : 1.55;
        const gap = Math.abs(lat - o.lat);
        if (gap >= req) continue;
        const closing = b.speed - o.speed;
        let w = 0;
        if (o.slow || closing >= 1.5 || o.ahead <= 4.2) {
          w = clamp(0.4 + Math.max(0, closing) / 11, 0.4, 1.3) * clamp(1.3 - Math.max(0, o.ahead) / 48, 0.4, 1.15);
        }
        if (o.ahead < 0.8) w = 1.25; // 并排行驶时必须留出横向间距
        if (w > 0) {
          score -= 680 * w * (1 + (req - gap) / req);
          if (o.ahead > -2.4 && o.ahead < 5.5) score -= 190 * w;
          if (Math.abs(curLat - o.lat) < req && o.ahead > -2.4 && o.ahead <= 0.8) score -= 320;
        }
      }
      if (score > bestScore) { bestScore = score; bestLat = lat; }
    }
    // 带迟滞的走线平滑：目标横向位置每秒最多移动 6 m（打转恢复期 2.8 m），避免候选线来回跳变
    const maxMove = (recovering ? 2.8 : 6.0) * dt;
    ai.chosenLat = clamp(ai.chosenLat + clamp(clamp(bestLat, -safeMax, safeMax) - ai.chosenLat, -maxMove, maxMove), -safeMax, safeMax);
    const desiredLat = ai.chosenLat;

    // 速度约束：所选走线上仍有障碍或慢车时收油 / 跟车；打转恢复期低速回正
    let speedCap = Infinity;
    for (let k = 0; k < nearObs.length; k++) {
      const o = nearObs[k];
      // 以规划器最终选定的安全走线 bestLat 判断是否收油：变道过渡途中（chosenLat 横穿障碍带）不再误刹车，
      // 否则低速爬行会失去转向能力，反而无法在到达障碍前完成变道
      if (Math.abs(bestLat - o.lat) < o.r + 1.55 && o.ahead < 34) {
        speedCap = Math.min(speedCap, Math.max(3.2, (o.ahead - 2.6) * 0.7));
      }
    }
    for (let k = 0; k < nearBoats.length; k++) {
      const o = nearBoats[k];
      if (o.ahead < 0.8) continue;
      const blocking = Math.abs(desiredLat - o.lat) < (o.slow ? 2.0 : 1.5);
      if (!blocking) continue;
      if (o.slow) {
        if (o.ahead < 25) speedCap = Math.min(speedCap, Math.max(0.2, (o.ahead - 5.8) * 0.8));
      } else {
        const closing = b.speed - o.speed;
        if (o.ahead < 11 && closing > -0.5) speedCap = Math.min(speedCap, Math.max(4, o.speed * (o.ahead < 6.5 ? 0.8 : 0.92)));
        else if (o.ahead < 18 && closing > 2.0) speedCap = Math.min(speedCap, Math.max(5, o.speed + closing * (o.ahead - 8.5) / 10));
      }
    }
    if (recovering) speedCap = Math.min(speedCap, 6.5 + (1.0 - ai.recover) * 15);

    // 弯道曲率：同时受“侧向加速度”与“当前速度下的最大偏航角速度（轻点转向模型）”限制
    const kNow = geo.maxCurvatureAhead(b.s + 2, 15 + b.speed * 0.85, 2);
    const radius = kNow > 1e-4 ? 1 / kNow : 999;
    let look = clamp(10 + b.speed * 0.42, 11, 25);
    if (radius < 120) look = Math.min(look, Math.max(9, radius * 0.5));
    if (recovering) look = Math.min(look, 12);

    // 纯追踪 + 横向误差修正 → 期望偏航角速度 → 归一化转向指令
    const tp = trackPointAtS(cl, b.s + look);
    const tx = tp.cx + tp.rx * desiredLat, tz = tp.cz + tp.rz * desiredLat;
    const desiredYaw = Math.atan2(tx - b.x, tz - b.z);
    const diff = wrapAngle(desiredYaw - b.yaw);
    const eLat = desiredLat - b.lateral;
    const maxYawRate = Math.max(0.2, PLAYER_PHYS.turnRate * calcTurnFactor(b.speed, PLAYER_PHYS.maxSpeed));
    const wantYawRate = (2 * b.speed * Math.sin(diff)) / Math.max(4, look) + clamp(eLat * 0.35, -0.16, 0.16);
    const steerTarget = clamp(wantYawRate / maxYawRate, -1, 1);

    // 弯道限速：取侧向加速度限速与转向能力限速的较小值
    let vCorner = 999;
    if (kNow > 1e-5) {
      const P = PLAYER_PHYS;
      const denom = kNow - (P.turnRate * P.turnFactorSpeed) / P.maxSpeed;
      const vSteer = denom > 1e-4 ? (P.turnRate * P.turnFactorBase) / denom : 999;
      const vLat = Math.sqrt((ai.latAccel * 0.92) / kNow);
      vCorner = Math.min(vLat, vSteer * 0.96);
    }
    if (Math.abs(diff) > 0.28) vCorner *= 1 / (1 + (Math.abs(diff) - 0.28) * 1.2);
    const maxSpeed = PLAYER_PHYS.maxSpeed * b.speedFactor;
    const targetSpeed = Math.max(4.2, Math.min(maxSpeed, vCorner, speedCap));

    if (b.speed < targetSpeed - 0.7) { ai.accel = true; ai.brake = false; }
    else if (b.speed > targetSpeed + 0.9) { ai.accel = false; ai.brake = true; }
    else { ai.accel = false; ai.brake = false; }
    ai.steer = steerTarget; ai.targetSpeed = targetSpeed; ai.desiredLat = desiredLat;
  }

  /* ----------------------------- 名次、事件与结束 ----------------------------- */

  computeStandings() {
    return [...this.boats].sort((a, b) => (b.raceDist - a.raceDist) || (a.id - b.id));
  }

  updateRaceEvents() {
    const p = this.player, L = this.geo.L;
    const standings = this.computeStandings();
    const rank = standings.findIndex((b) => b.isPlayer) + 1;
    this.playerRank = rank;
    p.rank = rank;
    if (rank < this.prevPlayerRank && this.raceElapsed > 0.8) {
      this.audio.playOvertake(true);
      this._emit('overtake', { up: true, rank, prev: this.prevPlayerRank });
    } else if (rank > this.prevPlayerRank + 1 && this.raceElapsed > 0.8) {
      this._emit('overtake', { up: false, rank, prev: this.prevPlayerRank });
    }
    this.prevPlayerRank = rank;
    // 分段门提示（25% / 50% / 75%）
    const gates = [0.25 * L, 0.5 * L, 0.75 * L];
    while (this.nextGateIndex < gates.length && p.raceDist >= gates[this.nextGateIndex]) {
      this._emit('gate', { index: this.nextGateIndex + 1, total: 3, time: this.raceElapsed, rank, progress: (this.nextGateIndex + 1) * 25 });
      this.nextGateIndex++;
    }
    if (!this.finalSprintWarned && p.raceDist >= 0.86 * L) {
      this.finalSprintWarned = true;
      this._emit('finalSprint', { remaining: Math.max(0, L - p.raceDist) });
    }
    const left = Math.max(0, this.durationSec - this.raceElapsed);
    if (!this.lowTimeWarned && left <= 30) {
      this.lowTimeWarned = true;
      this._emit('timeLow', { left });
    }
  }

  checkFinish() {
    const L = this.geo.L;
    let winner = null;
    for (const b of this.boats) {
      if (b.raceDist >= L) {
        if (!winner || b.raceDist > winner.raceDist) winner = b;
      }
    }
    if (winner) {
      this.finishRace('finish', winner);
    } else if (this.raceElapsed >= this.durationSec) {
      this.finishRace('timeout', null);
    }
  }

  finishRace(reason, winnerBoat) {
    if (this.state !== 'playing') return;
    const standings = this.computeStandings();
    standings.forEach((b, i) => { b.rank = i + 1; });
    const player = this.player;
    const topBoat = standings[0];
    const raceTime = Math.round(this.raceElapsed * 10) / 10;
    if (reason === 'finish' && topBoat) topBoat.finishTime = raceTime;
    const prevStats = computeHistoryStats(this.records);
    const record = {
      id: 'r' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36),
      date: Date.now(),
      trackId: this.trackDef.id, difficulty: this.trackDef.difficulty, durationSec: this.durationSec,
      outcome: reason, result: player.rank === 1 ? 'win' : 'lose', rank: player.rank, total: BOAT_COUNT,
      raceTime, finishTime: reason === 'finish' ? raceTime : null,
      progress: Math.round(clamp(player.raceDist / this.geo.L, 0, 1) * 1000) / 10,
      topSpeed: Math.round(player.topSpeed * 3.6),
      avgSpeed: Math.round((player.distance / Math.max(0.1, this.raceElapsed)) * 3.6),
      distance: Math.round(player.distance),
      edgeHits: player.edgeHits, obstacleHits: player.obstacleHits, boatHits: player.boatHits,
      spins: player.edgeHits + player.obstacleHits + player.boatHits,
      winnerId: topBoat.id, winnerName: topBoat.livery.nameZh, winnerIsPlayer: topBoat.isPlayer,
      theme: this.theme,
    };
    const withNew = computeHistoryStats([record, ...this.records]);
    record.isNewBest = withNew.bestWinTime !== null && (prevStats.bestWinTime === null || withNew.bestWinTime < prevStats.bestWinTime);
    record.isFirstWin = prevStats.wins === 0 && record.result === 'win';
    this.records.unshift(record);
    if (this.records.length > MAX_RECORDS) this.records.length = MAX_RECORDS;
    this.saveRecords();
    const standingsOut = standings.map((b, i) => ({
      id: b.id, rank: i + 1, isPlayer: b.isPlayer, nameZh: b.livery.nameZh, nameEn: b.livery.nameEn, tag: b.livery.tag,
      primary: b.livery.primary, finished: reason === 'finish' && b.raceDist >= this.geo.L,
      progress: Math.round(clamp(b.raceDist / this.geo.L, 0, 1) * 1000) / 10,
      gap: Math.max(0, Math.round(topBoat.raceDist - b.raceDist)),
      raceDist: Math.round(b.raceDist), spins: b.crashes, speed: Math.round(b.speed * 3.6),
    }));
    this.result = {
      record, standings: standingsOut, reason,
      winnerId: topBoat.id, winnerIsPlayer: topBoat.isPlayer, winnerNameZh: topBoat.livery.nameZh, winnerNameEn: topBoat.livery.nameEn,
      raceTime, playerRank: player.rank, resultKind: player.rank === 1 ? 'win' : 'lose',
      trackId: this.trackDef.id, trackNameZh: this.trackDef.nameZh, trackNameEn: this.trackDef.nameEn,
      difficulty: this.trackDef.difficulty, durationSec: this.durationSec, theme: this.theme,
      totalDistance: Math.round(this.geo.L), snapshot: null,
    };
    this.finishTimer = 0;
    this.camState.orbit = 0;
    this.camState.orbitYaw = this.player.yaw;
    this.camState.shake = 0;
    this.clearInputs();
    this._setState('finished');
    this.audio.setPaused(false);
    this.audio.playFinish(record.result === 'win');
    this.audio.setEngine(false, 0, 0, false);
    if (topBoat) this.effects.emitConfetti(topBoat.x, 3.2, topBoat.z, 54);
    this._emit('finish', this.result);
  }

  updateAfterFinish(dt) {
    this.finishTimer += dt;
    for (const b of this.boats) {
      b.accelLit = false; b.brakeLit = false; b.turnLeftLit = false; b.turnRightLit = false;
      if (b.spinTimer > 0) { b.spinTimer = Math.max(0, b.spinTimer - dt); b.spinAngle += SPIN.RATE * b.spinDir * dt; b.spinTimer = 0; b.spinAngle = 0; }
      if (b.speed > 0) {
        b.speed = Math.max(0, b.speed - 9 * dt);
        b.x += Math.sin(b.yaw) * b.speed * dt;
        b.z += Math.cos(b.yaw) * b.speed * dt;
        b.steer += (0 - b.steer) * clamp(dt * 3, 0, 1);
        b.yaw = wrapAngle(b.yaw + b.steer * 0.6 * dt);
      }
    }
    this.effects.update(dt);
    this.updateBoatVisualStates(dt);
  }

  /* ----------------------------- 视觉状态与镜头 ----------------------------- */

  updateBoatVisualStates(dt, showcaseMode) {
    const list = showcaseMode ? [this.showcase] : this.boats;
    const k = dt > 0 ? 1 - Math.exp(-dt * 9) : 1;
    for (const b of list) {
      if (!b) continue;
      const spinning = b.spinTimer > 0;
      const showAccel = !spinning && (b.accelLit || showcaseMode);
      const tA = showAccel ? 1 : 0, tB = !spinning && b.brakeLit ? 1 : 0;
      b.visAccel += (tA - b.visAccel) * k;
      b.visBrake += (tB - b.visBrake) * k;
      b.visSteer += ((spinning ? 0 : b.steer) - b.visSteer) * k;
      const spN = clamp(b.speed / PLAYER_PHYS.maxSpeed, 0, 1);
      const bob = Math.sin(this.time * 2.05 + b.id * 1.7) * 0.045 + Math.sin(this.time * 1.31 + b.id * 0.9) * 0.025;
      b.visY = bob + (b.visAccel * 0.03);
      if (spinning) {
        b.visYaw = b.yaw + b.spinAngle;
        b.visRoll = Math.sin(b.spinAngle * 0.5) * 0.2 + Math.sin(this.time * 3 + b.id) * 0.05;
        b.visPitch = Math.sin(b.spinAngle) * 0.07;
      } else {
        b.visYaw = b.yaw;
        b.visRoll = -b.visSteer * 0.36 * (0.35 + 0.65 * spN) + Math.sin(this.time * 1.6 + b.id) * 0.02;
        b.visPitch = b.visAccel * 0.075 - b.visBrake * 0.095 + Math.sin(this.time * 1.8 + b.id * 1.3) * 0.016;
      }
    }
  }

  updateCamera(dt) {
    const cam = this.renderer.camera, cs = this.camState;
    const w = Math.max(1, cam.w), h = Math.max(1, cam.h);
    cam.w = w; cam.h = h;
    // 撞击震屏随时间快速衰减，恢复正常行驶时画面保持稳定不抖动
    if (this.state !== 'paused') cs.shake = Math.max(0, cs.shake - dt * (2.8 + cs.shake * 3.2));
    if (this.state === 'menu' && this.showcase) {
      const sh = this.showcase;
      cs.yaw += wrapAngle(sh.yaw - cs.yaw) * Math.min(1, dt * 2.2);
      const f = [Math.sin(cs.yaw), Math.cos(cs.yaw)];
      const dist = 15.5, height = 6.4, lookAhead = 9;
      const px = sh.x - f[0] * dist, pz = sh.z - f[1] * dist;
      const tx = sh.x + f[0] * lookAhead, tz = sh.z + f[1] * lookAhead;
      cs.fov += (55 - cs.fov) * Math.min(1, dt * 3);
      cam.setLookAt([px, height + Math.sin(this.time * 0.5) * 0.25, pz], [tx, 1.5, tz], cs.fov, Math.sin(this.time * 0.4) * 0.012);
      return;
    }
    if (!this.player) return;
    const p = this.player;
    if (this.state === 'finished') {
      cs.orbit += dt * 0.42;
      const a = cs.orbitYaw + Math.PI * 0.25 + cs.orbit;
      const r = 13.5, hgt = 5.4;
      const px = p.x + Math.sin(a) * r, pz = p.z + Math.cos(a) * r;
      cam.setLookAt([px, hgt + Math.sin(cs.orbit * 0.7) * 0.8, pz], [p.x, 1.4, p.z], 54, 0);
      return;
    }
    if (this.state === 'countdown') cs.yaw += wrapAngle(p.yaw - cs.yaw) * Math.min(1, dt * 3.2);
    else if (this.state === 'playing') cs.yaw += wrapAngle(p.yaw - cs.yaw) * Math.min(1, dt * 4.6);
    else if (this.state === 'paused') { /* 保持镜头 */ }
    const f = [Math.sin(cs.yaw), Math.cos(cs.yaw)];
    const r = [f[1], -f[0]];
    const spN = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1);
    // 发令倒计时：镜头拉远拉高，完整展示十艘同线起跑的赛艇；鸣笛后平滑推近到追尾视角
    if (this.state === 'countdown') cs.zoom += (0 - cs.zoom) * Math.min(1, dt * 3.5);
    else if (this.state === 'playing') cs.zoom += (1 - cs.zoom) * Math.min(1, dt * 1.9);
    const z = clamp(cs.zoom, 0, 1);
    const ez = z * z * (3 - 2 * z);
    const dist = lerp(25.5, 11.4 + spN * 1.1, ez);
    const height = lerp(10.4, 4.65 + spN * 0.25, ez);
    const lookAhead = lerp(3.2, 7.2 + spN * 3.2, ez);
    const shake = cs.shake;
    const shx = Math.sin(this.time * 61) * shake * 0.45, shy = Math.cos(this.time * 53) * shake * 0.32;
    const px = p.x - f[0] * dist + shx, pz = p.z - f[1] * dist + shx * 0.5;
    const tx = p.x + f[0] * lookAhead + r[0] * p.steer * 1.4 * ez;
    const tz = p.z + f[1] * lookAhead + r[1] * p.steer * 1.4 * ez;
    const targetFov = this.state === 'paused' ? cs.fov : 61 + spN * 7 * ez + p.visAccel * 1.5 * ez;
    cs.fov += (targetFov - cs.fov) * Math.min(1, dt * 4);
    cam.setLookAt([px, height + shy, pz], [tx, 1.25 + shy * 0.5, tz], cs.fov, -p.visSteer * spN * 0.045 * ez);
  }

  /* ----------------------------- 导航信息 ----------------------------- */

  getNavigationInfo() {
    const p = this.player;
    const L = this.geo.L;
    if (!p) return { remaining: L, progress: 0, percent: 0, eta: 0, speedKmh: 0 };
    const remaining = Math.max(0, L - p.raceDist);
    const progress = clamp(p.raceDist / L, 0, 1);
    const speedMs = p.speed > 5 ? p.speed : Math.max(p.etaSpeed || 0, 22);
    const eta = remaining / Math.max(6, speedMs);
    return {
      remaining, progress, percent: Math.round(progress * 100), eta,
      speedKmh: Math.round(p.speed * 3.6), etaSpeedKmh: Math.round(speedMs * 3.6),
      total: L,
    };
  }

  getState() {
    const p = this.player;
    return {
      state: this.state, theme: this.theme, themeMix: +this.themeMix.toFixed(3), difficulty: this.difficulty, trackId: this.trackId,
      durationSec: this.durationSec, countdown: +this.countdown.toFixed(2), elapsed: +this.raceElapsed.toFixed(2),
      timeLeft: +Math.max(0, this.durationSec - this.raceElapsed).toFixed(2),
      playerRank: this.playerRank, muted: this.muted,
      player: p ? {
        x: +p.x.toFixed(2), z: +p.z.toFixed(2), yaw: +p.yaw.toFixed(3), speed: +p.speed.toFixed(2), kmh: Math.round(p.speed * 3.6),
        s: +p.s.toFixed(1), lateral: +p.lateral.toFixed(2), raceDist: +p.raceDist.toFixed(1), progress: +p.progress.toFixed(4),
        spinTimer: +p.spinTimer.toFixed(2), spinCause: p.spinCause, spinAngle: +p.spinAngle.toFixed(2), immunity: +p.immunity.toFixed(2),
        crashes: p.crashes, edgeHits: p.edgeHits, obstacleHits: p.obstacleHits, boatHits: p.boatHits, rank: p.rank,
        steer: +p.steer.toFixed(2), accelLit: p.accelLit, brakeLit: p.brakeLit, turnLeftLit: p.turnLeftLit, turnRightLit: p.turnRightLit,
        wrongWay: p.wrongWay, topSpeed: +p.topSpeed.toFixed(2),
      } : null,
      boats: this.boats.map((b) => ({
        id: b.id, isPlayer: b.isPlayer, raceDist: +b.raceDist.toFixed(1), speed: +b.speed.toFixed(2),
        spinTimer: +b.spinTimer.toFixed(2), spinCause: b.spinCause, crashes: b.crashes, lateral: +b.lateral.toFixed(2),
      })),
      result: this.result ? { reason: this.result.reason, resultKind: this.result.resultKind, playerRank: this.result.playerRank, winnerNameZh: this.result.winnerNameZh, winnerIsPlayer: this.result.winnerIsPlayer, raceTime: this.result.raceTime } : null,
    };
  }

  /* ----------------------------- 渲染 ----------------------------- */

  submitBoatEffects(renderer, b, env) {
    const anchors = b.mesh.anchors;
    const night = env.mix;
    // 加速：船头绿光 + 船尾推进器光焰
    if (b.visAccel > 0.04) {
      const bow = boatLocalToWorld(b, anchors.bow[0], anchors.bow[1], anchors.bow[2]);
      const green = env.mix > 0.5 ? '#7dffc4' : '#7affc4';
      renderer.addSprite(bow[0], bow[1], bow[2], green, 0.8 + b.visAccel * 0.35, { alpha: b.visAccel * (0.34 + 0.25 * night), add: true, min: 1.5, max: 15 });
      const boost = boatLocalToWorld(b, anchors.boost[0], anchors.boost[1], anchors.boost[2]);
      const fx = Math.sin(b.visYaw), fz = Math.cos(b.visYaw);
      renderer.addSprite(boost[0] - fx * 0.35, boost[1], boost[2] - fz * 0.35, night > 0.5 ? '#8ff4ff' : '#ffe39a', 0.95 + b.visAccel * 0.55, { alpha: b.visAccel * (0.5 + 0.2 * night), add: true, min: 2, max: 21 });
    }
    // 减速：船尾双红灯
    if (b.visBrake > 0.05) {
      for (const key of ['brakeL', 'brakeR']) {
        const a = anchors[key];
        const wp = boatLocalToWorld(b, a[0], a[1], a[2]);
        renderer.addSprite(wp[0], wp[1], wp[2], '#ff3b30', 1.05, { alpha: b.visBrake * (0.6 + 0.25 * (1 - night)), add: true, min: 2, max: 16 });
      }
    }
    // 转向灯：左侧 / 右侧琥珀色闪烁
    const blink = Math.sin(this.time * 24 + b.id * 1.3) > 0.05 ? 1 : 0.22;
    const amber = '#ffb020';
    if (b.turnLeftLit && b.spinTimer <= 0) {
      const wp = boatLocalToWorld(b, anchors.turnL[0], anchors.turnL[1], anchors.turnL[2]);
      renderer.addSprite(wp[0], wp[1], wp[2], amber, 1.35, { alpha: blink * 0.82, add: true, min: 2, max: 19 });
    }
    if (b.turnRightLit && b.spinTimer <= 0) {
      const wp = boatLocalToWorld(b, anchors.turnR[0], anchors.turnR[1], anchors.turnR[2]);
      renderer.addSprite(wp[0], wp[1], wp[2], amber, 1.35, { alpha: blink * 0.82, add: true, min: 2, max: 19 });
    }
    // 夜间舷灯（左红右绿）
    if (night > 0.25) {
      const lp = boatLocalToWorld(b, -0.34, 0.86, 1.05), rp = boatLocalToWorld(b, 0.34, 0.86, 1.05);
      renderer.addSprite(lp[0], lp[1], lp[2], '#ff4a4a', 0.85, { alpha: night * 0.6, add: true, min: 1.5, max: 14 });
      renderer.addSprite(rp[0], rp[1], rp[2], '#35f090', 0.85, { alpha: night * 0.6, add: true, min: 1.5, max: 14 });
    }
    // 旋转时头顶警示光
    if (b.spinTimer > 0) {
      const top = boatLocalToWorld(b, 0, 2.75, 0);
      renderer.addSprite(top[0], top[1], top[2], b.spinCause === 'boat' ? '#ffd447' : '#ff7a54', 1.8, { alpha: 0.55 + 0.35 * Math.sin(this.time * 18), add: true, min: 2, max: 26 });
    }
  }

  render() {
    const renderer = this.renderer;
    const env = getEnv(this.trackDef, this.themeMix);
    this.env = env;
    renderer.beginFrame(this.time);
    drawSky(renderer, env, this.time, {});
    renderWorld(renderer, this.geo, env, this.time);
    const cam = renderer.camera;
    const cx = cam.pos[0], cz = cam.pos[2];
    if (this.state === 'menu' && this.showcase) {
      const sh = this.showcase;
      submitBoat(renderer, sh, sh.mesh, env, this.time);
      this.submitBoatEffects(renderer, sh, env);
      this.effects.submit(renderer, env);
      renderer.flush();
      renderer.drawSpeedLines(0.12, [205, 245, 250], this.time);
      return;
    }
    // 提交所有可见赛艇（远排序由渲染器统一处理）
    const visibleBoats = [];
    for (const b of this.boats) {
      const d = Math.hypot(b.x - cx, b.z - cz);
      if (d > 280) continue;
      visibleBoats.push({ b, d });
    }
    for (const { b } of visibleBoats) {
      submitBoat(renderer, b, b.mesh, env, this.time);
    }
    this.effects.submit(renderer, env);
    // 只给最近的 5 艘 AI 赛艇挂 3D 标签，并按横向顺序上下错开一行，避免十艇同线发车时标签互相遮挡
    const labelSet = new Map();
    visibleBoats
      .filter(({ b, d }) => !b.isPlayer && d < 90)
      .sort((x, y) => x.d - y.d)
      .slice(0, 5)
      .sort((x, y) => x.b.lateral - y.b.lateral)
      .forEach(({ b, d }, i) => labelSet.set(b, { d, dy: (i % 2) * -23 }));
    for (const { b, d } of visibleBoats) {
      this.submitBoatEffects(renderer, b, env);
      const lb = labelSet.get(b);
      if (lb) {
        const hp = boatLocalToWorld(b, 0, 2.55, 0);
        const maxZ = 90;
        renderer.addLabel(hp[0], hp[1], hp[2], `${b.livery.tag} · ${b.nameZh}`, {
          bg: 'rgba(4,20,30,0.78)', color: '#f2fbf8', logo: b.id, size: 11.5, maxZ, alpha: clamp(1.1 - lb.d / 95, 0.15, 1), dy: lb.dy,
        });
      }
    }
    renderer.flush();
    // 高速速度线
    if (this.state === 'playing' && this.player) {
      const spN = clamp(this.player.speed / PLAYER_PHYS.maxSpeed, 0, 1);
      const amount = smoothstep(0.72, 1.0, spN) * 0.62 + this.player.visAccel * 0.12;
      if (amount > 0.02) renderer.drawSpeedLines(amount, [225, 250, 250], this.time);
    }
    // 结束瞬间截取一张场景图供分享海报使用
    if (this.state === 'finished' && this.result && !this.result.snapshot && this.finishTimer > 0.32) {
      try { this.result.snapshot = renderer.capture(960, 600); } catch (e) { /* 忽略 */ }
    }
  }
}

  /* ───────────── 65-share.js ───────────── */
/* ==========================================================================
   65-share.js — 历史统计、分享文案与 1080×1440 战报 / 档案海报绘制
   ========================================================================== */

const POSTER_W = 1080;
const POSTER_H = 1440;

function formatRaceTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  const whole = Math.floor(rem);
  const tenth = Math.floor(rem * 10 + 1e-6) % 10;
  return `${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenth}`;
}

function ordinalEn(n) {
  const v = n % 100;
  const suf = (v >= 11 && v <= 13) ? 'TH' : ({ 1: 'ST', 2: 'ND', 3: 'RD' }[n % 10] || 'TH');
  return `${n}${suf}`;
}

function computeHistoryStats(records) {
  const list = (Array.isArray(records) ? records : []).filter((r) => r && typeof r === 'object' && typeof r.raceTime === 'number' && r.rank >= 1 && r.rank <= BOAT_COUNT);
  const total = list.length;
  let wins = 0, podiums = 0, bestWinTime = null, bestFinishTime = null;
  let distance = 0, spins = 0, edgeHits = 0, obstacleHits = 0, boatHits = 0, topSpeed = 0;
  const rankCounts = new Array(BOAT_COUNT + 1).fill(0);
  const byDifficulty = { easy: { total: 0, wins: 0 }, medium: { total: 0, wins: 0 }, hard: { total: 0, wins: 0 } };
  for (const r of list) {
    const win = r.result === 'win';
    if (win) wins++;
    if (r.rank <= 3) podiums++;
    rankCounts[r.rank] = (rankCounts[r.rank] || 0) + 1;
    if (r.outcome === 'finish') {
      if (bestFinishTime === null || r.raceTime < bestFinishTime) bestFinishTime = r.raceTime;
      if (win && (bestWinTime === null || r.raceTime < bestWinTime)) bestWinTime = r.raceTime;
    }
    distance += Number(r.distance) || 0;
    spins += Number(r.spins) || 0;
    edgeHits += Number(r.edgeHits) || 0;
    obstacleHits += Number(r.obstacleHits) || 0;
    boatHits += Number(r.boatHits) || 0;
    topSpeed = Math.max(topSpeed, Number(r.topSpeed) || 0);
    const d = DIFFICULTIES[r.difficulty];
    if (d) { byDifficulty[r.difficulty].total++; if (win) byDifficulty[r.difficulty].wins++; }
  }
  const recent = list.slice(0, 10).map((r) => ({ rank: r.rank, result: r.result, trackId: r.trackId, raceTime: r.raceTime, outcome: r.outcome }));
  return {
    total, wins, podiums, winRate: total ? Math.round((wins / total) * 100) : 0, podiumRate: total ? Math.round((podiums / total) * 100) : 0,
    bestWinTime, bestFinishTime, rankCounts, byDifficulty, recent,
    totalDistance: Math.round(distance), totalSpins: spins, edgeHits, obstacleHits, boatHits, topSpeed,
    latest: list[0] || null, records: list,
  };
}

function trackNameFor(record) {
  const td = getTrackById(record.trackId);
  return td ? td.nameZh : '未知赛道';
}

function resultLabel(record) {
  return record.rank === 1 ? '冠军' : `第 ${record.rank} 名`;
}

function buildShareText(payload) {
  if (!payload) return '';
  if (payload.mode === 'history') {
    const st = payload.stats || computeHistoryStats(payload.records || []);
    const lines = [];
    lines.push('【逐浪 · TIDEBREAKER】我的赛事档案');
    lines.push(`共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}% · 登台 ${st.podiums} 次`);
    if (st.bestWinTime !== null) lines.push(`最快夺冠：${formatRaceTime(st.bestWinTime)}`);
    let distLine = [];
    for (let r = 1; r <= BOAT_COUNT; r++) if (st.rankCounts[r]) distLine.push(`P${r}×${st.rankCounts[r]}`);
    if (distLine.length) lines.push(`名次分布：${distLine.join(' ')}`);
    if (st.recent.length) lines.push(`最近战绩：${st.recent.map((x) => `P${x.rank}`).join(' → ')}`);
    lines.push(`3D 摩托艇竞速 · ${SITE_URL}`);
    return lines.join('\n');
  }
  const r = payload.record;
  const st = payload.stats || null;
  const lines = [];
  lines.push('【逐浪 · TIDEBREAKER】3D 摩托艇竞速战报');
  if (r.outcome === 'finish' && r.rank === 1) {
    lines.push(`冠军冲线！我在「${trackNameFor(r)}」以 ${formatRaceTime(r.raceTime)} 率先抵达终点`);
  } else if (r.outcome === 'finish') {
    lines.push(`第 ${r.rank} 名 · 冠军 ${r.winnerName} 率先冲线（${formatRaceTime(r.raceTime)}），比赛随即结束`);
  } else if (r.outcome === 'timeout' && r.rank === 1) {
    lines.push(`时间到！我在「${trackNameFor(r)}」以 ${r.progress}% 进度领跑全场`);
  } else if (r.outcome === 'timeout') {
    lines.push(`时间到 · 第 ${r.rank} 名 · 已赛进度 ${r.progress}%（冠军：${r.winnerName}）`);
  } else {
    lines.push(`第 ${r.rank} 名完赛 · 冠军 ${r.winnerName}（${formatRaceTime(r.raceTime)}）`);
  }
  lines.push(`${trackNameFor(r)} · ${DIFFICULTIES[r.difficulty] ? DIFFICULTIES[r.difficulty].labelZh : r.difficulty}难度 · 时限 ${formatDurationLabel(r.durationSec)} · 10 艇同场`);
  lines.push(`极速 ${r.topSpeed} km/h · 均速 ${r.avgSpeed} km/h · 里程 ${(r.distance / 1000).toFixed(2)} km · 原地打转 ${r.spins} 次`);
  if (st && st.total > 0) lines.push(`历史战绩：共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`);
  lines.push(`${SHARE_HASHTAG} ${SITE_URL}`);
  return lines.join('\n');
}

function posterPalette(theme) {
  if (theme === 'night') {
    return {
      bg0: '#040a1c', bg1: '#0d1d3c', bg2: '#13284b',
      text: '#eef5ff', muted: '#9bb4d2', faint: 'rgba(238,245,255,0.08)',
      line: 'rgba(238,245,255,0.2)', panel: 'rgba(255,255,255,0.065)',
      accent: '#ff6a48', accent2: '#5ff0d0', gold: '#ffd66b', ink: '#04101c',
      win: '#ffd66b', lose: '#eef5ff',
    };
  }
  return {
    bg0: '#042832', bg1: '#0a4552', bg2: '#0d5662',
    text: '#f4fbf8', muted: '#a9cdd0', faint: 'rgba(244,251,248,0.08)',
    line: 'rgba(244,251,248,0.22)', panel: 'rgba(255,255,255,0.075)',
    accent: '#ff5a36', accent2: '#25d3d6', gold: '#ffd447', ink: '#04222c',
    win: '#ffd447', lose: '#f4fbf8',
  };
}

function rr(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fontStr(weight, size, family) {
  if (family === 'num') return `${weight} ${size}px "Barlow Condensed", "Smiley Sans", "Arial Narrow", sans-serif`;
  if (family === 'cn') return `${weight} ${size}px "Smiley Sans", "Microsoft YaHei", "PingFang SC", sans-serif`;
  return `${weight} ${size}px "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif`;
}

function posterBackdrop(ctx, pal, theme, timeStr) {
  const g = ctx.createLinearGradient(0, 0, POSTER_W * 0.4, POSTER_H);
  g.addColorStop(0, pal.bg0); g.addColorStop(0.55, pal.bg1); g.addColorStop(1, pal.bg2);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);
  // 斜向速度条纹
  ctx.save();
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.accent : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    const x0 = POSTER_W - 300 + i * 46;
    ctx.moveTo(x0, 0); ctx.lineTo(x0 + 26, 0); ctx.lineTo(x0 - 190, POSTER_H); ctx.lineTo(x0 - 216, POSTER_H);
    ctx.closePath();
    ctx.globalAlpha = i === 0 ? 0.55 : 0.1;
    ctx.fill();
  }
  ctx.restore();
  // 底部海浪弧线
  ctx.save();
  ctx.strokeStyle = pal.accent2;
  ctx.globalAlpha = 0.13;
  ctx.lineWidth = 3;
  for (let k = 0; k < 4; k++) {
    ctx.beginPath();
    for (let x = 0; x <= POSTER_W; x += 24) {
      const y = POSTER_H - 60 - k * 46 + Math.sin(x * 0.012 + k * 1.3) * 16;
      if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  // 细边框
  ctx.strokeStyle = pal.line; ctx.lineWidth = 2;
  rr(ctx, 26, 26, POSTER_W - 52, POSTER_H - 52, 26); ctx.stroke();
  // 右下角水印日期
  if (timeStr) {
    ctx.fillStyle = pal.muted; ctx.globalAlpha = 0.65;
    ctx.font = fontStr(600, 22, 'num'); ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.fillText(timeStr, POSTER_W - 72, POSTER_H - 114);
    ctx.globalAlpha = 1;
  }
}

function drawPosterBrand(ctx, pal, chipText) {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(400, 60, 'cn');
  ctx.fillText('逐浪', 68, 112);
  ctx.fillStyle = pal.accent2;
  rr(ctx, 204, 64, 12, 48, 4); ctx.fill();
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(800, 34, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('TIDEBREAKER', 232, 100);
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 21, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillText('3D JETSKI REGATTA', 234, 124);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  // 右上角标签
  ctx.font = fontStr(700, 24, 'num');
  const tw = ctx.measureText(chipText).width;
  const cw = tw + 44;
  ctx.fillStyle = pal.accent;
  rr(ctx, POSTER_W - 68 - cw, 66, cw, 44, 8); ctx.fill();
  ctx.fillStyle = pal.ink;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(chipText, POSTER_W - 68 - cw / 2, 89);
  ctx.textBaseline = 'alphabetic';
}

function drawFallbackScene(ctx, pal, x, y, w, h, trackName, theme) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  const sky = ctx.createLinearGradient(0, y, 0, y + h * 0.62);
  if (theme === 'night') { sky.addColorStop(0, '#050d26'); sky.addColorStop(1, '#1b3a63'); }
  else { sky.addColorStop(0, '#1a84bd'); sky.addColorStop(1, '#ffe0ad'); }
  ctx.fillStyle = sky; ctx.fillRect(x, y, w, h * 0.64);
  const sea = ctx.createLinearGradient(0, y + h * 0.6, 0, y + h);
  if (theme === 'night') { sea.addColorStop(0, '#0c2a4a'); sea.addColorStop(1, '#041428'); }
  else { sea.addColorStop(0, '#2bb4c4'); sea.addColorStop(1, '#0c7e96'); }
  ctx.fillStyle = sea; ctx.fillRect(x, y + h * 0.6, w, h * 0.4);
  // 日 / 月
  ctx.fillStyle = theme === 'night' ? '#eef2de' : '#fff6d8';
  ctx.beginPath(); ctx.arc(x + w * 0.78, y + h * 0.22, 46, 0, Math.PI * 2); ctx.fill();
  // 远岸剪影
  ctx.fillStyle = theme === 'night' ? '#122a3f' : '#226173';
  ctx.beginPath(); ctx.moveTo(x, y + h * 0.62);
  for (let i = 0; i <= 12; i++) ctx.lineTo(x + w * i / 12, y + h * (0.56 - Math.abs(Math.sin(i * 1.7)) * 0.06));
  ctx.lineTo(x + w, y + h * 0.64); ctx.lineTo(x, y + h * 0.64); ctx.closePath(); ctx.fill();
  // 波纹
  ctx.strokeStyle = 'rgba(255,255,255,0.26)'; ctx.lineWidth = 3;
  for (let k = 0; k < 6; k++) {
    ctx.beginPath();
    for (let xx = x; xx <= x + w; xx += 26) {
      const yy = y + h * (0.68 + k * 0.055) + Math.sin(xx * 0.02 + k) * 5;
      if (xx === x) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    }
    ctx.stroke();
  }
  // 摩托艇与尾迹
  const bx = x + w * 0.34, by = y + h * 0.74;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 8; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(bx - 30, by + 6); ctx.lineTo(bx - 200, by + 44); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(bx - 30, by + 14); ctx.lineTo(bx - 170, by + 68); ctx.stroke();
  ctx.fillStyle = '#ff5a36';
  ctx.beginPath(); ctx.moveTo(bx - 60, by + 8); ctx.lineTo(bx + 72, by - 8); ctx.lineTo(bx + 46, by + 22); ctx.lineTo(bx - 48, by + 32); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff6ea';
  ctx.beginPath(); ctx.moveTo(bx + 10, by - 2); ctx.lineTo(bx + 76, by - 10); ctx.lineTo(bx + 48, by + 16); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1b2730';
  rr(ctx, bx - 24, by - 38, 34, 46, 10); ctx.fill();
  ctx.fillStyle = '#fff6ea';
  ctx.beginPath(); ctx.arc(bx - 6, by - 52, 18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function loadShareImage(src) {
  return new Promise((resolve) => {
    if (!src) { resolve(null); return; }
    const img = new Image();
    let done = false;
    const fin = (ok) => { if (done) return; done = true; resolve(ok ? img : null); };
    img.onload = () => fin(true);
    img.onerror = () => fin(false);
    img.src = src;
    if (img.decode) img.decode().then(() => { if (img.naturalWidth > 0) fin(true); }).catch(() => {});
    setTimeout(() => fin(img.naturalWidth > 0), 1500);
  });
}

function drawPhotoFrame(ctx, pal, x, y, w, h, snapshot, label, sub, theme) {
  ctx.save();
  rr(ctx, x, y, w, h, 28); ctx.clip();
  const iw = snapshot && (snapshot.naturalWidth || snapshot.width) || 0;
  const ih = snapshot && (snapshot.naturalHeight || snapshot.height) || 0;
  if (iw > 0 && ih > 0) {
    const sc = Math.max(w / iw, h / ih);
    const dw = iw * sc, dh = ih * sc;
    try { ctx.drawImage(snapshot, x + (w - dw) / 2, y + (h - dh) / 2 - 10, dw, dh); } catch (e) { drawFallbackScene(ctx, pal, x, y, w, h, label, theme); }
  } else {
    drawFallbackScene(ctx, pal, x, y, w, h, label, theme);
  }
  // 底部暗化渐变
  const g = ctx.createLinearGradient(0, y + h * 0.45, 0, y + h);
  g.addColorStop(0, 'rgba(3,16,24,0)');
  g.addColorStop(1, 'rgba(3,14,22,0.88)');
  ctx.fillStyle = g; ctx.fillRect(x, y + h * 0.4, w, h * 0.6);
  // 左下赛艇信息
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.accent2;
  rr(ctx, x + 30, y + h - 96, 8, 56, 4); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = fontStr(400, 48, 'cn');
  ctx.fillText(label, x + 54, y + h - 48);
  ctx.fillStyle = 'rgba(255,255,255,0.84)';
  ctx.font = fontStr(600, 25, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText(sub, x + 56, y + h - 20);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.restore();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 2;
  rr(ctx, x, y, w, h, 28); ctx.stroke();
}

function drawPosterFooter(ctx, pal) {
  // 底部棋盘格条
  const y = POSTER_H - 92, x = 68, w = POSTER_W - 136;
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = i % 2 === 0 ? pal.text : pal.faint;
    ctx.globalAlpha = i % 2 === 0 ? 0.85 : 1;
    ctx.fillRect(x + (w / 40) * i, y, w / 40 + 0.5, 8);
  }
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 27, 'num');
  ctx.fillText(SITE_URL.replace('https://', ''), x, POSTER_H - 50);
  ctx.textAlign = 'right';
  ctx.font = fontStr(600, 24, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  ctx.fillText('JOIN THE RACE · 3D JETSKI REGATTA', POSTER_W - 68, POSTER_H - 50);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
}

function drawRacePoster(ctx, payload) {
  const r = payload.record;
  const pal = posterPalette(r.theme);
  const st = payload.stats || computeHistoryStats([r]);
  const date = new Date(r.date || Date.now());
  const dateStr = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
  posterBackdrop(ctx, pal, r.theme, dateStr);
  drawPosterBrand(ctx, pal, 'RACE REPORT · 战报');
  const diff = DIFFICULTIES[r.difficulty] || DIFFICULTIES.easy;
  const td = getTrackById(r.trackId);
  const sub = `${td ? td.nameEn : 'TRACK'} · ${diff.labelEn} · ${formatDurationLabel(r.durationSec)}`;
  drawPhotoFrame(ctx, pal, 68, 152, 944, 408, payload.snapshot, trackNameFor(r), sub, r.theme);

  // 结果标题
  const win = r.result === 'win';
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(500, 25, 'cn');
  ctx.fillText(r.outcome === 'timeout' ? '时间到 · 最终名次' : '最终名次', 70, 618);
  ctx.fillStyle = win ? pal.win : pal.text;
  ctx.font = fontStr(400, r.rank === 1 ? 136 : 120, 'cn');
  const head = resultLabel(r);
  ctx.fillText(head, 64, 752);
  const hw = ctx.measureText(head).width;
  ctx.fillStyle = pal.accent2;
  ctx.font = fontStr(800, 34, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '2px';
  let en = r.rank === 1 ? 'CHAMPION' : `${ordinalEn(r.rank)} PLACE`;
  ctx.fillText(en, 70 + hw + 22, 706);
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(600, 25, 'num');
  ctx.fillText(r.outcome === 'timeout' ? `TIME UP · ${r.progress}% COURSE` : `${diff.labelEn} · ${r.total} BOATS`, 70 + hw + 24, 744);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

  // 奖牌徽章
  let badgeX = 70;
  const badges = [];
  if (r.isNewBest && r.result === 'win' && r.outcome === 'finish') badges.push('新纪录 · 最快夺冠');
  else if (r.isFirstWin) badges.push('首场胜利');
  if (r.outcome === 'timeout' && r.rank === 1) badges.push('限时领跑');
  if (win) badges.push('夺冠');
  if (badges.length) {
    ctx.font = fontStr(400, 25, 'cn');
    badges.forEach((txt, i) => {
      const bw = ctx.measureText(txt).width + 30;
      ctx.fillStyle = i === 0 ? pal.gold : pal.faint;
      rr(ctx, badgeX, 774, bw, 36, 18); ctx.fill();
      ctx.fillStyle = i === 0 ? pal.ink : pal.text;
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(txt, badgeX + 15, 793);
      badgeX += bw + 10;
    });
  }

  // 右侧用时
  ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted;
  ctx.font = fontStr(500, 25, 'cn');
  ctx.fillText(r.outcome === 'timeout' ? '比赛用时（时间到）' : (win ? '冲线用时' : '冠军冲线用时'), 1014, 618);
  ctx.fillStyle = pal.text;
  ctx.font = fontStr(800, 106, 'num');
  ctx.fillText(formatRaceTime(r.raceTime), 1016, 724);
  ctx.fillStyle = pal.accent2;
  ctx.font = fontStr(600, 26, 'num');
  const rightSub = r.result === 'win'
    ? `WINNER · ${fmtSpeed(r.topSpeed)} KM/H TOP`
    : (r.outcome === 'timeout' ? `TIME UP · RANKED BY PROGRESS` : `WINNER ${r.winnerName} · RACE ENDED`);
  ctx.fillText(rightSub, 1015, 760);

  // 统计磁贴 3×2
  const gx = 68, gy = 842, gw = 944, gap = 16;
  const tw = (gw - gap * 2) / 3, th = 128, tgap = 16;
  const stats = [
    ['最高速度', String(r.topSpeed), 'km/h'],
    ['平均速度', String(r.avgSpeed), 'km/h'],
    ['行驶里程', (r.distance / 1000).toFixed(2), 'km'],
    ['撞边 / 障碍', String((r.edgeHits || 0) + (r.obstacleHits || 0)), '次 · 各停 2 秒'],
    ['撞艇', String(r.boatHits || 0), '次 · 停 4 秒'],
    ['原地打转', String(r.spins || 0), '次'],
  ];
  stats.forEach((it, i) => {
    const col = i % 3, row = Math.floor(i / 3);
    const x = gx + col * (tw + gap), y = gy + row * (th + tgap);
    ctx.fillStyle = pal.panel; rr(ctx, x, y, tw, th, 18); ctx.fill();
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, x, y, tw, th, 18); ctx.stroke();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 22, 'cn');
    ctx.fillText(it[0], x + 22, y + 38);
    ctx.fillStyle = pal.text; ctx.font = fontStr(700, 54, 'num');
    ctx.fillText(it[1], x + 20, y + 94);
    const vw = ctx.measureText(it[1]).width;
    ctx.fillStyle = pal.accent2; ctx.font = fontStr(500, 21, 'cn');
    ctx.fillText(it[2], x + 28 + vw, y + 94);
  });

  // 历史战绩横条
  const hy = 1142;
  ctx.fillStyle = pal.panel; rr(ctx, 68, hy, 944, 132, 22); ctx.fill();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, 68, hy, 944, 132, 22); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 23, 'cn');
  ctx.fillText('我的历史战绩', 96, hy + 44);
  ctx.fillStyle = pal.text; ctx.font = fontStr(400, 42, 'cn');
  ctx.fillText(`共 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`, 96, hy + 98);
  ctx.textAlign = 'right';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 23, 'cn');
  ctx.fillText('最快夺冠', 984, hy + 44);
  ctx.fillStyle = pal.accent2; ctx.font = fontStr(700, 46, 'num');
  ctx.fillText(st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '— — : — —', 984, hy + 96);

  // 冠军信息条
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 24, 'cn');
  let info = `${td ? td.nameZh : ''} · ${diff.labelZh}难度 · 时限 ${formatDurationLabel(r.durationSec)} · 10 艇同场`;
  if (!win) info += ` · 冠军 ${r.winnerName}`;
  ctx.fillText(info, 70, 1322);
  drawPosterFooter(ctx, pal);
}

function fmtSpeed(v) { return String(Math.round(v)); }

function drawHistoryPoster(ctx, payload) {
  const st = payload.stats || computeHistoryStats(payload.records || []);
  const pal = posterPalette(payload.theme || 'night');
  const date = new Date();
  const dateStr = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
  posterBackdrop(ctx, pal, payload.theme || 'night', dateStr);
  drawPosterBrand(ctx, pal, 'RACE ARCHIVE · 档案');
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 27, 'num');
  if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
  ctx.fillText('MY RACE ARCHIVE', 70, 188);
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  ctx.fillStyle = pal.text; ctx.font = fontStr(400, 82, 'cn');
  ctx.fillText('我的赛事档案', 64, 268);
  ctx.textAlign = 'right'; ctx.fillStyle = pal.accent2; ctx.font = fontStr(600, 28, 'cn');
  ctx.fillText(`参赛 ${st.total} 场 · 登台 ${st.podiums} 次`, 1014, 258);

  // KPI 四格
  const gx = 68, gy = 306, gap = 16, tw = (944 - gap * 3) / 4, th = 158;
  const kpis = [
    ['总场次', String(st.total), 'RACES'],
    ['冠军', String(st.wins), 'WINS'],
    ['胜率', `${st.winRate}%`, 'WIN RATE'],
    ['最快夺冠', st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '—', 'BEST WIN'],
  ];
  kpis.forEach((it, i) => {
    const x = gx + i * (tw + gap);
    ctx.fillStyle = pal.panel; rr(ctx, x, gy, tw, th, 20); ctx.fill();
    ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, x, gy, tw, th, 20); ctx.stroke();
    ctx.fillStyle = i === 1 ? pal.gold : (i === 3 ? pal.accent2 : pal.text);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = fontStr(700, it[1].length > 6 ? 50 : 72, 'num');
    ctx.fillText(it[1], x + 22, gy + 92);
    ctx.fillStyle = pal.text; ctx.font = fontStr(500, 24, 'cn');
    ctx.fillText(it[0], x + 22, gy + 130);
    ctx.textAlign = 'right'; ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 18, 'num');
    ctx.fillText(it[2], x + tw - 18, gy + 128);
  });

  // 名次分布柱状图
  const cy = 500, ch = 300;
  ctx.fillStyle = pal.panel; rr(ctx, 68, cy, 944, ch, 22); ctx.fill();
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5; rr(ctx, 68, cy, 944, ch, 22); ctx.stroke();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('名次分布', 96, cy + 48);
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 21, 'cn');
  ctx.fillText('每档名次出现次数', 222, cy + 47);
  const baseY = cy + ch - 52, topY = cy + 78, plotH = baseY - topY;
  const maxCount = Math.max(1, ...st.rankCounts.slice(1));
  ctx.strokeStyle = pal.line; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(98, baseY + 0.5); ctx.lineTo(984, baseY + 0.5); ctx.stroke();
  const colW = (984 - 112) / BOAT_COUNT;
  for (let r = 1; r <= BOAT_COUNT; r++) {
    const count = st.rankCounts[r] || 0;
    const bw = 42;
    const bx = 112 + (r - 1) * colW + (colW - bw) / 2;
    const bh = count > 0 ? Math.max(8, (count / maxCount) * plotH) : 0;
    if (bh > 0) {
      ctx.fillStyle = r === 1 ? pal.gold : (r <= 3 ? pal.accent2 : 'rgba(160,205,214,0.62)');
      rr(ctx, bx, baseY - bh, bw, bh + 2, 6); ctx.fill();
      ctx.fillStyle = pal.text; ctx.font = fontStr(700, 26, 'num'); ctx.textAlign = 'center';
      ctx.fillText(String(count), bx + bw / 2, baseY - bh - 9);
    } else {
      ctx.fillStyle = pal.faint; rr(ctx, bx, baseY - 3, bw, 4, 2); ctx.fill();
    }
    ctx.fillStyle = r <= 3 ? pal.text : pal.muted; ctx.font = fontStr(600, 23, 'num'); ctx.textAlign = 'center';
    ctx.fillText(`P${r}`, bx + bw / 2, baseY + 30);
  }

  // 近期战绩条带
  const ry = 844;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('近期战绩', 70, ry + 38);
  ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 22, 'num');
  ctx.textAlign = 'right';
  ctx.fillText('LATEST →', 1014, ry + 36);
  if (!st.recent.length) {
    ctx.textAlign = 'left'; ctx.fillStyle = pal.muted; ctx.font = fontStr(400, 30, 'cn');
    ctx.fillText('还没有完赛记录，去完成第一场比赛吧。', 70, ry + 104);
  } else {
    const n = st.recent.length;
    const chipW = Math.min(86, (944 - (n - 1) * 10) / n), chipH = 72;
    st.recent.forEach((x, i) => {
      const cx0 = 68 + i * (chipW + 10);
      const first = x.rank === 1;
      ctx.fillStyle = first ? pal.gold : (x.rank <= 3 ? 'rgba(95,240,208,0.22)' : pal.panel);
      rr(ctx, cx0, ry + 62, chipW, chipH, 14); ctx.fill();
      ctx.strokeStyle = first ? pal.gold : pal.line; ctx.lineWidth = 1.5; rr(ctx, cx0, ry + 62, chipW, chipH, 14); ctx.stroke();
      ctx.fillStyle = first ? pal.ink : pal.text;
      ctx.font = fontStr(800, 38, 'num'); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`P${x.rank}`, cx0 + chipW / 2, ry + 62 + chipH / 2 - 2);
    });
    ctx.textBaseline = 'alphabetic';
  }

  // 最近比赛列表
  const ly = 990;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.text; ctx.font = fontStr(500, 30, 'cn');
  ctx.fillText('最近比赛', 70, ly + 20);
  const rows = st.records.slice(0, 4);
  rows.forEach((r, i) => {
    const y = ly + 46 + i * 66;
    ctx.fillStyle = i % 2 === 0 ? pal.panel : 'rgba(255,255,255,0.025)';
    rr(ctx, 68, y, 944, 56, 12); ctx.fill();
    const d = new Date(r.date || Date.now());
    const ds = `${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left'; ctx.fillStyle = pal.muted; ctx.font = fontStr(600, 26, 'num');
    ctx.fillText(ds, 88, y + 29);
    ctx.fillStyle = pal.text; ctx.font = fontStr(400, 27, 'cn');
    ctx.fillText(trackNameFor(r), 160, y + 29);
    const diff = DIFFICULTIES[r.difficulty];
    ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 22, 'cn');
    ctx.fillText(`${diff ? diff.labelZh : ''}难度`, 382, y + 29);
    ctx.textAlign = 'right';
    ctx.fillStyle = r.rank === 1 ? pal.gold : (r.rank <= 3 ? pal.accent2 : pal.text);
    ctx.font = fontStr(400, 28, 'cn');
    ctx.fillText(resultLabel(r), 812, y + 29);
    ctx.fillStyle = pal.text; ctx.font = fontStr(600, 30, 'num');
    ctx.fillText(r.outcome === 'timeout' ? `时间到 ${r.progress}%` : formatRaceTime(r.raceTime), 988, y + 29);
    ctx.textBaseline = 'alphabetic';
  });

  // 底部总结
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted; ctx.font = fontStr(500, 24, 'cn');
  ctx.fillText(`累计里程 ${(st.totalDistance / 1000).toFixed(1)} km · 原地打转 ${st.totalSpins} 次 · 极速 ${st.topSpeed} km/h`, 70, 1330);
  drawPosterFooter(ctx, pal);
}

function renderShareCard(ctx, payload, snapshot) {
  ctx.save();
  ctx.clearRect(0, 0, POSTER_W, POSTER_H);
  ctx.textBaseline = 'alphabetic';
  if (payload.mode === 'history') drawHistoryPoster(ctx, payload);
  else drawRacePoster(ctx, Object.assign({}, payload, { snapshot: snapshot !== undefined ? snapshot : payload.snapshot }));
  ctx.restore();
}

function createShareCanvas(payload, snapshot) {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_W; canvas.height = POSTER_H;
  const ctx = canvas.getContext('2d');
  renderShareCard(ctx, payload, snapshot);
  return canvas;
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (blob) { resolve(blob); return; }
        resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
      }, 'image/png');
    } else {
      resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
    }
  });
}

function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/png';
  const bin = atob(parts[1]);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function posterFileName(payload) {
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  if (payload.mode === 'history') return `tidebreaker-archive-${date}.png`;
  const r = payload.record;
  return `tidebreaker-${r.trackId || 'race'}-P${r.rank}-${date}.png`;
}

  /* ───────────── 70-ui.js ───────────── */
/* ==========================================================================
   70-ui.js — 界面控制器：菜单、HUD、导航小地图、灯光提示、历史档案与分享面板
   ========================================================================== */

const $id = (id) => document.getElementById(id);
const KEY_LIGHTS = ['up', 'down', 'left', 'right'];
const KEY_MAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
};
const SHARE_ICON_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M11 1.8 14.6 5.4 11 9V6.8C7.6 6.8 5 8 3.2 10.6 3.7 7 6.3 4.2 11 3.8z" fill="currentColor"/></svg>';

function escHtml(s) {
  return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatDateTime(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function formatShortDate(ts) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

class UI {
  constructor(game, audio, renderer, effects) {
    this.game = game;
    this.audio = audio;
    this.renderer = renderer;
    this.effects = effects;
    this.activeModal = null; // 'history' | 'share' | null
    this.keyState = { up: false, down: false, left: false, right: false };
    this.pointerState = { up: false, down: false, left: false, right: false };
    this.lightEls = {};
    this.navCache = new Map();
    this.navCtx = null;
    this.share = { payload: null, text: '', blob: null, ready: false, fileName: '', token: 0 };
    this.lastDownloadName = '';
    this.lastCopyOk = null;
    this.lastSystemShare = null;
    this.noticeTimer = null;
    this.clearConfirmTimer = null;
    this.countdownHideTimer = null;
    this.flashTimer = null;
    this.lastHud = {};
    this.unlocking = false;
    this.dom = {};
  }

  init() {
    const ids = [
      'app', 'topbar', 'brandHome', 'themeDay', 'themeNight', 'soundBtn', 'soundLabel', 'historyBtn', 'pauseBtn', 'pauseLabel', 'githubLink',
      'menuScreen', 'menuRecord', 'menuRecordMain', 'menuRecordSub', 'setupSummary', 'diffRow', 'trackRow', 'trackHint',
      'durationMinus', 'durationPlus', 'durationValue', 'durationSub', 'durationPresets', 'startBtn', 'startLabel',
      'hud', 'hudRank', 'hudTrackName', 'hudTrackMeta', 'hudTimer', 'hudTimeLeft', 'hudElapsed', 'hudLimit', 'hudTimeFill',
      'navCanvas', 'navPercent', 'navRemaining', 'navEta', 'navProgressFill', 'navCompass',
      'hudSpeed', 'hudSpeedFill', 'hudDriveState', 'hudTopSpeed', 'hudSpinHint', 'hudSpotterText', 'spinBanner', 'spinTitle', 'spinDesc', 'spinFill', 'spinCount',
      'wrongWay', 'raceToasts', 'speedVignette', 'flashLayer',
      'countdownOverlay', 'countdownTrack', 'countdownNum', 'countdownLabel',
      'pauseOverlay', 'pauseRank', 'pauseTime', 'pauseLeft', 'resumeBtn', 'pauseRestartBtn', 'pauseMenuBtn',
      'resultOverlay', 'resultCard', 'resultTop', 'resultKicker', 'resultTitle', 'resultSubtitle', 'resultBadges', 'resultTimeLabel', 'resultTime', 'resultTimeSub', 'resultStats', 'resultStandings',
      'resultRestartBtn', 'resultShareBtn', 'resultHistoryBtn', 'resultMenuBtn',
      'historyOverlay', 'historyBody', 'historyClose', 'historyCloseBtn', 'historyShareBtn', 'historyClearBtn',
      'shareOverlay', 'shareKicker', 'shareTitle', 'shareClose', 'shareCanvas', 'sharePosterTag', 'shareText', 'shareSaveBtn', 'shareCopyBtn', 'shareSystemBtn',
      'notice',
    ];
    for (const id of ids) this.dom[id] = $id(id);
    this.dom.resultCard = document.querySelector('.result-card');
    this.dom.navCanvas = $id('navCanvas');
    this.navCtx = this.dom.navCanvas.getContext('2d');
    for (const el of document.querySelectorAll('[data-light]')) this.lightEls[el.dataset.light] = el;
    this.bindEvents();
    this.game.onEvent = (type, payload) => this.handleGameEvent(type, payload);
    this.applyGameToUI(true);
    this.syncSoundUI();
    this.applyHUDVisibility();
  }

  /* ----------------------------- 事件绑定 ----------------------------- */

  bindEvents() {
    const d = this.dom;
    // 首次交互解锁 Web Audio
    window.addEventListener('pointerdown', () => this.ensureAudioUnlocked(), true);
    window.addEventListener('keydown', () => this.ensureAudioUnlocked(), true);
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.onKeyUp(e));
    window.addEventListener('blur', () => this.releaseAllInputs());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releaseAllInputs();
        if (this.game.state === 'playing') this.game.pause();
      }
    });

    d.themeDay.addEventListener('click', () => { this.clickSound(); this.game.setTheme('day'); });
    d.themeNight.addEventListener('click', () => { this.clickSound(); this.game.setTheme('night'); });
    d.soundBtn.addEventListener('click', () => {
      this.ensureAudioUnlocked();
      this.game.toggleMute();
      this.clickSound();
    });
    d.historyBtn.addEventListener('click', () => {
      this.clickSound();
      if (this.game.state === 'playing') this.game.pause();
      if (this.game.state === 'countdown') return;
      this.openHistory();
    });
    d.pauseBtn.addEventListener('click', () => { this.clickSound(); this.game.togglePause(); });
    d.brandHome.addEventListener('click', () => {
      if (this.game.state === 'menu') return;
      if (this.game.state === 'playing') { this.showToast('比赛中 · 按 P 暂停后可返回主菜单', 'info'); return; }
      if (this.game.state === 'countdown') return;
      this.clickSound();
      this.closeAllModals();
      this.game.toMenu();
    });
    d.menuRecord.addEventListener('click', () => { this.clickSound(); this.openHistory(); });

    d.diffRow.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-difficulty]');
      if (!btn || this.game.state !== 'menu') return;
      this.clickSound();
      if (this.game.selectDifficulty(btn.dataset.difficulty)) this.applyGameToUI();
    });
    d.trackRow.addEventListener('click', (e) => {
      const card = e.target.closest('[data-track-id]');
      if (!card || this.game.state !== 'menu') return;
      this.clickSound();
      if (this.game.selectTrack(card.dataset.trackId)) this.applyGameToUI();
    });
    d.durationMinus.addEventListener('click', () => this.changeDuration(-DURATION_STEP));
    d.durationPlus.addEventListener('click', () => this.changeDuration(DURATION_STEP));
    d.durationPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-minutes]');
      if (!btn) return;
      this.clickSound();
      this.game.setDuration(Number(btn.dataset.minutes) * 60);
      this.applyGameToUI();
    });
    d.startBtn.addEventListener('click', () => this.requestStart());

    // 底部方向灯（同时也是触屏 / 鼠标按钮）
    for (const dir of KEY_LIGHTS) {
      const el = this.lightEls[dir];
      if (!el) continue;
      const on = (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
        e.preventDefault();
        this.ensureAudioUnlocked();
        this.pointerState[dir] = true;
        this.applyInputs();
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
      };
      const off = () => { if (this.pointerState[dir]) { this.pointerState[dir] = false; this.applyInputs(); } };
      el.addEventListener('pointerdown', on);
      el.addEventListener('pointerup', off);
      el.addEventListener('pointercancel', off);
      el.addEventListener('lostpointercapture', off);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    window.addEventListener('pointerup', () => {
      let changed = false;
      for (const dir of KEY_LIGHTS) if (this.pointerState[dir]) { this.pointerState[dir] = false; changed = true; }
      if (changed) this.applyInputs();
    });

    // 暂停层
    d.resumeBtn.addEventListener('click', () => { this.clickSound(); this.game.resume(); });
    d.pauseRestartBtn.addEventListener('click', () => { this.clickSound(); this.requestStart(); });
    d.pauseMenuBtn.addEventListener('click', () => { this.clickSound(); this.closeAllModals(); this.game.toMenu(); });
    d.pauseOverlay.addEventListener('click', (e) => { if (e.target === d.pauseOverlay && this.game.state === 'paused' && !this.activeModal) this.game.resume(); });

    // 结算层
    d.resultRestartBtn.addEventListener('click', () => { this.clickSound(); this.requestStart(); });
    d.resultShareBtn.addEventListener('click', () => { this.clickSound(); this.openResultShare(); });
    d.resultHistoryBtn.addEventListener('click', () => { this.clickSound(); this.openHistory(); });
    d.resultMenuBtn.addEventListener('click', () => { this.clickSound(); this.closeAllModals(); this.game.toMenu(); });

    // 历史档案
    d.historyClose.addEventListener('click', () => this.closeHistory());
    d.historyCloseBtn.addEventListener('click', () => this.closeHistory());
    d.historyOverlay.addEventListener('click', (e) => { if (e.target === d.historyOverlay) this.closeHistory(); });
    d.historyShareBtn.addEventListener('click', () => {
      this.clickSound();
      if (!this.game.records.length) { this.showNotice('还没有可分享的战绩'); return; }
      const stats = computeHistoryStats(this.game.records);
      this.openShare({ mode: 'history', stats, records: this.game.records, theme: this.game.theme });
    });
    d.historyClearBtn.addEventListener('click', () => this.onClearClick());
    d.historyBody.addEventListener('click', (e) => {
      const btn = e.target.closest('.hist-share-btn');
      if (!btn) return;
      this.clickSound();
      const rec = this.game.records.find((r) => r.id === btn.dataset.recordId);
      if (!rec) return;
      const stats = computeHistoryStats(this.game.records);
      this.openShare({ mode: 'race', record: rec, current: false, winnerName: rec.winnerName, stats, snapshot: null, theme: rec.theme });
    });

    // 分享面板
    d.shareClose.addEventListener('click', () => this.closeShare());
    d.shareOverlay.addEventListener('click', (e) => { if (e.target === d.shareOverlay) this.closeShare(); });
    d.shareSaveBtn.addEventListener('click', () => this.downloadPoster());
    d.shareCopyBtn.addEventListener('click', () => { this.copyShareText(); });
    d.shareSystemBtn.addEventListener('click', () => { this.systemShare(); });
  }

  clickSound() { if (this.audio.ctx) this.audio.playClick(); }

  ensureAudioUnlocked() {
    if (this.audio.unlocked || this.unlocking) return;
    this.unlocking = true;
    Promise.resolve(this.audio.unlock()).then(() => {
      this.unlocking = false;
      this.syncSoundUI();
    }, () => { this.unlocking = false; });
  }

  /* ----------------------------- 输入与灯光 ----------------------------- */

  onKeyDown(e) {
    const t = e.target;
    const tag = t && t.tagName ? t.tagName : '';
    const typing = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';
    const g = this.game;

    // 模态层优先：仅响应 Escape
    if (this.activeModal) {
      if (e.key === 'Escape') { e.preventDefault(); if (this.activeModal === 'share') this.closeShare(); else if (this.activeModal === 'history') this.closeHistory(); }
      return;
    }
    if (typing) return;

    const dir = KEY_MAP[e.code];
    if (dir) {
      if (g.state === 'playing' || g.state === 'countdown') e.preventDefault();
      if (!e.repeat) {
        this.keyState[dir] = true;
        this.applyInputs();
      }
      return;
    }
    if (e.code === 'Space' && (g.state === 'playing' || g.state === 'countdown')) e.preventDefault();

    const isButtonLike = tag === 'BUTTON' || tag === 'A' || tag === 'INPUT';
    if (e.code === 'KeyN') { if (!e.repeat) { this.clickSound(); g.toggleTheme(); } return; }
    if (e.code === 'KeyM') { if (!e.repeat) { this.ensureAudioUnlocked(); g.toggleMute(); } return; }

    if (g.state === 'menu') {
      if (isButtonLike && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.requestStart(); return; }
      if (e.code === 'Digit1') { this.selectDifficultyFromKey('easy'); return; }
      if (e.code === 'Digit2') { this.selectDifficultyFromKey('medium'); return; }
      if (e.code === 'Digit3') { this.selectDifficultyFromKey('hard'); return; }
      if (e.code === 'BracketLeft') { this.cycleTrack(-1); return; }
      if (e.code === 'BracketRight') { this.cycleTrack(1); return; }
      if (e.code === 'KeyH') { this.clickSound(); this.openHistory(); return; }
      return;
    }
    if (g.state === 'countdown') {
      if (e.code === 'Escape' || e.code === 'KeyP') { /* 发令期间不可暂停 */ }
      return;
    }
    if (g.state === 'playing') {
      if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); g.pause(); return; }
      if (e.code === 'KeyH') { g.pause(); this.openHistory(); return; }
      return;
    }
    if (g.state === 'paused') {
      if (e.code === 'KeyP' || e.code === 'Escape') { e.preventDefault(); g.resume(); return; }
      if (e.code === 'KeyH') { this.openHistory(); return; }
      if (e.code === 'Enter' && !isButtonLike) { e.preventDefault(); g.resume(); return; }
      return;
    }
    if (g.state === 'finished') {
      if (isButtonLike && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space')) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.requestStart(); return; }
      if (e.code === 'KeyH') { this.openHistory(); return; }
    }
  }

  onKeyUp(e) {
    const dir = KEY_MAP[e.code];
    if (!dir) return;
    if (this.keyState[dir]) {
      this.keyState[dir] = false;
      this.applyInputs();
    }
  }

  releaseAllInputs() {
    let any = false;
    for (const dir of KEY_LIGHTS) {
      if (this.keyState[dir]) { this.keyState[dir] = false; any = true; }
      if (this.pointerState[dir]) { this.pointerState[dir] = false; any = true; }
    }
    if (any) this.applyInputs();
  }

  mergedInput() {
    return {
      up: this.keyState.up || this.pointerState.up,
      down: this.keyState.down || this.pointerState.down,
      left: this.keyState.left || this.pointerState.left,
      right: this.keyState.right || this.pointerState.right,
    };
  }

  applyInputs() {
    const inp = this.mergedInput();
    this.game.setPlayerInput(inp);
    this.updateLights(inp);
  }

  updateLights(inp) {
    const merged = inp || this.mergedInput();
    for (const dir of KEY_LIGHTS) {
      const el = this.lightEls[dir];
      if (!el) continue;
      const on = !!merged[dir];
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  selectDifficultyFromKey(diff) {
    if (this.game.state !== 'menu') return;
    this.clickSound();
    if (this.game.selectDifficulty(diff)) this.applyGameToUI();
  }

  cycleTrack(dir) {
    if (this.game.state !== 'menu') return;
    const list = getTracksByDifficulty(this.game.difficulty);
    const i = Math.max(0, list.findIndex((t) => t.id === this.game.trackId));
    const next = list[(i + dir + list.length) % list.length];
    this.clickSound();
    if (this.game.selectTrack(next.id)) this.applyGameToUI();
  }

  changeDuration(delta) {
    if (this.game.state !== 'menu') return;
    this.clickSound();
    this.game.adjustDuration(delta);
    this.applyGameToUI();
  }

  requestStart() {
    const st = this.game.state;
    if (st === 'countdown' || st === 'playing') return;
    this.ensureAudioUnlocked();
    this.clickSound();
    this.closeAllModals();
    this.game.startRace();
  }

  /* ----------------------------- 菜单刷新 ----------------------------- */

  applyGameToUI(silent) {
    const g = this.game;
    // 主题
    document.documentElement.setAttribute('data-theme', g.theme);
    this.dom.app.setAttribute('data-theme', g.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', g.theme === 'night' ? '#040a1c' : '#042832');
    this.dom.themeDay.classList.toggle('is-active', g.theme === 'day');
    this.dom.themeNight.classList.toggle('is-active', g.theme === 'night');
    this.dom.themeDay.setAttribute('aria-pressed', g.theme === 'day' ? 'true' : 'false');
    this.dom.themeNight.setAttribute('aria-pressed', g.theme === 'night' ? 'true' : 'false');
    // 难度
    for (const btn of this.dom.diffRow.querySelectorAll('[data-difficulty]')) {
      const on = btn.dataset.difficulty === g.difficulty;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    // 赛道卡片
    this.renderTrackCards();
    // 时限
    const mins = g.durationSec / 60;
    this.dom.durationValue.textContent = formatDurationLabel(g.durationSec);
    this.dom.durationSub.textContent = `${mins} 分钟`;
    this.dom.durationMinus.disabled = g.durationSec <= DURATION_MIN;
    this.dom.durationPlus.disabled = g.durationSec >= DURATION_MAX;
    for (const btn of this.dom.durationPresets.querySelectorAll('[data-minutes]')) {
      btn.classList.toggle('is-active', Number(btn.dataset.minutes) * 60 === g.durationSec);
    }
    const diff = DIFFICULTIES[g.difficulty];
    this.dom.setupSummary.textContent = `${diff.labelZh} · ${g.trackDef.nameZh}`;
    this.dom.hudTrackName.textContent = g.trackDef.nameZh;
    this.dom.hudTrackMeta.textContent = `${diff.labelZh} · ${(g.geo.length / 1000).toFixed(2)} km · ${g.trackDef.obstacleCount} 处障碍`;
    this.updateMenuRecord();
    if (!silent) this.syncSoundUI();
  }

  updateMenuRecord() {
    const st = computeHistoryStats(this.game.records);
    const main = this.dom.menuRecordMain, sub = this.dom.menuRecordSub;
    if (!st.total) {
      main.textContent = '还没有完赛记录';
      sub.textContent = '完成第一场比赛，战绩与海报会保存在此浏览器';
    } else {
      main.textContent = `已赛 ${st.total} 场 · 冠军 ${st.wins} 次 · 胜率 ${st.winRate}%`;
      const rec = st.latest;
      const best = st.bestWinTime !== null ? formatRaceTime(st.bestWinTime) : '—';
      sub.textContent = `最快夺冠 ${best} · 最近：${trackNameFor(rec)} ${resultLabel(rec)} · 点击查看档案`;
    }
  }

  renderTrackCards() {
    const g = this.game;
    const list = getTracksByDifficulty(g.difficulty);
    const row = this.dom.trackRow;
    row.innerHTML = '';
    for (const def of list) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'track-card' + (def.id === g.trackId ? ' is-active' : '');
      btn.dataset.trackId = def.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', def.id === g.trackId ? 'true' : 'false');
      btn.setAttribute('aria-label', `${def.nameZh}，${def.characterZh}`);
      const geo = g.getGeo(def.id);
      const st = geo.stats;
      btn.innerHTML = `<canvas class="track-card__thumb" width="156" height="140" aria-hidden="true"></canvas>
        <span class="track-card__info">
          <span class="track-card__name">${escHtml(def.nameZh)}</span>
          <span class="track-card__en">${escHtml(def.nameEn)}</span>
          <span class="track-card__meta">${(st.length / 1000).toFixed(2)}km · ${def.obstacleCount} 处障碍</span>
          <span class="track-card__desc">宽${def.halfWidth}m · ${escHtml(def.tagZh || '')}</span>
        </span>`;
      row.appendChild(btn);
      const cv = btn.querySelector('canvas');
      this.drawTrackThumb(cv, geo, def.id === g.trackId);
    }
    this.dom.trackHint.textContent = `${list.length} 条可选 · 点击卡片或按 [ ] 切换`;
  }

  drawTrackThumb(canvas, geo, active) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, active ? 'rgba(37,211,214,0.14)' : 'rgba(255,255,255,0.03)');
    grad.addColorStop(1, 'rgba(0,10,18,0.25)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    const nav = this.getNavCache(geo, w, h, 18);
    this.drawTrackBase(ctx, geo, nav, {
      ribbon: active ? 'rgba(37, 211, 214, 0.34)' : 'rgba(37, 211, 214, 0.2)',
      outline: active ? 'rgba(122, 244, 244, 0.95)' : 'rgba(122, 244, 244, 0.55)',
      center: active ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.18)',
      obstacles: active ? 'rgba(255, 212, 71, 0.95)' : 'rgba(255, 212, 71, 0.55)',
      lineWidth: 3, centerWidth: 1.4, obsRadius: 3.4, tick: 10,
    });
  }

  /* ----------------------------- 导航小地图 ----------------------------- */

  getNavCache(geo, w, h, pad) {
    const key = `${geo.id}:${w}x${h}:${pad}`;
    if (this.navCache.has(key)) return this.navCache.get(key);
    const bbox = geo.stats.bbox;
    const bw = Math.max(1, bbox.maxX - bbox.minX), bh = Math.max(1, bbox.maxZ - bbox.minZ);
    const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
    const ox = (w - bw * scale) / 2 - bbox.minX * scale;
    const oy = (h - bh * scale) / 2 - bbox.minZ * scale;
    const cl = geo.cl, N = geo.N;
    const step = Math.max(1, Math.floor(N / 240));
    const pts = [];
    for (let i = 0; i < N; i += step) {
      pts.push({ x: ox + cl.cx[i] * scale, y: oy + cl.cz[i] * scale, rx: cl.rx[i], rz: cl.rz[i], tx: cl.tx[i], tz: cl.tz[i] });
    }
    const rib = clamp(geo.hw * scale * 2.7, 8, w * 0.085);
    const cache = { w, h, ox, oy, scale, pts, rib, geoId: geo.id };
    this.navCache.set(key, cache);
    return cache;
  }

  drawTrackBase(ctx, geo, cache, style) {
    const pts = cache.pts, rib = cache.rib;
    const n = pts.length;
    if (n < 3) return;
    // 水道带
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const lx = p.x - p.rx * rib, ly = p.y - p.rz * rib;
      if (i === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    }
    for (let i = n - 1; i >= 0; i--) {
      const p = pts[i];
      ctx.lineTo(p.x + p.rx * rib, p.y + p.rz * rib);
    }
    ctx.closePath();
    ctx.fillStyle = style.ribbon; ctx.fill();
    ctx.strokeStyle = style.outline; ctx.lineWidth = style.lineWidth; ctx.lineJoin = 'round'; ctx.stroke();
    // 中心线
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n];
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.setLineDash(style.centerDash || []);
    ctx.strokeStyle = style.center; ctx.lineWidth = style.centerWidth; ctx.stroke();
    ctx.setLineDash([]);
    // 分段门刻度
    if (style.gates) {
      for (const frac of [0.25, 0.5, 0.75]) {
        const sm = geo.sample(frac * geo.length);
        const sx = cache.ox + sm.cx * cache.scale, sy = cache.oy + sm.cz * cache.scale;
        ctx.strokeStyle = 'rgba(255,255,255,0.36)'; ctx.lineWidth = style.lineWidth * 0.8;
        ctx.beginPath();
        ctx.moveTo(sx - sm.rx * rib * 0.8, sy - sm.rz * rib * 0.8);
        ctx.lineTo(sx + sm.rx * rib * 0.8, sy + sm.rz * rib * 0.8);
        ctx.stroke();
      }
    }
    // 起终点线（棋盘格刻度）
    const p0 = pts[0];
    const tick = (style.tick || rib * 1.45);
    const nx = p0.rx, ny = p0.rz;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(2, 14, 22, 0.9)'; ctx.lineWidth = style.lineWidth * 2.6;
    ctx.beginPath(); ctx.moveTo(p0.x - nx * tick, p0.y - ny * tick); ctx.lineTo(p0.x + nx * tick, p0.y + ny * tick); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = style.lineWidth * 1.6;
    ctx.setLineDash([style.lineWidth * 1.4, style.lineWidth * 1.4]);
    ctx.beginPath(); ctx.moveTo(p0.x - nx * tick, p0.y - ny * tick); ctx.lineTo(p0.x + nx * tick, p0.y + ny * tick); ctx.stroke();
    ctx.setLineDash([]);
    // 障碍点
    if (style.obstacles) {
      ctx.fillStyle = style.obstacles;
      for (const obs of geo.obstacles) {
        const x = cache.ox + obs.x * cache.scale, y = cache.oy + obs.z * cache.scale;
        ctx.beginPath();
        ctx.arc(x, y, style.obsRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawMinimap() {
    const canvas = this.dom.navCanvas, ctx = this.navCtx, g = this.game;
    const w = canvas.width, h = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const night = g.themeMix > 0.5;
    const nav = this.getNavCache(g.geo, w, h, 30);
    // 背景细点
    ctx.fillStyle = night ? 'rgba(120, 160, 220, 0.12)' : 'rgba(180, 240, 240, 0.12)';
    for (let y = 24; y < h; y += 40) for (let x = 24; x < w; x += 40) ctx.fillRect(x, y, 2, 2);
    this.drawTrackBase(ctx, g.geo, nav, {
      ribbon: night ? 'rgba(60, 150, 200, 0.26)' : 'rgba(37, 211, 214, 0.24)',
      outline: night ? 'rgba(95, 240, 208, 0.85)' : 'rgba(140, 244, 244, 0.85)',
      center: 'rgba(255,255,255,0.24)', centerDash: [10, 10], obstacles: night ? 'rgba(255, 208, 110, 0.95)' : 'rgba(255, 205, 80, 0.95)',
      lineWidth: 3.2, centerWidth: 2, obsRadius: 4.6, tick: nav.rib * 1.35, gates: true,
    });
    const boats = g.boats;
    const mx = (x) => nav.ox + x * nav.scale;
    const my = (z) => nav.oy + z * nav.scale;
    // 终点棋子标记
    const f = g.geo.sample(0);
    const fx = mx(f.cx), fy = my(f.cz);
    ctx.save();
    ctx.translate(fx - f.rx * (nav.rib + 15), fy - f.rz * (nav.rib + 15));
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-7, -10, 2.5, 18);
    for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) { ctx.fillStyle = (r + c) % 2 === 0 ? '#ffffff' : '#0a1820'; ctx.fillRect(-4.5 + c * 6, -10 + r * 6, 6, 6); }
    ctx.restore();
    // 其余 9 艘 AI 赛艇：各自专属队徽（不再使用简单圆点）
    for (const b of boats) {
      if (b.isPlayer) continue;
      drawBoatLogo(ctx, b.id, mx(b.x), my(b.z), 10.5, { lineWidth: 2.1 });
    }
    // 玩家：专属队徽 + 呼吸光环 + 朝向指针
    const p = g.player || (boats.length ? boats[0] : null);
    if (p) {
      const x = mx(p.x), y = my(p.z);
      const dx = Math.sin(p.yaw), dy = Math.cos(p.yaw);
      const ang = Math.atan2(dy, dx);
      const pulse = 17 + Math.sin(g.time * 5) * 3;
      ctx.beginPath();
      ctx.arc(x, y, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 106, 72, 0.7)'; ctx.lineWidth = 2.6; ctx.stroke();
      drawBoatLogo(ctx, 0, x, y, 13, { ring: '#ffffff', lineWidth: 2.6 });
      ctx.save();
      ctx.translate(x + dx * 19, y + dy * 19); ctx.rotate(ang);
      ctx.beginPath();
      ctx.moveTo(7.5, 0); ctx.lineTo(-4.5, -5.4); ctx.lineTo(-1.8, 0); ctx.lineTo(-4.5, 5.4);
      ctx.closePath();
      ctx.fillStyle = '#ff6a48'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#ffffff'; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
  }

  /* ----------------------------- 游戏事件 ----------------------------- */

  handleGameEvent(type, payload) {
    const d = this.dom, g = this.game;
    switch (type) {
      case 'state': {
        d.app.dataset.state = payload.next;
        this.applyHUDVisibility();
        if (payload.next === 'countdown') {
          clearTimeout(this.overtakeTimer); this.pendingOvertakeRank = 0;
          this.closeAllModals();
          this.hideResultOverlay();
          d.pauseOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.releaseAllInputs();
          d.hudTrackName.textContent = g.trackDef.nameZh;
          d.hudTrackMeta.textContent = `${DIFFICULTIES[g.trackDef.difficulty].labelZh} · ${(g.geo.length / 1000).toFixed(2)} km · ${g.trackDef.obstacleCount} 处障碍`;
          d.countdownTrack.textContent = `${g.trackDef.nameZh} · ${DIFFICULTIES[g.trackDef.difficulty].labelZh} · 时限 ${formatDurationLabel(g.durationSec)}`;
          this.lastHud = {};
        } else if (payload.next === 'playing') {
          d.pauseOverlay.hidden = true;
        } else if (payload.next === 'paused') {
          this.releaseAllInputs();
          d.pauseRank.textContent = `P${g.playerRank}`;
          d.pauseTime.textContent = formatClock(g.raceElapsed, true);
          d.pauseLeft.textContent = formatClock(Math.max(0, g.durationSec - g.raceElapsed), true);
          d.pauseOverlay.hidden = false;
          d.pauseBtn.classList.add('is-paused');
          d.pauseLabel.textContent = '继续';
          this.updatePauseButton();
        } else if (payload.next === 'finished') {
          d.pauseOverlay.hidden = true;
          d.countdownOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.releaseAllInputs();
          this.applyHUDVisibility();
        } else if (payload.next === 'menu') {
          d.pauseOverlay.hidden = true;
          d.resultOverlay.hidden = true;
          d.countdownOverlay.hidden = true;
          d.spinBanner.hidden = true;
          d.wrongWay.hidden = true;
          this.clearToasts();
          this.releaseAllInputs();
          this.applyGameToUI();
          this.applyHUDVisibility();
        }
        if (payload.next === 'menu' || payload.next === 'finished') {
          d.pauseBtn.classList.remove('is-paused');
          d.pauseLabel.textContent = '暂停';
        }
        if (payload.next !== 'paused') this.updatePauseButton();
        break;
      }
      case 'countdown': {
        this.showCountdown(payload.value);
        break;
      }
      case 'go': {
        this.showGo();
        break;
      }
      case 'finish': {
        this.showResult(payload);
        this.updateMenuRecord();
        break;
      }
      case 'spin': {
        const isBoat = payload.cause === 'boat';
        const title = isBoat ? '撞上其他赛艇！双方弹开 2 个车身' : (payload.cause === 'obstacle' ? '撞上障碍物！已弹开 2 个车身' : '撞上赛道边缘！已弹开 2 个车身');
        this.showToast(`${title}，原地打转 ${payload.duration} 秒后自动回正`, 'bad');
        this.flash('danger');
        break;
      }
      case 'spinEnd': {
        this.showToast('旋转结束 · 重新出发', 'good');
        break;
      }
      case 'overtake': {
        if (payload.up) {
          this.pendingOvertakeRank = payload.rank;
          clearTimeout(this.overtakeTimer);
          this.overtakeTimer = setTimeout(() => {
            if (this.game.state === 'playing' && this.pendingOvertakeRank) {
              this.showToast(`超越成功 · 升至第 ${this.pendingOvertakeRank} 名`, 'good');
            }
            this.pendingOvertakeRank = 0;
          }, 460);
        }
        break;
      }
      case 'gate': {
        this.showToast(`分段 ${payload.index}/${payload.total} · ${formatRaceTime(payload.time)} · 第 ${payload.rank} 名`, 'gate');
        break;
      }
      case 'finalSprint': {
        this.showToast(`进入最后冲刺 · 距终点约 ${Math.max(0, Math.round(payload.remaining))} m`, 'gate');
        break;
      }
      case 'timeLow': {
        this.showToast('最后 30 秒！抓紧冲线', 'alert');
        break;
      }
      case 'wrongWay': {
        d.wrongWay.hidden = !payload.on;
        break;
      }
      case 'theme': {
        this.applyThemeOnly();
        break;
      }
      case 'mute': {
        this.syncSoundUI();
        break;
      }
      case 'pause': {
        d.pauseOverlay.hidden = false;
        break;
      }
      case 'resume': {
        d.pauseOverlay.hidden = true;
        d.pauseBtn.classList.remove('is-paused');
        d.pauseLabel.textContent = '暂停';
        break;
      }
      default: break;
    }
  }

  applyThemeOnly() {
    const g = this.game;
    document.documentElement.setAttribute('data-theme', g.theme);
    this.dom.app.setAttribute('data-theme', g.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', g.theme === 'night' ? '#040a1c' : '#042832');
    this.dom.themeDay.classList.toggle('is-active', g.theme === 'day');
    this.dom.themeNight.classList.toggle('is-active', g.theme === 'night');
    this.dom.themeDay.setAttribute('aria-pressed', g.theme === 'day' ? 'true' : 'false');
    this.dom.themeNight.setAttribute('aria-pressed', g.theme === 'night' ? 'true' : 'false');
  }

  applyHUDVisibility() {
    const st = this.game.state;
    const hud = this.dom.hud;
    hud.setAttribute('aria-hidden', st === 'menu' || st === 'finished' ? 'true' : 'false');
    this.updatePauseButton();
  }

  updatePauseButton() {
    const st = this.game.state;
    const show = st === 'playing' || st === 'paused';
    this.dom.pauseBtn.hidden = !show;
    this.dom.pauseBtn.classList.toggle('is-paused', st === 'paused');
    this.dom.pauseLabel.textContent = st === 'paused' ? '继续' : '暂停';
  }

  syncSoundUI() {
    const muted = this.game.muted;
    const btn = this.dom.soundBtn;
    btn.classList.toggle('is-off', muted);
    btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
    this.dom.soundLabel.textContent = muted ? '已静音' : (this.audio.unlocked ? '音乐 开' : '点击开声');
    btn.title = muted ? '恢复全部声音 (M)' : (this.audio.unlocked ? '静音 (M)' : '点击开启背景音乐 (M)');
  }

  showCountdown(value) {
    const d = this.dom;
    clearTimeout(this.countdownHideTimer);
    d.countdownOverlay.hidden = false;
    d.countdownNum.classList.remove('is-go');
    d.countdownNum.textContent = String(value);
    d.countdownLabel.textContent = `准备出发 · ${value} 秒后鸣笛`;
    this.retriggerAnim(d.countdownNum);
  }

  showGo() {
    const d = this.dom;
    d.countdownOverlay.hidden = false;
    d.countdownNum.classList.add('is-go');
    d.countdownNum.textContent = 'GO!';
    d.countdownLabel.textContent = '鸣笛！全速出发';
    this.retriggerAnim(d.countdownNum);
    clearTimeout(this.countdownHideTimer);
    this.countdownHideTimer = setTimeout(() => {
      if (this.game.state !== 'countdown') d.countdownOverlay.hidden = true;
    }, 820);
  }

  retriggerAnim(el) {
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  flash(kind) {
    const el = this.dom.flashLayer;
    el.classList.toggle('is-win', kind === 'win');
    el.classList.add('is-on');
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => el.classList.remove('is-on'), 90);
  }

  showToast(text, kind) {
    const wrap = this.dom.raceToasts;
    if (!wrap) return;
    const div = document.createElement('div');
    div.className = 'toast' + (kind ? ` toast--${kind}` : '');
    div.textContent = text;
    wrap.appendChild(div);
    while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
    setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 2800);
  }

  clearToasts() { this.dom.raceToasts.innerHTML = ''; }

  showNotice(text, isError) {
    const el = this.dom.notice;
    if (!el) return;
    el.textContent = text;
    el.classList.toggle('is-error', !!isError);
    el.classList.add('is-show');
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => el.classList.remove('is-show'), 2400);
  }

  /* ----------------------------- 每帧 HUD 同步 ----------------------------- */

  syncHUD() {
    const g = this.game, d = this.dom;
    const st = g.state;
    this.updatePauseButton();
    if (st === 'menu' || st === 'finished') {
      d.speedVignette.style.setProperty('--speed-fx', '0');
      d.speedVignette.style.opacity = '0';
      return;
    }
    const p = g.player;
    if (!p) return;
    const input = this.mergedInput();
    const L = g.geo.L;
    const timeLeft = Math.max(0, g.durationSec - g.raceElapsed);
    const elapsed = g.raceElapsed;
    const standings = g.computeStandings();
    const rank = Math.max(1, standings.findIndex((b) => b.isPlayer) + 1);
    if (st === 'playing') g.playerRank = rank;
    // 名次 / 计时
    if (this.lastHud.rank !== rank) { d.hudRank.textContent = String(rank); this.lastHud.rank = rank; }
    d.hudTimeLeft.textContent = formatClock(timeLeft, true);
    d.hudElapsed.textContent = `已用时 ${formatClock(elapsed, true)}`;
    d.hudLimit.textContent = `时限 ${formatDurationLabel(g.durationSec)}`;
    d.hudTimeFill.style.width = `${clamp((timeLeft / g.durationSec) * 100, 0, 100)}%`;
    d.hudTimer.classList.toggle('is-low', timeLeft <= 30 && st !== 'countdown');
    // 速度
    const kmh = Math.round(p.speed * 3.6);
    d.hudSpeed.textContent = String(kmh);
    d.hudSpeedFill.style.width = `${clamp((p.speed / PLAYER_PHYS.maxSpeed) * 100, 0, 100)}%`;
    const topKmh = Math.round(p.topSpeed * 3.6);
    if (this.lastHud.top !== topKmh) { d.hudTopSpeed.textContent = `极速 ${topKmh} / 200 km/h`; this.lastHud.top = topKmh; }
    let drive = '滑行', driveMode = 'coast';
    if (p.spinTimer > 0) { drive = '打转回正中'; driveMode = 'spin'; }
    else if (p.wrongWay) { drive = '逆行中'; driveMode = 'brake'; }
    else if (input.down) { drive = '制动减速'; driveMode = 'brake'; }
    else if (input.up) { drive = '加速推进'; driveMode = 'accel'; }
    else if (p.speed < 0.5) { drive = '待命'; driveMode = 'idle'; }
    if (this.lastHud.drive !== drive) {
      d.hudDriveState.textContent = drive; d.hudDriveState.dataset.mode = driveMode; this.lastHud.drive = drive;
    }
    // 速度晕影
    const spN = clamp(p.speed / PLAYER_PHYS.maxSpeed, 0, 1);
    const fx = st === 'playing' ? clamp(smoothstep(0.68, 1, spN) * 0.85 + (input.up ? 0.1 : 0), 0, 1) : 0;
    d.speedVignette.style.setProperty('--speed-fx', fx.toFixed(3));
    d.speedVignette.style.opacity = fx > 0.01 ? '1' : '0';
    // 灯光
    this.updateLights(input);
    // 打转提示
    const spinning = (st === 'playing' || st === 'paused') && p.spinTimer > 0;
    if (spinning) {
      const cause = p.spinCause;
      const isBoat = cause === 'boat';
      d.spinBanner.hidden = false;
      d.spinBanner.classList.toggle('is-boat', isBoat);
      d.spinTitle.textContent = isBoat ? '撞上其他赛艇 · 双方弹开' : (cause === 'obstacle' ? '撞上障碍物 · 原地打转' : '撞上赛道边缘 · 原地打转');
      const full = p.spinDuration || (isBoat ? SPIN.BOAT : 2);
      d.spinDesc.textContent = `${isBoat ? '两艇' : '已'}弹开 2 个车身（7.8 m）· 打圈 ${full.toFixed(1)} 秒后艇首自动回正`;
      d.spinCount.textContent = Math.max(0, p.spinTimer).toFixed(1);
      d.spinFill.style.width = `${clamp((p.spinTimer / full) * 100, 0, 100)}%`;
    } else {
      d.spinBanner.hidden = true;
    }
    if (st !== 'playing') d.wrongWay.hidden = true;
    // 操作提示行
    let hint;
    if (st === 'countdown') hint = '发令准备 · 可提前亮灯';
    else if (p.spinTimer > 0) hint = `原地打转中 ${p.spinTimer.toFixed(1)}s · 结束后自动回正`;
    else if (p.wrongWay) hint = '逆行警告 · 请调头';
    else if (input.up && (input.left || input.right)) hint = `加速灯亮 · ${input.left ? '左' : '右'}转灯闪`;
    else if (input.up) hint = '加速灯亮 · 绿色';
    else if (input.down) hint = '减速灯亮 · 红色';
    else if (input.left) hint = '左转灯闪 · 琥珀色';
    else if (input.right) hint = '右转灯闪 · 琥珀色';
    else hint = '轻点 ← → 每次只转一小步';
    if (this.lastHud.hint !== hint) { d.hudSpinHint.textContent = hint; this.lastHud.hint = hint; }
    // 导航视图
    const info = g.getNavigationInfo();
    d.navPercent.textContent = `${Math.min(100, Math.round(info.progress * 100))}%`;
    d.navRemaining.textContent = info.remaining <= 0.5 ? '0 m' : formatMeters(info.remaining);
    if (info.remaining <= 0.5) d.navEta.textContent = '即将冲线';
    else if (p.spinTimer > 0) d.navEta.textContent = `约 ${formatClock(Math.ceil(info.eta))}`;
    else d.navEta.textContent = `约 ${formatClock(Math.ceil(info.eta))}`;
    d.navProgressFill.style.width = `${clamp(info.progress * 100, 0, 100)}%`;
    this.drawMinimap();
    // 观察员提示
    let spotter;
    const leader = standings[0];
    if (st === 'countdown') spotter = '发令在即 · 抢占内线入弯';
    else if (p.spinTimer > 0) spotter = p.spinCause === 'boat' ? '与对手碰撞 · 打圈 4 秒后回正出发' : '撞击受罚 · 打圈 2 秒后回正出发';
    else if (p.wrongWay) spotter = '方向反了，立即调头回到赛道方向';
    else if (rank === 1) spotter = '领跑全场 · 守住内线与弯心';
    else if (rank <= 3) spotter = `领奖台席位 P${rank} · 追赶 ${leader.livery.nameZh}`;
    else {
      const aheadBoat = standings[rank - 2];
      const gapAhead = aheadBoat ? Math.max(0, Math.round(aheadBoat.raceDist - p.raceDist)) : 0;
      spotter = gapAhead <= 28 ? `紧咬 P${rank - 1} ${aheadBoat.livery.nameZh} · 仅差 ${gapAhead} m` : `位列 P${rank} · 落后领跑者 ${Math.round(Math.max(0, leader.raceDist - p.raceDist))} m`;
    }
    if (this.lastHud.spotter !== spotter) { d.hudSpotterText.textContent = spotter; this.lastHud.spotter = spotter; }
  }

  /* ----------------------------- 暂停 ----------------------------- */

  /* ----------------------------- 结算面板 ----------------------------- */

  hideResultOverlay() {
    this.dom.resultOverlay.hidden = true;
    this.dom.resultCard.classList.remove('is-win', 'is-lose');
  }

  showResult(result) {
    const d = this.dom, r = result.record;
    const card = d.resultCard;
    const win = result.resultKind === 'win';
    card.classList.toggle('is-win', win);
    card.classList.toggle('is-lose', !win);
    const diff = DIFFICULTIES[result.difficulty] || DIFFICULTIES.easy;
    if (win && result.reason === 'finish') {
      d.resultKicker.textContent = 'VICTORY · 率先冲线';
      d.resultTitle.textContent = '冠军冲线！';
      d.resultSubtitle.textContent = `你在「${result.trackNameZh}」率先冲过终点，十艇之中第一个把名字留在浪尖上。`;
    } else if (win && result.reason === 'timeout') {
      d.resultKicker.textContent = 'TIME UP · 限时领跑';
      d.resultTitle.textContent = '限时领跑！';
      d.resultSubtitle.textContent = `时间到！没有赛艇冲线，你以 ${r.progress}% 的最高进度排名第一。`;
    } else if (result.reason === 'timeout') {
      d.resultKicker.textContent = 'TIME UP · 时间到';
      d.resultTitle.textContent = `第 ${result.playerRank} 名`;
      d.resultSubtitle.textContent = `时间到！按当前进度排名，「${result.winnerNameZh}」领跑全场，你已赛 ${r.progress}%。`;
    } else {
      d.resultKicker.textContent = 'RACE OVER · 比赛结束';
      d.resultTitle.textContent = `第 ${result.playerRank} 名`;
      d.resultSubtitle.textContent = `「${result.winnerNameZh}」率先冲线，比赛随即结束，你最终位列第 ${result.playerRank} 名。`;
    }
    // 徽章
    const badges = [];
    if (r.isNewBest && win && result.reason === 'finish') badges.push(['新纪录 · 最快夺冠', '']);
    if (r.isFirstWin) badges.push(['首场胜利', '']);
    if (win) badges.push([result.reason === 'timeout' ? '限时领跑' : '冠军', '']);
    else if (result.playerRank <= 3) badges.push(['登上领奖台', 'rbadge--aqua']);
    if (!win) badges.push([`冠军 ${result.winnerNameZh}`, 'rbadge--soft']);
    badges.push([`${diff.labelZh}难度`, 'rbadge--soft']);
    d.resultBadges.innerHTML = badges.map(([txt, cls]) => `<span class="rbadge ${cls}">${escHtml(txt)}</span>`).join('');
    d.resultTimeLabel.textContent = result.reason === 'timeout' ? '比赛用时（时间到）' : (win ? '冲线用时' : '冠军冲线用时');
    d.resultTime.textContent = formatRaceTime(result.raceTime);
    d.resultTimeSub.textContent = `${result.trackNameZh} · ${diff.labelZh} · 时限 ${formatDurationLabel(result.durationSec)}`;
    // 统计磁贴
    const tiles = [
      ['最高速度', String(r.topSpeed), 'km/h'],
      ['平均速度', String(r.avgSpeed), 'km/h'],
      ['行驶里程', (r.distance / 1000).toFixed(2), 'km'],
      ['撞边 / 障碍', String((r.edgeHits || 0) + (r.obstacleHits || 0)), '次 · 各停 2 秒'],
      ['撞艇', String(r.boatHits || 0), '次 · 停 4 秒'],
      ['原地打转', String(r.spins || 0), '次'],
    ];
    d.resultStats.innerHTML = tiles.map(([label, val, unit]) => `<div class="stat-tile"><span>${label}</span><strong>${val}<small>${unit}</small></strong></div>`).join('');
    // 最终排名
    const rows = result.standings.map((s, i) => {
      let val;
      if (result.reason === 'finish' && i === 0) val = `冲线 ${formatRaceTime(result.raceTime)}`;
      else if (result.reason === 'timeout') val = `${s.progress}%`;
      else val = `+${s.gap} m`;
      const cls = [i === 0 ? 'is-winner' : '', s.isPlayer ? 'is-player' : ''].filter(Boolean).join(' ');
      return `<li class="${cls}" data-boat-id="${s.id}"><span class="pos">${s.rank}</span>${logoSvgMarkup(s.id, 'team-logo--row')}<span class="who">${s.isPlayer ? '你 · PLAYER' : escHtml(s.nameZh)}<em>${s.isPlayer ? 'YOU' : escHtml(s.tag)}</em></span><span class="val">${val}</span></li>`;
    }).join('');
    d.resultStandings.innerHTML = rows;
    d.resultOverlay.hidden = false;
    if (win) this.flash('win');
    setTimeout(() => {
      if (!d.resultOverlay.hidden && document.activeElement !== d.resultShareBtn) {
        try { d.resultRestartBtn.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
      }
    }, 60);
  }

  /* ----------------------------- 历史档案 ----------------------------- */

  openHistory() {
    if (this.activeModal) return;
    this.activeModal = 'history';
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = false;
    this.renderHistory();
    try { this.dom.historyClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
  }

  closeHistory() {
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = true;
    if (this.activeModal === 'history') this.activeModal = null;
  }

  resetClearConfirm() {
    clearTimeout(this.clearConfirmTimer);
    const btn = this.dom.historyClearBtn;
    btn.classList.remove('is-confirm');
    btn.textContent = '清空记录';
  }

  onClearClick() {
    const btn = this.dom.historyClearBtn;
    if (!this.game.records.length) { this.showNotice('没有可清空的记录'); return; }
    if (!btn.classList.contains('is-confirm')) {
      btn.classList.add('is-confirm');
      btn.textContent = '再次点击确认清空';
      clearTimeout(this.clearConfirmTimer);
      this.clearConfirmTimer = setTimeout(() => this.resetClearConfirm(), 3500);
      return;
    }
    this.resetClearConfirm();
    this.game.clearRecords();
    this.renderHistory();
    this.updateMenuRecord();
    this.showNotice('历史记录已清空');
  }

  renderHistory() {
    const d = this.dom, g = this.game;
    const stats = computeHistoryStats(g.records);
    const shareBtn = d.historyShareBtn, clearBtn = d.historyClearBtn;
    if (!stats.total) {
      d.historyBody.innerHTML = `<div class="history-empty">
        <div class="history-empty__mark" aria-hidden="true">0</div>
        <h3>尚无完赛记录</h3>
        <p>完成一场比赛后，这里会自动统计你的场次、胜率、最快夺冠用时、名次分布与近期战绩，并支持生成 1080×1440 的档案海报分享。</p>
      </div>`;
      shareBtn.disabled = true;
      clearBtn.disabled = true;
      return;
    }
    shareBtn.disabled = false;
    clearBtn.disabled = false;
    const maxCount = Math.max(1, ...stats.rankCounts.slice(1));
    const bars = [];
    for (let r = 1; r <= BOAT_COUNT; r++) {
      const c = stats.rankCounts[r] || 0;
      const pct = c > 0 ? Math.max(4, (c / maxCount) * 100) : 0;
      const cls = ['rank-bar', r === 1 ? 'rank-bar--first' : (r <= 3 ? 'rank-bar--podium' : '')].filter(Boolean).join(' ');
      bars.push(`<div class="${cls}" title="第 ${r} 名 · ${c} 次" data-rank="${r}" data-count="${c}" aria-label="第 ${r} 名 ${c} 次">
        <span class="rank-bar__val">${c > 0 ? c : ''}</span>
        <span class="rank-bar__fill${c === 0 ? ' is-zero' : ''}" style="height:${c > 0 ? pct.toFixed(1) + '%' : '3px'}"></span>
        <span class="rank-bar__label">P${r}</span>
      </div>`);
    }
    const forms = stats.recent.map((x) => {
      const cls = x.rank === 1 ? 'form-chip--win' : (x.rank <= 3 ? 'form-chip--podium' : '');
      const td = getTrackById(x.trackId);
      return `<span class="form-chip ${cls}" title="${escHtml(td ? td.nameZh : '')} · 第 ${x.rank} 名">P${x.rank}<small>${escHtml(td ? td.nameZh.slice(0, 2) : '—')}</small></span>`;
    }).join('');
    const diffLine = DIFFICULTY_ORDER.map((id) => {
      const item = stats.byDifficulty[id];
      return `<span>${DIFFICULTIES[id].labelZh}<b>${item.wins} 胜 / ${item.total} 场</b></span>`;
    }).join('');
    const rowsHtml = g.records.map((r) => {
      const diff = DIFFICULTIES[r.difficulty] || DIFFICULTIES.easy;
      const td = getTrackById(r.trackId);
      const resCls = r.rank === 1 ? 'is-win' : (r.rank <= 3 ? 'is-podium' : 'is-out');
      const resTxt = r.outcome === 'timeout' ? `时间到 · ${resultLabel(r)}` : resultLabel(r);
      const timeTxt = r.outcome === 'timeout' ? `${r.progress}%` : formatRaceTime(r.raceTime);
      return `<div class="hist-row" data-record-id="${escHtml(r.id)}">
        <span class="c-date">${formatShortDate(r.date)}</span>
        <span class="c-track"><strong>${escHtml(td ? td.nameZh : '未知赛道')}</strong></span>
        <span class="c-diff">${escHtml(diff.labelZh)}难度</span>
        <span class="c-result ${resCls}">${escHtml(resTxt)}</span>
        <span class="c-time">${timeTxt}</span>
        <span class="c-speed">${r.topSpeed} km/h</span>
        <span class="c-spins">${r.spins} 次</span>
        <button type="button" class="hist-share-btn" data-record-id="${escHtml(r.id)}" title="分享这条战绩" aria-label="分享 ${escHtml((td ? td.nameZh : '') + ' ' + resTxt)} 的战绩">${SHARE_ICON_SVG}</button>
      </div>`;
    }).join('');
    d.historyBody.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi"><span>总场次</span><strong>${stats.total}</strong><small>RACES</small></div>
        <div class="kpi kpi--gold"><span>冠军次数</span><strong>${stats.wins}</strong><small>WINS</small></div>
        <div class="kpi"><span>胜率</span><strong>${stats.winRate}%</strong><small>WIN RATE</small></div>
        <div class="kpi kpi--aqua kpi--time"><span>最快夺冠</span><strong>${stats.bestWinTime !== null ? formatRaceTime(stats.bestWinTime) : '— — : — —'}</strong><small>BEST WIN</small></div>
      </div>
      <div class="hist-row-2">
        <section class="hist-panel" aria-label="名次分布">
          <div class="hist-panel__head"><h3>名次分布</h3><span class="hist-panel__sub">各名次出现次数 · 共 ${stats.total} 场</span></div>
          <div class="rank-chart" role="img" aria-label="名次分布柱状图：${Array.from({ length: BOAT_COUNT }, (_, i) => `P${i + 1} ${stats.rankCounts[i + 1] || 0} 次`).join('，')}">${bars.join('')}</div>
          <div class="diff-summary">${diffLine}<span>累计里程<b>${(stats.totalDistance / 1000).toFixed(1)} km</b></span><span>极速<b>${stats.topSpeed} km/h</b></span></div>
        </section>
        <section class="hist-panel" aria-label="近期战绩">
          <div class="hist-panel__head"><h3>近期战绩</h3><span class="hist-panel__sub">最近 ${stats.recent.length} 场（新 → 旧）</span></div>
          <div class="form-strip">${forms || '<span class="form-empty">暂无</span>'}</div>
          <div class="diff-summary"><span>登台<b>${stats.podiums} 次</b></span><span>登台率<b>${stats.podiumRate}%</b></span><span>撞艇<b>${stats.boatHits} 次</b></span><span>撞边/障碍<b>${stats.edgeHits + stats.obstacleHits} 次</b></span></div>
        </section>
      </div>
      <div class="hist-table">
        <div class="hist-table__scroll">
          <div class="hist-row hist-row--head" aria-hidden="true"><span>日期</span><span>赛道</span><span>难度</span><span>结果</span><span>用时 / 进度</span><span>最高速度</span><span>打转</span><span></span></div>
          ${rowsHtml}
        </div>
      </div>`;
  }

  /* ----------------------------- 分享 ----------------------------- */

  openResultShare() {
    const g = this.game;
    if (!g.result) return;
    const result = g.result;
    let snapshot = result.snapshot;
    if (!snapshot) {
      try { snapshot = this.renderer.capture(960, 600); } catch (e) { snapshot = null; }
    }
    const stats = computeHistoryStats(g.records);
    this.openShare({
      mode: 'race', record: result.record, current: true, winnerName: result.winnerNameZh,
      stats, snapshot, theme: result.theme,
    });
  }

  openShare(payload) {
    if (this.activeModal === 'share') return;
    const d = this.dom;
    this.activeModal = 'share';
    const token = ++this.share.token;
    this.share.payload = payload;
    this.share.blob = null;
    this.share.ready = false;
    this.share.fileName = posterFileName(payload);
    this.share.text = buildShareText(payload);
    d.shareText.value = this.share.text;
    d.shareTitle.textContent = payload.mode === 'history' ? '分享我的档案' : '分享战绩';
    d.shareKicker.textContent = payload.mode === 'history' ? 'SHARE YOUR ARCHIVE' : 'SHARE THE RESULT';
    d.sharePosterTag.textContent = payload.mode === 'history' ? '1080 × 1440 档案海报' : '1080 × 1440 战报海报';
    d.shareSaveBtn.disabled = true;
    d.shareSystemBtn.hidden = typeof navigator.share !== 'function';
    d.shareCanvas.dataset.ready = '0';
    d.shareOverlay.hidden = false;
    // 占位画面
    const ctx = d.shareCanvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#042832'; ctx.fillRect(0, 0, POSTER_W, POSTER_H);
    ctx.fillStyle = '#accdd0'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '500 42px "Smiley Sans", "Microsoft YaHei", sans-serif';
    ctx.fillText('正在生成分享海报…', POSTER_W / 2, POSTER_H / 2);
    (async () => {
      let img = null;
      if (payload.mode === 'race' && payload.snapshot) img = await loadShareImage(payload.snapshot);
      try {
        if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 450))]);
      } catch (e) { /* 忽略 */ }
      if (token !== this.share.token) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      renderShareCard(ctx, payload, img);
      const blob = await canvasToBlob(d.shareCanvas);
      if (token !== this.share.token) return;
      this.share.blob = blob;
      this.share.ready = true;
      d.shareCanvas.dataset.ready = '1';
      d.shareSaveBtn.disabled = false;
    })().catch((err) => {
      if (token !== this.share.token) return;
      // 兜底：去掉快照重新绘制
      try {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        renderShareCard(ctx, payload, null);
        this.share.ready = true;
        d.shareCanvas.dataset.ready = '1';
        d.shareSaveBtn.disabled = false;
        canvasToBlob(d.shareCanvas).then((b) => { if (token === this.share.token) this.share.blob = b; });
      } catch (e2) {
        this.showNotice('海报生成失败，仍可复制文案分享', true);
      }
    });
    try { d.shareClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
  }

  closeShare() {
    const d = this.dom;
    this.share.token++;
    this.share.ready = false;
    this.share.blob = null;
    d.shareOverlay.hidden = true;
    d.shareCanvas.dataset.ready = '0';
    if (this.activeModal === 'share') this.activeModal = d.historyOverlay.hidden ? null : 'history';
    if (this.activeModal === 'history') {
      try { d.historyClose.focus({ preventScroll: true }); } catch (e) { /* 忽略 */ }
    }
  }

  closeAllModals() {
    this.share.token++;
    this.share.ready = false;
    this.share.blob = null;
    this.dom.shareOverlay.hidden = true;
    this.dom.shareCanvas.dataset.ready = '0';
    this.resetClearConfirm();
    this.dom.historyOverlay.hidden = true;
    this.activeModal = null;
  }

  downloadPoster() {
    if (!this.share.blob) { this.showNotice('海报还在生成中，请稍候', true); return false; }
    const name = this.share.fileName || posterFileName(this.share.payload);
    let url;
    try { url = URL.createObjectURL(this.share.blob); } catch (e) { this.showNotice('浏览器不支持保存海报', true); return false; }
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.lastDownloadName = name;
    this.lastDownloadHref = url;
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* 忽略 */ } }, 20000);
    this.showNotice(`海报已保存：${name}`);
    return true;
  }

  async copyShareText() {
    const text = this.share.text || this.dom.shareText.value;
    let ok = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try { await navigator.clipboard.writeText(text); ok = true; } catch (e) { ok = false; }
    }
    if (!ok) {
      try {
        const ta = this.dom.shareText;
        ta.focus(); ta.select();
        if (ta.setSelectionRange) ta.setSelectionRange(0, text.length);
        ok = typeof document.execCommand === 'function' && document.execCommand('copy');
      } catch (e) { ok = false; }
    }
    this.lastCopyOk = ok;
    this.showNotice(ok ? '战绩文案已复制到剪贴板' : '复制失败，请手动选择文案复制', !ok);
    return ok;
  }

  async systemShare() {
    if (typeof navigator.share !== 'function') return false;
    const payload = this.share.payload;
    const text = this.share.text || this.dom.shareText.value;
    const title = payload && payload.mode === 'history' ? '逐浪 · 我的赛事档案' : '逐浪 · 战绩分享';
    let file = null;
    if (this.share.blob && typeof File === 'function') {
      try { file = new File([this.share.blob], this.share.fileName, { type: 'image/png' }); } catch (e) { file = null; }
    }
    try {
      if (file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text, files: [file] });
      } else {
        await navigator.share({ title, text });
      }
      this.lastSystemShare = 'ok';
      this.showNotice('已调起系统分享');
      return true;
    } catch (err) {
      if (err && err.name === 'AbortError') { this.lastSystemShare = 'abort'; return false; }
      try {
        await navigator.share({ title, text });
        this.lastSystemShare = 'text';
        this.showNotice('已调起系统分享');
        return true;
      } catch (err2) {
        if (err2 && err2.name === 'AbortError') { this.lastSystemShare = 'abort'; return false; }
        this.lastSystemShare = 'fallback';
        await this.copyShareText();
        return false;
      }
    }
  }
}

  /* ───────────── 80-main.js ───────────── */
/* ==========================================================================
   80-main.js — 启动、尺寸适配、主循环与调试接口 window.__TIDE__
   ========================================================================== */

function bootTidebreaker() {
  const canvas = document.getElementById('scene');
  const renderer = new Renderer3D(canvas);
  const effects = new Effects();
  const audio = new AudioEngine();
  const game = new Game(renderer, audio, effects);
  const ui = new UI(game, audio, renderer, effects);
  ui.init();

  let width = window.innerWidth || 1440, height = window.innerHeight || 900;
  let qualityScale = 1;
  function computeDpr() {
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5) * qualityScale;
    if (width * height > 1920 * 1080) dpr = Math.min(dpr, 1.25);
    if (width < 760) dpr = Math.min(dpr, 1.25) * Math.max(1, qualityScale - 0.0);
    return Math.max(0.8, dpr);
  }
  function resize() {
    width = Math.max(320, window.innerWidth || 1440);
    height = Math.max(320, window.innerHeight || 900);
    renderer.resize(width, height, computeDpr());
    if (game.geo) game.updateCamera(0);
  }
  window.addEventListener('resize', () => { resize(); });
  resize();
  game.updateCamera(0);

  // 主循环
  let last = performance.now();
  let frameCounter = 0;
  let slowAcc = 0, slowFrames = 0, sampledFrames = 0;
  function loop(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt < 0) dt = 0;
    if (dt > 0.12) dt = 0.12;
    frameCounter++;
    if (frameCounter > 90 && game.state === 'playing') {
      slowAcc += dt; slowFrames++; sampledFrames++;
      if (slowFrames >= 90) {
        const avg = slowAcc / slowFrames;
        if (avg > 0.034 && qualityScale > 0.68) { qualityScale = Math.max(0.68, qualityScale - 0.16); resize(); }
        slowAcc = 0; slowFrames = 0;
      }
    }
    try {
      game.frame(Math.min(dt, 0.05));
      game.render();
      ui.syncHUD();
    } catch (err) {
      // 渲染异常不应让整个循环停止；记录到控制台便于排查
      if (!loop._errShown) { console.error('[Tidebreaker] loop error', err); loop._errShown = true; }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  // 调试 / 自动化测试接口
  const api = {
    version: '1.0.0',
    game, audio, ui, renderer, effects,
    config: {
      GITHUB_URL, SITE_URL, STORAGE_KEYS, DEFAULT_DURATION, DURATION_MIN, DURATION_MAX, DURATION_STEP, DURATION_PRESETS,
      SPIN, PLAYER_PHYS, DIFFICULTIES, DIFFICULTY_ORDER, TRACKS, LIVERIES, LOGOS, BOAT_COUNT, BOAT_RADIUS, BOAT_COLLIDE_DIST, BOAT_LENGTH, BOAT_HALF_LENGTH, BOAT_WIDTH_SCALE, AI_SEPARATE_DIST,
      TRACK_DS, CHUNK_SEGS, MAX_RECORDS, MAX_SPEED_KMH,
      physics: { calcAccel, calcBrakeDecel, calcCoastDrag, calcTurnFactor },
    },
    share: {
      POSTER_W, POSTER_H, computeHistoryStats, buildShareText, renderShareCard, createShareCanvas,
      loadShareImage, posterFileName, canvasToBlob, formatRaceTime, resultLabel, trackNameFor,
    },
    logoSvgMarkup, drawBoatLogo,
    getState() { return game.getState(); },
    getGeo(id) { return game.getGeo(id || game.trackId); },
    getNavigationInfo() { return game.getNavigationInfo(); },
    startRaceNow(opts) {
      if (opts && (opts.difficulty || opts.trackId) && game.state !== 'menu') game.toMenu();
      if (opts && opts.difficulty) game.selectDifficulty(opts.difficulty);
      if (opts && opts.trackId) game.selectTrack(opts.trackId);
      if (opts && opts.durationSec) game.setDuration(opts.durationSec);
      game.startRace();
      game.skipCountdown();
      return game.getState();
    },
    teleportBoat(id, s, lateral = 0, yawOffset = 0, speed = 0) {
      const b = game.boats[id];
      if (!b) return null;
      const L = game.geo.L;
      const ss = mod(s, L);
      const sm = game.geo.sample(ss);
      b.x = sm.cx + sm.rx * lateral;
      b.z = sm.cz + sm.rz * lateral;
      b.yaw = wrapAngle(Math.atan2(sm.tx, sm.tz) + yawOffset);
      b.s = ss; b.idx = sm.idx; b.lateral = lateral;
      b.raceDist = ss; b.startDist = ss; b.progress = clamp(ss / L, 0, 1);
      b.speed = speed; b.steer = 0; b.spinTimer = 0; b.immunity = 0; b.spinAngle = 0; b.etaSpeed = speed;
      b.visYaw = b.yaw;
      return { id, x: b.x, z: b.z, s: ss, lateral };
    },
    setBoatSpeed(id, speed) { const b = game.boats[id]; if (b) b.speed = speed; },
    getBoatMesh(id) { return buildBoatMesh(LIVERIES[id] || LIVERIES[0]); },
    forceSpin(id, cause) {
      const b = game.boats[id] || game.player;
      if (!b) return false;
      const dur = cause === 'boat' ? SPIN.BOAT : (cause === 'obstacle' ? SPIN.OBSTACLE : SPIN.EDGE);
      return game.triggerSpin(b, dur, cause === 'boat' || cause === 'obstacle' ? cause : 'edge');
    },
    debugSimulate(seconds, input) { return game.debugSimulate(seconds, input); },
    addTestRecord(rec) {
      const r = game.normalizeRecord(rec);
      game.records.unshift(r);
      if (game.records.length > MAX_RECORDS) game.records.length = MAX_RECORDS;
      game.saveRecords();
      if (ui) { ui.updateMenuRecord(); if (ui.activeModal === 'history') ui.renderHistory(); }
      return r;
    },
    getEventLog() { return game.eventLog.slice(); },
  };
  window.__TIDE__ = api;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootTidebreaker, { once: true });
} else {
  bootTidebreaker();
}
})();
