import type { App } from '../core/app';
import { el, openDialog, closeDialog, toast } from './dialogs';
import { TEMPLATES, createTemplate } from '../build/templates';

export function showWelcome(app: App): void {
  const grid = el('div', { class: 'welcome-grid' });

  const addCard = (emoji: string, label: string, desc: string, onClick: () => void): void => {
    const card = el('button', { class: 'welcome-card' });
    card.appendChild(el('div', { class: 'wc-emoji' }, emoji));
    card.appendChild(el('div', { class: 'wc-label' }, label));
    card.appendChild(el('div', { class: 'wc-desc' }, desc));
    card.addEventListener('click', () => {
      closeDialog();
      onClick();
    });
    grid.appendChild(card);
  };

  for (const t of TEMPLATES) {
    addCard(t.emoji, t.label, t.desc, () => {
      const o = createTemplate(app, t.id);
      if (o) {
        app.ui?.refreshProperties();
        app.ui?.refreshOutliner();
        toast(t.label + ' ajouté ! Sélectionne une partie et utilise Bouger / Tourner / Taille.', 'success');
      }
    });
  }

  addCard('⬜', 'Scène vide', 'Je pars de zéro : j\u2019ajoute mes propres formes.', () => {
    toast('Astuce : le bouton « Modèles » en haut à gauche ajoute des objets tout faits.', 'info');
  });

  openDialog(el('div', {},
    el('h2', {}, 'Bienvenue dans NOVA 3D !'),
    el('div', { class: 'dialog-sub' }, 'Choisis un modèle de départ — tu pourras tout modifier ensuite : bouger, sculpter, colorier, animer, exporter.'),
    grid
  ), true);
}
