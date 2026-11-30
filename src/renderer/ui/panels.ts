import * as THREE from 'three';
import type { App, AppUI, NObject } from '../core/app';
import { createPrimitive, rebuildPrimitive, duplicateObject, mirrorObject, deleteSelected } from '../core/objects';
import { smoothGeometry, loopSubdivide, decimateByClustering, repairGeometry, solidifyGeometry, separateComponents, mergeSelected } from '../build/modify';
import { csgUnion, csgSubtract, csgIntersect, cutByPlane } from '../build/csg';
import { computeFaceGroups, findGroupAtFace, extrudeFaceGroup } from '../build/faces';
import type { FaceGroup } from '../build/faces';
import { MATERIAL_PRESETS, applyMaterialToObject, getObjectMaterial, updateObjectMaterial } from '../materials/materials';
import { createCharacter, rebuildCharacter, CHARACTER_MORPHS } from '../character/character';
import { importFile } from '../io/importer';
import { saveProject, openProjectDialog, newProject, startAutosave, applyGridAxes, loadDocument } from '../io/project';
import { prepareForAnimation, addBone, removeBone, paintOnSelection, resetBoneWeights, createManualSkeleton } from '../animation/rig';
import { enterEditPoints, exitEditPoints, editingObject, handleEditDown, handleEditMove, handleEditUp } from '../build/editpoints';
import type { ProgressCB } from '../animation/rig';
import { ANIMATION_PRESETS, buildMechanicalClip } from '../animation/presets';
import { capturePose, generateTwoPoseClip } from '../animation/easy';
import type { PoseSnapshot } from '../animation/easy';
import { EXPRESSIONS, setExpression, setMorph, getMorphValues, addFacialKey } from '../animation/facial';
import { icon } from './icons';
import { el, openDialog, closeDialog, toast, confirmDialog, exportDialog } from './dialogs';
import { startTutorial } from './tutorial';
import { showWelcome } from './welcome';
import { TEMPLATES, createTemplate } from '../build/templates';
import type { CharacterParams, PointerInfo, PrimitiveParams } from '../core/types';
import type { BrushId } from '../sculpt/sculpt';
import { BRUSH_LABELS } from '../sculpt/sculpt';

export interface SculptEngineRef {
  beginStroke(info: PointerInfo): boolean;
  moveStroke(info: PointerInfo): boolean;
  endStroke(): boolean;
  settings: { brush: string; size: number; strength: number; symX: boolean; symY: boolean; symZ: boolean };
}

let weightRadius = 0.3;
let paintMode: 'renforcer' | 'reduire' | 'lisser' = 'renforcer';
let poseA: PoseSnapshot | null = null;
let poseB: PoseSnapshot | null = null;

interface ExtrudeSession {
  obj: NObject;
  mesh: THREE.Mesh;
  baseGeo: THREE.BufferGeometry;
  group: FaceGroup;
  plane: THREE.Plane;
  worldNormal: THREE.Vector3;
  startPoint: THREE.Vector3;
  extruded: THREE.BufferGeometry | null;
}
let extrudeSession: ExtrudeSession | null = null;
let painting = false;
let weightVizMesh: THREE.Mesh | null = null;
let clipboardIds: string[] = [];

const solidMaterial = new THREE.MeshStandardMaterial({ color: 0xd6d9e0, roughness: 0.6, metalness: 0.02 });

function applyToSelected(app: App, label: string, fn: (obj: NObject) => boolean | void, allowNoChange = false): void {
  const objs = app.getSelectedObjects();
  if (objs.length === 0) {
    toast("Sélectionnez d'abord un objet (cliquez dessus dans la scène).", 'error');
    return;
  }
  let changed = false;
  app.beginHistoryBatch();
  try {
    objs.forEach((o) => { if (fn(o) !== false) changed = true; });
  } finally {
    app.endHistoryBatch();
  }
  if (changed || allowNoChange) app.pushHistory(label);
  app.emitChange();
}

function editableMesh(o: NObject): THREE.Mesh | null {
  if (o.kind === 'character') return null;
  return o.mesh;
}

function tryCSG(app: App, op: () => NObject | null): void {
  const sel = app.getSelectedObjects().filter((o) => o.mesh);
  if (sel.length !== 2) {
    toast('Sélectionnez exactement deux objets (clic sur le premier, Maj+clic sur le deuxième).', 'error');
    return;
  }
  try {
    const res = op();
    if (!res) toast('Cette opération est impossible sur ces deux formes. Essayez des formes plus simples.', 'error');
    else app.ui?.refreshProperties();
  } catch (err) {
    toast(err instanceof Error ? err.message : 'Opération de découpe échouée.', 'error');
  }
}

function subdivideSelected(app: App): void {
  applyToSelected(app, 'Subdivision', (o) => {
    const mesh = editableMesh(o);
    if (!mesh) return false;
    mesh.geometry = loopSubdivide(mesh.geometry);
    if (o.kind === 'primitive') o.kind = 'editable';
    o.params = null;
    return true;
  });
}

function importPicker(app: App): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.glb,.gltf,.obj,.fbx';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const data = await file.arrayBuffer();
    try {
      const obj = await importFile(app, data, file.name);
      if (obj) {
        app.select(obj.id);
        app.pushHistory('Importation : ' + file.name);
        toast(file.name + ' importé avec succès.', 'success');
      }
    } catch (err) {
      toast('Importation impossible : ' + (err instanceof Error ? err.message : 'format non reconnu.'), 'error');
    }
  };
  input.click();
}

function cutDialog(app: App): void {
  const axis = el('select', {},
    el('option', { value: 'x' }, 'Axe X (gauche / droite)'),
    el('option', { value: 'y' }, 'Axe Y (haut / bas)'),
    el('option', { value: 'z' }, 'Axe Z (avant / arrière)')
  ) as HTMLSelectElement;
  const side = el('select', {},
    el('option', { value: 'neg' }, 'Garder la moitié négative'),
    el('option', { value: 'pos' }, 'Garder la moitié positive')
  ) as HTMLSelectElement;
  const content = el('div', {},
    el('h2', {}, "Découper l'objet"),
    el('div', { class: 'dialog-sub' }, "L'objet est coupé en deux au niveau de son centre ; une seule moitié est conservée."),
    el('div', { class: 'dlg-row' }, el('label', {}, 'Direction'), axis),
    el('div', { class: 'dlg-row' }, el('label', {}, 'Partie gardée'), side),
    el('div', { class: 'dialog-actions' },
      el('button', { class: 'dlg-btn' }, 'Annuler'),
      el('button', { class: 'dlg-btn primary' }, 'Découper')
    )
  );
  const buttons = content.querySelectorAll('button');
  buttons[0].addEventListener('click', () => closeDialog());
  buttons[1].addEventListener('click', () => {
    closeDialog();
    if (app.getSelectedObjects().length !== 1) {
      toast('Sélectionnez un seul objet à découper.', 'error');
      return;
    }
    const res = cutByPlane(app, axis.value as 'x' | 'y' | 'z', side.value === 'neg');
    if (!res) toast('Découpe impossible sur cet objet.', 'error');
  });
  openDialog(content);
}

function solidifyDialog(app: App): void {
  const range = el('input', { type: 'range', min: '0.02', max: '0.3', step: '0.01', value: '0.08' }) as HTMLInputElement;
  const val = el('span', { class: 'pr-val' }, '0.08');
  range.addEventListener('input', () => { val.textContent = range.value; });
  const content = el('div', {},
    el('h2', {}, 'Ajouter une épaisseur'),
    el('div', { class: 'dialog-sub' }, 'Transforme une surface fine en solide avec une épaisseur régulière.'),
    el('div', { class: 'prop-row' }, el('label', {}, 'Épaisseur'), range, val),
    el('div', { class: 'dialog-actions' },
      el('button', { class: 'dlg-btn' }, 'Annuler'),
      el('button', { class: 'dlg-btn primary' }, 'Appliquer')
    )
  );
  const buttons = content.querySelectorAll('button');
  buttons[0].addEventListener('click', () => closeDialog());
  buttons[1].addEventListener('click', () => {
    closeDialog();
    const t = parseFloat(range.value);
    applyToSelected(app, "Ajout d'épaisseur", (o) => {
      const mesh = editableMesh(o);
      if (!mesh) return false;
      const res = solidifyGeometry(mesh.geometry, t);
      if (!res) return false;
      mesh.geometry = res;
      if (o.kind === 'primitive') o.kind = 'editable';
      o.params = null;
      return true;
    });
  });
  openDialog(content);
}

function applyShading(app: App): void {
  app.objects.forEach((obj) => {
    if (!obj.mesh) return;
    const m = obj.mesh;
    const orig = m.userData['origMaterial'] as THREE.Material | THREE.Material[] | undefined;
    if (orig) {
      m.material = orig;
      delete m.userData['origMaterial'];
    }
    const setWire = (v: boolean) => {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      mats.forEach((mm) => {
        if (mm instanceof THREE.MeshStandardMaterial) mm.wireframe = v;
      });
    };
    if (app.shading === 'filaire') {
      setWire(true);
    } else {
      setWire(false);
      if (app.shading === 'solide') {
        m.userData['origMaterial'] = m.material;
        m.material = solidMaterial;
      }
    }
  });
  applyGridAxes(app);
}

function clearWeightViz(): void {
  if (weightVizMesh && weightVizMesh.userData['origMaterial'] !== undefined) {
    weightVizMesh.material = weightVizMesh.userData['origMaterial'] as THREE.Material | THREE.Material[];
    delete weightVizMesh.userData['origMaterial'];
  }
  weightVizMesh = null;
}

function refreshWeightViz(app: App): void {
  if (app.activeTool !== 'paintWeights' || app.mode !== 'animation') { clearWeightViz(); return; }
  const obj = app.getSelectedObject();
  const bone = app.getSelectedBone();
  if (!obj || !obj.mesh || !bone) { clearWeightViz(); return; }
  const sk = obj.mesh as THREE.SkinnedMesh;
  if (!(sk instanceof THREE.SkinnedMesh) || !sk.skeleton) { clearWeightViz(); return; }
  const boneIndex = sk.skeleton.bones.indexOf(bone);
  if (boneIndex < 0) { clearWeightViz(); return; }
  clearWeightViz();
  const geo = sk.geometry;
  const si = geo.attributes['skinIndex'] as THREE.BufferAttribute | undefined;
  const sw = geo.attributes['skinWeight'] as THREE.BufferAttribute | undefined;
  if (!si || !sw) return;
  const count = (geo.attributes['position'] as THREE.BufferAttribute).count;
  const colors = new Float32Array(count * 3);
  const siArr = si.array as ArrayLike<number>;
  const swArr = sw.array as ArrayLike<number>;
  for (let i = 0; i < count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) {
      if (siArr[i * 4 + k] === boneIndex) w += swArr[i * 4 + k];
    }
    colors[i * 3] = 0.15 + w * 0.85;
    colors[i * 3 + 1] = 0.12 + w * 0.15;
    colors[i * 3 + 2] = 0.2;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  sk.userData['origMaterial'] = sk.material;
  sk.material = new THREE.MeshBasicMaterial({ vertexColors: true });
  weightVizMesh = sk;
}

function toolBtn(id: string, iconName: string, label: string, desc: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', { class: 'tool-btn', 'data-tool': id, 'data-tt-name': label, 'data-tt-desc': desc, title: label + ' — ' + desc });
  b.innerHTML = icon(iconName) + '<span>' + label + '</span>';
  b.addEventListener('click', onClick);
  return b;
}

function groupLabel(text: string): HTMLElement {
  return el('div', { class: 'tool-group-label' }, text);
}

