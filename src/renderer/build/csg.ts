import * as THREE from 'three';
import { Brush, Evaluator, ADDITION, SUBTRACTION, INTERSECTION } from 'three-bvh-csg';
import type { App, NObject } from '../core/app';
import { newId } from '../core/app';
import { buildStandardMaterial, getPreset } from '../materials/materials';

function makeBrush(mesh: THREE.Mesh): Brush {
  const brush = new Brush(mesh.geometry.clone(), mesh.material as THREE.Material);
  mesh.updateWorldMatrix(true, false);
  brush.position.setFromMatrixPosition(mesh.matrixWorld);
  brush.quaternion.setFromRotationMatrix(mesh.matrixWorld);
  brush.scale.setFromMatrixScale(mesh.matrixWorld);
  brush.updateMatrixWorld(true);
  return brush;
}

function csgResult(app: App, brushA: Brush, brushB: Brush, operation: typeof ADDITION | typeof SUBTRACTION | typeof INTERSECTION, label: string): NObject | null {
  const evaluator = new Evaluator();
  evaluator.useGroups = false;
  let result: Brush;
  try {
    result = evaluator.evaluate(brushA, brushB, operation);
  } catch (err) {
    app.emitChange();
    throw new Error('Cette opération de découpe a échoué sur ces formes. Essayez avec des formes plus simples.');
  }
  const geo = result.geometry;
  if (!geo || geo.attributes['position'].count === 0) return null;
  if (geo.groups) geo.clearGroups();
  if (!geo.attributes['uv']) {
    const count = geo.attributes['position'].count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  geo.computeVertexNormals();
  const mat = buildStandardMaterial(getPreset('standard'));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const obj: NObject = {
    id: newId('obj'),
    name: app.uniqueName(label),
    kind: 'editable',
    root: new THREE.Group(),
    mesh,
    params: null,
    materialId: 'standard',
    visible: true
  };
  mesh.userData['novaId'] = obj.id;
  obj.root.position.copy(brushA.position);
  obj.root.quaternion.copy(brushA.quaternion);
  obj.root.scale.copy(brushA.scale);
  obj.root.add(mesh);
  app.addObject(obj);
  app.select(obj.id);
  app.pushHistory(label);
  return obj;
}

export function csgUnion(app: App): NObject | null {
  const objs = app.getSelectedObjects().filter((o) => o.mesh);
  if (objs.length !== 2) throw new Error('Sélectionnez exactement 2 objets pour la fusion volumétrique.');
  return csgResult(app, makeBrush(objs[0].mesh!), makeBrush(objs[1].mesh!), ADDITION, 'Fusion volumétrique');
}

export function csgSubtract(app: App, invert = false): NObject | null {
  const objs = app.getSelectedObjects().filter((o) => o.mesh);
  if (objs.length !== 2) throw new Error('Sélectionnez 2 objets : le premier garde sa forme, le second est retiré.');
  const a = makeBrush(objs[0].mesh!);
  const b = makeBrush(objs[1].mesh!);
  return csgResult(app, invert ? b : a, invert ? a : b, SUBTRACTION, 'Objet découpé');
}

export function csgIntersect(app: App): NObject | null {
  const objs = app.getSelectedObjects().filter((o) => o.mesh);
  if (objs.length !== 2) throw new Error('Sélectionnez exactement 2 objets.');
  return csgResult(app, makeBrush(objs[0].mesh!), makeBrush(objs[1].mesh!), INTERSECTION, 'Intersection');
}

export function cutByPlane(app: App, axis: 'x' | 'y' | 'z', keepNegative: boolean): NObject | null {
  const obj = app.getSelectedObject();
  if (!obj || !obj.mesh) throw new Error('Sélectionnez un objet à découper.');
  const box = new THREE.Box3().setFromObject(obj.mesh);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length() * 2 + 1;
  const half = new THREE.BoxGeometry(size, size, size);
  if (axis === 'x') half.translate(center.x + (keepNegative ? size / 2 : -size / 2), center.y, center.z);
  else if (axis === 'y') half.translate(center.x, center.y + (keepNegative ? size / 2 : -size / 2), center.z);
  else half.translate(center.x, center.y, center.z + (keepNegative ? size / 2 : -size / 2));
  const cutter = new THREE.Mesh(half);
  cutter.position.copy(obj.root.position);
  cutter.quaternion.copy(obj.root.quaternion);
  cutter.scale.copy(obj.root.scale);
  return csgResult(app, makeBrush(obj.mesh), makeBrush(cutter), SUBTRACTION, 'Objet coupé');
}
