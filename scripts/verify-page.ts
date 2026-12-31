/**
 * verify.html で動く検証。シェーダーのコンパイル結果と、GPU が計算した粒子の値を調べる。
 * 本番ビルドには含まれない。scripts/verify.mjs がこのページを開き、window.verifyResult を読む。
 */
import { selectBackend } from '../src/backends/select';
import type { BackendKind, SimulationBackend } from '../src/backends/types';
import { DOMAIN_HALF, FIELD_GRID } from '../src/core/constants';
import { getPreset, PRESETS, type PresetId } from '../src/core/presets';
import { MULTIPLIER_RANGE, type Settings } from '../src/core/settings';
import { type PointerState, World } from '../src/core/world';
import { type Check, check, checks } from './checks';
import { verifyLimits, verifyLoadGuard } from './verify-load';

interface Statistics {
  /** 有限でない値（NaN・無限大）の個数 */
  readonly invalid: number;
  readonly meanSpeed: number;
  /** 原点からの距離の二乗平均平方根 */
  readonly spread: number;
}

declare global {
  interface Window {
    verifyResult?: { checks: Check[]; error?: string };
  }
}

const COUNT = 50_000;
const [WIDTH, HEIGHT] = [960, 540];
const FRAME_SECONDS = 1 / 60;
const NO_POINTER: PointerState = { x: 0, y: 0, level: 0 };
/** x, y, z, 寿命, vx, vy, vz, 乱数 */
const FLOATS_PER_PARTICLE = 8;

const settingsFor = (preset: PresetId, attraction: number): Settings => ({
  preset,
  particleCount: COUNT,
  speed: 1,
  attraction,
  theme: 'nebula',
  dragMode: 'attract',
});

/** 本番と同じ World で値を組み立て、決まった時間刻みで進める（実行のたびに同じ結果になる） */
class Run {
  readonly #world = new World();
  readonly #backend: SimulationBackend;
  readonly #settings: Settings;