const SHAPES: { id: PrimitiveParams['shape']; label: string; desc: string }[] = [
  { id: 'cube', label: 'Cube', desc: 'Un bloc rectangulaire, la base de presque tout.' },
  { id: 'sphere', label: 'Sphère', desc: 'Une boule ronde.' },
  { id: 'cylinder', label: 'Cylindre', desc: 'Un tube plein, pour les colonnes et axes.' },
  { id: 'cone', label: 'Cône', desc: 'Une pointe conique.' },
  { id: 'plane', label: 'Plan', desc: 'Une plaque fine, pour le sol ou les murs.' },
  { id: 'torus', label: 'Tore', desc: 'Un anneau.' },
  { id: 'capsule', label: 'Capsule', desc: 'Une pilule arrondie, pour les membres.' },
  { id: 'tube', label: 'Tube', desc: 'Un tube creux.' },
  { id: 'roue', label: 'Roue', desc: 'Une roue avec pneu et jante.' },
  { id: 'panneau', label: 'Panneau', desc: 'Une plaque arrondie, pour carrosseries et écrans.' },
  { id: 'revolution', label: 'Vase', desc: 'Forme de révolution : vase, bouteille, pot.' }
];

function renderToolbar(app: App, sculpt: SculptEngineRef): void {
  const bar = document.getElementById('toolbar-left')!;
  bar.innerHTML = '';
  bar.classList.toggle('wrap-grid', app.mode === 'construction' && app.submode === 'sculpter');
  if (app.mode === 'construction' && app.submode === 'construire') {
    bar.appendChild(toolBtn('select', 'select', "Choisir", "Cliquez sur un objet pour le choisir.", () => setActiveTool(app, 'select', sculpt)));
    bar.appendChild(toolBtn('move', 'move', "Bouger", "Tirez les flèches pour déplacer l'objet.", () => setActiveTool(app, 'move', sculpt)));
    bar.appendChild(toolBtn('rotate', 'rotate', "Tourner", "Tirez les cercles pour faire tourner l'objet.", () => setActiveTool(app, 'rotate', sculpt)));
    bar.appendChild(toolBtn('scale', 'scale', "Taille", "Tirez les cubes pour agrandir ou réduire.", () => setActiveTool(app, 'scale', sculpt)));
    bar.appendChild(toolBtn('extrude', 'extrude', "Étirer", "Cliquez sur une face puis tirez la souris pour l'étirer et créer du volume.", () => setActiveTool(app, 'extrude', sculpt)));
    bar.appendChild(toolBtn('editPoints', 'subdivide', "Points", "Mode édition : cliquez sur les points du modèle et tirez-les pour sculpter la forme à la main.", () => {
      const obj = app.getSelectedObject();
      if (!obj || !obj.mesh) { toast("Sélectionnez d'abord un objet à éditer.", 'error'); return; }
      if (!enterEditPoints(app, obj)) { toast('Cet objet ne peut pas être édité point par point (préparez-le d\'abord en sculpture).', 'error'); return; }
      setActiveTool(app, 'editPoints', sculpt);
      toast('Mode Points : cliquez un point pour le choisir (Maj+clic pour en garder plusieurs), puis tirez.', 'info');
    }));

    bar.appendChild(menuBtn('modeles', 'character', "Modèles", "Ajoute un objet tout fait, prêt à modifier : personnage, épée, voiture, robot…", TEMPLATES.map((t) => ({
      icon: t.icon, label: t.label, desc: t.desc, toolId: 'tpl_' + t.id,
      onClick: () => { const o = createTemplate(app, t.id); if (o) { setActiveTool(app, 'select', sculpt); app.ui?.refreshProperties(); } }
    }))));

    bar.appendChild(menuBtn('formes', 'cube', "Formes", "Ajoute une forme de base dans la scène.", [
      { icon: 'cube', label: "Cube", desc: "Un bloc rectangulaire, la base de presque tout.", onClick: () => { const o = createPrimitive(app, 'cube'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Sphère", desc: "Une boule ronde.", onClick: () => { const o = createPrimitive(app, 'sphere'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Cylindre", desc: "Un tube plein, pour les colonnes et axes.", onClick: () => { const o = createPrimitive(app, 'cylinder'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Cône", desc: "Une pointe conique.", onClick: () => { const o = createPrimitive(app, 'cone'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Plan", desc: "Une plaque fine, pour le sol ou les murs.", onClick: () => { const o = createPrimitive(app, 'plane'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Tore", desc: "Un anneau.", onClick: () => { const o = createPrimitive(app, 'torus'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Capsule", desc: "Une pilule arrondie, pour les membres.", onClick: () => { const o = createPrimitive(app, 'capsule'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Tube", desc: "Un tube creux.", onClick: () => { const o = createPrimitive(app, 'tube'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Roue", desc: "Une roue avec pneu et jante.", onClick: () => { const o = createPrimitive(app, 'roue'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Panneau", desc: "Une plaque arrondie, pour carrosseries et écrans.", onClick: () => { const o = createPrimitive(app, 'panneau'); app.select(o.id); setActiveTool(app, 'select', sculpt); } },
      { icon: 'cube', label: "Vase", desc: "Forme de révolution : vase, bouteille, pot.", onClick: () => { const o = createPrimitive(app, 'revolution'); app.select(o.id); setActiveTool(app, 'select', sculpt); } }
    ]));

    bar.appendChild(menuBtn('modifier', 'settings', "Modifier", "Outils de retouche de la forme.", [
      { icon: 'duplicate', label: "Dupliquer", desc: "Crée une copie exacte de la sélection.", onClick: () => applyToSelected(app, "Duplication", (o) => { const c = duplicateObject(app, o); return !!c; }) },
      { icon: 'mirror', label: "Symétrie", desc: "Crée une copie inversée comme dans un miroir.", onClick: () => applyToSelected(app, "Symétrie", (o) => { const c = mirrorObject(app, o); return !!c; }) },
      { icon: 'smooth', label: "Lisser", desc: "Adoucit la surface de l'objet.", onClick: () => applyToSelected(app, "Lissage", (o) => {
        const mesh = editableMesh(o); if (!mesh) return false;
        mesh.geometry = smoothGeometry(mesh.geometry, 1, 0.5);
        if (o.kind === 'primitive') { o.kind = 'editable'; o.params = null; }
        return true;
      }) },
      { icon: 'smooth', label: "Arrondir", desc: "Arrondit les angles en adoucissant fortement la forme.", onClick: () => applyToSelected(app, "Arrondi", (o) => {
        const mesh = editableMesh(o); if (!mesh) return false;
        mesh.geometry = smoothGeometry(mesh.geometry, 2, 0.85);
        if (o.kind === 'primitive') { o.kind = 'editable'; o.params = null; }
        return true;
      }) },
      { icon: 'subdivide', label: "Ajouter des détails", desc: "Multiplie les détails du maillage (plus lisse, plus lourd).", onClick: () => subdivideSelected(app) },
      { icon: 'extrude', label: "Épaisseur", desc: "Donne de l'épaisseur à une surface fine.", onClick: () => solidifyDialog(app) },
      { icon: 'optimize', label: "Optimiser", desc: "Allège l'objet en réduisant le nombre de polygones.", onClick: () => applyToSelected(app, "Optimisation", (o) => {
        const mesh = editableMesh(o); if (!mesh) return false;
        mesh.geometry = decimateByClustering(mesh.geometry, 0.05);
        if (o.kind === 'primitive') { o.kind = 'editable'; o.params = null; }
        return true;
      }) },
      { icon: 'settings', label: "Réparer", desc: "Corrige les petits défauts de la géométrie.", onClick: () => applyToSelected(app, "Réparation", (o) => {
        const mesh = editableMesh(o); if (!mesh) return false;
        mesh.geometry = repairGeometry(mesh.geometry);
        return true;
      }) },
      { icon: 'trash', label: "Supprimer", desc: "Enlève l'objet de la scène.", onClick: () => { if (app.selection.length > 0) deleteSelected(app); } }
    ]));

    bar.appendChild(menuBtn('assembler', 'merge', "Assembler", "Réunit, creuse ou découpe plusieurs objets.", [
      { icon: 'merge', label: "Fusionner", desc: "Réunit plusieurs objets en un seul maillage.", onClick: () => {
        if (app.getSelectedObjects().length < 2) { toast("Sélectionnez au moins deux objets (Maj+clic).", 'error'); return; }
        const res = mergeSelected(app);
        if (res) app.ui?.refreshProperties();
      } },
      { icon: 'merge', label: "Souder", desc: "Soude vraiment deux formes en une seule (fusion géométrique).", onClick: () => tryCSG(app, () => csgUnion(app)) },
      { icon: 'subtract', label: "Creuser", desc: "Creuse le premier objet avec le deuxième (trou réel).", onClick: () => tryCSG(app, () => csgSubtract(app)) },
      { icon: 'intersect', label: "Partie commune", desc: "Garde uniquement la partie commune aux deux objets.", onClick: () => tryCSG(app, () => csgIntersect(app)) },
      { icon: 'cut', label: "Couper en deux", desc: "Coupe l'objet en deux selon un axe.", onClick: () => cutDialog(app) },
      { icon: 'separate', label: "Séparer", desc: "Détache les parties non connectées d'un objet.", onClick: () => applyToSelected(app, "Séparation", (o) => {
        if (o.kind === 'character') return false;
        return separateComponents(app, o) > 0;
      }) }
    ]));

    bar.appendChild(toolBtn('character', 'character', "Personnage", "Ajoute un personnage humain complet, modifiable à droite.", () => {
      const c = createCharacter(app);
      app.select(c.id);
    }));
    bar.appendChild(toolBtn('import', 'import', "Importer", "Ouvre un fichier GLB, glTF, OBJ ou FBX.", () => importPicker(app)));

    bar.appendChild(menuBtn('affichage', 'palette', "Affichage", "Grille, axes et style visuel.", [
      { icon: 'plane', label: (app.gridVisible ? "\u2713 " : "") + "Grille du sol", desc: "Affiche ou masque la grille du sol.", onClick: () => {
        app.gridVisible = !app.gridVisible;
        applyGridAxes(app);
        renderToolbar(app, sculpt);
      } },
      { icon: 'rotate', label: (app.axesVisible ? "\u2713 " : "") + "Axes X/Y/Z", desc: "Affiche ou masque les axes.", onClick: () => {
        app.axesVisible = !app.axesVisible;
        applyGridAxes(app);
        renderToolbar(app, sculpt);
      } },
      { icon: 'palette', label: (app.shading === 'filaire' ? "\u2713 " : "") + "Style filaire", desc: "Montre les lignes du maillage.", onClick: () => { app.shading = 'filaire'; applyShading(app); renderToolbar(app, sculpt); } },
      { icon: 'palette', label: (app.shading === 'solide' ? "\u2713 " : "") + "Style solide", desc: "Couleur unie, sans matériaux.", onClick: () => { app.shading = 'solide'; applyShading(app); renderToolbar(app, sculpt); } },
      { icon: 'palette', label: (app.shading === 'materiaux' ? "\u2713 " : "") + "Style matériaux", desc: "Affiche les couleurs et matériaux.", onClick: () => { app.shading = 'materiaux'; applyShading(app); renderToolbar(app, sculpt); } },
      { icon: 'palette', label: (app.shading === 'rendu' ? "\u2713 " : "") + "Style aperçu", desc: "Aperçu du rendu final.", onClick: () => { app.shading = 'rendu'; applyShading(app); renderToolbar(app, sculpt); } }
    ]));
  } else if (app.mode === 'construction' && app.submode === 'sculpter') {
    bar.appendChild(groupLabel('Pinceaux'));
    (Object.keys(BRUSH_LABELS) as BrushId[]).forEach((id) => {
      const info = BRUSH_LABELS[id];
      const iconName = id === 'deplacer' ? 'brush_grab' : 'brush_' + id;
      bar.appendChild(toolBtn('brush_' + id, iconName, info.name, info.hint, () => {
        sculpt.settings.brush = id;
        setActiveTool(app, 'sculpt', sculpt);
        app.ui?.updateBrushHud();
      }));
    });
    bar.appendChild(groupLabel('Densité du maillage'));
    bar.appendChild(toolBtn('detail', 'subdivide', 'Ajouter des détails', 'Augmente la densité du maillage pour sculpter finement.', () => {
      const obj = app.getSelectedObject();
      if (!obj || !obj.mesh) { toast("Sélectionnez l'objet à sculpter.", 'error'); return; }
      import('../sculpt/sculpt').then((m) => m.subdivideForSculpting(app, obj));
    }));
    bar.appendChild(toolBtn('opti', 'optimize', 'Optimiser', 'Allège le maillage en gardant la forme.', () => applyToSelected(app, 'Optimisation', (o) => {
      if (!o.mesh) return false;
      o.mesh.geometry = decimateByClustering(o.mesh.geometry, 0.04);
      return true;
    })));
    bar.appendChild(groupLabel('Mode'));
    bar.appendChild(toolBtn('backbuild', 'build', '← Construire', 'Revenir aux outils de construction.', () => {
      app.setSubmode('construire');
      app.ui?.setModeUI();
    }));
  } else if (app.mode === 'animation') {
    bar.appendChild(groupLabel('Étape 1'));
    bar.appendChild(toolBtn('prepare', 'bone', "1. Préparer", "Analyse l'objet, crée le squelette et calcule la peau animable.", () => prepareSelected(app)));
    bar.appendChild(groupLabel('Étape 2'));
    bar.appendChild(toolBtn('pose', 'pose', '2. Pose', 'Cliquez sur un os ou un objet, puis déplacez-le.', () => setActiveTool(app, 'pose', sculpt)));
    bar.appendChild(menuBtn('presets', 'play', "2. Animations", "Applique une animation toute faite à l'objet sélectionné.", ANIMATION_PRESETS.map((p) => ({
      icon: 'play', label: p.name, desc: "Applique l'animation « " + p.name + " ».", toolId: 'preset_' + p.id,
      onClick: () => applyPreset(app, p.id)
    }))));
    bar.appendChild(toolBtn('mkbone', 'bone', 'Squelette', "Crée un premier os sur l'objet sélectionné. Ajoutez des os enfants à droite, puis cliquez « 1. Préparer » pour fusionner avec la peau.", () => {
      const obj = app.getSelectedObject();
      if (!obj || !obj.mesh) { toast("Sélectionnez d'abord l'objet.", 'error'); return; }
      if (obj.skeletonRig) { toast('Cet objet a déjà un squelette : cliquez sur un losange pour ajouter des os.', 'info'); return; }
      if (createManualSkeleton(app, obj)) {
        toast('Squelette créé ! Cliquez sur le losange, ajoutez des os enfants à droite, puis « 1. Préparer ».', 'success');
        app.ui?.refreshProperties();
      } else {
        toast('Impossible de créer le squelette sur cet objet.', 'error');
      }
    }));
    bar.appendChild(groupLabel('3 étapes'));
    bar.appendChild(toolBtn('poseA', 'pose', 'Pose A', "Enregistre la pose actuelle comme départ de l'animation.", () => {
      if (!app.getSelectedObject()) { toast("Sélectionnez d'abord l'objet à animer.", 'error'); return; }
      poseA = capturePose(app);
      toast('Pose de départ enregistrée.', 'success');
      app.ui?.refreshProperties();
    }));
    bar.appendChild(toolBtn('poseB', 'pose', 'Pose B', "Enregistre la pose actuelle comme arrivée de l'animation.", () => {
      if (!poseA) { toast("Enregistrez d'abord la pose de départ (Pose A).", 'error'); return; }
      poseB = capturePose(app);
      toast("Pose d'arrivée enregistrée. Cliquez « Générer ».", 'success');
      app.ui?.refreshProperties();
    }));
    bar.appendChild(toolBtn('genAB', 'play', 'Générer', "Crée l'animation entre la pose A et la pose B, prête à lire.", () => {
      if (!poseA || !poseB) { toast('Enregistrez les deux poses (Pose A puis Pose B) avant de générer.', 'error'); return; }
      const clip = generateTwoPoseClip('Mon animation', poseA, poseB, app.timeline.activeClip ? app.timeline.activeClip.duration : 4);
      app.clips.push(clip);
      app.activeClipIndex = app.clips.length - 1;
      app.timeline.bindAction();
      app.pushHistory('Animation 3 étapes');
      poseA = null;
      poseB = null;
      app.ui?.refreshTimeline();
      app.ui?.refreshProperties();
      toast('Animation générée ! Lancez-la avec ▶.', 'success');
    }));
    bar.appendChild(groupLabel('Étape 3'));
    bar.appendChild(groupLabel('▶ Lire en bas'));
    bar.appendChild(groupLabel('Avancé'));
    bar.appendChild(toolBtn('paint', 'brush_smooth', 'Peindre les poids', "Peint l'influence des os sur la peau (réglages à droite).", () => {
      setActiveTool(app, 'paintWeights', sculpt);
      app.ui?.refreshProperties();
    }));
    bar.appendChild(toolBtn('backbuild', 'build', '← Construction', 'Revenir au mode Construction.', () => {
      app.setMode('construction');
      app.ui?.setModeUI();
    }));
  }
  Array.from(bar.querySelectorAll('button')).forEach((b) => {
    const t = (b as HTMLElement).dataset['tool'];
    const active =
      t === app.activeTool ||
      (t === 'grid' && app.gridVisible) ||
      (t === 'axes' && app.axesVisible) ||
      (t === 'brush_' + sculpt.settings.brush && app.mode === 'construction' && app.submode === 'sculpter' && app.activeTool === 'sculpt');
    if (active) b.classList.add('active');
  });
}

function applyPreset(app: App, id: string): void {
  const preset = ANIMATION_PRESETS.find((p) => p.id === id);
  if (!preset) return;
  const obj = app.getSelectedObject();
  if (!obj) { toast("Sélectionnez d'abord l'objet ou le personnage à animer.", 'error'); return; }
  if (preset.needsRig && !obj.skeletonRig) {
    toast('Cet objet doit d\'abord être préparé : cliquez sur « Préparer pour l\'animation ».', 'error');
    return;
  }
  const clip = preset.build(app);
  if (!clip) { toast('Impossible de créer cette animation sur la sélection actuelle.', 'error'); return; }
  app.clips.push(clip);
  app.activeClipIndex = app.clips.length - 1;
  app.timeline.bindAction();
  app.pushHistory('Animation : ' + preset.name);
  app.ui?.refreshTimeline();
  toast('Animation « ' + preset.name + ' » ajoutée. Cliquez sur ▶ pour la lire.', 'success');
}

async function prepareSelected(app: App): Promise<void> {
  const obj = app.getSelectedObject();
  if (!obj || !obj.mesh) { toast("Sélectionnez d'abord un objet à préparer.", 'error'); return; }
  if (obj.skeletonRig) {
    toast("Cet objet est déjà préparé pour l'animation.", 'info');
    return;
  }
  const bar = el('div', { class: 'progress-inner' });
  const label = el('div', { class: 'progress-label' }, '…');
  openDialog(el('div', {},
    el('h2', {}, 'Fusion et préparation du rig'),
    el('div', { class: 'progress-outer' }, bar),
    label
  ), false);
  const cb = ((stepLabel: string, pct: number) => {
    bar.style.width = pct + '%';
    label.textContent = stepLabel;
  }) as ProgressCB;
  cb.done = () => { /* fermé après l'opération */ };
  try {
    const res = await prepareForAnimation(app, obj, cb);
    closeDialog();
    toast(res.message, res.ok ? 'success' : 'error');
    if (res.ok) app.ui?.refreshProperties();
  } catch (err) {
    closeDialog();
    toast('Échec de la préparation : ' + (err instanceof Error ? err.message : 'erreur inconnue'), 'error');
  }
}

function setActiveTool(app: App, id: string, sculpt: SculptEngineRef): void {
  if (app.activeTool === 'paintWeights' && id !== 'paintWeights') clearWeightViz();
  if (app.activeTool === 'editPoints' && id !== 'editPoints') exitEditPoints();
  app.activeTool = id;
  if (app.mode === 'construction' && app.submode === 'construire') {
    if (id === 'move') app.tcontrols.setMode('translate');
    else if (id === 'rotate') app.tcontrols.setMode('rotate');
    else if (id === 'scale') app.tcontrols.setMode('scale');
    if (id === 'select' || id === 'move' || id === 'rotate' || id === 'scale') {
      const obj = app.getSelectedObject();
      if (obj) app.tcontrols.attach(obj.root);
    } else {
      app.tcontrols.detach();
    }
  } else if (app.mode === 'animation' && id !== 'pose') {
    app.tcontrols.detach();
  } else if (app.mode === 'animation' && id === 'pose') {
    const obj = app.getSelectedObject();
    if (obj && !app.selectedBone) app.tcontrols.attach(obj.root);
  }
  renderToolbar(app, sculpt);
  setDefaultStatus(app);
  if (id === 'paintWeights') refreshWeightViz(app);
}

function frameSelection(app: App): void {
  const objs = app.getSelectedObjects();
  if (objs.length === 0) return;
  const box = new THREE.Box3();
  for (const o of objs) box.expandByObject(o.root);
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const size = Math.max(box.getSize(new THREE.Vector3()).length(), 1);
  const dir = app.camera.position.clone().sub(app.controls.target).normalize();
  app.camera.position.copy(center).addScaledVector(dir, size * 1.6);
  app.controls.target.copy(center);
}

function setDefaultStatus(app: App): void {
  const elStatus = document.getElementById('status')!;
  if (app.mode === 'construction') {
    if (app.submode === 'sculpter') {
      elStatus.innerHTML = '<b>Sculpture :</b> peignez directement sur le modèle. Réglez la taille et l\'intensité en bas à droite.';
    } else if (app.activeTool === 'extrude') {
      elStatus.innerHTML = '<b>Extrusion :</b> cliquez sur une face de l\'objet, gardez le bouton enfoncé et tirez pour créer du volume.';
    } else {
      elStatus.innerHTML = '<b>Construction :</b> cliquez sur une forme à gauche pour la créer, puis déplacez-la avec les flèches colorées.';
    }
  } else {
    elStatus.innerHTML = '<b>Animation :</b> sélectionnez un objet ou un os (losange), créez des clés ◆, puis lisez avec ▶.';
  }
}

function refreshOutliner(app: App): void {
  const list = document.getElementById('outliner')!;
  list.innerHTML = '';
  if (app.objects.size === 0) {
    list.appendChild(el('div', { class: 'outliner-empty' }, 'Scène vide. Créez une forme ou un personnage.'));
    return;
  }
  const kindIcons: Record<string, string> = { primitive: 'cube', editable: 'merge', character: 'character', imported: 'import' };
  app.objects.forEach((obj) => {
    const item = el('div', { class: 'outliner-item' + (app.selection.includes(obj.id) ? ' selected' : '') });
    const ic = el('span', { class: 'oi-icon' });
    ic.innerHTML = icon(kindIcons[obj.kind] || 'cube', 14);
    const name = el('span', { class: 'oi-name' }, obj.name);
    const vis = el('button', { class: 'oi-vis', title: 'Afficher / masquer' }) as HTMLButtonElement;
    vis.innerHTML = icon(obj.visible ? 'eye' : 'eye_off', 14);
    item.append(ic, name, vis);
    item.addEventListener('click', (e) => app.select(obj.id, (e as MouseEvent).shiftKey));
    vis.addEventListener('click', (e) => {
      e.stopPropagation();
      obj.visible = !obj.visible;
      obj.root.visible = obj.visible;
      app.emitChange();
    });
    name.addEventListener('dblclick', () => {
      const input = document.createElement('input');
      input.value = obj.name;
      name.replaceWith(input);
      input.focus();
      input.select();
      const commit = () => {
        obj.name = input.value.trim() || obj.name;
        obj.root.name = obj.name;
        if (obj.mesh && obj.kind !== 'character') obj.mesh.name = obj.name;
        app.markDirty();
        app.emitChange();
      };
      input.addEventListener('blur', commit);
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') input.blur();
        if (ev.key === 'Escape') { input.value = obj.name; input.blur(); }
      });
    });
    list.appendChild(item);
  });
}

function sliderRow(label: string, min: number, max: number, step: number, value: number, onInput: (v: number) => void): HTMLElement {
  const val = el('span', { class: 'pr-val' }, String(value));
  const range = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) }) as HTMLInputElement;
  range.addEventListener('input', () => {
    val.textContent = range.value;
    onInput(parseFloat(range.value));
  });
  return el('div', { class: 'prop-row' }, el('label', {}, label), range, val);
}

function propGroup(title: string, open = true): { group: HTMLElement; body: HTMLElement } {
  const group = el('div', { class: 'prop-group' });
  const head = el('div', { class: 'prop-group-title collapsible' }, (open ? '▾ ' : '▸ ') + title) as HTMLElement;
  const body = el('div', {});
  body.style.display = open ? '' : 'none';
  head.addEventListener('click', () => {
    const isOpen = body.style.display !== 'none';
    body.style.display = isOpen ? 'none' : '';
    head.textContent = (isOpen ? '▸ ' : '▾ ') + title;
  });
  group.appendChild(head);
  group.appendChild(body);
  return { group, body };
}

function menuBtn(id: string, iconName: string, label: string, desc: string, items: { icon?: string; label: string; desc?: string; toolId?: string; onClick: () => void }[]): HTMLButtonElement {
  const b = el('button', { class: 'tool-btn menu-btn', 'data-tool': id, 'data-tt-name': label, 'data-tt-desc': desc, title: label + ' — ' + desc }) as HTMLButtonElement;
  b.innerHTML = icon(iconName) + '<span>' + label + '</span><span class="caret">▾</span>';
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const existing = document.querySelector('.tool-dropdown');
    if (existing) { existing.remove(); return; }
    const dd = el('div', { class: 'tool-dropdown' }) as HTMLElement;
    items.forEach((it) => {
      const row = el('button', { class: 'tool-dd-item', 'data-tool': it.toolId || '', 'data-tt-name': it.label, 'data-tt-desc': it.desc || '', title: it.label + (it.desc ? ' — ' + it.desc : '') }) as HTMLButtonElement;
      row.innerHTML = (it.icon ? icon(it.icon) : '') + '<span>' + it.label + '</span>';
      row.addEventListener('click', (ev) => {
        ev.stopPropagation();
        dd.remove();
        it.onClick();
      });
      dd.appendChild(row);
    });
    dd.style.position = 'fixed';
    document.body.appendChild(dd);
    const r = b.getBoundingClientRect();
    dd.style.left = Math.min(r.right + 6, window.innerWidth - dd.offsetWidth - 10) + 'px';
    dd.style.top = Math.max(8, Math.min(r.top, window.innerHeight - dd.offsetHeight - 10)) + 'px';
    setTimeout(() => {
      const close = (ev: Event) => {
        if (!dd.contains(ev.target as Node)) { dd.remove(); document.removeEventListener('pointerdown', close); }
      };
      document.addEventListener('pointerdown', close);
    }, 0);
  });
  return b;
}

function buttonRow(_app: App, panel: HTMLElement, buttons: { label: string; primary?: boolean; danger?: boolean; onClick: () => void }[]): void {
  const row = el('div', { class: 'prop-row' });
  buttons.forEach((b) => {
    const btn = el('button', { class: 'prop-btn' + (b.primary ? ' primary' : '') + (b.danger ? ' danger' : '') }, b.label) as HTMLButtonElement;
    btn.style.flex = '1';
    btn.addEventListener('click', b.onClick);
    row.appendChild(btn);
  });
  panel.appendChild(row);
}

function renderTransformSection(app: App, panel: HTMLElement, obj: NObject): void {
  const { group, body } = propGroup('Position et taille');
  const pos = obj.root.position;
  const rot = obj.root.rotation;
  const scl = obj.root.scale;
  const num = (label: string, value: number, onChange: (v: number) => void) => {
    const input = el('input', { type: 'number', step: '0.1', value: value.toFixed(2) }) as HTMLInputElement;
    input.style.width = '64px';
    input.addEventListener('change', () => {
      onChange(parseFloat(input.value) || 0);
      app.markDirty();
      app.pushHistory('Transformation');
    });
    return el('div', { class: 'prop-row' }, el('label', {}, label), input);
  };
  body.append(
    num('Position X', pos.x, (v) => pos.setX(v)),
    num('Position Y', pos.y, (v) => pos.setY(v)),
    num('Position Z', pos.z, (v) => pos.setZ(v)),
    num('Rotation X (°)', THREE.MathUtils.radToDeg(rot.x), (v) => { rot.x = THREE.MathUtils.degToRad(v); }),
    num('Rotation Y (°)', THREE.MathUtils.radToDeg(rot.y), (v) => { rot.y = THREE.MathUtils.degToRad(v); }),
    num('Rotation Z (°)', THREE.MathUtils.radToDeg(rot.z), (v) => { rot.z = THREE.MathUtils.degToRad(v); }),
    num('Échelle', scl.x, (v) => scl.setScalar(v || 1))
  );
  panel.appendChild(group);
}

const SHAPE_PARAMS: Record<string, { key: keyof PrimitiveParams; label: string; min: number; max: number; step: number }[]> = {
  cube: [
    { key: 'width', label: 'Largeur', min: 0.1, max: 6, step: 0.05 },
    { key: 'height', label: 'Hauteur', min: 0.1, max: 6, step: 0.05 },
    { key: 'depth', label: 'Profondeur', min: 0.1, max: 6, step: 0.05 }
  ],
  sphere: [{ key: 'radius', label: 'Rayon', min: 0.1, max: 4, step: 0.05 }],
  cylinder: [{ key: 'radius', label: 'Rayon', min: 0.05, max: 3, step: 0.05 }, { key: 'height', label: 'Hauteur', min: 0.1, max: 6, step: 0.05 }],
  cone: [{ key: 'radius', label: 'Rayon', min: 0.05, max: 3, step: 0.05 }, { key: 'height', label: 'Hauteur', min: 0.1, max: 6, step: 0.05 }],
  plane: [{ key: 'width', label: 'Largeur', min: 0.1, max: 10, step: 0.1 }, { key: 'depth', label: 'Longueur', min: 0.1, max: 10, step: 0.1 }],
  torus: [{ key: 'radius', label: 'Rayon', min: 0.1, max: 3, step: 0.05 }],
  capsule: [{ key: 'radius', label: 'Rayon', min: 0.05, max: 2, step: 0.05 }, { key: 'height', label: 'Hauteur', min: 0.1, max: 5, step: 0.05 }],
  tube: [{ key: 'radius', label: 'Rayon', min: 0.05, max: 3, step: 0.05 }, { key: 'height', label: 'Hauteur', min: 0.1, max: 6, step: 0.05 }],
  roue: [{ key: 'radius', label: 'Rayon', min: 0.1, max: 2.5, step: 0.05 }, { key: 'width', label: 'Largeur', min: 0.05, max: 1.5, step: 0.05 }],
  panneau: [{ key: 'width', label: 'Largeur', min: 0.1, max: 8, step: 0.05 }, { key: 'height', label: 'Hauteur', min: 0.1, max: 6, step: 0.05 }, { key: 'depth', label: 'Épaisseur', min: 0.02, max: 1, step: 0.01 }],
  revolution: [{ key: 'height', label: 'Hauteur', min: 0.2, max: 5, step: 0.05 }, { key: 'radius', label: 'Rayon', min: 0.05, max: 3, step: 0.05 }]
};

function renderPrimitiveSection(app: App, panel: HTMLElement, obj: NObject): void {
  const params = obj.params as PrimitiveParams;
  const rows = SHAPE_PARAMS[params.shape];
  if (!rows) return;
  const { group, body } = propGroup('Forme');
  rows.forEach((r) => {
    const current = params[r.key] as number;
    body.appendChild(sliderRow(r.label, r.min, r.max, r.step, current, (v) => {
      (params[r.key] as number) = v;
      rebuildPrimitive(obj);
      app.markDirty();
      app.emitChange();
    }));
  });
  body.appendChild(sliderRow('Détails (facettes)', 6, 64, 1, params.segments, (v) => {
    params.segments = Math.round(v);
    rebuildPrimitive(obj);
    app.markDirty();
    app.emitChange();
  }));
  panel.appendChild(group);
}

const CHAR_SLIDERS: { key: keyof CharacterParams; label: string; min: number; max: number; step: number; face?: boolean }[] = [
  { key: 'height', label: 'Taille générale', min: 0.6, max: 2.2, step: 0.05 },
  { key: 'headSize', label: 'Taille de la tête', min: 0.6, max: 1.6, step: 0.02 },
  { key: 'neckLength', label: 'Longueur du cou', min: 0.5, max: 1.8, step: 0.05 },
  { key: 'shoulderWidth', label: 'Largeur des épaules', min: 0.6, max: 1.6, step: 0.03 },
  { key: 'torsoLength', label: 'Longueur du torse', min: 0.6, max: 1.6, step: 0.03 },
  { key: 'belly', label: 'Ventre', min: 0, max: 1, step: 0.03 },
  { key: 'armLength', label: 'Longueur des bras', min: 0.6, max: 1.5, step: 0.03 },
  { key: 'armThickness', label: 'Épaisseur des bras', min: 0.5, max: 1.8, step: 0.03 },
  { key: 'hipWidth', label: 'Largeur du bassin', min: 0.6, max: 1.6, step: 0.03 },
  { key: 'legLength', label: 'Longueur des jambes', min: 0.6, max: 1.5, step: 0.03 },
  { key: 'legThickness', label: 'Épaisseur des jambes', min: 0.5, max: 1.8, step: 0.03 },
  { key: 'jawWidth', label: 'Mâchoire', min: 0.7, max: 1.4, step: 0.02, face: true },
  { key: 'eyeSize', label: 'Taille des yeux', min: 0.6, max: 1.6, step: 0.02, face: true },
  { key: 'eyeSpacing', label: 'Écart des yeux', min: 0.7, max: 1.4, step: 0.02, face: true },
  { key: 'eyeHeight', label: 'Hauteur des yeux', min: -0.15, max: 0.15, step: 0.005, face: true },
  { key: 'noseSize', label: 'Taille du nez', min: 0.5, max: 1.6, step: 0.02, face: true },
  { key: 'mouthWidth', label: 'Largeur de la bouche', min: 0.7, max: 1.4, step: 0.02, face: true },
  { key: 'mouthHeight', label: 'Hauteur de la bouche', min: 0, max: 0.3, step: 0.01, face: true },
  { key: 'lipThickness', label: 'Épaisseur des lèvres', min: 0.5, max: 1.8, step: 0.03, face: true },
  { key: 'earSize', label: 'Taille des oreilles', min: 0.5, max: 1.8, step: 0.03, face: true },
  { key: 'browThickness', label: 'Épaisseur des sourcils', min: 0.5, max: 2, step: 0.05, face: true }
];

function colorRow(label: string, value: string, onChange: (v: string) => void): HTMLElement {
  const input = el('input', { type: 'color', value: value }) as HTMLInputElement;
  input.addEventListener('input', () => onChange(input.value));
  return el('div', { class: 'prop-row' }, el('label', {}, label), input);
}

function renderCharacterSections(app: App, panel: HTMLElement, obj: NObject): void {
  const params = { ...((obj.mesh?.userData['charParams'] as CharacterParams) || (obj.params as unknown as CharacterParams)) };
  const rebuild = () => {
    rebuildCharacter(app, obj, params);
    app.pushHistory('Personnage modifié');
  };
  const bodySection = propGroup('Proportions du corps');
  CHAR_SLIDERS.filter((s) => !s.face).forEach((s) => {
    bodySection.body.appendChild(sliderRow(s.label, s.min, s.max, s.step, params[s.key] as number, (v) => {
      (params[s.key] as number) = v;
      rebuild();
    }));
  });
  panel.appendChild(bodySection.group);

  const faceSection = propGroup('Visage', false);
  CHAR_SLIDERS.filter((s) => s.face).forEach((s) => {
    faceSection.body.appendChild(sliderRow(s.label, s.min, s.max, s.step, params[s.key] as number, (v) => {
      (params[s.key] as number) = v;
      rebuild();
    }));
  });
  panel.appendChild(faceSection.group);

  const styleSection = propGroup('Cheveux, vêtements et couleurs', false);
  const mkSelect = (label: string, key: 'hair' | 'top' | 'bottom', options: string[]) => {
    const select = el('select', {}) as HTMLSelectElement;
    options.forEach((o) => {
      const opt = el('option', { value: o }, o.charAt(0).toUpperCase() + o.slice(1));
      if (params[key] === o) opt.setAttribute('selected', 'selected');
      select.appendChild(opt);
    });
    select.addEventListener('change', () => {
      (params[key] as string) = select.value;
      rebuild();
    });
    return el('div', { class: 'prop-row' }, el('label', {}, label), select);
  };
  styleSection.body.append(
    mkSelect('Coiffure', 'hair', ['aucune', 'courte', 'longue', 'chignon', 'crête']),
    mkSelect('Haut', 'top', ['tshirt', 'pull', 'débardeur', 'nu']),
    mkSelect('Bas', 'bottom', ['pantalon', 'short', 'jupe', 'nu'])
  );
  const shoes = el('input', { type: 'checkbox' }) as HTMLInputElement;
  if (params.shoes) shoes.setAttribute('checked', 'checked');
  shoes.addEventListener('change', () => { params.shoes = shoes.checked; rebuild(); });
  styleSection.body.appendChild(el('label', { class: 'dlg-check' }, shoes, 'Chaussures'));
  styleSection.body.append(
    colorRow('Couleur de peau', params.skinColor, (v) => { params.skinColor = v; rebuild(); }),
    colorRow('Couleur des cheveux', params.hairColor, (v) => { params.hairColor = v; rebuild(); }),
    colorRow('Couleur du haut', params.topColor, (v) => { params.topColor = v; rebuild(); }),
    colorRow('Couleur du bas', params.bottomColor, (v) => { params.bottomColor = v; rebuild(); }),
    colorRow('Couleur des yeux', params.eyeColor, (v) => { params.eyeColor = v; rebuild(); })
  );
  panel.appendChild(styleSection.group);
}

function renderMaterialSection(app: App, panel: HTMLElement, obj: NObject): void {
  if (obj.kind === 'character') {
    panel.appendChild(el('div', { class: 'prop-hint' }, 'Les couleurs du personnage se règlent dans la section « Cheveux, vêtements et couleurs ».'));
    return;
  }
  const { group, body } = propGroup('Matériau');
  const mat = getObjectMaterial(app, obj);
  const color = el('input', { type: 'color', value: mat.def.color }) as HTMLInputElement;
  color.addEventListener('input', () => { updateObjectMaterial(app, obj, { color: color.value }); });
  body.appendChild(el('div', { class: 'prop-row' }, el('label', {}, 'Couleur'), color));
  body.appendChild(sliderRow('Rugosité', 0, 1, 0.02, mat.def.roughness, (v) => updateObjectMaterial(app, obj, { roughness: v })));
  body.appendChild(sliderRow('Brillance (métal)', 0, 1, 0.02, mat.def.metalness, (v) => updateObjectMaterial(app, obj, { metalness: v })));
  body.appendChild(sliderRow('Transparence', 0.05, 1, 0.05, mat.def.opacity, (v) => updateObjectMaterial(app, obj, { opacity: v })));
  const libBtn = el('button', { class: 'prop-btn' }, 'Ouvrir la bibliothèque de matériaux') as HTMLButtonElement;
  libBtn.style.width = '100%';
  libBtn.addEventListener('click', () => materialLibraryDialog(app));
  body.appendChild(libBtn);
  body.appendChild(el('div', { class: 'prop-hint' }, 'Astuce : vous pouvez aussi glisser un matériau de la bibliothèque directement sur un objet.'));
  panel.appendChild(group);
}

function materialLibraryDialog(app: App): void {
  const grid = el('div', { class: 'mat-lib' });
  MATERIAL_PRESETS.forEach((def) => {
    const sw = el('div', { class: 'mat-swatch', draggable: 'true', 'data-material': def.id, 'data-tt-name': def.name, 'data-tt-desc': "Glissez ce matériau sur un objet, ou cliquez pour l'appliquer à la sélection.", title: def.name }) as HTMLElement;
    sw.style.background = def.color;
    if (def.opacity < 1) sw.style.opacity = String(def.opacity);
    sw.addEventListener('click', () => {
      const obj = app.getSelectedObject();
      if (!obj) { toast("Sélectionnez d'abord un objet.", 'error'); return; }
      applyMaterialToObject(app, obj, def.id);
      app.pushHistory('Matériau : ' + def.name);
      app.ui?.refreshProperties();
    });
    sw.addEventListener('dragstart', (e) => {
      (e as DragEvent).dataTransfer?.setData('text/nova-material', def.id);
    });
    grid.appendChild(sw);
  });
  const content = el('div', {},
    el('h2', {}, 'Bibliothèque de matériaux'),
    el('div', { class: 'dialog-sub' }, "Cliquez sur un matériau pour l'appliquer à la sélection, ou glissez-le directement sur un objet de la scène."),
    grid,
    el('div', { class: 'dialog-actions' }, el('button', { class: 'dlg-btn primary' }, 'Fermer'))
  );
  content.querySelector('button')!.addEventListener('click', () => closeDialog());
  openDialog(content);
}

function renderConstructionProperties(app: App, panel: HTMLElement): void {
  const obj = app.getSelectedObject();
  if (!obj) {
    panel.appendChild(el('div', { class: 'prop-hint' }, 'Aucun objet sélectionné. Cliquez sur un objet de la scène ou dans la liste à gauche.'));
    return;
  }
  panel.appendChild(el('div', { class: 'prop-hint' }, 'Sélection : ' + obj.name));
  renderTransformSection(app, panel, obj);
  if (obj.kind === 'primitive' && obj.params) renderPrimitiveSection(app, panel, obj);
  if (obj.kind === 'character') renderCharacterSections(app, panel, obj);
  renderMaterialSection(app, panel, obj);
  const { group, body } = propGroup('Actions', false);
  panel.appendChild(group);
  buttonRow(app, body, [
    { label: 'Dupliquer', onClick: () => applyToSelected(app, 'Duplication', (o) => { const c = duplicateObject(app, o); return !!c; }) },
    { label: 'Miroir', onClick: () => applyToSelected(app, 'Symétrie', (o) => { const c = mirrorObject(app, o); return !!c; }) }
  ]);
  buttonRow(app, body, [
    {
      label: 'Supprimer', danger: true, onClick: () => {
        confirmDialog('Supprimer ?', 'Voulez-vous vraiment supprimer « ' + obj.name + ' » ?', 'Supprimer', () => deleteSelected(app));
      }
    }
  ]);
}

function renderBoneSection(app: App, panel: HTMLElement): void {
  const bone = app.getSelectedBone();
  if (!bone) return;
  const { group, body } = propGroup('Os sélectionné : ' + bone.name);
  panel.appendChild(group);
  buttonRow(app, body, [
    {
      label: 'Ajouter un os enfant', primary: true, onClick: () => {
        const created = addBone(app, bone, 'Os');
        if (created) { app.selectBone(app.selection[0], created.name); app.ui?.refreshProperties(); }
        else toast("Impossible d'ajouter un os ici.", 'error');
      }
    },
    {
      label: 'Supprimer cet os', danger: true, onClick: () => {
        if (!removeBone(app, bone)) { toast('Cet os ne peut pas être supprimé (racine ou os avec enfants).', 'error'); return; }
        app.selectedBone = null;
        app.emitChange();
      }
    }
  ]);
  body.appendChild(el('div', { class: 'prop-hint' }, "Déplacez ou faites tourner l'os avec les flèches, puis ajoutez une clé ◆ dans la timeline."));
}

function renderRigSection(app: App, panel: HTMLElement, obj: NObject): void {
  const rig = obj.skeletonRig!;
  const rigExt = rig as typeof rig & { update?: () => void; setProxiesVisible?: (v: boolean) => void };
  const { group, body } = propGroup('Squelette');
  const showBtn = el('button', { class: 'prop-btn' }, rig.helper.visible ? 'Masquer le squelette' : 'Afficher le squelette') as HTMLButtonElement;
  showBtn.style.width = '100%';
  showBtn.addEventListener('click', () => {
    rig.helper.visible = !rig.helper.visible;
    rigExt.setProxiesVisible?.(rig.helper.visible);
    showBtn.textContent = rig.helper.visible ? 'Masquer le squelette' : 'Afficher le squelette';
  });
  body.appendChild(showBtn);
  panel.appendChild(group);
  buttonRow(app, body, [
    {
      label: 'Réinitialiser les poids', onClick: () => {
        if (!resetBoneWeights(app)) toast('Réinitialisation impossible.', 'error');
        else { toast('Poids recalculés automatiquement.', 'success'); refreshWeightViz(app); }
      }
    }
  ]);

  const paintSection = propGroup('Peinture des poids', false);
  const mkPaintBtn = (m: typeof paintMode, label: string) => {
    const b = el('button', { class: 'prop-btn' + (paintMode === m && app.activeTool === 'paintWeights' ? ' primary' : '') }, label) as HTMLButtonElement;
    b.style.flex = '1';
    b.addEventListener('click', () => {
      paintMode = m;
      setActiveTool(app, 'paintWeights', currentSculpt!);
      app.ui?.refreshProperties();
    });
    return b;
  };
  const row = el('div', { class: 'prop-row' });
  row.appendChild(mkPaintBtn('renforcer', 'Renforcer'));
  row.appendChild(mkPaintBtn('reduire', 'Réduire'));
  row.appendChild(mkPaintBtn('lisser', 'Lisser'));
  paintSection.body.appendChild(row);
  paintSection.body.appendChild(sliderRow('Taille du pinceau', 0.05, 1.5, 0.05, weightRadius, (v) => { weightRadius = v; }));
  paintSection.body.appendChild(el('div', { class: 'prop-hint' }, "Sélectionnez un os (losange), choisissez Renforcer / Réduire / Lisser, puis peignez sur le modèle. Les zones rouges sont fortement influencées par l'os sélectionné."));
  panel.appendChild(paintSection.group);
}

function renderFacialSection(app: App, panel: HTMLElement): void {
  const values = getMorphValues(app);
  const { group, body } = propGroup('Expressions du visage', false);
  CHARACTER_MORPHS.forEach((name, i) => {
    body.appendChild(sliderRow(name, -1, 1, 0.02, values[i] ?? 0, (v) => setMorph(app, i, v)));
  });
  const row = el('div', { class: 'prop-row', style: 'flex-wrap: wrap; gap: 4px;' });
  EXPRESSIONS.forEach((exp) => {
    const b = el('button', { class: 'prop-btn', 'data-tt-name': exp.name, 'data-tt-desc': 'Applique cette expression au visage.' }, exp.name) as HTMLButtonElement;
    b.style.flex = '1 1 30%';
    b.addEventListener('click', () => setExpression(app, exp.values));
    row.appendChild(b);
  });
  body.appendChild(row);
  const keyBtn = el('button', { class: 'prop-btn primary' }, "◆ Créer une clé d'expression à l'instant actuel") as HTMLButtonElement;
  keyBtn.style.width = '100%';
  keyBtn.addEventListener('click', () => {
    if (!addFacialKey(app)) toast("Créez d'abord une animation dans la timeline (bouton « + Animation »).", 'error');
    else { toast("Expression enregistrée comme clé d'animation.", 'success'); app.ui?.refreshTimeline(); }
  });
  body.appendChild(keyBtn);
  panel.appendChild(group);
}

function renderMechanicalSection(app: App, panel: HTMLElement, obj: NObject): void {
  if (obj.skeletonRig) return;
  const { group, body } = propGroup('Mouvement mécanique', false);
  const mode = el('select', {},
    el('option', { value: 'rotation' }, 'Rotation continue'),
    el('option', { value: 'oscillation' }, 'Oscillation (aller-retour)'),
    el('option', { value: 'translation' }, 'Translation (aller-retour)')
  ) as HTMLSelectElement;
  const axis = el('select', {},
    el('option', { value: 'x' }, 'Axe X'),
    el('option', { value: 'y' }, 'Axe Y (vertical)'),
    el('option', { value: 'z' }, 'Axe Z')
  ) as HTMLSelectElement;
  const amount = el('input', { type: 'number', step: '0.1', value: '6.28' }) as HTMLInputElement;
  const duration = el('input', { type: 'number', step: '0.5', min: '0.5', value: '4' }) as HTMLInputElement;
  const row = (label: string, node: HTMLElement) => el('div', { class: 'prop-row' }, el('label', {}, label), node);
  body.append(row('Type', mode), row('Axe', axis), row('Amplitude', amount), row('Durée (s)', duration));
  const btn = el('button', { class: 'prop-btn primary' }, 'Créer ce mouvement') as HTMLButtonElement;
  btn.style.width = '100%';
  btn.addEventListener('click', () => {
    const clip = buildMechanicalClip(
      obj.root.name,
      { position: obj.root.position.clone(), quaternion: obj.root.quaternion.clone() },
      mode.value as 'rotation' | 'oscillation' | 'translation',
      axis.value as 'x' | 'y' | 'z',
      parseFloat(amount.value) || 1,
      parseFloat(duration.value) || 4
    );
    app.clips.push(clip);
    app.activeClipIndex = app.clips.length - 1;
    app.timeline.bindAction();
    app.pushHistory('Mouvement mécanique : ' + obj.name);
    app.ui?.refreshTimeline();
    toast('Mouvement créé. Lancez-le avec ▶ dans la timeline.', 'success');
  });
  body.appendChild(btn);
  panel.appendChild(group);
}

function renderEasyAnimSection(app: App, panel: HTMLElement): void {
  const { group, body } = propGroup('Animation en 3 étapes');
  body.appendChild(el('div', { class: 'prop-hint' }, "1. Placez votre objet/os en pose de départ et cliquez « Pose de départ ». 2. Placez la pose d'arrivée et cliquez « Pose d'arrivée ». 3. Cliquez « Générer l'animation »."));
  const btnA = el('button', { class: 'prop-btn' + (poseA ? ' primary' : '') }, poseA ? '✓ Pose de départ enregistrée' : '1. Enregistrer la pose de départ') as HTMLButtonElement;
  const btnB = el('button', { class: 'prop-btn' + (poseB ? ' primary' : '') }, poseB ? "✓ Pose d'arrivée enregistrée" : "2. Enregistrer la pose d'arrivée") as HTMLButtonElement;
  const btnG = el('button', { class: 'prop-btn primary' }, "3. Générer l'animation") as HTMLButtonElement;
  [btnA, btnB, btnG].forEach((b) => { b.style.width = '100%'; b.style.marginBottom = '4px'; });
  btnA.addEventListener('click', () => {
    if (!app.getSelectedObject()) { toast("Sélectionnez d'abord l'objet à animer.", 'error'); return; }
    poseA = capturePose(app);
    toast('Pose de départ enregistrée.', 'success');
    app.ui?.refreshProperties();
  });
  btnB.addEventListener('click', () => {
    if (!poseA) { toast("Enregistrez d'abord la pose de départ (étape 1).", 'error'); return; }
    poseB = capturePose(app);
    toast("Pose d'arrivée enregistrée.", 'success');
    app.ui?.refreshProperties();
  });
  btnG.addEventListener('click', () => {
    if (!poseA || !poseB) { toast('Enregistrez les deux poses (étapes 1 et 2) avant de générer.', 'error'); return; }
    const clip = generateTwoPoseClip('Mon animation', poseA, poseB, app.timeline.activeClip ? app.timeline.activeClip.duration : 4);
    app.clips.push(clip);
    app.activeClipIndex = app.clips.length - 1;
    app.timeline.bindAction();
    app.pushHistory('Animation 3 étapes');
    poseA = null;
    poseB = null;
    app.ui?.refreshTimeline();
    app.ui?.refreshProperties();
    toast('Animation générée ! Lancez-la avec ▶.', 'success');
  });
  body.append(btnA, btnB, btnG);
  panel.appendChild(group);
}

function renderAnimationProperties(app: App, panel: HTMLElement): void {
  const obj = app.getSelectedObject();
  if (!obj) {
    panel.appendChild(el('div', { class: 'prop-hint' }, "Sélectionnez un objet ou un personnage pour l'animer. Les losanges verts sont les os."));
    return;
  }
  if (app.selectedBone) {
    renderBoneSection(app, panel);
  } else if (!obj.mesh) {
    panel.appendChild(el('div', { class: 'prop-hint' }, "Cet objet n'a pas de maillage animable."));
    return;
  } else if (!obj.skeletonRig) {
    const { group, body } = propGroup('Préparation');
    const btn = el('button', { class: 'prop-btn primary' }, "Préparer cet objet pour l'animation") as HTMLButtonElement;
    btn.style.width = '100%';
    btn.addEventListener('click', () => prepareSelected(app));
    body.appendChild(btn);
    body.appendChild(el('div', { class: 'prop-hint' }, 'Le logiciel analyse le modèle, crée un squelette adapté et calcule les influences des os (skinning) pour une déformation réelle.'));
    panel.appendChild(group);
  } else {
    renderRigSection(app, panel, obj);
  }
  renderEasyAnimSection(app, panel);
  if (obj.kind === 'character' && obj.mesh) {
    const sk = obj.mesh as THREE.SkinnedMesh;
    if (sk.morphTargetInfluences && sk.morphTargetInfluences.length > 0) renderFacialSection(app, panel);
  }
  renderMechanicalSection(app, panel, obj);
}

function refreshProperties(app: App): void {
  const panel = document.getElementById('properties')!;
  panel.innerHTML = '';
  if (app.mode === 'animation') renderAnimationProperties(app, panel);
  else renderConstructionProperties(app, panel);
}

function refreshHistory(app: App): void {
  const strip = document.getElementById('history-strip')!;
  strip.innerHTML = '';
  if (app.history.length === 0) return;
  app.history.forEach((h, i) => {
    const chip = el('button', { class: 'history-chip' + (i === app.historyIndex ? ' current' : ''), title: h.label });
    chip.textContent = h.label.length > 16 ? h.label.slice(0, 15) + '…' : h.label;
    chip.addEventListener('click', () => app.jumpTo(i));
    strip.appendChild(chip);
  });
}

const PAD_L = 110;
let draggingKey: { trackName: string; fromTime: number } | null = null;
let scrubbing = false;

function drawTimeline(app: App): void {
  const canvas = document.getElementById('timeline-canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const track = canvas.parentElement!;
  const w = track.clientWidth;
  const h = track.clientHeight;
  if (w <= 0) return;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#1c2029';
  ctx.fillRect(0, 0, w, h);

  const clip = app.timeline.activeClip;
  const duration = clip ? clip.duration : 4;
  const tw = w - PAD_L - 12;
  const xOf = (t: number) => PAD_L + (t / duration) * tw;

  ctx.fillStyle = '#232833';
  ctx.fillRect(0, 0, w, 18);
  ctx.font = '10px sans-serif';
  const step = duration > 20 ? 5 : duration > 8 ? 2 : duration > 3 ? 1 : 0.5;
  for (let t = 0; t <= duration + 1e-6; t += step) {
    const x = xOf(t);
    ctx.strokeStyle = '#2e3442';
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x, h);
    ctx.stroke();
    ctx.fillStyle = '#8a92a3';
    ctx.fillText(t.toFixed(step < 1 ? 1 : 0) + 's', x + 3, 11);
  }

  const tracks = app.timeline.getSelectedTargetTracks().slice(0, 5);
  tracks.forEach((tr, i) => {
    const y = 28 + i * 12;
    ctx.strokeStyle = '#262c38';
    ctx.beginPath();
    ctx.moveTo(PAD_L, y + 5);
    ctx.lineTo(w - 12, y + 5);
    ctx.stroke();
    ctx.fillStyle = '#6d7688';
    ctx.fillText(tr.track.name, 4, y + 8);
    const seen = new Set<number>();
    tr.times.forEach((t) => {
      const key = Math.round(t * 1000);
      if (seen.has(key)) return;
      seen.add(key);
      const x = xOf(t);
      ctx.fillStyle = '#ffb454';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 4.5, y + 5);
      ctx.lineTo(x, y + 10);
      ctx.lineTo(x - 4.5, y + 5);
      ctx.closePath();
      ctx.fill();
    });
  });
  if (tracks.length === 0) {
    ctx.fillStyle = '#596174';
    ctx.fillText("Sélectionnez un objet ou un os, puis cliquez sur ◆ Clé pour poser des points d'animation.", 8, 40);
  }

  const px = xOf(app.timeline.time);
  ctx.strokeStyle = '#7c5cff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px, 0);
  ctx.lineTo(px, h);
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = '#7c5cff';
  ctx.beginPath();
  ctx.moveTo(px - 5, 0);
  ctx.lineTo(px + 5, 0);
  ctx.lineTo(px, 7);
  ctx.closePath();
  ctx.fill();
}

function timeFromX(canvas: HTMLCanvasElement, clientX: number, duration: number): number {
  const rect = canvas.getBoundingClientRect();
  const tw = rect.width - PAD_L - 12;
  const t = ((clientX - rect.left - PAD_L) / tw) * duration;
  return THREE.MathUtils.clamp(t, 0, duration);
}

function updatePlayGlyph(app: App): void {
  const playBtn = document.getElementById('tl-play');
  if (playBtn) playBtn.textContent = app.timeline.playing ? '⏸' : '▶';
}

function wireTimeline(app: App): void {
  document.getElementById('tl-play')!.addEventListener('click', () => {
    if (app.timeline.playing) app.timeline.pause();
    else app.timeline.play();
    updatePlayGlyph(app);
  });
  document.getElementById('tl-stop')!.addEventListener('click', () => {
    app.timeline.stop();
    updatePlayGlyph(app);
    drawTimeline(app);
  });
  const durationInput = document.getElementById('tl-duration') as HTMLInputElement;
  durationInput.addEventListener('change', () => {
    app.timeline.setDuration(parseFloat(durationInput.value) || 4);
    drawTimeline(app);
  });
  document.getElementById('tl-addkey')!.addEventListener('click', () => {
    if (!app.timeline.addKeyForSelection()) { toast('Sélectionnez un objet ou un os, et créez une animation (+ Animation).', 'error'); return; }
    toast("Clé d'animation ajoutée à " + app.timeline.time.toFixed(2) + ' s.', 'success');
    drawTimeline(app);
  });
  document.getElementById('tl-delkey')!.addEventListener('click', () => {
    if (!app.timeline.deleteNearestKeyForSelection()) toast("Aucune clé à supprimer près de l'instant actuel.", 'error');
    else drawTimeline(app);
  });
  document.getElementById('tl-newclip')!.addEventListener('click', () => {
    const input = el('input', { type: 'text', value: 'Mon animation', placeholder: "Nom de l'animation" }) as HTMLInputElement;
    const content = el('div', {},
      el('h2', {}, 'Nouvelle animation'),
      el('div', { class: 'dialog-sub' }, 'Donnez un nom à votre animation (marche, saut, ouverture de porte…).'),
      el('div', { class: 'dlg-row' }, el('label', {}, 'Nom'), input),
      el('div', { class: 'dialog-actions' },
        el('button', { class: 'dlg-btn' }, 'Annuler'),
        el('button', { class: 'dlg-btn primary' }, 'Créer')
      )
    );
    const buttons = content.querySelectorAll('button');
    buttons[0].addEventListener('click', () => closeDialog());
    buttons[1].addEventListener('click', () => {
      closeDialog();
      app.timeline.createClip(input.value.trim() || 'Animation');
      app.ui?.refreshTimeline();
      app.ui?.refreshProperties();
    });
    openDialog(content);
  });
  document.getElementById('tl-delclip')!.addEventListener('click', () => {
    if (!app.timeline.activeClip) return;
    confirmDialog("Supprimer l'animation ?", 'Supprimer définitivement « ' + app.timeline.activeClip.name + ' » ?', 'Supprimer', () => {
      app.timeline.deleteActiveClip();
      app.ui?.refreshTimeline();
    });
  });
  const clipSelect = document.getElementById('tl-clip-select') as HTMLSelectElement;
  clipSelect.addEventListener('change', () => {
    app.timeline.selectClip(parseInt(clipSelect.value, 10));
    drawTimeline(app);
  });

  const canvas = document.getElementById('timeline-canvas') as HTMLCanvasElement;
  canvas.addEventListener('pointerdown', (e) => {
    const clip = app.timeline.activeClip;
    if (!clip) return;
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    let best: { trackName: string; time: number } | null = null;
    let bestDist = 8;
    app.timeline.getSelectedTargetTracks().forEach((tr, i) => {
      const rowY = 28 + i * 12 + 5;
      if (Math.abs(y - rowY) > 9) return;
      tr.times.forEach((kt) => {
        const kx = PAD_L + (kt / clip.duration) * (rect.width - PAD_L - 12);
        const d = Math.abs(kx - (e.clientX - rect.left));
        if (d < bestDist) { bestDist = d; best = { trackName: tr.track.name, time: kt }; }
      });
    });
    const picked = best as { trackName: string; time: number } | null;
    if (picked) {
      draggingKey = { trackName: picked.trackName, fromTime: picked.time };
    } else {
      scrubbing = true;
      app.timeline.setTime(timeFromX(canvas, e.clientX, clip.duration));
      updatePlayGlyph(app);
    }
    drawTimeline(app);
  });
  canvas.addEventListener('pointermove', (e) => {
    const clip = app.timeline.activeClip;
    if (!clip) return;
    if (draggingKey) {
      const t = timeFromX(canvas, e.clientX, clip.duration);
      app.timeline.moveNearestKey(draggingKey.trackName, draggingKey.fromTime, t);
      draggingKey.fromTime = t;
      app.timeline.setTime(t);
      drawTimeline(app);
    } else if (scrubbing) {
      app.timeline.setTime(timeFromX(canvas, e.clientX, clip.duration));
      drawTimeline(app);
    }
  });
  window.addEventListener('pointerup', () => { draggingKey = null; scrubbing = false; });
}

function refreshTimeline(app: App): void {
  const select = document.getElementById('tl-clip-select') as HTMLSelectElement;
  select.innerHTML = '';
  app.clips.forEach((c, i) => {
    const opt = el('option', { value: String(i) }, c.name);
    if (i === app.activeClipIndex) opt.setAttribute('selected', 'selected');
    select.appendChild(opt);
  });
  const durationInput = document.getElementById('tl-duration') as HTMLInputElement;
  durationInput.value = String(app.timeline.activeClip ? app.timeline.activeClip.duration : 4);
  drawTimeline(app);
  updatePlayGlyph(app);
}

let brushSizeInput: HTMLInputElement | null = null;
let brushStrengthInput: HTMLInputElement | null = null;
let brushNameLabel: HTMLElement | null = null;

function buildBrushHud(sculpt: SculptEngineRef): void {
  const hud = document.getElementById('brush-hud')!;
  hud.innerHTML = '';
  brushNameLabel = el('span', { class: 'bh-val', style: 'font-weight: 700; color: var(--accent-2);' }, 'Pinceau');
  const size = el('input', { type: 'range', min: '0.05', max: '1.5', step: '0.05', value: String(sculpt.settings.size) }) as HTMLInputElement;
  const sizeVal = el('span', { class: 'bh-val' }, sculpt.settings.size.toFixed(2));
  size.addEventListener('input', () => { sculpt.settings.size = parseFloat(size.value); sizeVal.textContent = size.value; });
  const strength = el('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: String(sculpt.settings.strength) }) as HTMLInputElement;
  const strengthVal = el('span', { class: 'bh-val' }, sculpt.settings.strength.toFixed(2));
  strength.addEventListener('input', () => { sculpt.settings.strength = parseFloat(strength.value); strengthVal.textContent = strength.value; });
  const mkCheck = (label: string, key: 'symX' | 'symY' | 'symZ') => {
    const cb = el('input', { type: 'checkbox' }) as HTMLInputElement;
    if (sculpt.settings[key]) cb.setAttribute('checked', 'checked');
    cb.addEventListener('change', () => { sculpt.settings[key] = cb.checked; });
    return el('label', { class: 'bh-check' }, cb, label);
  };
  hud.append(
    brushNameLabel,
    el('label', {}, 'Taille ', size, sizeVal),
    el('label', {}, 'Intensité ', strength, strengthVal),
    mkCheck('Sym. X', 'symX'),
    mkCheck('Sym. Y', 'symY'),
    mkCheck('Sym. Z', 'symZ')
  );
  brushSizeInput = size;
  brushStrengthInput = strength;
}

function updateBrushHud(sculpt: SculptEngineRef): void {
  if (!brushNameLabel) return;
  const info = BRUSH_LABELS[sculpt.settings.brush as BrushId];
  brushNameLabel.textContent = info ? info.name : 'Pinceau';
  if (brushSizeInput) brushSizeInput.value = String(sculpt.settings.size);
  if (brushStrengthInput) brushStrengthInput.value = String(sculpt.settings.strength);
}

function updateProjectTitle(app: App): void {
  const elName = document.getElementById('project-name');
  if (elName) elName.textContent = app.projectName + (app.dirty ? ' •' : '');
}

function setModeUI(app: App, sculpt: SculptEngineRef): void {
  document.getElementById('mode-construction')!.classList.toggle('active', app.mode === 'construction');
  document.getElementById('mode-animation')!.classList.toggle('active', app.mode === 'animation');
  const sub = document.getElementById('submode-switch');
  if (sub) sub.style.display = app.mode === 'construction' ? 'flex' : 'none';
  document.getElementById('timeline-panel')!.classList.toggle('hidden', app.mode !== 'animation');
  document.getElementById('brush-hud')!.classList.toggle('hidden', !(app.mode === 'construction' && app.submode === 'sculpter'));
  renderToolbar(app, sculpt);
  setDefaultStatus(app);
  refreshProperties(app);
  if (app.mode !== 'animation') clearWeightViz();
  const bC = document.querySelectorAll('#submode-switch .mode-btn');
  bC.forEach((b, i) => { (b as HTMLElement).classList.toggle('active', (i === 0) === (app.submode === 'construire')); });
}

function wireTopBar(app: App, sculpt: SculptEngineRef): void {
  document.getElementById('mode-construction')!.addEventListener('click', () => {
    app.setMode('construction');
    app.setSubmode('construire');
    setModeUI(app, sculpt);
  });
  document.getElementById('mode-animation')!.addEventListener('click', () => {
    app.setMode('animation');
    setModeUI(app, sculpt);
  });

  const subSwitch = el('div', { id: 'submode-switch', style: 'display: flex; gap: 4px; margin-left: 8px;' });
  const mkSub = (id: string, label: string) => {
    const b = el('button', { class: 'mode-btn' }, label) as HTMLButtonElement;
    b.addEventListener('click', () => {
      app.setSubmode(id as 'construire' | 'sculpter');
      setModeUI(app, sculpt);
    });
    return b;
  };
  subSwitch.append(mkSub('construire', 'Construire'), mkSub('sculpter', 'Sculpter'));
  document.getElementById('mode-switch')!.after(subSwitch);

  const projectName = el('span', { id: 'project-name' }, app.projectName);
  document.querySelector('.top-spacer')!.before(projectName);

  document.getElementById('btn-save')!.addEventListener('click', async () => {
    const name = await saveProject(app, false);
    if (name) { toast('Projet enregistré : ' + name, 'success'); updateProjectTitle(app); }
  });
  document.getElementById('btn-export')!.addEventListener('click', () => exportDialog(app));
  document.getElementById('btn-help')!.addEventListener('click', () => startTutorial(app, true));

  const syncSub = () => {
    const btns = document.querySelectorAll('#submode-switch .mode-btn');
    btns.forEach((b, i) => { (b as HTMLElement).classList.toggle('active', (i === 0) === (app.submode === 'construire')); });
  };
  app.onChange(syncSub);
  syncSub();
}

function setupTooltips(): void {
  const tip = el('div', { id: 'tooltip', class: 'hidden' });
  document.body.appendChild(tip);
  document.addEventListener('mouseover', (e) => {
    const target = (e.target as HTMLElement).closest('[data-tt-name]') as HTMLElement | null;
    if (!target) { tip.classList.add('hidden'); return; }
    const name = target.dataset['ttName'] || '';
    const desc = target.dataset['ttDesc'] || '';
    tip.innerHTML = '<div class="tt-name"></div><div class="tt-desc"></div>';
    (tip.querySelector('.tt-name') as HTMLElement).textContent = name;
    (tip.querySelector('.tt-desc') as HTMLElement).textContent = desc;
    tip.classList.remove('hidden');
    const rect = target.getBoundingClientRect();
    let left = rect.left;
    if (left + 260 > window.innerWidth) left = Math.max(8, window.innerWidth - 265);
    tip.style.left = left + 'px';
    tip.style.top = Math.max(8, rect.bottom + 6) + 'px';
  });
}

function wireKeyboard(app: App, sculpt: SculptEngineRef): void {
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (app.selection.length > 0) deleteSelected(app);
    } else if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      app.undo();
    } else if (ctrl && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
      app.redo();
    } else if (ctrl && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      applyToSelected(app, 'Duplication', (o) => { const c = duplicateObject(app, o); return !!c; });
    } else if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveProject(app, false).then((n) => { if (n) { toast('Projet enregistré : ' + n, 'success'); updateProjectTitle(app); } });
    } else if (!ctrl && e.key.toLowerCase() === 'g') {
      setActiveTool(app, 'move', sculpt);
    } else if (!ctrl && e.key.toLowerCase() === 'r') {
      setActiveTool(app, 'rotate', sculpt);
    } else if (!ctrl && e.key.toLowerCase() === 's') {
      setActiveTool(app, 'scale', sculpt);
    } else if (!ctrl && e.key.toLowerCase() === 'f') {
      frameSelection(app);
    } else if (ctrl && e.key.toLowerCase() === 'c') {
      if (app.selection.length > 0) {
        clipboardIds = [...app.selection];
        toast(app.selection.length + ' objet(s) copié(s). Collez avec Ctrl+V.', 'info');
      }
    } else if (ctrl && e.key.toLowerCase() === 'v') {
      if (clipboardIds.length === 0) {
        toast("Presse-papiers vide : copiez d'abord avec Ctrl+C.", 'error');
      } else {
        app.beginHistoryBatch();
        try {
          for (const id of clipboardIds) {
            const o = app.objects.get(id);
            if (o) duplicateObject(app, o);
          }
        } finally {
          app.endHistoryBatch();
        }
        app.pushHistory('Collage');
        app.ui?.refreshProperties();
      }
    } else if (ctrl && e.key.toLowerCase() === 'a') {
      e.preventDefault();
      app.setSelection(Array.from(app.objects.keys()));
      if (app.objects.size > 0) toast('Tout est sélectionné (violet = un objet, vert = plusieurs).', 'info');
    } else if (e.key === '[' || e.key === ']') {
      const f = e.key === '[' ? 0.85 : 1.18;
      sculpt.settings.size = Math.min(1.5, Math.max(0.05, sculpt.settings.size * f));
      app.ui?.updateBrushHud();
    } else if (e.key === 'Escape') {
      closeDialog();
      app.clearSelection();
    }
  });
}

