import './ui/style.css';
import { describeFallback, requestedBackend, selectBackend } from './backends/select';
import { SettingsStore } from './core/settings';
import { Simulator } from './core/simulator';
import { showDiagnostics, showInterruption } from './ui/diagnostics';
import { Hud } from './ui/hud';
import { createPanel } from './ui/panel';

async function start(stage: HTMLElement): Promise<void> {
  const requested = requestedBackend(location.search);
  let simulator: Simulator | null = null;
  const selection = await selectBackend(requested, () => {
    simulator?.stop();
    showInterruption(document.body, 'GPU との接続が失われました。');
  });

  const { backend } = selection;
  if (!backend) {
    stage.replaceChildren();
    showDiagnostics(document.body, selection.logs);
    return;
  }

  stage.replaceChildren(backend.canvas);
  const store = new SettingsStore(backend.maxParticles);
  const hud = new Hud(document.body, backend, store, describeFallback(selection, requested));
  const running = new Simulator(stage, backend, store, hud);
  simulator = running;
  createPanel(document.body, store, () => running.reset());
  running.start();
}

const stage = document.getElementById('stage');
if (stage) start(stage).catch((error: unknown) => showInterruption(document.body, String(error)));
