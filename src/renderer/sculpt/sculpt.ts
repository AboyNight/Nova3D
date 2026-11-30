import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import type { PointerInfo } from '../core/types';
import { loopSubdivide } from '../build/modify';

export type BrushId =
  | 'ajouter' | 'retirer' | 'lisser' | 'aplatir' | 'deplacer'
  | 'gonfler' | 'creuser' | 'pincer' | 'plis' | 'details' | 'effacer';

export const BRUSH_LABELS: Record<BrushId, { name: string; hint: string }> = {
  ajouter: { name: 'Ajouter', hint: 'Ajoute du volume sur la surface, comme de la pâte à modeler.' },
  retirer: { name: 'Retirer', hint: 'Retire du volume de la surface.' },
  lisser: { name: 'Lisser', hint: 'Adoucit la surface et supprime les aspérités.' },
  aplatir: { name: 'Aplatir', hint: 'Aplatit la zone survolée vers un plan uniforme.' },
  deplacer: { name: 'Déplacer', hint: 'Tire la surface pour déplacer une forme entière.' },
  gonfler: { name: 'Gonfler', hint: 'Gonfle la zone comme un ballon.' },
  creuser: { name: 'Creuser', hint: 'Creuse la surface vers l’intérieur.' },
  pincer: { name: 'Pincer', hint: 'Rapproche les bords pour affiner la forme.' },
  plis: { name: 'Plis', hint: 'Crée des plis et des rides marqués.' },
  details: { name: 'Détails', hint: 'Ajoute un léger grain de détails réalistes.' },
  effacer: { name: 'Effacer', hint: 'Restaure la surface d’origine sous le pinceau.' }
};

export interface SculptSettings {
  brush: BrushId;
  size: number;
  strength: number;
  symX: boolean;
  symY: boolean;
  symZ: boolean;
}

