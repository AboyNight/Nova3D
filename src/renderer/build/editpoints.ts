import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import type { PointerInfo } from '../core/types';
import { prepareGeometryForSculpt } from '../sculpt/sculpt';

interface VEditState {
  obj: NObject;
  mesh: THREE.Mesh;
  points: THREE.Points;
  selPoints: THREE.Points;
  selected: Set<number>;
  dragging: boolean;
  plane: THREE.Plane;
  startWorld: THREE.Vector3;
  startLocal: Map<number, THREE.Vector3>;
  brushSize: number;
}

let st: VEditState | null = null;

export function isEditingPoints(): boolean {
  return st !== null;
}

export function editingObject(): NObject | null {
  return st ? st.obj : null;
}

export function enterEditPoints(app: App, obj: NObject): boolean {
  exitEditPoints();
  if (!obj.mesh || obj.mesh instanceof THREE.SkinnedMesh) return false;
  obj.mesh.geometry = prepareGeometryForSculpt(obj.mesh.geometry);
  if (obj.kind === 'primitive') {
    obj.kind = 'editable';
    obj.params = null;
  }
  const mesh = obj.mesh as THREE.Mesh;
  const geo = mesh.geometry;
  geo.computeBoundingBox();
  const diag = geo.boundingBox!.getSize(new THREE.Vector3()).length();
  const pointSize = Math.max(0.02, diag * 0.012);

  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', (geo.attributes['position'] as THREE.BufferAttribute).clone());
  const points = new THREE.Points(pgeo, new THREE.PointsMaterial({
    color: 0x7c5cff, size: pointSize, depthTest: false, sizeAttenuation: true, transparent: true, opacity: 0.9
  }));
  points.renderOrder = 30;

  const selGeo = new THREE.BufferGeometry();
  selGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(0), 3));
  const selPoints = new THREE.Points(selGeo, new THREE.PointsMaterial({
    color: 0xffb454, size: pointSize * 1.8, depthTest: false, sizeAttenuation: true
  }));
  selPoints.renderOrder = 31;

  mesh.add(points);
  mesh.add(selPoints);
  st = {
    obj, mesh, points, selPoints,
    selected: new Set<number>(),
    dragging: false,
    plane: new THREE.Plane(),
    startWorld: new THREE.Vector3(),
    startLocal: new Map<number, THREE.Vector3>(),
    brushSize: pointSize
  };
  updateSelPoints();
  void app;
  return true;
}

export function exitEditPoints(): void {
  if (!st) return;
  st.points.removeFromParent();
  st.selPoints.removeFromParent();
  st.points.geometry.dispose();
  (st.points.material as THREE.Material).dispose();
  st.selPoints.geometry.dispose();
  (st.selPoints.material as THREE.Material).dispose();
  st = null;
}

function updateSelPoints(): void {
  if (!st) return;
  const pos = st.mesh.geometry.attributes['position'] as THREE.BufferAttribute;
  const arr = new Float32Array(st.selected.size * 3);
  let k = 0;
  for (const vi of st.selected) {
    arr[k * 3] = pos.getX(vi);
    arr[k * 3 + 1] = pos.getY(vi);
    arr[k * 3 + 2] = pos.getZ(vi);
    k++;
  }
  st.selPoints.geometry.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  st.selPoints.geometry.attributes['position'].needsUpdate = true;
}

export function handleEditDown(app: App, info: PointerInfo): boolean {
  if (!st) return false;
  const hits = info.raycaster.intersectObject(st.mesh, false);
  if (hits.length === 0) return false;
  const hit = hits[0];
  if (!hit.face) return false;
  const pos = st.mesh.geometry.attributes['position'] as THREE.BufferAttribute;
  const pa = pos.array as ArrayLike<number>;
  let best = -1;
  let bestD = Infinity;
  for (const vi of [hit.face.a, hit.face.b, hit.face.c]) {
    const d = (hit.point.x - pa[vi * 3]) ** 2 + (hit.point.y - pa[vi * 3 + 1]) ** 2 + (hit.point.z - pa[vi * 3 + 2]) ** 2;
    if (d < bestD) { bestD = d; best = vi; }
  }
  if (best < 0) return false;
  if (info.event.shiftKey) {
    if (st.selected.has(best)) st.selected.delete(best);
    else st.selected.add(best);
  } else {
    st.selected = new Set<number>([best]);
  }
  st.plane.setFromNormalAndCoplanarPoint(app.camera.getWorldDirection(new THREE.Vector3()).negate(), hit.point);
  st.startWorld.copy(hit.point);
  st.startLocal.clear();
  for (const vi of st.selected) {
    st.startLocal.set(vi, new THREE.Vector3(pos.getX(vi), pos.getY(vi), pos.getZ(vi)));
  }
  st.dragging = true;
  app.controls.enabled = false;
  updateSelPoints();
  return true;
}

export function handleEditMove(app: App, info: PointerInfo): boolean {
  if (!st || !st.dragging) return false;
  const p = new THREE.Vector3();
  if (!info.raycaster.ray.intersectPlane(st.plane, p)) return true;
  const localStart = st.mesh.worldToLocal(st.startWorld.clone());
  const localNow = st.mesh.worldToLocal(p.clone());
  const delta = localNow.sub(localStart);
  const pos = st.mesh.geometry.attributes['position'] as THREE.BufferAttribute;
  const ptsPos = st.points.geometry.attributes['position'] as THREE.BufferAttribute;
  for (const [vi, startV] of st.startLocal) {
    pos.setXYZ(vi, startV.x + delta.x, startV.y + delta.y, startV.z + delta.z);
    ptsPos.setXYZ(vi, startV.x + delta.x, startV.y + delta.y, startV.z + delta.z);
  }
  pos.needsUpdate = true;
  ptsPos.needsUpdate = true;
  app.markDirty();
  return true;
}

export function handleEditUp(app: App): boolean {
  if (!st || !st.dragging) return false;
  st.dragging = false;
  app.controls.enabled = true;
  const geo = st.mesh.geometry;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  app.pushHistory('Déplacement de points');
  updateSelPoints();
  return true;
}
