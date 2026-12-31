import { BACKEND_LABELS, type SimulationBackend } from '../backends/types';
import type { LoadStatus } from '../core/load-guard';
import type { SettingsStore } from '../core/settings';
import { element, formatCount } from './dom';
import './hud.css';

const LOAD_MESSAGES: Record<LoadStatus, string> = {
  ok: '',
  heavy: 'GPU の処理が追いついていません。粒子数を減らすと軽くなります。',
  throttled: 'GPU には余裕がありますが、画面の更新回数が少なくなっています。省電力設定を確認してください。',
};

/** 粒子数を自動で減らした知らせを、他の表示より優先して見せる時間 */
const ANNOUNCEMENT_MS = 8000;

/** FPS・粒子数・バックエンドの常時表示と、負荷の警告 */
export class Hud {
  readonly #fps = element('strong', {}, '--');
  readonly #notice = element('p', { class: 'hud-notice', role: 'status' });
  #announcing = false;
  #announcementTimer = 0;

  constructor(parent: HTMLElement, backend: SimulationBackend, store: SettingsStore, fallbackReason: string | null) {
    const count = element('dd', {}, formatCount(store.value.particleCount));
    store.subscribe((settings) => {
      count.textContent = formatCount(settings.particleCount);
    });

    parent.append(
      element(
        'section',
        { class: 'hud', 'aria-label': '動作状況' },
        element('p', { class: 'hud-fps' }, this.#fps, ' FPS'),
        element(
          'dl',
          { class: 'hud-list' },
          element('dt', {}, '粒子数'),
          count,
          element('dt', {}, 'バックエンド'),
          element('dd', { class: 'hud-backend' }, BACKEND_LABELS[backend.kind]),
          element('dt', {}, 'GPU'),
          element('dd', { class: 'hud-device' }, backend.deviceName),
        ),
        ...(fallbackReason ? [element('p', { class: 'hud-fallback' }, fallbackReason)] : []),
        this.#notice,
      ),
    );
  }

  setFps(fps: number): void {
    this.#fps.textContent = String(Math.round(fps));
  }

  setLoadStatus(status: LoadStatus): void {
    if (!this.#announcing) this.#showNotice(LOAD_MESSAGES[status]);
  }

  announceReduction(from: number, to: number): void {
    this.#announcing = true;
    this.#showNotice(
      `負荷が高い状態が続いたため、粒子数を ${formatCount(from)} から ${formatCount(to)} に減らしました。`,
    );
    clearTimeout(this.#announcementTimer);
    this.#announcementTimer = window.setTimeout(() => {
      this.#announcing = false;
      this.#showNotice('');
    }, ANNOUNCEMENT_MS);
  }

  #showNotice(message: string): void {
    if (this.#notice.textContent !== message) this.#notice.textContent = message;
  }
}
