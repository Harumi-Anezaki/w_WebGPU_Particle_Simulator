import { BACKEND_LABELS, type DiagnosticLog, type DiagnosticStep } from '../backends/types';
import './dialog.css';
import { element } from './dom';

function stepItem(step: DiagnosticStep): HTMLElement {
  return element(
    'li',
    { class: step.ok ? 'step step-ok' : 'step step-failed' },
    element('span', { class: 'step-label' }, step.label),
    element('span', { class: 'step-result' }, step.ok ? '対応' : '非対応'),
    ...(step.detail ? [element('p', { class: 'step-detail' }, step.detail)] : []),
    ...(step.advice ? [element('p', { class: 'step-advice' }, `対処: ${step.advice}`)] : []),
  );
}

function showDialog(parent: HTMLElement, title: string, action: string, ...content: HTMLElement[]): void {
  const button = element('button', { type: 'button', class: 'button' }, action);
  button.addEventListener('click', () => location.reload());
  parent.append(
    element(
      'div',
      { class: 'dialog-layer' },
      element('section', { class: 'dialog', role: 'alert' }, element('h1', {}, title), ...content, button),
    ),
  );
  button.focus();
}

/** どのバックエンドも使えない時に、どこで失敗したかと対処法を示す */
export function showDiagnostics(parent: HTMLElement, logs: readonly DiagnosticLog[]): void {
  const names = logs.map((log) => BACKEND_LABELS[log.kind]).join(' と ');
  showDialog(
    parent,
    'このブラウザでは動かせません',
    'もう一度試す',
    element('p', {}, `${names} を使えるか確かめましたが、準備を完了できませんでした。`),
    ...logs.map((log) =>
      element(
        'div',
        { class: 'step-group' },
        element('h2', {}, BACKEND_LABELS[log.kind]),
        element('ul', {}, ...log.steps.map(stepItem)),
      ),
    ),
  );
}

/** 実行中に GPU との接続が切れた時や、予期しないエラーで続けられない時に示す */
export function showInterruption(parent: HTMLElement, message: string): void {
  showDialog(
    parent,
    'シミュレーションを停止しました',
    '再開する',
    element('p', {}, message),
    element('p', {}, '再開すると、粒子数などの設定は初期値に戻ります。'),
  );
}
