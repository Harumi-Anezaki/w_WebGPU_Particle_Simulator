import type { DragMode } from './settings';

/** 押した直後・離した直後に力が急変しないよう、強さをこの時間（秒）でなめらかに変える */
const EASE_SECONDS = 0.07;

/** ドラッグ操作を、画面上の位置と力の向きに変換する */
export class PointerForce {
  /** 画面上の位置（-1〜1、上が正） */
  x = 0;
  y = 0;
  /** 力の強さ。正は引力、負は斥力、0 は操作なし */
  level = 0;
  readonly #target: HTMLElement;
  readonly #getDragMode: () => DragMode;
  #activePointer: number | null = null;
  #sign = 1;

  constructor(target: HTMLElement, getDragMode: () => DragMode) {
    this.#target = target;
    this.#getDragMode = getDragMode;
    target.addEventListener('pointerdown', this.#onDown);
    target.addEventListener('pointermove', this.#onMove);
    target.addEventListener('pointerup', this.#onEnd);
    target.addEventListener('pointercancel', this.#onEnd);
    target.addEventListener('lostpointercapture', this.#onEnd);
    // 右ドラッグを斥力に使うため、右クリックメニューを出さない
    target.addEventListener('contextmenu', (event) => event.preventDefault());
  }

  update(realDt: number): void {
    const goal = this.#activePointer === null ? 0 : this.#sign;
    this.level += (goal - this.level) * (1 - Math.exp(-realDt / EASE_SECONDS));
    if (goal === 0 && Math.abs(this.level) < 1e-3) this.level = 0;
  }

  readonly #onDown = (event: PointerEvent): void => {
    if (this.#activePointer !== null || (event.button !== 0 && event.button !== 2)) return;
    const primary = this.#getDragMode() === 'attract' ? 1 : -1;
    const reversed = event.button === 2 || event.shiftKey;
    this.#sign = reversed ? -primary : primary;
    this.#activePointer = event.pointerId;
    this.#target.setPointerCapture(event.pointerId);
    this.#track(event);
  };

  readonly #onMove = (event: PointerEvent): void => {
    if (event.pointerId === this.#activePointer) this.#track(event);
  };

  readonly #onEnd = (event: PointerEvent): void => {
    if (event.pointerId === this.#activePointer) this.#activePointer = null;
  };

  #track(event: PointerEvent): void {
    const bounds = this.#target.getBoundingClientRect();
    this.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
    this.y = 1 - ((event.clientY - bounds.top) / bounds.height) * 2;
  }
}
