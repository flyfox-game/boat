// 逐浪 · TIDEBREAKER — 零依赖浏览器驱动辅助（DevTools 协议）
// 仅使用 Node.js 内置模块（node:child_process / fetch / WebSocket）驱动本机 Edge / Chrome。

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const KEYS = {
  Enter: ['Enter', 'Enter', 13],
  Escape: ['Escape', 'Escape', 27],
  Space: ['Space', ' ', 32],
  ArrowLeft: ['ArrowLeft', 'ArrowLeft', 37],
  ArrowUp: ['ArrowUp', 'ArrowUp', 38],
  ArrowRight: ['ArrowRight', 'ArrowRight', 39],
  ArrowDown: ['ArrowDown', 'ArrowDown', 40],
  KeyA: ['KeyA', 'a', 65],
  KeyD: ['KeyD', 'd', 68],
  KeyW: ['KeyW', 'w', 87],
  KeyS: ['KeyS', 's', 83],
  KeyN: ['KeyN', 'n', 78],
  KeyM: ['KeyM', 'm', 77],
  KeyP: ['KeyP', 'p', 80],
  KeyH: ['KeyH', 'h', 72],
  KeyL: ['KeyL', 'l', 76],
  Digit1: ['Digit1', '1', 49],
  Digit2: ['Digit2', '2', 50],
  Digit3: ['Digit3', '3', 51],
  BracketLeft: ['BracketLeft', '[', 219],
  BracketRight: ['BracketRight', ']', 221],
};

export function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

export async function launchBrowser(opts = {}) {
  const exe = findBrowser();
  if (!exe) throw new Error('未找到 Edge / Chrome，可通过环境变量 BROWSER_PATH 指定浏览器路径');
  const userDataDir = mkdtempSync(path.join(tmpdir(), 'tidebreaker-test-'));
  const downloadDir = mkdtempSync(path.join(tmpdir(), 'tidebreaker-dl-'));
  const width = opts.width || 1440;
  const height = opts.height || 900;
  const child = spawn(exe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--remote-debugging-port=0',
    `--window-size=${width},${height}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  let port = 0;
  for (let i = 0; i < 200; i++) {
    if (child.exitCode !== null) throw new Error('浏览器启动失败: ' + stderr);
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (lines[0] && lines[1]) { port = Number(lines[0]); break; }
    }
    await delay(50);
  }
  if (!port) throw new Error('等待浏览器调试端口超时: ' + stderr);

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((t) => t.type === 'page');
  if (!target) throw new Error('未找到可调试的页面目标');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const pageErrors = [];
  const consoleErrors = [];
  const requests = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d.exception?.description || d.text || 'unknown exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      consoleErrors.push(msg.params.args.map((a) => a.value || a.description || '').join(' '));
    } else if (msg.method === 'Network.requestWillBeSent') {
      requests.push(msg.params.request.url);
    }
    if (!msg.id || !pending.has(msg.id)) return;
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate error');
    }
    return r.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!opts.mobile });
  try {
    await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir, eventsEnabled: true });
  } catch (e) {
    try { await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir }); } catch (e2) { /* ignore */ }
  }
  if (opts.mobile) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }

  const waitFor = async (expression, timeout = 8000) => {
    const end = Date.now() + timeout;
    let lastErr = null;
    while (Date.now() < end) {
      try { if (await evaluate(`!!(${expression})`)) return; } catch (e) { lastErr = e; }
      await delay(40);
    }
    throw new Error('等待条件超时: ' + expression + (lastErr ? ' (' + lastErr.message + ')' : ''));
  };

  const waitApp = () => waitFor(`window.__TIDE__ && window.__TIDE__.ui && window.__TIDE__.game && window.__TIDE__.audio && document.getElementById('scene')`);

  const navigate = async (url) => {
    await send('Page.navigate', { url });
    await waitApp();
    await delay(120);
  };

  const reload = async () => {
    await send('Page.reload', { ignoreCache: true });
    await waitApp();
    await delay(120);
  };

  const screenshot = async (filePath) => {
    const r = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    writeFileSync(filePath, Buffer.from(r.data, 'base64'));
    return r.data;
  };
  const captureBase64 = async () => (await send('Page.captureScreenshot', { format: 'png', fromSurface: true })).data;

  const dispatchKey = async (type, name) => {
    const [code, key, vk] = KEYS[name] || [name, name, 0];
    await send('Input.dispatchKeyEvent', {
      type, code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
      text: type === 'keyDown' && key.length === 1 ? key : undefined,
    });
  };
  const keyDown = (name) => dispatchKey('keyDown', name);
  const keyUp = (name) => dispatchKey('keyUp', name);
  const press = async (name, holdMs = 45) => {
    await keyDown(name);
    await delay(holdMs);
    await keyUp(name);
    await delay(30);
  };

  const clickAt = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await delay(20);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await delay(50);
  };
  const click = async (selector) => {
    const rect = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
    if (!rect) throw new Error('找不到元素: ' + selector);
    if (rect.w === 0 || rect.h === 0) throw new Error('元素不可见: ' + selector);
    await clickAt(rect.x, rect.y);
  };

  const setViewport = async (w, h, dpr = 1, mobile = false) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
  };

  const close = async () => {
    try { ws.close(); } catch (e) { /* ignore */ }
    try { child.kill(); } catch (e) { /* ignore */ }
    await delay(150);
    try { rmSync(userDataDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    try { rmSync(downloadDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  };

  return {
    send, evaluate, waitFor, waitApp, navigate, reload, screenshot, captureBase64,
    keyDown, keyUp, press, click, clickAt, setViewport, close,
    pageErrors, consoleErrors, requests, downloadDir, userDataDir,
  };
}
