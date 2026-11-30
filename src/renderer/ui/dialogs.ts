import type { App } from '../core/app';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null | undefined)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'string') {
      node.addEventListener(k.slice(2), new Function('event', v) as unknown as EventListener);
    } else {
      node.setAttribute(k, v);
    }
  }
  for (const c of children) {
    if (c == null) continue;
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export function openDialog(content: HTMLElement, dismissable = true): void {
  const layer = document.getElementById('dialog-layer')!;
  layer.innerHTML = '';
  layer.classList.remove('hidden');
  const box = el('div', { class: 'dialog' });
  box.appendChild(content);
  layer.appendChild(box);
  if (dismissable) {
    layer.onclick = (e) => {
      if (e.target === layer) closeDialog();
    };
  }
}

export function closeDialog(): void {
  const layer = document.getElementById('dialog-layer')!;
  layer.classList.add('hidden');
  layer.innerHTML = '';
}

export function toast(msg: string, type: 'info' | 'success' | 'error' = 'info'): void {
  const layer = document.getElementById('toast-layer')!;
  const t = el('div', { class: 'toast ' + type }, msg);
  layer.appendChild(t);
  window.setTimeout(() => t.remove(), 3600);
}

window.addEventListener('nova-toast', (e) => {
  const detail = (e as CustomEvent).detail as { msg: string; type?: 'info' | 'success' | 'error' };
  toast(detail.msg, detail.type || 'error');
});

window.addEventListener('error', (e) => {
  toast('Erreur interne : ' + (e.message || 'inconnue'), 'error');
});

window.addEventListener('unhandledrejection', (e) => {
  const reason = e.reason instanceof Error ? e.reason.message : String(e.reason ?? 'inconnue');
  toast('Erreur interne : ' + reason, 'error');
});

export function confirmDialog(title: string, text: string, okLabel: string, onOk: () => void): void {
  const content = el('div', {},
    el('h2', {}, title),
    el('div', { class: 'dialog-sub' }, text),
    el('div', { class: 'dialog-actions' },
      el('button', { class: 'dlg-btn' }, 'Annuler') as HTMLElement,
    )
  );
  const cancel = content.querySelectorAll('button')[0];
  cancel.addEventListener('click', () => closeDialog());
  const ok = el('button', { class: 'dlg-btn primary' }, okLabel);
  ok.addEventListener('click', () => { closeDialog(); onOk(); });
  content.querySelector('.dialog-actions')!.appendChild(ok);
  openDialog(content);
}

export async function withProgress<T>(
  title: string,
  steps: { label: string; pct: number; run: () => Promise<T> | T }[]
): Promise<T | null> {
  const bar = el('div', { class: 'progress-inner' });
  const label = el('div', { class: 'progress-label' }, '…');
  const content = el('div', {},
    el('h2', {}, title),
    el('div', { class: 'progress-outer' }, bar),
    label
  );
  openDialog(content, false);
  let last: T | null = null;
  for (const step of steps) {
    label.textContent = step.label;
    bar.style.width = step.pct + '%';
    await new Promise<void>((r) => window.setTimeout(r, 15));
    last = await step.run();
  }
  closeDialog();
  return last;
}

export function exportDialog(app: App): void {
  const format = el('select', {},
    el('option', { value: 'glb' }, 'GLB — binaire, tout inclus (recommandé)'),
    el('option', { value: 'gltf' }, 'glTF — JSON lisible'),
    el('option', { value: 'obj' }, 'OBJ — géométrie simple')
  ) as HTMLSelectElement;
  const scope = el('select', {},
    el('option', { value: 'scene' }, 'Toute la scène'),
    el('option', { value: 'selection' }, 'Uniquement la sélection')
  ) as HTMLSelectElement;
  const anims = el('input', { type: 'checkbox', checked: 'checked' }) as HTMLInputElement;
  const msg = el('div', { class: 'prop-hint' });

  const content = el('div', {},
    el('h2', {}, 'Exporter votre création'),
    el('div', { class: 'dialog-sub' }, "Le fichier exporté peut être ouvert dans Blender, Unity, Unreal et tous les logiciels 3D."),
    el('div', { class: 'dlg-row' }, el('label', {}, 'Format'), format),
    el('div', { class: 'dlg-row' }, el('label', {}, 'Contenu'), scope),
    el('label', { class: 'dlg-check' }, anims, 'Inclure les animations (GLB / glTF)'),
    msg,
    el('div', { class: 'dialog-actions' },
      el('button', { class: 'dlg-btn' }, 'Annuler'),
      el('button', { class: 'dlg-btn primary' }, 'Exporter')
    )
  );
  const buttons = content.querySelectorAll('button');
  buttons[0].addEventListener('click', () => closeDialog());
  buttons[1].addEventListener('click', async () => {
    buttons[1].setAttribute('disabled', 'disabled');
    const { exportModels } = await import('../io/exporter');
    const result = await exportModels(app, format.value as 'glb' | 'gltf' | 'obj', scope.value as 'scene' | 'selection', anims.checked);
    msg.textContent = result.message;
    buttons[1].removeAttribute('disabled');
    if (result.ok) {
      window.setTimeout(closeDialog, 1200);
      toast(result.message, 'success');
    }
  });
  openDialog(content);
}
