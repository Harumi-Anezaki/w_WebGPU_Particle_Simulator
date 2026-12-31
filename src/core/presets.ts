import type { CameraView } from './camera';

export type PresetId = 'galaxy' | 'flow' | 'flock';

export interface PresetDefinition {
  readonly id: PresetId;
  /** シェーダー内の PRESET_* と同じ番号 */
  readonly index: number;
  readonly label: string;
  readonly summary: string;
  /** 粒子をマス目へ集計する処理が必要か */
  readonly usesField: boolean;
  /** 1回の計算で進める時間の上限（秒）。超える時はシェーダー内で分割して計算する */
  readonly maxStep: number;
  /** 粒子 100,000 個の時の明るさ */
  readonly exposure: number;
  /** 粒子の半径（ワールド座標） */
  readonly pointRadius: number;
  readonly view: CameraView;
}

export const PRESETS: readonly PresetDefinition[] = [
  {
    id: 'galaxy',
    index: 0,
    label: '銀河の衝突',
    summary: '2つの渦が引き合い、すれ違うたびに腕が引き伸ばされます。',
    usesField: false,
    maxStep: 1 / 50,
    exposure: 0.42,
    pointRadius: 0.0045,
    view: { yaw: 0.35, pitch: 0.62, yawSway: 0.3, pitchSway: 0.1, halfWidth: 2.2, halfHeight: 1.35 },
  },
  {
    id: 'flow',
    index: 1,
    label: 'カールノイズ',
    summary: '煙や波のようにうねる流れに、粒子の膜が運ばれます。',
    usesField: false,
    maxStep: Number.POSITIVE_INFINITY,
    exposure: 0.42,
    pointRadius: 0.0045,
    view: { yaw: 0.3, pitch: 0.28, yawSway: 0.22, pitchSway: 0.08, halfWidth: 2.3, halfHeight: 1.3 },
  },
  {
    id: 'flock',
    index: 2,
    label: '群衆',
    summary: '向きをそろえながら、集まりと拡散を繰り返します。',
    usesField: true,
    maxStep: Number.POSITIVE_INFINITY,
    exposure: 0.36,
    pointRadius: 0.0045,
    view: { yaw: 0.25, pitch: 0.2, yawSway: 0.2, pitchSway: 0.06, halfWidth: 2.3, halfHeight: 1.3 },
  },
];

export function getPreset(id: PresetId): PresetDefinition {
  const preset = PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new Error(`未定義のプリセットです: ${id}`);
  return preset;
}
