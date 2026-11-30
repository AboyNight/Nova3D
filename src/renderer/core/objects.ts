import * as THREE from 'three';
import type { App, NObject } from './app';
import { newId } from './app';
import type { PrimitiveParams } from './types';
import { buildStandardMaterial, getPreset } from '../materials/materials';
import { pipeGeometry, roundedBoxGeometry, vaseGeometry, wheelGeometry, mergeAll } from './geometry-utils';

export const DEFAULT_PARAMS: PrimitiveParams = {
  shape: 'cube', width: 1, height: 1, depth: 1, radius: 0.6, segments: 24
};

export function buildPrimitiveGeometry(p: PrimitiveParams): THREE.BufferGeometry {
  switch (p.shape) {
    case 'cube': return new THREE.BoxGeometry(p.width, p.height, p.depth, 1, 1, 1);
    case 'sphere': return new THREE.SphereGeometry(p.radius, Math.max(8, p.segments), Math.max(6, Math.round(p.segments * 0.66)));
    case 'cylinder': return new THREE.CylinderGeometry(p.radius, p.radius, p.height, Math.max(6, p.segments));
    case 'cone': return new THREE.ConeGeometry(p.radius, p.height, Math.max(6, p.segments));
    case 'plane': return new THREE.BoxGeometry(p.width, 0.04, p.depth, 1, 1, 1);
    case 'torus': return new THREE.TorusGeometry(p.radius, p.radius * 0.32, 16, Math.max(8, p.segments));
    case 'capsule': return new THREE.CapsuleGeometry(p.radius, p.height, 8, Math.max(6, p.segments));
    case 'tube': return pipeGeometry(p.radius, p.radius * 0.62, p.height, Math.max(8, p.segments));
    case 'roue': return wheelGeometry(p.radius, p.radius * 0.28, p.width, Math.max(10, p.segments));
    case 'panneau': return roundedBoxGeometry(p.width, p.height, p.depth, Math.min(p.width, p.height, p.depth) * 0.18, 6);
    case 'revolution': return vaseGeometry(p.height, p.radius, 0.6, Math.max(10, p.segments));
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

export function createPrimitive(app: App, shape: PrimitiveParams['shape']): NObject {
  const params: PrimitiveParams = { ...DEFAULT_PARAMS, shape };
  if (shape === 'cube') { params.width = params.height = params.depth = 1; }
  if (shape === 'sphere' || shape === 'torus' || shape === 'roue') { params.radius = 0.6; params.segments = 32; }
  if (shape === 'cylinder' || shape === 'cone' || shape === 'capsule' || shape === 'tube') { params.radius = 0.45; params.height = 1.2; params.segments = 32; }
  if (shape === 'plane') { params.width = 2; params.depth = 2; }
  if (shape === 'panneau') { params.width = 1.4; params.height = 0.9; params.depth = 0.12; }
  if (shape === 'revolution') { params.radius = 0.45; params.height = 1.3; params.segments = 40; }

  const geo = buildPrimitiveGeometry(params);
  const mat = buildStandardMaterial(getPreset('standard'));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const names: Record<string, string> = {
    cube: 'Cube', sphere: 'Sphère', cylinder: 'Cylindre', cone: 'Cône', plane: 'Plan',
    torus: 'Tore', capsule: 'Capsule', tube: 'Tube', roue: 'Roue', panneau: 'Panneau arrondi', revolution: 'Vase'
  };
  const obj: NObject = {
    id: newId('obj'),
    name: app.uniqueName(names[shape] || 'Forme'),
    kind: 'primitive',
    root: new THREE.Group(),
    mesh,
    params,
    materialId: 'standard',
    visible: true
  };
  mesh.userData['novaId'] = obj.id;
  obj.root.add(mesh);
  obj.root.position.y = mesh.geometry.boundingSphere ? 0 : 0;
  const box = new THREE.Box3().setFromObject(mesh);
  obj.root.position.y = Math.max(0, -box.min.y);
  app.addObject(obj);
  app.pushHistory('Création : ' + obj.name);
  return obj;
}

export function rebuildPrimitive(obj: NObject): void {
  if (obj.kind !== 'primitive' || !obj.mesh || !obj.params) return;
  const geo = buildPrimitiveGeometry(obj.params as PrimitiveParams);
  obj.mesh.geometry.dispose();
  obj.mesh.geometry = geo;
}

export function duplicateObject(app: App, source: NObject): NObject | null {
  if (source.kind === 'character') {
    void app; void source;
    return null;
  }
  if (!source.mesh) return null;
  const clone = source.mesh.clone();
  clone.geometry = source.mesh.geometry.clone();
  clone.material = Array.isArray(source.mesh.material)
    ? (source.mesh.material as THREE.Material[]).map((m) => m.clone())
    : (source.mesh.material as THREE.Material).clone();
  const obj: NObject = {
    id: newId('obj'),
    name: app.uniqueName(source.name),
    kind: source.kind,
    root: new THREE.Group(),
    mesh: clone,
    params: source.params ? JSON.parse(JSON.stringify(source.params)) : null,
    materialId: source.materialId,
    visible: true
  };
  clone.userData['novaId'] = obj.id;
  clone.traverse((o) => { o.userData['novaId'] = obj.id; });
  obj.root.position.copy(source.root.position);
  obj.root.position.x += 0.6;
  obj.root.quaternion.copy(source.root.quaternion);
  obj.root.scale.copy(source.root.scale);
  obj.root.add(clone);
  app.addObject(obj);
  app.select(obj.id);
  app.pushHistory('Duplication : ' + obj.name);
  return obj;
}

export function mirrorObject(app: App, source: NObject): NObject | null {
  if (!source.mesh) return null;
  const geo = source.mesh.geometry.clone();
  geo.scale(-1, 1, 1);
  const idx = geo.index;
  if (idx) {
    const arr = idx.array as ArrayLike<number>;
    const out = new Uint32Array(arr.length);
    for (let t = 0; t < arr.length; t += 3) {
      out[t] = arr[t];
      out[t + 1] = arr[t + 2];
      out[t + 2] = arr[t + 1];
    }
    geo.setIndex(new THREE.BufferAttribute(out, 1));
  }
  geo.computeVertexNormals();
  const clone = new THREE.Mesh(geo, Array.isArray(source.mesh.material)
    ? (source.mesh.material as THREE.Material[]).map((m) => m.clone())
    : (source.mesh.material as THREE.Material).clone());
  clone.castShadow = true;
  clone.receiveShadow = true;
  const obj: NObject = {
    id: newId('obj'),
    name: app.uniqueName(source.name + ' (miroir)'),
    kind: source.kind === 'primitive' ? 'editable' : source.kind,
    root: new THREE.Group(),
    mesh: clone,
    params: null,
    materialId: source.materialId,
    visible: true
  };
  clone.userData['novaId'] = obj.id;
  obj.root.position.copy(source.root.position);
  obj.root.quaternion.copy(source.root.quaternion);
  obj.root.scale.copy(source.root.scale);
  obj.root.add(clone);
  app.addObject(obj);
  app.select(obj.id);
  app.pushHistory('Symétrie : ' + obj.name);
  return obj;
}

export function deleteSelected(app: App): void {
  const sel = app.getSelectedObjects();
  if (sel.length === 0) return;
  for (const obj of sel) app.removeObject(obj.id);
  app.clearSelection();
  app.pushHistory('Suppression');
}
