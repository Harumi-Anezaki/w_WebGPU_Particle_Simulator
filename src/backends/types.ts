import type { SimulationParams } from '../core/params';

export type BackendKind = 'webgpu' | 'webgl2';

export const BACKEND_LABELS: Record<BackendKind, string> = {
  webgpu: 'WebGPU',
  webgl2: 'WebGL2',
};

/** シェーダー1本分のコンパイル結果 */
export interface ShaderReport {
  readonly name: string;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

/** 起動時の対応状況診断の1項目 */
export interface DiagnosticStep {
  readonly label: string;
  readonly ok: boolean;
  readonly detail: string;
  /** 失敗した時に利用者ができること */
  readonly advice?: string;
}

export class BackendUnavailableError extends Error {
  override readonly name = 'BackendUnavailableError';
}

/** バックエンドの起動手順を順に記録し、診断画面と「使えなかった理由」の表示に使う */
export class DiagnosticLog {
  readonly kind: BackendKind;
  readonly steps: DiagnosticStep[] = [];

  constructor(kind: BackendKind) {
    this.kind = kind;
  }

  pass(label: string, detail = ''): void {
    this.steps.push({ label, ok: true, detail });
  }

  fail(label: string, detail: string, advice?: string): never {
    this.steps.push({ label, ok: false, detail, ...(advice ? { advice } : {}) });
    throw new BackendUnavailableError(`${label}: ${detail}`);
  }
}

/** 起動した後に GPU との接続が切れた時に呼ばれる */
export type LostHandler = () => void;

/**
 * 粒子の計算と描画を受け持つ実装の共通の形。
 * 位置と速度は GPU のバッファにだけあり、CPU 側は粒子ごとの値を持たない。
 */
export interface SimulationBackend {
  readonly kind: BackendKind;
  readonly deviceName: string;
  readonly canvas: HTMLCanvasElement;
  readonly maxParticles: number;
  readonly maxTextureSize: number;
  readonly shaderReports: readonly ShaderReport[];
  /** 実行中に GPU から報告されたエラー */
  readonly runtimeErrors: readonly string[];
  /** GPU に送ったが、まだ終わっていないフレームの数 */
  readonly pendingFrames: number;
  /** 直近に終わったフレームを、GPU に送ってから終わるまでの時間 */
  readonly gpuLatencyMs: number;

  resize(width: number, height: number): void;
  /** [start, end) 番目の粒子を GPU 上で初期配置する */
  spawn(params: SimulationParams, start: number, end: number): void;
  /** 粒子を1フレーム分進めて描画する */
  renderFrame(params: SimulationParams, count: number, usesField: boolean): void;
  /** 粒子の先頭 count 個を読み出す。GPU の完了を待つので、検証だけに使う */
  readParticles(count: number): Promise<Float32Array>;
  destroy(): void;
}
