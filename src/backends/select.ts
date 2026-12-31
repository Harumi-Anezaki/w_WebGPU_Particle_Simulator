import {
  BACKEND_LABELS,
  type BackendKind,
  BackendUnavailableError,
  DiagnosticLog,
  type LostHandler,
  type SimulationBackend,
} from './types';
import { createWebGl2Backend } from './webgl2/create';
import { createWebGpuBackend } from './webgpu/create';

const FACTORIES: Record<BackendKind, (log: DiagnosticLog, onLost: LostHandler) => Promise<SimulationBackend>> = {
  webgpu: createWebGpuBackend,
  webgl2: createWebGl2Backend,
};

/** 画面に出す「使えない理由」の最大の文字数 */
const REASON_LENGTH = 60;

export interface Selection {
  /** どのバックエンドも使えない時は null */
  readonly backend: SimulationBackend | null;
  readonly logs: readonly DiagnosticLog[];
}

/** URL の ?backend=webgpu / ?backend=webgl2 を読む。指定がなければ null */
export function requestedBackend(search: string): BackendKind | null {
  const value = new URLSearchParams(search).get('backend');
  return value === 'webgpu' || value === 'webgl2' ? value : null;
}

/** WebGPU → WebGL2 の順に試し、シェーダーのコンパイルまで成功した最初のものを使う */
export async function selectBackend(requested: BackendKind | null, onLost: LostHandler): Promise<Selection> {
  const candidates: readonly BackendKind[] = requested ? [requested] : ['webgpu', 'webgl2'];
  const logs: DiagnosticLog[] = [];
  for (const kind of candidates) {
    const log = new DiagnosticLog(kind);
    logs.push(log);
    try {
      return { backend: await FACTORIES[kind](log, onLost), logs };
    } catch (error) {
      if (!(error instanceof BackendUnavailableError)) {
        log.steps.push({ label: '予期しないエラー', ok: false, detail: String(error) });
      }
    }
  }
  return { backend: null, logs };
}

/** 第一候補の WebGPU を使っていない理由。WebGPU で動いている時は null */
export function describeFallback(selection: Selection, requested: BackendKind | null): string | null {
  if (selection.backend?.kind !== 'webgl2') return null;
  if (requested === 'webgl2') return 'URL の指定により WebGL2 で動作中';
  const failure = selection.logs.find((log) => log.kind === 'webgpu')?.steps.find((step) => !step.ok);
  if (!failure) return null;
  // コンパイルエラーは何行にもなるので、画面には要点だけを出し、全文はコンソールに残す
  console.warn(`${BACKEND_LABELS.webgpu}: ${failure.label}\n${failure.detail}`);
  const [summary = ''] = failure.detail.split('\n');
  const shortened = summary.length > REASON_LENGTH ? `${summary.slice(0, REASON_LENGTH)}…` : summary;
  return `${BACKEND_LABELS.webgpu} を使えない理由: ${shortened}`;
}
