import { el, closeDialog, openDialog, toast } from './dialogs';
import type { App } from '../core/app';

interface TutStep {
  title: string;
  text: string;
  selector: string;
  before?: (app: App) => void;
}

const STEPS: TutStep[] = [
  {
    title: 'Bienvenue dans NOVA 3D !',
    text: "Ce tutoriel rapide (9 étapes) vous montre l'essentiel. Vous pouvez l'ignorer à tout moment et le retrouver via le bouton « ? Aide ».",
    selector: '#mode-construction'
  },
  {
    title: '1. Créer une forme',
    text: "Dans la barre de gauche, cliquez sur « Formes » puis choisissez « Cube ». La forme apparaît immédiatement au centre de la scène.",
    selector: '#toolbar-left',
    before: (app) => { app.setSubmode('construire'); app.activeTool = 'select'; app.ui?.setModeUI(); }
  },
  {
    title: '2. Déplacer la forme',
    text: "Sélectionnez la forme, puis choisissez l'outil « Bouger » et tirez sur les flèches colorées. Les outils Tourner et Taille fonctionnent pareil.",
    selector: '#toolbar-left'
  },
  {
    title: '3. Extruder une face',
    text: "Activez l'outil « Étirer », cliquez sur une face du cube puis tirez la souris : la face s'étire pour créer du volume !",
    selector: '#toolbar-left'
  },
  {
    title: '4. Sculpter',
    text: "Passez en mode « Sculpter » (barre de gauche). Choisissez un pinceau, réglez sa taille en bas de l'écran, puis peignez directement sur le modèle. Pensez à « Ajouter des détails » pour plus de précision.",
    selector: '#toolbar-left',
    before: (app) => { app.setSubmode('sculpter'); app.ui?.setModeUI(); }
  },
  {
    title: '5. Appliquer un matériau',
    text: "Revenez en « Construire », sélectionnez un objet puis ouvrez la « Bibliothèque de matériaux » dans le panneau de droite. Cliquez sur un matériau pour l'appliquer.",
    selector: '#properties',
    before: (app) => { app.setSubmode('construire'); app.ui?.setModeUI(); }
  },
  {
    title: '6. Créer un personnage',
    text: "Cliquez sur « Personnage » dans la barre de gauche : un personnage complet apparaît. Modifiez ses proportions et son visage dans le panneau de droite.",
    selector: '#toolbar-left',
    before: (app) => { app.setSubmode('construire'); app.ui?.setModeUI(); }
  },
  {
    title: '7. Animer',
    text: "Passez en mode « Animation » (barre du haut). Cliquez sur « Préparer à l'animation », puis posez votre personnage et ajoutez des clés sur la timeline. Essayez aussi les animations prêtes à l'emploi (Marche, Saut…).",
    selector: '#mode-animation',
    before: (app) => { app.setMode('animation'); app.ui?.setModeUI(); }
  },
  {
    title: '8. Exporter',
    text: "Cliquez sur « Exporter » (barre du haut) pour créer un fichier GLB utilisable dans Blender, Unity, Unreal…",
    selector: '#btn-export',
    before: (app) => { app.setMode('construction'); app.ui?.setModeUI(); }
  },
  {
    title: 'À vous de jouer !',
    text: "Astuce : chaque bouton affiche une explication quand vous laissez la souris dessus. Bonne création !",
    selector: '#viewport'
  }
];

let current = 0;

export function startTutorial(app: App, force = false): void {
  if (!force && localStorage.getItem('nova3d.tutorialDone') === '1') return;
  current = 0;
  localStorage.setItem('nova3d.tutorialDone', '1');
  showStep(app);
}

function showStep(app: App): void {
  const layer = document.getElementById('tutorial-layer')!;
  layer.innerHTML = '';
  layer.classList.remove('hidden');
  if (current >= STEPS.length) {
    layer.classList.add('hidden');
    toast('Tutoriel terminé — bonne création !', 'success');
    return;
  }
  const step = STEPS[current];
  step.before?.(app);
  const target = document.querySelector(step.selector);
  if (!target) { current++; showStep(app); return; }
  const rect = target.getBoundingClientRect();
  const pad = 6;

  const highlight = el('div', { class: 'tut-highlight' });
  highlight.style.left = (rect.left - pad) + 'px';
  highlight.style.top = (rect.top - pad) + 'px';
  highlight.style.width = (rect.width + pad * 2) + 'px';
  highlight.style.height = (rect.height + pad * 2) + 'px';

  const bubble = el('div', { class: 'tut-bubble' },
    el('div', { class: 'tut-step' }, `ÉTAPE ${current + 1} / ${STEPS.length}`),
    el('div', { class: 'tut-title' }, step.title),
    el('div', { class: 'tut-text' }, step.text),
    el('div', { class: 'tut-actions' },
      el('button', { class: 'dlg-btn' }, 'Passer le tutoriel'),
      el('div', {},
        el('button', { class: 'dlg-btn' }, '← Précédent'),
        el('button', { class: 'dlg-btn primary' }, current === STEPS.length - 1 ? 'Terminer' : 'Suivant →')
      )
    )
  );

  const bw = 340;
  let left = rect.right + 16;
  if (left + bw > window.innerWidth) left = Math.max(10, rect.left - bw - 16);
  let top = rect.top;
  if (top + 220 > window.innerHeight) top = Math.max(10, window.innerHeight - 230);
  bubble.style.left = left + 'px';
  bubble.style.top = top + 'px';

  const buttons = bubble.querySelectorAll('button');
  buttons[0].addEventListener('click', () => { layer.classList.add('hidden'); layer.innerHTML = ''; });
  buttons[1].addEventListener('click', () => { if (current > 0) { current--; showStep(app); } });
  buttons[2].addEventListener('click', () => { current++; showStep(app); });

  layer.appendChild(highlight);
  layer.appendChild(bubble);
  void closeDialog; void openDialog;
}
