// npm run verify の本体。実際の GPU とブラウザで、シェーダー・計算・画面操作・非対応時の動きを確かめる。
// 1つでも失敗すると終了コード 1 になる。画面の写真は verify-output/ に残る。
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './chrome.mjs';

const root = path.resolve(import.meta.dirname, '..');
const output = path.join(root, 'verify-output');
const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail: String(detail) });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const text = (selector) => `document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`;
const setSlider = (id, value) => `(() => {
  const input = document.getElementById(${JSON.stringify(id)});
  input.value = ${value};
  input.dispatchEvent(new Event('input'));
})()`;
const HUD_COUNT = text('.hud-list dd');
const HAS_HUD = `!!document.querySelector('.hud')`;
const HAS_DIALOG = `!!document.querySelector('.dialog')`;
const IS_RUNNING = `/^\\d+$/.test(${text('.hud-fps strong')})`;

/** 別の端末から http:// で開いた時と同じ「安全でない接続」を再現する。実際の通信はこの PC の中だけで済む */
const INSECURE_HOST = '203.0.113.5';

/**
 * カーソル周辺の平均の明るさ。描画と同じフレームのうちに読み取る。
 * GPU の完了待ちで描画を見送ったフレームでは画像が空（0）になるので、描かれるフレームまで待つ。
 */
const brightnessAround = (x, y, size) => `new Promise((resolve) => {
  const source = document.querySelector('.stage canvas');
  const scale = source.width / source.clientWidth;
  const copy = new OffscreenCanvas(${size}, ${size}).getContext('2d', { willReadFrequently: true });
  const half = ${size / 2};
  let attempts = 60;
  const measure = () => {
    copy.drawImage(source, (${x} - half) * scale, (${y} - half) * scale, ${size} * scale, ${size} * scale, 0, 0, ${size}, ${size});
    const { data } = copy.getImageData(0, 0, ${size}, ${size});
    const total = data.reduce((sum, value, i) => (i % 4 === 3 ? sum : sum + value), 0);
    if (total > 0 || --attempts === 0) resolve(total / (data.length * 0.75));
    else requestAnimationFrame(measure);
  };
  requestAnimationFrame(measure);
})`;

/** シェーダーのコンパイルと、GPU が計算した値の検証（verify.html） */
async function verifyComputation(browser, base) {
  const page = await browser.open(`${base}/verify.html`);
  const { checks: results, error } = await page.waitFor('window.verifyResult', 60000);
  for (const { name, ok, detail } of results) check(name, ok, detail);
  if (error) check('計算の検証を最後まで実行', false, error);
  check('計算の検証 ページのエラー', page.errors.length === 0, page.errors.join(' | ') || '0件');
  await page.close();
}

