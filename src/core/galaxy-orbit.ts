import type { SimulationParams } from './params';

const MASS_A = 0.16;
const MASS_B = 0.1;
const TOTAL_MASS = MASS_A + MASS_B;
const SEMI_MAJOR = 1.25;
const ECCENTRICITY = 0.6;
const SEMI_MINOR = SEMI_MAJOR * Math.sqrt(1 - ECCENTRICITY ** 2);
/** 引力強度が 1 の時に、軌道上の位相が1秒に進む量 */
const MEAN_MOTION = Math.sqrt(TOTAL_MASS / SEMI_MAJOR ** 3);

const DISC_RADIUS_A = 0.78;
const DISC_RADIUS_B = 0.56;
const DISC_AXIS_A = normalize(0.22, 0.95, 0.12);
const DISC_AXIS_B = normalize(-0.62, 0.7, 0.3);

function normalize(x: number, y: number, z: number): readonly [number, number, number] {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/**
 * 2つの銀河の核の軌道。CPU で計算するのはこの2点だけで、粒子の計算はすべて GPU で行う。
 *
 * 核は互いの重力による楕円軌道（二体問題の解析解）を回り、近づくたびに円盤を乱す。
 * 数値積分ではなく解析解を使うので、引力強度を変えても核が画面の外へ飛び去らない。
 */
export class GalaxyOrbit {
  /** 平均近点角。最も離れた位置（π）の少し手前から始める */
  #meanAnomaly = Math.PI * 1.15;

  reset(): void {
    this.#meanAnomaly = Math.PI * 1.15;
  }

  advance(dt: number, attraction: number): void {
    this.#meanAnomaly = (this.#meanAnomaly + dt * MEAN_MOTION * Math.sqrt(attraction)) % (Math.PI * 2);
  }

  write(params: SimulationParams, attraction: number): void {
    const e = this.#eccentricAnomaly();
    const cosE = Math.cos(e);
    const sinE = Math.sin(e);
    const rate = (MEAN_MOTION * Math.sqrt(attraction)) / (1 - ECCENTRICITY * cosE);

    // 核 A から見た核 B の位置と速度（軌道面は水平面 xz）
    const x = SEMI_MAJOR * (cosE - ECCENTRICITY);
    const z = SEMI_MINOR * sinE;
    const vx = -SEMI_MAJOR * sinE * rate;
    const vz = SEMI_MINOR * cosE * rate;

    // 重心を原点に固定する
    const toA = -MASS_B / TOTAL_MASS;
    const toB = MASS_A / TOTAL_MASS;
    params.setVector('coreA', x * toA, 0, z * toA, MASS_A * attraction);
    params.setVector('coreB', x * toB, 0, z * toB, MASS_B * attraction);
    params.setVector('coreAVelocity', vx * toA, 0, vz * toA, 0);
    params.setVector('coreBVelocity', vx * toB, 0, vz * toB, 0);
    params.setVector('discA', ...DISC_AXIS_A, DISC_RADIUS_A);
    params.setVector('discB', ...DISC_AXIS_B, DISC_RADIUS_B);
  }

  /** ケプラー方程式 M = E - e sin E をニュートン法で解く */
  #eccentricAnomaly(): number {
    let e = Math.PI;
    for (let i = 0; i < 8; i++) {
      e -= (e - ECCENTRICITY * Math.sin(e) - this.#meanAnomaly) / (1 - ECCENTRICITY * Math.cos(e));
    }
    return e;
  }
}
