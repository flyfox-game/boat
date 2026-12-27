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