export function sculptStamp(
  geo: THREE.BufferGeometry,
  centerLocal: THREE.Vector3,
  radius: number,
  brush: BrushId,
  strength: number,
  mirror: 'none' | 'x' | 'y' | 'z',
  adjacency: number[][],
  displace?: THREE.Vector3,
  skip?: (i: number) => boolean
): void {
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const nor = geo.attributes['normal'] as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const avgN = new THREE.Vector3();
  let nCount = 0;
  for (let i = 0; i < pos.count; i++) {
    if (skip && skip(i)) continue;
    v.fromBufferAttribute(pos, i);
    if (v.distanceTo(centerLocal) < radius) {
      avgN.fromBufferAttribute(nor, i);
      if (mirror === 'x') avgN.x *= -1; else if (mirror === 'y') avgN.y *= -1; else if (mirror === 'z') avgN.z *= -1;
      nCount++;
    }
  }
  if (nCount > 0) avgN.divideScalar(nCount).normalize();

  const flip = (vec: THREE.Vector3): THREE.Vector3 => {
    if (mirror === 'x') vec.x *= -1; else if (mirror === 'y') vec.y *= -1; else if (mirror === 'z') vec.z *= -1;
    return vec;
  };

  for (let i = 0; i < pos.count; i++) {
    if (skip && skip(i)) continue;
    v.fromBufferAttribute(pos, i);
    const d = v.distanceTo(centerLocal);
    if (d > radius) continue;
    const t = 1 - d / radius;
    const falloff = t * t * (3 - 2 * t);
    const nrm = flip(new THREE.Vector3().fromBufferAttribute(nor, i));
    const amt = falloff * strength * radius;

    switch (brush) {
      case 'ajouter':
      case 'retirer': {
        const dir = brush === 'ajouter' ? 1 : -1;
        const dirV = nrm.lengthSq() > 1e-10 ? nrm.clone().lerp(avgN, 0.5).normalize() : avgN;
        v.addScaledVector(dirV, dir * amt * 0.05);
        break;
      }
      case 'gonfler':
        v.addScaledVector(avgN, amt * 0.06);
        break;
      case 'creuser':
        v.addScaledVector(avgN, -amt * 0.07);
        break;
      case 'lisser': {
        const nb = adjacency[i];
        if (nb && nb.length > 0) {
          const avg = new THREE.Vector3();
          for (const j of nb) avg.add(new THREE.Vector3().fromBufferAttribute(pos, j));
          avg.divideScalar(nb.length);
          v.lerp(avg, falloff * strength * 0.55);
        }
        break;
      }
      case 'aplatir': {
        const planeD = avgN.dot(centerLocal);
        const current = avgN.dot(v);
        v.addScaledVector(avgN, (planeD - current) * falloff * strength * 0.5);
        break;
      }
      case 'deplacer':
        if (displace) v.addScaledVector(flip(displace.clone()), falloff);
        break;
      case 'pincer':
      case 'plis': {
        const radial = v.clone().sub(centerLocal);
        const inPlane = radial.clone().addScaledVector(avgN, -radial.dot(avgN));
        if (inPlane.lengthSq() > 1e-12) {
          v.addScaledVector(inPlane.normalize(), -amt * (brush === 'plis' ? 0.1 : 0.06));
        }
        if (brush === 'plis') v.addScaledVector(avgN, -amt * 0.04);
        break;
      }
      case 'details': {
        const seed = Math.sin(i * 127.1 + centerLocal.x * 311.7 + centerLocal.y * 74.7) * 43758.5453;
        v.addScaledVector(nrm, ((seed - Math.floor(seed)) - 0.5) * amt * 0.08);
        break;
      }
      case 'effacer': {
        const orig = geo.userData['novaSculptOriginal'] as Float32Array | undefined;
        if (orig) {
          v.set(orig[i * 3], orig[i * 3 + 1], orig[i * 3 + 2]);
          v.lerp(new THREE.Vector3().fromBufferAttribute(pos, i), 1 - falloff);
        }
        break;
      }
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
}

export function buildAdjacency(geo: THREE.BufferGeometry): number[][] {
  const index = geo.index;
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const n = pos.count;
  const neighbors: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  if (index) {
    const arr = index.array as ArrayLike<number>;
    for (let i = 0; i < arr.length; i += 3) {
      const a = arr[i], b = arr[i + 1], c = arr[i + 2];
      neighbors[a].add(b); neighbors[a].add(c);
      neighbors[b].add(a); neighbors[b].add(c);
      neighbors[c].add(a); neighbors[c].add(b);
    }
  } else {
    for (let i = 0; i < n; i += 3) {
      const a = i, b = i + 1, c = i + 2;
      neighbors[a].add(b); neighbors[a].add(c);
      neighbors[b].add(a); neighbors[b].add(c);
      neighbors[c].add(a); neighbors[c].add(b);
    }
  }
  return neighbors.map((st) => Array.from(st));
}

const WELD_CELL = 1e-4;

function weldByPosition(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const nor = geo.attributes['normal'] as THREE.BufferAttribute | undefined;
  const uv = geo.attributes['uv'] as THREE.BufferAttribute | undefined;
  const n = pos.count;
  const map = new Map<string, number>();
  const remap = new Int32Array(n);
  const unique: number[] = [];
  for (let i = 0; i < n; i++) {
    const key =
      Math.round(pos.getX(i) / WELD_CELL) + ',' +
      Math.round(pos.getY(i) / WELD_CELL) + ',' +
      Math.round(pos.getZ(i) / WELD_CELL);
    const found = map.get(key);
    if (found === undefined) {
      remap[i] = unique.length;
      unique.push(i);
      map.set(key, unique.length - 1);
    } else {
      remap[i] = found;
    }
  }
  const newPos = new Float32Array(unique.length * 3);
  const newNor = nor ? new Float32Array(unique.length * 3) : null;
  const newUv = uv ? new Float32Array(unique.length * 2) : null;
  for (let u = 0; u < unique.length; u++) {
    const i = unique[u];
    newPos[u * 3] = pos.getX(i);
    newPos[u * 3 + 1] = pos.getY(i);
    newPos[u * 3 + 2] = pos.getZ(i);
    if (newNor && nor) {
      newNor[u * 3] = nor.getX(i);
      newNor[u * 3 + 1] = nor.getY(i);
      newNor[u * 3 + 2] = nor.getZ(i);
    }
    if (newUv && uv) {
      newUv[u * 2] = uv.getX(i);
      newUv[u * 2 + 1] = uv.getY(i);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
  if (newNor) out.setAttribute('normal', new THREE.BufferAttribute(newNor, 3));
  if (newUv) out.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
  const src = geo.index ? geo.index.array : null;
  const count = src ? src.length : n;
  const idx = new Uint32Array(count);
  for (let i = 0; i < count; i++) idx[i] = remap[src ? src[i] : i];
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeVertexNormals();
  return out;
}

export function prepareGeometryForSculpt(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.userData['novaSculptWelded'] && geo.index) {
    if (!geo.attributes['normal']) geo.computeVertexNormals();
    return geo;
  }
  const out = weldByPosition(geo);
  out.userData['novaSculptWelded'] = true;
  return out;
}

export class SculptEngine {
  readonly settings: SculptSettings = {
    brush: 'ajouter',
    size: 0.45,
    strength: 0.35,
    symX: true,
    symY: false,
    symZ: false
  };

  private stroking = false;
  private target: THREE.Mesh | null = null;
  private lastStamp = new THREE.Vector3(1e9, 1e9, 1e9);
  private stampCount = 0;
  private adjacencyCache = new Map<string, number[][]>();
  private cursor: THREE.Mesh;

  constructor(private app: App) {
    const ringGeo = new THREE.RingGeometry(0.9, 1, 40);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x7c5cff,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
      side: THREE.DoubleSide
    });
    this.cursor = new THREE.Mesh(ringGeo, ringMat);
    this.cursor.renderOrder = 20;
    this.cursor.visible = false;
    this.app.overlayRoot.add(this.cursor);
  }

  invalidateCaches(): void {
    this.adjacencyCache.clear();
  }

  beginStroke(info: PointerInfo): boolean {
    if (this.app.mode !== 'construction' || this.app.submode !== 'sculpter') return false;
    const { hits } = this.app.raycastFromEvent(info.event);
    let mesh: THREE.Mesh | null = null;
    for (const hit of hits) {
      if (hit.object.userData['isBoneProxy']) continue;
      const cand = hit.object as THREE.Mesh;
      if (!cand.isMesh) continue;
      mesh = cand;
      break;
    }
    if (!mesh) return false;
    const obj = this.resolveObject(mesh);
    if (!obj) return false;

    let geo = mesh.geometry as THREE.BufferGeometry;
    if (geo.attributes['position'].count < 400) {
      this.showToast('Préparation de la surface pour la sculpture…');
      geo = prepareGeometryForSculpt(geo);
      let passes = 0;
      while (geo.attributes['position'].count < 400 && passes < 3) {
        geo = loopSubdivide(geo);
        passes++;
      }
      if (!geo.attributes['normal']) geo.computeVertexNormals();
      if (geo.attributes['position'].count < 400) {
        this.showToast('Impossible de préparer cette surface pour la sculpture.', 'error');
        this.app.controls.enabled = true;
        return true;
      }
      mesh.geometry = geo;
      this.adjacencyCache.clear();
    }

    if (!geo.userData['novaSculptOriginal']) {
      geo.userData['novaSculptOriginal'] = (geo.attributes['position'] as THREE.BufferAttribute).array.slice();
    }

    this.target = mesh;
    this.stroking = true;
    this.lastStamp.set(1e9, 1e9, 1e9);
    this.app.controls.enabled = false;
    const hitsNow = this.app.raycastFromEvent(info.event);
    if (hitsNow.hits.length > 0) {
      this.stamp(mesh, hitsNow.hits[0].point, info);
    }
    return true;
  }

  moveStroke(info: PointerInfo): boolean {
    if (!this.stroking || !this.target) {
      this.updateCursor(info);
      return false;
    }
    const hits = info.raycaster.intersectObject(this.target, false);
    if (hits.length === 0) return true;
    const hit = hits[0];
    if (hit.point.distanceTo(this.lastStamp) > this.settings.size * 0.25) {
      this.stamp(this.target, hit.point, info);
    }
    return true;
  }

  endStroke(): boolean {
    if (!this.stroking) return false;
    if (this.target) {
      const geo = this.target.geometry as THREE.BufferGeometry;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    }
    this.app.pushHistory('Sculpture : ' + BRUSH_LABELS[this.settings.brush].name);
    this.stroking = false;
    this.target = null;
    this.lastStamp.set(1e9, 1e9, 1e9);
    this.app.controls.enabled = true;
    return true;
  }

  private stamp(mesh: THREE.Mesh, worldPoint: THREE.Vector3, info: PointerInfo): void {
    mesh.updateWorldMatrix(true, false);
    const geo = mesh.geometry as THREE.BufferGeometry;
    const localPoint = mesh.worldToLocal(worldPoint.clone());
    const scale = mesh.getWorldScale(new THREE.Vector3());
    const localRadius = this.settings.size / Math.max(scale.x, 1e-6);
    const moveScale = this.lastStamp.x > 1e8
      ? 1
      : THREE.MathUtils.clamp(worldPoint.distanceTo(this.lastStamp) / (this.settings.size * 0.6), 0.15, 1);

    let displace: THREE.Vector3 | undefined;
    if (this.settings.brush === 'deplacer') {
      displace = this.worldDragStep(mesh, info, scale);
    }

    const adjacency = this.getAdjacency(geo);
    const strength = this.settings.strength * moveScale;
    const brush = this.settings.brush;
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;

    sculptStamp(geo, localPoint, localRadius, brush, strength, 'none', adjacency, displace);

    const axes = ['x', 'y', 'z'] as const;
    const syms = [this.settings.symX, this.settings.symY, this.settings.symZ];
    for (let a = 0; a < 3; a++) {
      if (!syms[a]) continue;
      const axis = axes[a];
      if (Math.abs(localPoint[axis]) <= localRadius * 0.04) continue;
      const mirrored = localPoint.clone();
      mirrored[axis] = -mirrored[axis];
      sculptStamp(geo, mirrored, localRadius, brush, strength, axis, adjacency, displace, (i) => Math.abs(pa[i * 3 + a]) < 1e-5);
    }

    pos.needsUpdate = true;
    geo.computeVertexNormals();
    this.stampCount++;
    if (this.stampCount % 4 === 0) geo.computeBoundingSphere();
    this.lastStamp.copy(worldPoint);
    this.app.markDirty();
  }

  private worldDragStep(mesh: THREE.Mesh, info: PointerInfo, scale: THREE.Vector3): THREE.Vector3 {
    const ev = info.event;
    const camDir = new THREE.Vector3();
    this.app.camera.getWorldDirection(camDir);
    const right = new THREE.Vector3().crossVectors(camDir, new THREE.Vector3(0, 1, 0));
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(right, camDir).normalize();
    const f = this.settings.size * 0.004;
    const world = new THREE.Vector3()
      .addScaledVector(right, ev.movementX * f)
      .addScaledVector(up, -ev.movementY * f);
    if (world.length() > this.settings.size * 0.4) world.setLength(this.settings.size * 0.4);
    const q = mesh.getWorldQuaternion(new THREE.Quaternion()).invert();
    world.applyQuaternion(q);
    return world.divideScalar(Math.max(scale.x, 1e-6));
  }

  private getAdjacency(geo: THREE.BufferGeometry): number[][] {
    let adj = this.adjacencyCache.get(geo.uuid);
    if (!adj) {
      adj = buildAdjacency(geo);
      this.adjacencyCache.set(geo.uuid, adj);
    }
    return adj;
  }

  private updateCursor(info: PointerInfo): void {
    if (this.app.mode !== 'construction' || this.app.submode !== 'sculpter') {
      this.cursor.visible = false;
      return;
    }
    const { hits } = this.app.raycastFromEvent(info.event);
    let hit: THREE.Intersection | null = null;
    for (const h of hits) {
      if (h.object.userData['isBoneProxy']) continue;
      if ((h.object as THREE.Mesh).isMesh) { hit = h; break; }
    }
    if (!hit) {
      this.cursor.visible = false;
      return;
    }
    const n = hit.face
      ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld)
      : new THREE.Vector3(0, 1, 0);
    this.cursor.position.copy(hit.point).addScaledVector(n, 0.01);
    this.cursor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    this.cursor.scale.setScalar(this.settings.size);
    this.cursor.visible = true;
  }

  private resolveObject(o: THREE.Object3D): NObject | null {
    let cur: THREE.Object3D | null = o;
    while (cur) {
      const id = cur.userData['novaId'] as string | undefined;
      if (id) return this.app.objects.get(id) ?? null;
      cur = cur.parent;
    }
    return null;
  }

  private showToast(msg: string, type: 'info' | 'error' = 'info'): void {
    window.dispatchEvent(new CustomEvent('nova-toast', { detail: { msg, type } }));
  }
}

export function subdivideForSculpting(app: App, obj: NObject): void {
  const mesh = obj.mesh as THREE.Mesh | null;
  if (!mesh) {
    window.dispatchEvent(new CustomEvent('nova-toast', { detail: { msg: 'Cet objet ne peut pas être sculpté.', type: 'error' } }));
    return;
  }
  let geo = prepareGeometryForSculpt(mesh.geometry as THREE.BufferGeometry);
  let passes = 0;
  const triCount = (g: THREE.BufferGeometry): number =>
    g.index ? g.index.count / 3 : g.attributes['position'].count / 3;
  while (geo.attributes['position'].count < 400 && passes < 3 && triCount(geo) * 4 <= 300000) {
    geo = loopSubdivide(geo);
    passes++;
  }
  if (!geo.attributes['normal']) geo.computeVertexNormals();
  if (triCount(geo) > 300000) {
    window.dispatchEvent(new CustomEvent('nova-toast', { detail: { msg: 'Trop de polygones : impossible d’ajouter plus de détails.', type: 'error' } }));
    return;
  }
  mesh.geometry = geo;
  obj.kind = 'editable';
  obj.params = null;
  app.markDirty();
  app.emitChange();
  app.pushHistory('Ajout de détails (subdivision)');
}
