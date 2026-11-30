import { App } from './core/app';
import { SculptEngine } from './sculpt/sculpt';
import { initUI, registerPointerTools } from './ui/panels';
import { startAutosave } from './io/project';
import { startTutorial } from './ui/tutorial';

function boot(): void {
  const viewport = document.getElementById('viewport');
  if (!viewport) return;

  const app = new App();
  app.init(viewport);

  const sculptEngine = new SculptEngine(app);
  app.ui = initUI(app, sculptEngine);
  registerPointerTools(app, sculptEngine);

  startAutosave(app);
  startTutorial(app);

  window.addEventListener('resize', () => {
    app.resize();
    app.ui?.refreshTimeline();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
