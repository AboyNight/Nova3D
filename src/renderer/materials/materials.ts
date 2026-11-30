import * as THREE from 'three';
import type { MaterialDef } from '../core/types';
import type { App, NObject } from '../core/app';

export const MATERIAL_PRESETS: MaterialDef[] = [
  { id: 'standard', name: 'Standard', color: '#b8bcc8', roughness: 0.55, metalness: 0.05, opacity: 1 },
  { id: 'metal', name: 'Métal', color: '#c9ccd4', roughness: 0.25, metalness: 0.95, opacity: 1 },
  { id: 'cuivre', name: 'Cuivre', color: '#c47b4a', roughness: 0.3, metalness: 0.9, opacity: 1 },
  { id: 'plastique', name: 'Plastique', color: '#4a90d9', roughness: 0.35, metalness: 0.0, opacity: 1 },
  { id: 'bois', name: 'Bois', color: '#9a6b3f', roughness: 0.75, metalness: 0.0, opacity: 1 },
  { id: 'verre', name: 'Verre', color: '#cfe8f5', roughness: 0.05, metalness: 0.1, opacity: 0.35 },
  { id: 'cuir', name: 'Cuir', color: '#7a4a2b', roughness: 0.65, metalness: 0.05, opacity: 1 },
  { id: 'tissu', name: 'Tissu', color: '#c2475a', roughness: 0.9, metalness: 0.0, opacity: 1 },
  { id: 'pierre', name: 'Pierre', color: '#8d9096', roughness: 0.95, metalness: 0.0, opacity: 1 },
  { id: 'peau', name: 'Peau', color: '#e2b091', roughness: 0.6, metalness: 0.0, opacity: 1 },
  { id: 'caoutchouc', name: 'Caoutchouc', color: '#2b2d31', roughness: 0.95, metalness: 0.0, opacity: 1 },
  { id: 'or', name: 'Or', color: '#e8b923', roughness: 0.2, metalness: 1.0, opacity: 1 },
  { id: 'néon', name: 'Néon', color: '#33ffcc', roughness: 0.4, metalness: 0.0, opacity: 1, emissive: '#33ffcc', emissiveIntensity: 1.4 },
  { id: 'ceramique', name: 'Céramique', color: '#f2f0ea', roughness: 0.15, metalness: 0.02, opacity: 1 }
];

export function getPreset(id: string): MaterialDef {
  return MATERIAL_PRESETS.find((m) => m.id === id) || MATERIAL_PRESETS[0];
}

export function buildStandardMaterial(def: MaterialDef): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(def.color),
    roughness: def.roughness,
    metalness: def.metalness,
    transparent: def.opacity < 1,
    opacity: def.opacity
  });
  if (def.emissive) {
    mat.emissive = new THREE.Color(def.emissive);
    mat.emissiveIntensity = def.emissiveIntensity ?? 1;
  }
  mat.side = def.opacity < 1 ? THREE.DoubleSide : THREE.FrontSide;
  return mat;
}

export function applyMaterialToObject(app: App, obj: NObject, materialId: string): void {
  if (obj.kind === 'character') return;
  obj.materialId = materialId;
  const def = getPreset(materialId);
  const mat = buildStandardMaterial(def);
  const mesh = obj.mesh;
  if (mesh) {
    const old = mesh.material;
    mesh.material = mat;
    if (Array.isArray(old)) old.forEach((m) => m.dispose());
    else if (old instanceof THREE.Material) old.dispose();
  }
  app.markDirty();
  app.emitChange();
}

export function getObjectMaterial(app: App, obj: NObject): { def: MaterialDef; mat: THREE.MeshStandardMaterial } {
  void app;
  if (obj.mesh && !Array.isArray(obj.mesh.material) && obj.mesh.material instanceof THREE.MeshStandardMaterial) {
    const m = obj.mesh.material;
    const hex = '#' + m.color.getHexString();
    return {
      def: { id: obj.materialId, name: getPreset(obj.materialId).name, color: hex, roughness: m.roughness, metalness: m.metalness, opacity: m.opacity },
      mat: m
    };
  }
  const def = getPreset(obj.materialId);
  return { def, mat: buildStandardMaterial(def) };
}

export function updateObjectMaterial(app: App, obj: NObject, patch: Partial<MaterialDef>): void {
  void app;
  const mesh = obj.mesh;
  if (!mesh) return;
  const mats: THREE.MeshStandardMaterial[] = Array.isArray(mesh.material)
    ? (mesh.material as THREE.MeshStandardMaterial[])
    : mesh.material instanceof THREE.MeshStandardMaterial ? [mesh.material as THREE.MeshStandardMaterial] : [];
  if (mats.length === 0) return;
  const target = mats[0];
  if (patch.color) target.color.set(patch.color);
  if (patch.roughness !== undefined) target.roughness = patch.roughness;
  if (patch.metalness !== undefined) target.metalness = patch.metalness;
  if (patch.opacity !== undefined) {
    target.opacity = patch.opacity;
    target.transparent = patch.opacity < 1;
  }
  if (patch.emissive) { target.emissive.set(patch.emissive); target.emissiveIntensity = patch.emissiveIntensity ?? 1; }
  app.markDirty();
}
