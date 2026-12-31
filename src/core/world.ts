import { Camera, FOCAL_LENGTH } from './camera';
import { GalaxyOrbit } from './galaxy-orbit';
import { SimulationParams } from './params';
import { getPreset } from './presets';
import { PARTICLE_LIMITS, type Settings } from './settings';
import { getTheme, toLinear } from './themes';

/** 引力強度 1 の時の、ドラッグの力 */
const POINTER_STRENGTH = 0.9;

export interface PointerState {
  /** 画面上の位置（-1〜1、上が正） */
  readonly x: number;
  readonly y: number;
  /** 正は引力、負は斥力、0 は操作なし */
  readonly level: number;
}

/**
 * シミュレーションの時間・カメラ・銀河の核を進め、シェーダーへ渡す値を組み立てる。
 * 粒子ごとの値は持たない（粒子の計算はすべて GPU で行う）。
 */
export class World {
  readonly params = new SimulationParams();
  readonly #camera = new Camera();
  readonly #orbit = new GalaxyOrbit();
  /** シミュレーション内の経過時間。初期配置に戻すと 0 になる */
  #time = 0;
  /** カメラ用の経過時間。初期配置に戻しても視点は飛ばない */
  #cameraTime = 0;
  #frame = 0;

  reset(): void {
    this.#time = 0;
    this.#frame = 0;
    this.#orbit.reset();
  }

  /** これから進める dt 秒分の計算に必要な値を params に書く */
  prepare(dt: number, settings: Settings, pointer: PointerState, width: number, height: number): void {
    const { particleCount, attraction } = settings;
    const { index, view, maxStep, exposure, pointRadius } = getPreset(settings.preset);
    const theme = getTheme(settings.theme);
    const aspect = width / height;
    const { params } = this;

    this.#camera.update(view, this.#cameraTime, aspect);
    params.setArray('viewProj', this.#camera.viewProj);
    params.setUint('count', particleCount);
    params.setUint('preset', index);
    params.setUint('frame', this.#frame);
    params.setUint('substeps', Math.max(1, Math.ceil(dt / maxStep)));
    params.setFloat('dt', dt);
    params.setFloat('time', this.#time);
    params.setFloat('attraction', attraction);
    params.setFloat('aspect', aspect);
    params.setFloat('pointRadius', pointRadius * FOCAL_LENGTH);
    // 粒子を増やしても画面全体が明るくなりすぎないよう、1粒子あたりを暗くする
    params.setFloat('exposure', exposure * (PARTICLE_LIMITS.initial / particleCount) ** 0.55);
    params.setVector(
      'pointer',
      ...this.#camera.unproject(pointer.x, pointer.y),
      pointer.level * attraction * POINTER_STRENGTH,
    );
    this.#orbit.write(params, attraction);
    params.setArray('colors', theme.colors.flatMap((color) => [...toLinear(color), 1]));
    params.setVector('background', ...toLinear(theme.background), 2 / height);
  }

  /** 1フレーム分の時間を進める。cameraDt は速度の設定に左右されない実時間 */
  advance(dt: number, cameraDt: number, attraction: number): void {
    this.#orbit.advance(dt, attraction);
    this.#time += dt;
    this.#cameraTime += cameraDt;
    this.#frame++;
  }
}
