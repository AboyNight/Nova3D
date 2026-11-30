import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import { createPrimitive, rebuildPrimitive } from '../core/objects';
import { mergeSelected } from './modify';
import { applyMaterialToObject } from '../materials/materials';
import { createCharacter } from '../character/character';
import type { PrimitiveParams } from '../core/types';

export interface TemplateDef {
  id: string;
  label: string;
  desc: string;
  icon: string;
  emoji: string;
}

export const TEMPLATES: TemplateDef[] = [
  { id: 'personnage', label: 'Personnage', desc: 'Un humain complet, modifiable à droite (visage, cheveux, vêtements).', icon: 'character', emoji: '🧍' },
  { id: 'epee', label: 'Épée', desc: 'Une épée complète : lame, garde, manche. Un seul objet, prêt à sculpter.', icon: 'extrude', emoji: '⚔️' },
  { id: 'pistolet', label: 'Pistolet', desc: 'Un pistolet style science-fiction, en un seul objet.', icon: 'subtract', emoji: '🔫' },
  { id: 'voiture', label: 'Voiture', desc: 'Carrosserie, cabine vitrée, 4 roues et phares lumineux.', icon: 'roue', emoji: '🚗' },
  { id: 'robot', label: 'Robot', desc: 'Un robot articulé : torse, tête, bras, jambes, yeux lumineux.', icon: 'cube', emoji: '🤖' },
  { id: 'maison', label: 'Maison', desc: 'Murs, toit pointu, porte et fenêtres.', icon: 'plane', emoji: '🏠' },
  { id: 'arbre', label: 'Arbre', desc: 'Un tronc et un feuillage rond, idéal pour décorer.', icon: 'cylinder', emoji: '🌳' }
];

interface PartOpts {
  pos?: [number, number, number];
  scale?: [number, number, number];
  rot?: [number, number, number];
  material?: string;
  tint?: string;
  params?: Partial<PrimitiveParams>;
}

function part(app: App, shape: PrimitiveParams['shape'], opts: PartOpts = {}): NObject {
  const o = createPrimitive(app, shape);
  if (opts.params) {
    o.params = { ...(o.params as PrimitiveParams), ...opts.params };
    rebuildPrimitive(o);
  }
  if (opts.scale) o.root.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (opts.rot) o.root.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
  if (opts.pos) o.root.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
  if (opts.material) applyMaterialToObject(app, o, opts.material);
  if (opts.tint && o.mesh) {
    (o.mesh.material as THREE.MeshStandardMaterial).color.set(opts.tint);
  }
  o.root.updateWorldMatrix(true, false);
  return o;
}

function selectAll(app: App, parts: NObject[]): void {
  app.selection = parts.map((p) => p.id);
}

export function createTemplate(app: App, id: string): NObject | null {
  app.beginHistoryBatch();
  let main: NObject | null = null;
  try {
    switch (id) {
      case 'personnage':
        main = createCharacter(app);
        break;
      case 'epee':
        main = buildSword(app);
        break;
      case 'pistolet':
        main = buildPistol(app);
        break;
      case 'voiture':
        main = buildCar(app);
        break;
      case 'robot':
        main = buildRobot(app);
        break;
      case 'maison':
        main = buildHouse(app);
        break;
      case 'arbre':
        main = buildTree(app);
        break;
      default:
        main = null;
    }
  } finally {
    app.endHistoryBatch();
  }
  if (main) app.pushHistory('Modèle : ' + main.name);
  return main;
}

function buildSword(app: App): NObject {
  const parts = [
    part(app, 'cube', { pos: [0, 0.85, 0], scale: [0.09, 1.0, 0.2], material: 'metal' }),
    part(app, 'cone', { pos: [0, 1.475, 0], scale: [0.1, 0.208, 0.222], material: 'metal' }),
    part(app, 'cube', { pos: [0, 0.33, 0], scale: [0.55, 0.07, 0.16], material: 'metal' }),
    part(app, 'cylinder', { pos: [0, 0.155, 0], scale: [0.11, 0.25, 0.11], material: 'bois' }),
    part(app, 'sphere', { pos: [0, 0.02, 0], scale: [0.13, 0.13, 0.13], material: 'or' })
  ];
  selectAll(app, parts);
  const merged = mergeSelected(app);
  if (!merged) return parts[0];
  merged.name = app.uniqueName('Épée');
  return merged;
}