function wireMenus(app: App): void {
  const api = (window as unknown as {
    nova?: {
      onMenu(channel: string, handler: (payload?: unknown) => void): void;
      autosaveRead(): Promise<string | null>;
      autosaveClear(): Promise<boolean>;
    };
  }).nova;
  if (!api) return;
  api.onMenu('menu:new-project', () => {
    const go = () => { newProject(app); app.ui?.refreshTimeline(); app.ui?.refreshProperties(); updateProjectTitle(app); };
    if (app.objects.size === 0) go();
    else confirmDialog('Nouveau projet', 'La scène actuelle sera remplacée. Continuer ?', 'Nouveau projet', go);
  });
  api.onMenu('menu:open-project', () => openProjectDialog(app).then((ok) => { if (ok) { app.ui?.refreshTimeline(); updateProjectTitle(app); toast('Projet ouvert.', 'success'); } }));
  api.onMenu('menu:save', () => saveProject(app, false).then((n) => { if (n) { toast('Projet enregistré.', 'success'); updateProjectTitle(app); } }));
  api.onMenu('menu:save-as', () => saveProject(app, true).then((n) => { if (n) { toast('Projet enregistré sous : ' + n, 'success'); updateProjectTitle(app); } }));
  api.onMenu('menu:export', () => exportDialog(app));
  api.onMenu('menu:undo', () => app.undo());
  api.onMenu('menu:redo', () => app.redo());
  api.onMenu('menu:view', (payload) => {
    const v = payload as string;
    if (v === 'front' || v === 'back' || v === 'side' || v === 'top' || v === 'center') app.setView(v);
  });
  api.onMenu('menu:tutorial', () => startTutorial(app, true));
  api.onMenu('menu:about', () => toast('NOVA 3D — création 3D simple et professionnelle.', 'info'));
  api.onMenu('app:closing', () => { /* l'autosave périodique suffit en v1 */ });
}