  constructor(backend: SimulationBackend, preset: PresetId, attraction = 1) {
    this.#backend = backend;
    this.#settings = settingsFor(preset, attraction);
    this.#world.prepare(0, this.#settings, NO_POINTER, WIDTH, HEIGHT);
    backend.spawn(this.#world.params, 0, COUNT);
  }

  async step(frames: number, pointer: PointerState = NO_POINTER, dt = FRAME_SECONDS): Promise<void> {
    const { preset, attraction } = this.#settings;
    const { usesField } = getPreset(preset);
    for (let i = 0; i < frames; i++) {
      this.#world.prepare(dt, this.#settings, pointer, WIDTH, HEIGHT);
      this.#backend.renderFrame(this.#world.params, COUNT, usesField);
      this.#world.advance(dt, dt, attraction);
      while (this.#backend.pendingFrames >= 2) await new Promise((resolve) => setTimeout(resolve));
    }
  }

  spawnRange(start: number, end: number): void {
    this.#world.prepare(0, this.#settings, NO_POINTER, WIDTH, HEIGHT);
    this.#backend.spawn(this.#world.params, start, end);
  }

  read(): Promise<Float32Array> {
    return this.#backend.readParticles(COUNT);
  }
}

function summarize(particles: Float32Array): Statistics {
  let invalid = 0;
  let speed = 0;
  let squared = 0;
  for (let i = 0; i < particles.length; i += FLOATS_PER_PARTICLE) {
    const [x, y, z, life, vx, vy, vz] = particles.subarray(i, i + FLOATS_PER_PARTICLE) as unknown as number[];
    if (![x, y, z, life, vx, vy, vz].every(Number.isFinite)) invalid++;
    speed += Math.hypot(vx!, vy!, vz!);
    squared += x! * x! + y! * y! + z! * z!;
  }
  const count = particles.length / FLOATS_PER_PARTICLE;
  return { invalid, meanSpeed: speed / count, spread: Math.sqrt(squared / count) };
}

/** 位置が変わった粒子の割合 */
function movedRatio(before: Float32Array, after: Float32Array): number {
  let moved = 0;
  for (let i = 0; i < before.length; i += FLOATS_PER_PARTICLE) {
    if (before[i] !== after[i] || before[i + 1] !== after[i + 1] || before[i + 2] !== after[i + 2]) moved++;
  }
  return (moved * FLOATS_PER_PARTICLE) / before.length;
}

/** 最も混んだマスにいる粒子の割合 */
function largestCellShare(particles: Float32Array): number {
  const cells = new Uint32Array(FIELD_GRID[0] * FIELD_GRID[1] * FIELD_GRID[2]);
  for (let i = 0; i < particles.length; i += FLOATS_PER_PARTICLE) {
    const index = FIELD_GRID.reduceRight((sum, size, axis) => {
      const cell = Math.floor((particles[i + axis]! / (2 * DOMAIN_HALF[axis]!) + 0.5) * size);
      return sum * size + Math.min(size - 1, Math.max(0, cell));
    }, 0);
    cells[index]!++;
  }
  const largest = cells.reduce((max, count) => Math.max(max, count), 0);
  return (largest * FLOATS_PER_PARTICLE) / particles.length;
}

function largestDifference(a: Float32Array, b: Float32Array): number {
  return a.reduce((largest, value, i) => Math.max(largest, Math.abs(value - b[i]!)), 0);
}

const percent = (ratio: number): string => `${(ratio * 100).toFixed(1)}%`;

async function verifyBackend(kind: BackendKind): Promise<Map<PresetId, { initial: Float32Array; stats: Statistics }>> {
  const results = new Map<PresetId, { initial: Float32Array; stats: Statistics }>();
  const { backend, logs } = await selectBackend(kind, () => check(`${kind} 接続`, false, '切れました'));
  if (!backend) {
    const failure = logs[0]?.steps.find((step) => !step.ok);
    check(`${kind} 起動`, false, `${failure?.label}: ${failure?.detail}`);
    return results;
  }
  document.body.append(backend.canvas);
  backend.resize(WIDTH, HEIGHT);

  const errors = backend.shaderReports.flatMap((r) => r.errors.map((message) => `${r.name} ${message}`));
  const warnings = backend.shaderReports.flatMap((r) => r.warnings.map((message) => `${r.name} ${message}`));
  check(
    `${kind} シェーダー`,
    errors.length === 0 && warnings.length === 0,
    `${backend.shaderReports.length}本 / エラー ${errors.length} / 警告 ${warnings.length} ${[...errors, ...warnings].join(' | ')}`,
  );

  for (const { id, label } of PRESETS) {
    const run = new Run(backend, id);
    const initial = await run.read();
    await run.step(1, NO_POINTER, 0);
    const movedWhilePaused = movedRatio(initial, await run.read());
    await run.step(180);
    const final = await run.read();
    const stats = summarize(final);
    results.set(id, { initial, stats });
    const moved = movedRatio(initial, final);
    check(`${kind} ${label} 異常値なし`, stats.invalid === 0, `異常値 ${stats.invalid}`);
    check(`${kind} ${label} 動き`, moved > 0.99 && stats.meanSpeed > 0.05, `動いた粒子 ${percent(moved)}`);
    check(`${kind} ${label} 速度0で停止`, movedWhilePaused === 0, `動いた粒子 ${percent(movedWhilePaused)}`);
    check(`${kind} ${label} 画面内`, stats.spread > 0.3 && stats.spread < 3, `広がり ${stats.spread.toFixed(3)}`);
  }
  await verifyPointer(kind, backend);
  await verifyCrowding(kind, backend);
  await verifyPartialSpawn(kind, backend);
  check(`${kind} 実行中のエラー`, backend.runtimeErrors.length === 0, backend.runtimeErrors.join(' | ') || '0件');
  backend.destroy();
  return results;
}

/** 同じ初期配置から、引力・操作なし・斥力の3通りで進め、カーソル位置までの距離を比べる */
async function verifyPointer(kind: BackendKind, backend: SimulationBackend): Promise<void> {
  for (const { id, label } of PRESETS) {
    const distances: number[] = [];
    for (const level of [1, 0, -1]) {
      const run = new Run(backend, id);
      await run.step(30, { x: 0, y: 0, level });
      const particles = await run.read();
      let total = 0;
      for (let i = 0; i < particles.length; i += FLOATS_PER_PARTICLE) {
        total += Math.hypot(particles[i]!, particles[i + 1]!, particles[i + 2]!);
      }
      distances.push(total / COUNT);
    }
    const [attracted, none, repelled] = distances as [number, number, number];
    check(
      `${kind} ${label} 引力と斥力`,
      attracted < none * 0.98 && repelled > none * 1.02,
      `平均距離 引力 ${attracted.toFixed(3)} < なし ${none.toFixed(3)} < 斥力 ${repelled.toFixed(3)}`,
    );
  }
}

/** 群衆を最大の引力で1点に集め続けても、つぶれないこと（つぶれると GPU の負荷が何倍にもなる） */
async function verifyCrowding(kind: BackendKind, backend: SimulationBackend): Promise<void> {
  const run = new Run(backend, 'flock', MULTIPLIER_RANGE.max);
  await run.step(240, { x: 0, y: 0, level: 1 });
  const share = largestCellShare(await run.read());
  check(`${kind} 群衆 1点に集めてもつぶれない`, share < 0.05, `最も混んだマスに ${percent(share)}`);
}

/** 粒子を増やした時に、増えた分だけが初期配置され、既存の粒子に影響しないこと */
async function verifyPartialSpawn(kind: BackendKind, backend: SimulationBackend): Promise<void> {
  const run = new Run(backend, 'galaxy');
  await run.step(20);
  const before = await run.read();
  const start = COUNT / 2;
  run.spawnRange(start, COUNT);
  const after = await run.read();
  const boundary = start * FLOATS_PER_PARTICLE;
  const kept = largestDifference(before.subarray(0, boundary), after.subarray(0, boundary));
  const renewed = movedRatio(before.subarray(boundary), after.subarray(boundary));
  check(`${kind} 粒子数の追加`, kept === 0 && renewed > 0.99, `既存の差 ${kept} / 追加分の更新 ${percent(renewed)}`);
}

/** WGSL と GLSL が同じ計算をしているか。初期配置は値そのもの、3秒後は全体の統計で比べる */
function compareBackends(
  a: Map<PresetId, { initial: Float32Array; stats: Statistics }>,
  b: Map<PresetId, { initial: Float32Array; stats: Statistics }>,
): void {
  for (const { id, label } of PRESETS) {
    const [left, right] = [a.get(id), b.get(id)];
    if (!left || !right) continue;
    const initial = largestDifference(left.initial, right.initial);
    check(`両者の一致 ${label} 初期配置`, initial < 1e-4, `最大の差 ${initial.toExponential(1)}`);
    const speed = Math.abs(left.stats.meanSpeed / right.stats.meanSpeed - 1);
    const spread = Math.abs(left.stats.spread / right.stats.spread - 1);
    check(
      `両者の一致 ${label} 3秒後`,
      speed < 0.03 && spread < 0.03,
      `平均速度の差 ${percent(speed)} / 広がりの差 ${percent(spread)}`,
    );
  }
}

async function main(): Promise<void> {
  verifyLimits();
  verifyLoadGuard();
  // 2つのバックエンドは互いに独立しているので、同時に進めて時間を短くする
  const [webgpu, webgl2] = await Promise.all([verifyBackend('webgpu'), verifyBackend('webgl2')]);
  compareBackends(webgpu, webgl2);
}

main().then(
  () => {
    window.verifyResult = { checks };
  },
  (error: unknown) => {
    window.verifyResult = { checks, error: error instanceof Error ? (error.stack ?? error.message) : String(error) };
  },
);
