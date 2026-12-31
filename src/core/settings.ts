import type { PresetId } from './presets';
import type { ThemeId } from './themes';

/** 粒子数の範囲。上限は PC が固まるのを防ぐための値なので、実測せずに上げない */
export const PARTICLE_LIMITS = {
  min: 10_000,
  step: 10_000,
  initial: 100_000,
  max: { webgpu: 500_000, webgl2: 300_000 },
  /** 上限に対する割合。これを超える粒子数を「高負荷」と表示する */
  heavyRatio: 0.6,
} as const;

/** 速度と引力強度の倍率の範囲 */
export const MULTIPLIER_RANGE = { min: 0, max: 3, step: 0.05 } as const;

export type DragMode = 'attract' | 'repel';

export interface Settings {
  readonly preset: PresetId;
  readonly particleCount: number;
  readonly speed: number;
  readonly attraction: number;
  readonly theme: ThemeId;
  /** 左ドラッグ・タッチの働き。右ドラッグと Shift + ドラッグは逆になる */
  readonly dragMode: DragMode;
}

type Listener = (next: Settings, previous: Settings) => void;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 設定値の正本。UI も自動負荷対策も必ずここを通して変更し、上限を超える値は受け付けない */
export class SettingsStore {
  readonly maxParticles: number;
  readonly #listeners = new Set<Listener>();
  #value: Settings;

  constructor(maxParticles: number) {
    this.maxParticles = maxParticles;
    this.#value = this.#sanitize({
      preset: 'galaxy',
      particleCount: PARTICLE_LIMITS.initial,
      speed: 1,
      attraction: 1,
      theme: 'nebula',
      dragMode: 'attract',
    });
  }

  get value(): Settings {
    return this.#value;
  }

  update(patch: Partial<Settings>): void {
    const previous = this.#value;
    this.#value = this.#sanitize({ ...previous, ...patch });
    for (const listener of this.#listeners) listener(this.#value, previous);
  }

  subscribe(listener: Listener): void {
    this.#listeners.add(listener);
  }

  isHeavy(count = this.#value.particleCount): boolean {
    return count > this.maxParticles * PARTICLE_LIMITS.heavyRatio;
  }

  #sanitize(settings: Settings): Settings {
    const { min, max } = MULTIPLIER_RANGE;
    return {
      ...settings,
      particleCount: Math.round(clamp(settings.particleCount, PARTICLE_LIMITS.min, this.maxParticles)),
      speed: clamp(settings.speed, min, max),
      attraction: clamp(settings.attraction, min, max),
    };
  }
}