function wireAutosaveRecovery(app: App): void {
  const api = (window as unknown as {
    nova?: { autosaveRead(): Promise<string | null>; autosaveClear(): Promise<boolean> };
  }).nova;
  if (!api) return;
  api.autosaveRead().then((content) => {
    api.autosaveClear();
    if (!content) {
      showWelcome(app);
      return;
    }
    const box = el('div', {},
      el('h2', {}, 'Récupération automatique'),
      el('div', { class: 'dialog-sub' }, 'Une sauvegarde automatique effectuée avant une fermeture inattendue a été trouvée. Voulez-vous la récupérer ?'),
      el('div', { class: 'dialog-actions' },
        el('button', { class: 'dlg-btn' }, 'Recommencer à zéro'),
        el('button', { class: 'dlg-btn primary' }, 'Récupérer')
      )
    );
    const buttons = box.querySelectorAll('button');
    buttons[0].addEventListener('click', () => closeDialog());
    buttons[1].addEventListener('click', () => {
      closeDialog();
      try {
        loadDocument(app, JSON.parse(content));
        app.ui?.refreshTimeline();
        updateProjectTitle(app);
        toast('Sauvegarde automatique récupérée.', 'success');
      } catch {
        toast('Impossible de récupérer la sauvegarde.', 'error');
      }
    });
    openDialog(box, false);
  });
}

