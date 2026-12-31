// PC に入っている Chrome（なければ Edge）を画面なしで起動し、DevTools プロトコルで操作する最小限の道具。
// 追加パッケージを入れずに済むよう、Node.js の標準機能だけで書いている。
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 場所が特殊な時は、環境変数 CHROME_PATH で指定できる */
function findBrowser() {
  const { env, platform } = process;
  const windowsRoots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter(Boolean);
  const candidates = {
    win32: [
      ...windowsRoots.map((root) => path.join(root, 'Google/Chrome/Application/chrome.exe')),
      ...windowsRoots.map((root) => path.join(root, 'Microsoft/Edge/Application/msedge.exe')),
    ],
    darwin: [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ],
    linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'],
  };
  const found = [env.CHROME_PATH, ...(candidates[platform] ?? [])].find((file) => file && existsSync(file));
  if (!found) throw new Error('Chrome も Edge も見つかりません。環境変数 CHROME_PATH で場所を指定してください。');
  return found;
}

/** 終了直後はブラウザのファイルがまだ使用中のことがあるので、最大10秒ほど待ちながら削除する */
async function removeProfile(profile) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      rmSync(profile, { recursive: true, force: true });
      return;
    } catch {
      await sleep(100);
    }
  }
  console.warn(`一時フォルダを削除できませんでした: ${profile}`);
}

/** 検証と関係のない通信や機能（部品の自動更新、同期、拡張機能など）を止める指定 */
const QUIET_ARGUMENTS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-sync',
];

class Page {
  #send;
  #loads = 0;
  /** ページ内で起きた例外と console.error */
  errors = [];

  constructor(send) {
    this.#send = send;
  }

  handleEvent(method, params) {
    if (method === 'Page.loadEventFired') this.#loads++;
    if (method === 'Runtime.exceptionThrown') {
      const { exception, text } = params.exceptionDetails;
      this.errors.push(exception?.description ?? text);
    }
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
      this.errors.push(params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
    if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      this.errors.push(`${params.entry.text} ${params.entry.url ?? ''}`.trim());
    }
  }

  async evaluate(expression) {
    const { result, exceptionDetails } = await this.#send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  }

  /** 式が真になるまで待ち、その値を返す */
  async waitFor(expression, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = await this.evaluate(expression);
      if (value) return value;
      await sleep(100);
    }
    throw new Error(`${timeoutMs}ms 待っても条件を満たしません: ${expression}\n${this.errors.join('\n')}`);
  }

  /** 式を実行し、それをきっかけに始まる読み込み直しが終わるまで待つ */
  async reloadBy(expression, timeoutMs = 15000) {
    const loads = this.#loads;
    const deadline = Date.now() + timeoutMs;
    await this.evaluate(expression);
    while (this.#loads === loads) {
      if (Date.now() > deadline) throw new Error(`${timeoutMs}ms 待っても読み込み直されません: ${expression}`);
      await sleep(50);
    }
  }

  async screenshot(file) {
    const { data } = await this.#send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(file, Buffer.from(data, 'base64'));
  }

  /** type: mousePressed / mouseMoved / mouseReleased */
  mouse(type, x, y, { button = 'left', shift = false } = {}) {
    const buttons = type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1;
    return this.#send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button,
      buttons,
      clickCount: 1,
      modifiers: shift ? 8 : 0,
    });
  }

  close() {
    return this.#send('Page.close');
  }
}

/** @param extraArguments ブラウザの起動時に追加で渡す指定 */
export async function launchBrowser(extraArguments = []) {
  const executable = findBrowser();
  const profile = mkdtempSync(path.join(tmpdir(), 'particle-verify-'));
  const child = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      ...QUIET_ARGUMENTS,
      ...extraArguments,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  const endpoint = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`ブラウザを起動できません:\n${output}`)), 20000);
    child.stderr.on('data', (chunk) => {
      output += chunk;
      const match = /DevTools listening on (ws:\/\/\S+)/.exec(output);
      if (!match) return;
      clearTimeout(timer);
      resolve(match[1]);
    });
  });

  const socket = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('ブラウザに接続できません。'));
  });

  let nextId = 0;
  const waiting = new Map();
  const pages = new Map();
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id === undefined) {
      pages.get(message.sessionId)?.handleEvent(message.method, message.params);
      return;
    }
    const { resolve, reject } = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      waiting.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

  return {
    name: path.basename(executable),

    /** @param beforeLoad ページのスクリプトより先に実行するコード（非対応ブラウザの再現に使う） */
    async open(url, { width = 1280, height = 720, beforeLoad } = {}) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const page = new Page((method, params) => send(method, params, sessionId));
      pages.set(sessionId, page);
      for (const domain of ['Runtime', 'Log', 'Page']) await send(`${domain}.enable`, {}, sessionId);
      await send(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile: false },
        sessionId,
      );
      if (beforeLoad) await send('Page.addScriptToEvaluateOnNewDocument', { source: beforeLoad }, sessionId);
      await send('Page.navigate', { url }, sessionId);
      return page;
    },

    /** 残す必要のない一時フォルダで動かしているので、時間のかかる通常の終了手順は踏まずに直接終わらせる */
    async close() {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      if (child.kill()) await exited;
      await removeProfile(profile);
    },
  };
}