function buildPistol(app: App): NObject {
  const parts = [
    part(app, 'cube', { pos: [0, 0.35, 0], scale: [0.11, 0.1, 0.4], material: 'metal' }),
    part(app, 'cylinder', { pos: [0, 0.33, 0.28], scale: [0.085, 0.25, 0.085], rot: [Math.PI / 2, 0, 0], material: 'metal' }),
    part(app, 'cube', { pos: [0, 0.17, -0.08], scale: [0.1, 0.34, 0.13], rot: [-0.3, 0, 0], material: 'bois' }),
    part(app, 'torus', { pos: [0, 0.2, 0.12], scale: [0.1, 0.14, 0.1], material: 'metal' }),
    part(app, 'capsule', { pos: [0, 0.2, 0.12], scale: [0.06, 0.12, 0.06], rot: [-0.2, 0, 0], material: 'or' })
  ];
  selectAll(app, parts);
  const merged = mergeSelected(app);
  if (!merged) return parts[0];
  merged.name = app.uniqueName('Pistolet');
  return merged;
}

function buildCar(app: App): NObject {
  const body = part(app, 'cube', { pos: [0, 0.55, 0], scale: [1.1, 0.5, 2.2], tint: '#d9453e' });
  part(app, 'cube', { pos: [0, 1.0, -0.1], scale: [0.95, 0.45, 1.1], material: 'verre' });
  for (const wx of [-0.62, 0.62]) {
    for (const wz of [-0.72, 0.72]) {
      part(app, 'roue', { pos: [wx, 0.36, wz], scale: [0.6, 0.6, 0.6], rot: [0, Math.PI / 2, 0], material: 'caoutchouc' });
    }
  }
  part(app, 'sphere', { pos: [-0.35, 0.62, 1.1], scale: [0.1, 0.1, 0.1], material: 'néon' });
  part(app, 'sphere', { pos: [0.35, 0.62, 1.1], scale: [0.1, 0.1, 0.1], material: 'néon' });
  app.select(body.id);
  return body;
}

function buildRobot(app: App): NObject {
  const torso = part(app, 'cube', { pos: [0, 1.45, 0], scale: [0.8, 0.9, 0.5], material: 'metal' });
  part(app, 'cube', { pos: [0, 2.15, 0], scale: [0.45, 0.4, 0.45], material: 'metal' });
  part(app, 'sphere', { pos: [-0.1, 2.18, 0.24], scale: [0.09, 0.09, 0.09], material: 'néon' });
  part(app, 'sphere', { pos: [0.1, 2.18, 0.24], scale: [0.09, 0.09, 0.09], material: 'néon' });
  part(app, 'capsule', { pos: [-0.55, 1.5, 0], scale: [0.22, 0.3, 0.22], material: 'cuivre' });
  part(app, 'capsule', { pos: [0.55, 1.5, 0], scale: [0.22, 0.3, 0.22], material: 'cuivre' });
  part(app, 'cube', { pos: [-0.2, 0.48, 0], scale: [0.24, 0.95, 0.28], material: 'metal' });
  part(app, 'cube', { pos: [0.2, 0.48, 0], scale: [0.24, 0.95, 0.28], material: 'metal' });
  app.select(torso.id);
  return torso;
}

function buildHouse(app: App): NObject {
  const walls = part(app, 'cube', { pos: [0, 0.7, 0], scale: [2.4, 1.4, 2.0], material: 'ceramique' });
  part(app, 'cone', { pos: [0, 1.85, 0], scale: [3.8, 0.8, 3.2], rot: [0, Math.PI / 4, 0], params: { segments: 4 }, material: 'pierre' });
  part(app, 'cube', { pos: [0, 0.475, 1.0], scale: [0.5, 0.95, 0.1], material: 'bois' });
  part(app, 'cube', { pos: [-0.75, 0.85, 1.0], scale: [0.5, 0.5, 0.1], material: 'verre' });
  part(app, 'cube', { pos: [0.75, 0.85, 1.0], scale: [0.5, 0.5, 0.1], material: 'verre' });
  app.select(walls.id);
  return walls;
}

function buildTree(app: App): NObject {
  const trunk = part(app, 'cylinder', { pos: [0, 0.78, 0], scale: [0.28, 1.3, 0.28], material: 'bois' });
  part(app, 'sphere', { pos: [0, 2.1, 0], scale: [1.1, 1.0, 1.1], tint: '#3e8f4a' });
  part(app, 'sphere', { pos: [0.5, 1.75, 0.15], scale: [0.8, 0.7, 0.8], tint: '#46a355' });
  part(app, 'sphere', { pos: [-0.4, 1.7, -0.2], scale: [0.75, 0.65, 0.75], tint: '#357f42' });
  app.select(trunk.id);
  return trunk;
}