function wireDragDrop(app: App): void {
  const wrap = document.getElementById('viewport-wrap')!;
  const hint = document.getElementById('drop-hint')!;
  wrap.addEventListener('dragover', (e) => {
    e.preventDefault();
    hint.classList.remove('hidden');
  });
  wrap.addEventListener('dragleave', () => hint.classList.add('hidden'));
  wrap.addEventListener('drop', async (e) => {
    e.preventDefault();
    hint.classList.add('hidden');
    const file = e.dataTransfer?.files?.[0];
    if (!file) {
      const matId = e.dataTransfer?.getData('text/nova-material');
      if (matId && app.getSelectedObject()) {
        applyMaterialToObject(app, app.getSelectedObject()!, matId);
        app.pushHistory('Matériau appliqué');
        app.ui?.refreshProperties();
      }
      return;
    }
    const data = await file.arrayBuffer();
    try {
      const obj = await importFile(app, data, file.name);
      if (obj) { app.select(obj.id); app.pushHistory('Importation : ' + file.name); toast(file.name + ' importé.', 'success'); }
    } catch (err) {
      toast('Importation impossible : ' + (err instanceof Error ? err.message : 'format non reconnu.'), 'error');
    }
  });
}

function wireViewButtons(app: App): void {
  document.querySelectorAll('#view-buttons button').forEach((b) => {
    b.addEventListener('click', () => {
      const v = (b as HTMLElement).dataset['view'];
      if (v === 'front' || v === 'back' || v === 'side' || v === 'top' || v === 'center') app.setView(v);
    });
  });
}