/** 本番と同じ画面を開き、プリセット・ドラッグ・パネルを操作する */
async function verifyApp(browser, base, kind, label, max) {
  const page = await browser.open(`${base}/?backend=${kind}`);
  await page.waitFor(IS_RUNNING);
  check(`${kind} 画面 常時表示`, (await page.evaluate(text('.hud-backend'))) === label, await page.evaluate(text('.hud')));

  for (const preset of ['galaxy', 'flock', 'flow']) {
    await page.evaluate(`document.querySelector('input[value=${preset}]').click()`);
    await sleep(1500);
    await page.screenshot(path.join(output, `${kind}-${preset}.png`));
  }

  // カールノイズの画面で、引力は粒子を集めて明るくし、斥力は遠ざけて暗くする
  const [x, y] = [480, 400];
  const before = await page.evaluate(brightnessAround(x, y, 90));
  await page.mouse('mousePressed', x, y);
  await sleep(900);
  const attracted = await page.evaluate(brightnessAround(x, y, 90));
  await page.screenshot(path.join(output, `${kind}-attract.png`));
  await page.mouse('mouseReleased', x, y);
  await page.mouse('mousePressed', x, y, { button: 'right' });
  await sleep(1200);
  const repelled = await page.evaluate(brightnessAround(x, y, 90));
  await page.screenshot(path.join(output, `${kind}-repel.png`));
  await page.mouse('mouseReleased', x, y, { button: 'right' });
  check(
    `${kind} 画面 左ドラッグは引力、右ドラッグは斥力`,
    attracted > before * 1.15 && repelled < before * 0.85,
    `明るさ ${before.toFixed(1)} → 引力 ${attracted.toFixed(1)} / 斥力 ${repelled.toFixed(1)}`,
  );

  await page.evaluate(setSlider('particle-count', 99_999_999));
  const limited = await page.evaluate(HUD_COUNT);
  const hint = await page.evaluate(text('.field-particles .field-hint'));
  check(`${kind} 画面 粒子数の上限`, limited === max && hint.startsWith('高負荷'), `${limited} / ${hint}`);
  await sleep(700);
  await page.evaluate(setSlider('particle-count', 50_000));
  await page.evaluate(setSlider('speed', 2));
  await page.evaluate(setSlider('attraction', 0.5));
  await page.evaluate(`document.querySelector('input[value=ice]').click()`);
  const outputs = await page.evaluate(`[...document.querySelectorAll('.field output')].map((o) => o.textContent).join(' / ')`);
  check(`${kind} 画面 設定の反映`, outputs === '50,000 / 2.00 倍 / 0.50 倍', outputs);

  await page.evaluate(`document.querySelector('.panel-toggle').click()`);
  const folded = await page.evaluate(
    `document.getElementById('panel-body').hidden && document.querySelector('.hud').getBoundingClientRect().height > 0`,
  );
  check(`${kind} 画面 パネルを閉じても FPS などは残る`, folded);
  await page.evaluate(`document.querySelector('.panel .button').click()`);
  await sleep(300);
  check(`${kind} 画面 エラーなし`, page.errors.length === 0, page.errors.join(' | ') || '0件');
  await page.close();
}

const NO_WEBGPU = `Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined });`;
const NO_WEBGL2 = `HTMLCanvasElement.prototype.getContext = function (type) { return null; };`;
const BROKEN_WGSL = `
  const original = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (descriptor) {
    return original.call(this, { ...descriptor, code: descriptor.code + '\\nfn broken( {' });
  };`;
const LOSABLE_DEVICE = `
  Object.defineProperty(GPUDevice.prototype, 'lost', {
    value: new Promise((resolve) => { window.loseDevice = () => resolve({ reason: 'unknown', message: '検証用' }); }),
  });`;
const SLOW_FRAMES = `window.requestAnimationFrame = (callback) => setTimeout(() => callback(performance.now()), 100);`;

/** WebGPU を使えない時に、WebGL2 で動き、その理由が画面に出るか */
async function verifyFallback(browser, url, { name, reason, file, beforeLoad }) {
  const page = await browser.open(url, { beforeLoad });
  await page.waitFor(HAS_HUD);
  const shown = await page.evaluate(text('.hud-fallback'));
  const label = await page.evaluate(text('.hud-backend'));
  check(`${name} → WebGL2 に切り替え、理由を表示`, label === 'WebGL2' && shown.includes(reason), shown);
  await page.screenshot(path.join(output, `${file}.png`));
  await page.close();
}

/** GPU との接続が切れた時に、停止の案内が出て、「再開する」で元どおり動き出すか */
async function verifyInterruption(page, label) {
  await page.waitFor(HAS_DIALOG);
  const message = await page.evaluate(text('.dialog p'));
  await page.reloadBy(`document.querySelector('.dialog .button').click()`);
  await page.waitFor(IS_RUNNING);
  const recovered = !(await page.evaluate(HAS_DIALOG));
  check(`${label} の接続が切れた → 案内を出し、「再開する」で復帰`, recovered, message);
}

