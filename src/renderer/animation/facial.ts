import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import { CHARACTER_MORPHS } from '../character/character';

export interface ExpressionPreset {
  name: string;
  values: number[];
}

export const EXPRESSIONS: ExpressionPreset[] = [
  { name: 'Neutre', values: [0, 0, 0, 0, 0] },
  { name: 'Heureux', values: [0.15, 0, 1, 0.4, 0] },
  { name: 'Triste', values: [0.35, 0, 0, 0.5, 1] },
  { name: 'Surpris', values: [0, 0.7, 0.4, 1, 0] },
  { name: 'En colère', values: [0.1, 0.15, -0.5, -0.6, 0.3] },
  { name: 'Fatigué', values: [0.6, 0.1, 0, 0.2, 0.4] }
];

export function getCharacterWithMorphs(app: App): NObject | null {
  const obj = app.getSelectedObject();
  if (obj && obj.kind === 'character' && obj.mesh) {
    const mesh = obj.mesh as THREE.SkinnedMesh;
    if (mesh.morphTargetInfluences && mesh.morphTargetInfluences.length > 0) return obj;
  }
  return null;
}

export function setExpression(app: App, values: number[]): void {
  const obj = getCharacterWithMorphs(app);
  if (!obj || !obj.mesh) return;
  const mesh = obj.mesh as THREE.SkinnedMesh;
  for (let i = 0; i < Math.min(values.length, mesh.morphTargetInfluences!.length); i++) {
    mesh.morphTargetInfluences![i] = values[i];
  }
  app.markDirty();
}

export function setMorph(app: App, index: number, value: number): void {
  const obj = getCharacterWithMorphs(app);
  if (!obj || !obj.mesh) return;
  (obj.mesh as THREE.SkinnedMesh).morphTargetInfluences![index] = value;
  app.markDirty();
}

export function getMorphValues(app: App): number[] {
  const obj = getCharacterWithMorphs(app);
  if (!obj || !obj.mesh) return CHARACTER_MORPHS.map(() => 0);
  return Array.from((obj.mesh as THREE.SkinnedMesh).morphTargetInfluences!);
}

export function addFacialKey(app: App): boolean {
  const obj = getCharacterWithMorphs(app);
  if (!obj || !obj.mesh) return false;
  const timeline = app.timeline;
  const clip = timeline.activeClip;
  if (!clip) return false;
  const meshName = (obj.mesh as THREE.SkinnedMesh).name;
  const values = getMorphValues(app);
  for (let i = 0; i < values.length; i++) {
    timeline.upsertMorphTrack(meshName, i, values[i]);
  }
  void clip;
  app.markDirty();
  return true;
}
