import { getPreset, PRESETS } from '../core/presets';
import {
  type DragMode,
  MULTIPLIER_RANGE,
  PARTICLE_LIMITS,
  type Settings,
  type SettingsStore,
} from '../core/settings';
import { THEMES } from '../core/themes';
import { element, formatCount } from './dom';
import './panel.css';

/** 狭い画面では、最初は粒子が見えるようにパネルを閉じておく */
const NARROW_SCREEN = '(max-width: 560px)';

const DRAG_MODES: ReadonlyArray<{ id: DragMode; label: string }> = [
  { id: 'attract', label: '引力' },
  { id: 'repel', label: '斥力' },
];

type Sync = (settings: Settings) => void;
interface Field {
  readonly node: HTMLElement;
  /** 設定値が変わった時に表示を合わせる。自動で粒子数を減らした時もここを通る */
  readonly sync: Sync;
}

interface RadioOptions<T extends string> {
  readonly name: string;
  readonly legend: string;
  readonly className: string;
  readonly options: ReadonlyArray<{ id: T; label: string }>;
  readonly read: (settings: Settings) => T;
  readonly write: (value: T) => void;
  readonly decorate?: (label: HTMLElement, id: T) => void;
  readonly hint?: (settings: Settings) => string;
}

function radioField<T extends string>(config: RadioOptions<T>): Field {
  const inputs = config.options.map(({ id, label }) => {
    const input = element('input', { type: 'radio', name: config.name, value: id });
    input.addEventListener('change', () => config.write(id));
    const wrapper = element('label', { class: 'choice' }, input, element('span', {}, label));
    config.decorate?.(wrapper, id);
    return { id, input, wrapper };
  });
  const hint = element('p', { class: 'field-hint' });
  const node = element(
    'fieldset',
    { class: 'field' },
    element('legend', {}, config.legend),
    element('div', { class: config.className }, ...inputs.map(({ wrapper }) => wrapper)),
    ...(config.hint ? [hint] : []),
  );
  return {
    node,
    sync: (settings) => {
      for (const { id, input } of inputs) input.checked = id === config.read(settings);
      if (config.hint) hint.textContent = config.hint(settings);
    },
  };
}

interface SliderOptions {
  readonly id: string;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly read: (settings: Settings) => number;
  readonly write: (value: number) => void;
  readonly format: (value: number) => string;
  readonly hint?: (settings: Settings) => string;
  readonly className?: string;
}

function sliderField(config: SliderOptions): Field {
  const input = element('input', {
    id: config.id,
    type: 'range',
    min: String(config.min),
    max: String(config.max),
    step: String(config.step),
  });
  input.addEventListener('input', () => config.write(input.valueAsNumber));
  const output = element('output', { for: config.id });
  const hint = element('p', { class: 'field-hint' });
  const node = element(
    'div',
    { class: `field ${config.className ?? ''}`.trim() },
    element('div', { class: 'field-head' }, element('label', { for: config.id }, config.label), output),
    input,
    ...(config.hint ? [hint] : []),
  );
  return {
    node,
    sync: (settings) => {
      const value = config.read(settings);
      input.value = String(value);
      input.style.setProperty('--fill', `${((value - config.min) / (config.max - config.min)) * 100}%`);
      output.textContent = config.format(value);
      input.setAttribute('aria-valuetext', config.format(value));
      if (config.hint) hint.textContent = config.hint(settings);
    },
  };
}

const formatMultiplier = (value: number): string => `${value.toFixed(2)} 倍`;

/** 画面隅の折りたたみ可能なコントロールパネル */
export function createPanel(parent: HTMLElement, store: SettingsStore, onReset: () => void): void {
  const particleField = sliderField({
    id: 'particle-count',
    label: '粒子数',
    min: PARTICLE_LIMITS.min,
    max: store.maxParticles,
    step: PARTICLE_LIMITS.step,
    read: (settings) => settings.particleCount,
    write: (particleCount) => store.update({ particleCount }),
    format: formatCount,
    className: 'field-particles',
    hint: (settings) =>
      store.isHeavy(settings.particleCount)
        ? '高負荷：GPU によっては動きが遅くなります。'
        : `上限 ${formatCount(store.maxParticles)}`,
  });
  particleField.node.style.setProperty('--heavy-start', `${PARTICLE_LIMITS.heavyRatio * 100}%`);

  const fields: readonly Field[] = [
    radioField({
      name: 'preset',
      legend: 'プリセット',
      className: 'choices choices-stacked',
      options: PRESETS,
      read: (settings) => settings.preset,
      write: (preset) => store.update({ preset }),
      hint: (settings) => getPreset(settings.preset).summary,
    }),
    particleField,
    sliderField({
      id: 'speed',
      label: '速度',
      ...MULTIPLIER_RANGE,
      read: (settings) => settings.speed,
      write: (speed) => store.update({ speed }),
      format: formatMultiplier,
    }),
    sliderField({
      id: 'attraction',
      label: '引力強度',
      ...MULTIPLIER_RANGE,
      read: (settings) => settings.attraction,
      write: (attraction) => store.update({ attraction }),
      format: formatMultiplier,
    }),
    radioField({
      name: 'theme',
      legend: '色テーマ',
      className: 'choices swatches',
      options: THEMES,
      read: (settings) => settings.theme,
      write: (theme) => store.update({ theme }),
      decorate: (label, id) => {
        const colors = THEMES.find((theme) => theme.id === id)?.colors ?? [];
        label.style.setProperty('--swatch', `linear-gradient(135deg, ${colors.join(', ')})`);
      },
    }),
    radioField({
      name: 'drag-mode',
      legend: 'ドラッグの働き',
      className: 'choices',
      options: DRAG_MODES,
      read: (settings) => settings.dragMode,
      write: (dragMode) => store.update({ dragMode }),
      hint: () => '右ドラッグ・Shift + ドラッグは逆の働き',
    }),
  ];

  const reset = element('button', { type: 'button', class: 'button' }, '初期配置に戻す');
  reset.addEventListener('click', onReset);

  const body = element('div', { id: 'panel-body', class: 'panel-body' }, ...fields.map(({ node }) => node), reset);
  const toggle = element('button', { type: 'button', class: 'panel-toggle', 'aria-controls': 'panel-body' }, '設定');
  const setOpen = (open: boolean): void => {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  };
  toggle.addEventListener('click', () => setOpen(Boolean(body.hidden)));
  setOpen(!matchMedia(NARROW_SCREEN).matches);

  const sync: Sync = (settings) => {
    for (const field of fields) field.sync(settings);
  };
  sync(store.value);
  store.subscribe(sync);
  parent.append(element('section', { class: 'panel', 'aria-label': '設定' }, toggle, body));
}