function findNovaId(o: THREE.Object3D): string | undefined {
  let cur: THREE.Object3D | null = o;
  while (cur) {
    const id = cur.userData['novaId'] as string | undefined;
    if (id) return id;
    cur = cur.parent;
  }
  return undefined;
}

export function registerPointerTools(app: App, sculptEngine: SculptEngineRef): void {
  app.pointerDownHandlers.push((info) => {
    if (app.mode !== 'animation') return false;
    if (app.activeTool === 'paintWeights') {
      const { hits } = app.raycastFromEvent(info.event);
      const hit = hits.find((h) => {
        const id = findNovaId(h.object);
        return !!id && app.selection.includes(id);
      });
      if (!hit) return false;
      painting = true;
      paintOnSelection(app, hit.point, weightRadius, paintMode, app.getSelectedBone()?.name || null);
      return true;
    }
    const { raycaster } = app.raycastFromEvent(info.event);
    const proxyGroups: THREE.Object3D[] = [];
    app.objects.forEach((o) => {
      const rigExt = o.skeletonRig as (typeof o.skeletonRig & { proxyGroup?: THREE.Object3D }) | undefined;
      if (o.skeletonRig && rigExt && rigExt.proxyGroup) proxyGroups.push(rigExt.proxyGroup);
    });
    if (proxyGroups.length === 0) return false;
    const hits = raycaster.intersectObjects(proxyGroups, true);
    for (const hit of hits) {
      if (!hit.object.userData['isBoneProxy']) continue;
      const boneName = hit.object.userData['boneName'] as string;
      let ownerId: string | null = null;
      app.objects.forEach((o) => {
        const rigExt = o.skeletonRig as (typeof o.skeletonRig & { proxyGroup?: THREE.Object3D }) | undefined;
        if (o.skeletonRig && rigExt && rigExt.proxyGroup && rigExt.proxyGroup === hit.object.parent) ownerId = o.id;
      });
      if (!ownerId) continue;
      app.objects.forEach((o) => {
        o.skeletonRig?.proxies.forEach((p) => { p.userData['boneSelected'] = false; });
      });
      hit.object.userData['boneSelected'] = true;
      app.selectBone(ownerId, boneName);
      app.ui?.refreshProperties();
      refreshWeightViz(app);
      setDefaultStatus(app);
      return true;
    }
    return false;
  });

  app.pointerDownHandlers.push((info) => {
    if (app.mode !== 'construction') return false;
    if (app.submode === 'sculpter') return sculptEngine.beginStroke(info);
    if (app.activeTool === 'editPoints') {
      const eo = editingObject();
      if (eo && !app.selection.includes(eo.id)) exitEditPoints();
      return handleEditDown(app, info);
    }
    if (app.activeTool !== 'extrude') return false;
    const { hits } = app.raycastFromEvent(info.event);
    for (const hit of hits) {
      const id = findNovaId(hit.object);
      if (!id) continue;
      const obj = app.objects.get(id);
      if (!obj) continue;
      if (hit.faceIndex === undefined || hit.faceIndex === null) continue;
      const mesh = hit.object as THREE.Mesh;
      if (!(mesh instanceof THREE.Mesh) || !mesh.geometry) continue;
      const groups = computeFaceGroups(mesh.geometry);
      const group = findGroupAtFace(groups, hit.faceIndex);
      if (!group) continue;
      const q = new THREE.Quaternion();
      mesh.getWorldQuaternion(q);
      const worldNormal = group.normal.clone().applyQuaternion(q).normalize();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(worldNormal, hit.point);
      extrudeSession = {
        obj,
        mesh,
        baseGeo: mesh.geometry,
        group,
        plane,
        worldNormal,
        startPoint: hit.point.clone(),
        extruded: null
      };
      setDefaultStatus(app);
      return true;
    }
    return false;
  });

  app.pointerMoveHandlers.push((info) => {
    if (app.mode === 'animation' && app.activeTool === 'paintWeights' && painting) {
      const { hits } = app.raycastFromEvent(info.event);
      const hit = hits.find((h) => {
        const id = findNovaId(h.object);
        return !!id && app.selection.includes(id);
      });
      if (hit) paintOnSelection(app, hit.point, weightRadius, paintMode, app.getSelectedBone()?.name || null);
      return true;
    }
    if (app.mode === 'construction' && app.submode === 'sculpter') return sculptEngine.moveStroke(info);
    if (app.mode === 'construction' && handleEditMove(app, info)) return true;
    if (extrudeSession) {
      const { raycaster } = app.raycastFromEvent(info.event);
      const p = new THREE.Vector3();
      if (!raycaster.ray.intersectPlane(extrudeSession.plane, p)) return true;
      const dist = p.clone().sub(extrudeSession.startPoint).dot(extrudeSession.worldNormal);
      const newGeo = extrudeFaceGroup(extrudeSession.baseGeo, extrudeSession.group, extrudeSession.group.normal, dist);
      if (extrudeSession.extruded) extrudeSession.extruded.dispose();
      extrudeSession.mesh.geometry = newGeo;
      extrudeSession.extruded = newGeo;
      return true;
    }
    return false;
  });

  app.pointerUpHandlers.push((info) => {
    if (app.mode === 'animation' && app.activeTool === 'paintWeights') {
      if (painting) {
        painting = false;
        app.pushHistory('Peinture des poids');
        refreshWeightViz(app);
        return true;
      }
      return false;
    }
    if (app.mode === 'construction' && app.submode === 'sculpter') return sculptEngine.endStroke();
    if (app.mode === 'construction' && handleEditUp(app)) return true;
    if (extrudeSession) {
      const s = extrudeSession;
      extrudeSession = null;
      if (s.obj.kind === 'primitive') s.obj.kind = 'editable';
      s.obj.params = null;
      s.baseGeo.dispose();
      app.markDirty();
      app.pushHistory('Extrusion de face');
      app.emitChange();
      return true;
    }
    return false;
  });
}

