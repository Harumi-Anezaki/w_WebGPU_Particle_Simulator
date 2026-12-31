/** 負荷対策（粒子数の上限と、負荷の判定）の検証。GPU は使わない */
import { LoadGuard, type LoadReading } from '../src/core/load-guard';
import { PARTICLE_LIMITS, SettingsStore } from '../src/core/settings';
import { check } from './checks';

/** 決まった FPS が続いたと仮定して、負荷監視の反応を調べる */
function simulateLoad(fps: number, seconds: number, latencyMs: number): LoadReading | null {
  const guard = new LoadGuard();
  guard.restart(0);
  let last: LoadReading | null = null;
  for (let now = 0; now <= seconds * 1000; now += 1000 / fps) last = guard.tick(now, true, latencyMs) ?? last;
  return last;
}

/** FPS と GPU の忙しさの組み合わせごとに、警告と自動削減が正しく働くこと */
export function verifyLoadGuard(): void {
  const cases: Array<[string, number, number, number, string, boolean]> = [
    ['60 FPS は正常', 60, 5, 5, 'ok', false],
    ['40 FPS・GPU が忙しい時は警告', 40, 5, 24, 'heavy', false],
    ['40 FPS でも1秒なら警告しない', 40, 1, 24, 'ok', false],
    ['30 FPS・GPU に余裕がある時は別の案内', 30, 5, 4, 'throttled', false],
    ['10 FPS は粒子数を減らす', 10, 5, 95, 'heavy', true],
    ['1 FPS でも反応する', 1, 6, 990, 'heavy', true],
  ];
  for (const [name, fps, seconds, latency, status, reduce] of cases) {
    const reading = simulateLoad(fps, seconds, latency);
    check(
      `負荷監視 ${name}`,
      reading?.status === status && reading.shouldReduce === reduce,
      `${reading?.status} / 減らす: ${reading?.shouldReduce ? 'はい' : 'いいえ'}`,
    );
  }
  // PC のスリープなどで1回だけ長く止まっても、粒子数を減らさないこと
  const guard = new LoadGuard();
  guard.restart(0);
  let now = 0;
  const readings: LoadReading[] = [];
  const run = (frames: number): void => {
    for (let i = 0; i < frames; i++) {
      now += 1000 / 60;
      const reading = guard.tick(now, true, 5);
      if (reading) readings.push(reading);
    }
  };
  run(120);
  now += 60_000;
  run(120);
  check('負荷監視 1回だけの長い停止は無視', readings.every((r) => !r.shouldReduce && r.status === 'ok'), '');
}

/** 上限を超える値や負の値を渡しても、決めた範囲に収まること */
export function verifyLimits(): void {
  for (const kind of ['webgpu', 'webgl2'] as const) {
    const max = PARTICLE_LIMITS.max[kind];
    const store = new SettingsStore(max);
    store.update({ particleCount: 10_000_000 });
    const upper = store.value.particleCount;
    store.update({ particleCount: -1 });
    check(
      `上限と下限 ${kind}`,
      upper === max && store.value.particleCount === PARTICLE_LIMITS.min,
      `1000万 → ${upper} / -1 → ${store.value.particleCount}`,
    );
  }
}
