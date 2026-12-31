/** FPS を集計する間隔 */
const SAMPLE_MS = 500;
/** 低い状態がこの時間続いたら反応する */
const SUSTAIN_MS = 2000;
const WARN_FPS = 45;
/** 警告を消すには、出す時より少し高い FPS を求める（境目での点滅を防ぐ） */
const RECOVER_FPS = 50;
const REDUCE_FPS = 20;
/** 1回の長い停止（PC のスリープなど）だけで反応しないよう、1回の集計で数える時間の上限 */
const MAX_COUNTED_MS = 1000;
/** フレーム間隔に対する GPU の処理時間の割合。これ未満なら GPU には余裕がある */
const GPU_BUSY_RATIO = 0.5;

/**
 * ok: 問題なし / heavy: GPU の処理が間に合っていない /
 * throttled: GPU には余裕があるのに表示回数が少ない（省電力設定など）
 */
export type LoadStatus = 'ok' | 'heavy' | 'throttled';

export interface LoadReading {
  readonly fps: number;
  readonly status: LoadStatus;
  /** 粒子数を減らすべき状態が続いている */
  readonly shouldReduce: boolean;
}

/** 実際に描画できた回数から負荷を判定する。時刻は引数で受け取り、時計には依存しない */
export class LoadGuard {
  #sampleStart = 0;
  #rendered = 0;
  #skipped = 0;
  #lowMs = 0;
  #criticalMs = 0;
  #status: LoadStatus = 'ok';
  #settling = true;

  /** 計測をやり直す。切り替え直後の一時的な遅れを負荷と見なさないよう、最初の集計は判定に使わない */
  restart(now: number): void {
    this.#beginSample(now);
    this.#lowMs = 0;
    this.#criticalMs = 0;
    this.#status = 'ok';
    this.#settling = true;
  }

  /**
   * 画面更新のたびに呼ぶ。集計がまとまった時だけ結果を返す。
   * @param rendered GPU に新しいフレームを送れたか。前のフレームが終わらず見送った時は false
   */
  tick(now: number, rendered: boolean, gpuLatencyMs: number): LoadReading | null {
    if (rendered) this.#rendered++;
    else this.#skipped++;

    const elapsed = now - this.#sampleStart;
    if (elapsed < SAMPLE_MS) return null;

    const fps = (this.#rendered * 1000) / elapsed;
    const interval = elapsed / Math.max(this.#rendered, 1);
    const gpuBusy = this.#skipped > 0 || gpuLatencyMs > interval * GPU_BUSY_RATIO;
    this.#beginSample(now);

    if (this.#settling) {
      this.#settling = false;
      return { fps, status: this.#status, shouldReduce: false };
    }

    const counted = Math.min(elapsed, MAX_COUNTED_MS);
    const threshold = this.#status === 'ok' ? WARN_FPS : RECOVER_FPS;
    this.#lowMs = fps < threshold ? this.#lowMs + counted : 0;
    this.#criticalMs = fps < REDUCE_FPS ? this.#criticalMs + counted : 0;
    if (this.#lowMs === 0) this.#status = 'ok';
    else if (this.#lowMs >= SUSTAIN_MS) this.#status = gpuBusy ? 'heavy' : 'throttled';

    return { fps, status: this.#status, shouldReduce: this.#criticalMs >= SUSTAIN_MS };
  }

  #beginSample(now: number): void {
    this.#sampleStart = now;
    this.#rendered = 0;
    this.#skipped = 0;
  }
}