/** 対応していないブラウザ・重い PC・途中で切れた GPU を再現する */
const verifySpecialCases = (browser, base) => [
  verifyFallback(browser, base, {
    name: 'WebGPU なし',
    reason: 'WebGPU がありません',
    file: 'fallback-no-webgpu',
    beforeLoad: NO_WEBGPU,
  }),
  verifyFallback(browser, base, {
    name: 'WGSL のコンパイル失敗',
    reason: 'init.wgsl',
    file: 'fallback-broken-shader',
    beforeLoad: BROKEN_WGSL,
  }),
  verifyFallback(browser, base.replace('localhost', INSECURE_HOST), {
    name: 'http:// の安全でない接続',
    reason: 'http://',
    file: 'fallback-insecure',
  }),
  (async () => {
    const page = await browser.open(`${base}/?backend=webgpu`, { beforeLoad: LOSABLE_DEVICE });
    await page.waitFor(IS_RUNNING);
    await page.evaluate('loseDevice()');
    await verifyInterruption(page, 'WebGPU');
    await page.close();
  })(),
  (async () => {
    const page = await browser.open(base, { beforeLoad: NO_WEBGPU + NO_WEBGL2 });
    await page.waitFor(HAS_DIALOG);
    const failed = await page.evaluate(`document.querySelectorAll('.step-failed .step-advice').length`);
    check('どちらも非対応 → 診断画面に対処法を表示', failed === 2, `失敗した項目 ${failed}`);
    await page.screenshot(path.join(output, 'diagnostics.png'));
    await page.close();
  })(),
  (async () => {
    const page = await browser.open(base, { beforeLoad: SLOW_FRAMES });
    await page.waitFor(`${text('.hud-notice')} !== ''`);
    const notice = await page.evaluate(text('.hud-notice'));
    const count = await page.evaluate(HUD_COUNT);
    const slider = await page.evaluate(`document.getElementById('particle-count').value`);
    check('10 FPS が続く → 粒子数を半分にして知らせる', count === '50,000' && slider === '50000', notice);
    await page.screenshot(path.join(output, 'auto-reduction.png'));
    await page.close();
  })(),
  (async () => {
    const page = await browser.open(`${base}/?backend=webgl2`, { width: 390, height: 780 });
    await page.waitFor(IS_RUNNING);
    const isFolded = await page.evaluate(`document.getElementById('panel-body').hidden`);
    await page.evaluate(`document.querySelector('.panel-toggle').click()`);
    const gap = await page.evaluate(
      `document.querySelector('.panel').getBoundingClientRect().top - document.querySelector('.hud').getBoundingClientRect().bottom`,
    );
    check('狭い画面 パネルが常時表示と重ならない', isFolded && gap >= 0, `間隔 ${Math.round(gap)}px`);
    await page.screenshot(path.join(output, 'narrow.png'));
    await page.evaluate(
      `document.querySelector('.stage canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()`,
    );
    await verifyInterruption(page, 'WebGL2');
    await page.close();
  })(),
];

const startedAt = Date.now();
mkdirSync(output, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { port: 5290, hmr: false, open: false } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await launchBrowser([`--host-resolver-rules=MAP ${INSECURE_HOST} localhost`]);
try {
  await verifyComputation(browser, base);
  const results = await Promise.allSettled([
    verifyApp(browser, base, 'webgpu', 'WebGPU', '500,000'),
    verifyApp(browser, base, 'webgl2', 'WebGL2', '300,000'),
    ...verifySpecialCases(browser, base),
  ]);
  for (const { status, reason } of results) {
    if (status === 'rejected') check('画面の検証を最後まで実行', false, reason.message);
  }
} catch (error) {
  check('検証を最後まで実行', false, error.message);
} finally {
  await browser.close();
  await server.close();
}

// 同時に進めた検証の結果が混ざっているので、名前の最初の語（webgpu、webgl2 など）ごとにまとめる
checks.sort((a, b) => a.name.split(' ')[0].localeCompare(b.name.split(' ')[0]));
for (const { name, ok, detail } of checks) console.log(`${ok ? '  OK  ' : ' 失敗 '} ${name}${detail ? ` … ${detail}` : ''}`);
const failed = checks.filter(({ ok }) => !ok).length;
const seconds = Math.round((Date.now() - startedAt) / 1000);
console.log(`\n${checks.length}項目中 ${checks.length - failed}項目が合格（${browser.name}、${seconds}秒）`);
console.log('画面の写真は verify-output/ にあります。');
process.exit(failed === 0 ? 0 : 1);
