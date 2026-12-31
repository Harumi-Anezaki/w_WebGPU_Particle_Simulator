export type ThemeId = 'nebula' | 'ice' | 'ember' | 'aurora' | 'mono';

export interface Theme {
  readonly id: ThemeId;
  readonly label: string;
  /** 遅い粒子から速い粒子への配色 */
  readonly colors: readonly [string, string, string, string];
  readonly background: string;
}

export const THEMES: readonly Theme[] = [
  { id: 'nebula', label: '星雲', colors: ['#2b3a9e', '#8a3fd1', '#ff5f8f', '#ffd9a0'], background: '#07070f' },
  { id: 'ice', label: '氷', colors: ['#123a7a', '#1f8fd6', '#6fe3f2', '#f2fdff'], background: '#040a12' },
  { id: 'ember', label: '炎', colors: ['#5a1010', '#d6361a', '#ff9a2e', '#fff0b8'], background: '#0d0605' },
  { id: 'aurora', label: '極光', colors: ['#0d5c63', '#1fc98b', '#b6f36a', '#d9a8ff'], background: '#040c0d' },
  { id: 'mono', label: '単色', colors: ['#3a3f47', '#7d858f', '#c3c9d1', '#ffffff'], background: '#08090b' },
];

export function getTheme(id: ThemeId): Theme {
  const theme = THEMES.find((candidate) => candidate.id === id);
  if (!theme) throw new Error(`未定義の色テーマです: ${id}`);
  return theme;
}

/** #rrggbb を線形色空間へ変換する。加算合成は線形で行い、最後に画面用の値へ戻す */
export function toLinear(hex: string): [number, number, number] {
  const channel = (start: number): number => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return [channel(1), channel(3), channel(5)];
}