let currentSculpt: SculptEngineRef | null = null;

export function initUI(app: App, sculptEngine: SculptEngineRef): AppUI {
  currentSculpt = sculptEngine;
  buildBrushHud(sculptEngine);
  wireTopBar(app, sculptEngine);
  wireTimeline(app);
  wireKeyboard(app, sculptEngine);
  wireMenus(app);
  wireDragDrop(app);
  wireViewButtons(app);
  wireAutosaveRecovery(app);
  setupTooltips();
  startAutosave(app);

  app.frameCallbacks.push(() => {
    app.objects.forEach((o) => {
      if (!o.skeletonRig || !o.skeletonRig.helper.visible) return;
      const rigExt = o.skeletonRig as typeof o.skeletonRig & { update?: () => void };
      rigExt.update?.();
    });
    if (app.mode === 'animation') {
      const timeEl = document.getElementById('tl-time');
      if (timeEl) timeEl.textContent = app.timeline.time.toFixed(2) + ' s';
      drawTimeline(app);
    }
  });

  window.addEventListener('resize', () => {
    app.resize();
    if (app.mode === 'animation') drawTimeline(app);
  });

  setModeUI(app, sculptEngine);
  updateProjectTitle(app);
  refreshOutliner(app);
  refreshHistory(app);
  refreshTimeline(app);

  app.onChange(() => {
    updateProjectTitle(app);
    refreshOutliner(app);
  });

  return {
    refreshOutliner: () => refreshOutliner(app),
    refreshProperties: () => refreshProperties(app),
    refreshHistory: () => refreshHistory(app),
    setModeUI: () => setModeUI(app, sculptEngine),
    refreshTimeline: () => refreshTimeline(app),
    updateBrushHud: () => updateBrushHud(sculptEngine)
  };
}
