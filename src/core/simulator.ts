import type { SimulationBackend } from '../backends/types';
import type { Hud } from '../ui/hud';
import { LoadGuard, type LoadReading } from './load-guard';
import { PointerForce } from './pointer';
import { getPreset } from './presets';
import { PARTICLE_LIMITS, type Settings, type SettingsStore } from './settings';
import { getTheme } from './themes';
import { World } from './world';

/** GPU で未完了のフレームがこの数に達したら、終わるまで次を送らない（処理の溜め込みによる固まりを防ぐ） */
const MAX_PENDING_FRAMES = 2;
/** 1フレームで進める時間の上限（秒）。これより遅い時は、計算を破綻させずに動きだけ遅くする */
const MAX_FRAME_SECONDS = 1 / 30;
/** 内部の描画解像度の上限。高解像度の画面でも負荷を一定に抑える */
const MAX_PIXELS = 2560 * 1440;
const MAX_PIXEL_RATIO = 2;

/** 画面更新のたびに、設定・入力・負荷監視をまとめて GPU へ1フレーム分の仕事を送る */
export class Simulator {
  readonly #stage: HTMLElement;
  readonly #backend: SimulationBackend;
  readonly #store: SettingsStore;
  readonly #hud: Hud;
  readonly #pointer: PointerForce;
  readonly #world = new World();
  readonly #guard = new LoadGuard();
  readonly #reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  #running = false;
  #hasScene = false;
  #lastFrameAt = 0;

  constructor(stage: HTMLElement, backend: SimulationBackend, store: SettingsStore, hud: Hud) {
    this.#stage = stage;
    this.#backend = backend;
    this.#store = store;
    this.#hud = hud;
    this.#pointer = new PointerForce(stage, () => store.value.dragMode);
  }

  start(): void {
    this.#resize();
    new ResizeObserver(() => this.#resize()).observe(this.#stage);
    this.#applyThemeToPage(this.#store.value);
    this.#store.subscribe((next, previous) => this.#onSettingsChange(next, previous));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.#restartClock();
    });

    this.reset();
    this.#running = true;
    this.#restartClock();
    requestAnimationFrame(this.#tick);
  }

  stop(): void {
    this.#running = false;
  }

  /** 粒子を初期配置に戻す */
  reset(): void {
    this.#world.reset();
    this.#prepare(0);
    this.#backend.spawn(this.#world.params, 0, this.#store.value.particleCount);
    this.#guard.restart(performance.now());
  }

  readonly #tick = (now: number): void => {
    if (!this.#running) return;
    requestAnimationFrame(this.#tick);

    const ready = this.#backend.pendingFrames < MAX_PENDING_FRAMES;
    if (ready) this.#renderFrame(now);
    const reading = this.#guard.tick(now, ready, this.#backend.gpuLatencyMs);
    if (reading) this.#respondToLoad(reading);
  };

  #renderFrame(now: number): void {
    const { preset, particleCount, speed, attraction } = this.#store.value;
    const realDt = Math.min(Math.max(now - this.#lastFrameAt, 0) / 1000, MAX_FRAME_SECONDS);
    const dt = realDt * speed;
    this.#lastFrameAt = now;

    this.#pointer.update(realDt);
    this.#prepare(dt);
    this.#backend.renderFrame(this.#world.params, particleCount, getPreset(preset).usesField);
    this.#world.advance(dt, this.#reducedMotion.matches ? 0 : realDt, attraction);
  }

  #prepare(dt: number): void {
    const { width, height } = this.#backend.canvas;
    this.#world.prepare(dt, this.#store.value, this.#pointer, width, height);
  }

  #onSettingsChange(next: Settings, previous: Settings): void {
    if (next.theme !== previous.theme) this.#applyThemeToPage(next);
    if (next.preset !== previous.preset) {
      this.reset();
    } else if (next.particleCount !== previous.particleCount) {
      // バッファは上限分を確保済みなので、増えた分だけを初期配置すればよい
      if (next.particleCount > previous.particleCount) {
        this.#prepare(0);
        this.#backend.spawn(this.#world.params, previous.particleCount, next.particleCount);
      }
      this.#guard.restart(performance.now());
    }
  }

  #respondToLoad({ fps, status, shouldReduce }: LoadReading): void {
    this.#hud.setFps(fps);
    const count = this.#store.value.particleCount;
    if (!shouldReduce || count <= PARTICLE_LIMITS.min) {
      this.#hud.setLoadStatus(status);
      return;
    }
    const { min, step } = PARTICLE_LIMITS;
    const reduced = Math.max(min, Math.floor(count / 2 / step) * step);
    this.#store.update({ particleCount: reduced });
    this.#hud.announceReduction(count, reduced);
  }

  #applyThemeToPage(settings: Settings): void {
    const theme = getTheme(settings.theme);
    document.documentElement.style.setProperty('--accent', theme.colors[2]);
    document.documentElement.style.setProperty('--backdrop', theme.background);
  }

  #resize(): void {
    const { clientWidth, clientHeight } = this.#stage;
    if (clientWidth === 0 || clientHeight === 0) return;
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const scale = ratio * Math.min(1, Math.sqrt(MAX_PIXELS / (clientWidth * clientHeight * ratio * ratio)));
    const fit = (size: number): number =>
      Math.min(this.#backend.maxTextureSize, Math.max(1, Math.round(size * scale)));
    const [width, height] = [fit(clientWidth), fit(clientHeight)];
    const { canvas } = this.#backend;
    if (this.#hasScene && canvas.width === width && canvas.height === height) return;
    this.#backend.resize(width, height);
    this.#hasScene = true;
  }

  #restartClock(): void {
    const now = performance.now();
    this.#lastFrameAt = now;
    this.#guard.restart(now);
  }
}
