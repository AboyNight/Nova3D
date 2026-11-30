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

export class SculptEngine {
  settings: SculptSettings = {
    brush: 'ajouter',
    size: 0.35,
    strength: 0.5,
    symX: true,
    symY: false,
    symZ: false
  };

  private stroking = false;
  private target: THREE.Mesh | null = null;
  private lastStamp = new THREE.Vector3(1e9, 1e9, 1e9);
  private grabDelta = new THREE.Vector3();
  private cursor: THREE.Mesh;
  private mirrorMaps = new Map<string, Int32Array>();

  constructor(private app: App) {
    const ring = new THREE.RingGeometry(0.9, 1, 40);
    this.cursor = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0x7c5cff, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
    this.cursor.renderOrder = 20;
    this.cursor.visible = false;
    app.overlayRoot.add(this.cursor);
  }

  private mirrorMap(mesh: THREE.Mesh): Int32Array {
    const cached = this.mirrorMaps.get(mesh.geometry.uuid);
    if (cached) return cached;
    const pos = mesh.geometry.attributes['position'] as THREE.BufferAttribute;
    const count = pos.count;
    const map = new Int32Array(count).fill(-1);
    const cell = 0.002;
    const table = new Map<string, number[]>();
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(pos.getX(i) / cell)}_${Math.round(pos.getY(i) / cell)}_${Math.round(pos.getZ(i) / cell)}`;
      let bucket = table.get(key);
      if (!bucket) { bucket = []; table.set(key, bucket); }
      bucket.push(i);
    }
    for (let i = 0; i < count; i++) {
      const key = `${Math.round(-pos.getX(i) / cell)}_${Math.round(pos.getY(i) / cell)}_${Math.round(pos.getZ(i) / cell)}`;
      const bucket = table.get(key);
      if (bucket) {
        let best = -1;
        let bestD = Infinity;
        const mx = -pos.getX(i), my = pos.getY(i), mz = pos.getZ(i);
        for (const j of bucket) {
          const d = (pos.getX(j) - mx) ** 2 + (pos.getY(j) - my) ** 2 + (pos.getZ(j) - mz) ** 2;
          if (d < bestD) { bestD = d; best = j; }
        }
        if (bestD < cell * cell * 4) map[i] = best;
      }
    }
    this.mirrorMaps.set(mesh.geometry.uuid, map);
    return map;
  }

  invalidateCaches(): void {
    this.mirrorMaps.clear();
  }

  beginStroke(info: PointerInfo): boolean {
    if (this.app.mode !== 'construction' || this.app.submode !== 'sculpter') return false;
    const { hits } = this.app.raycastFromEvent(info.event);
    const hit = hits.find((h) => (h.object as THREE.Mesh).isMesh && !h.object.userData['isBoneProxy']);
    if (!hit) return false;
    const obj = this.resolveObject(hit.object);
    const mesh = hit.object as THREE.Mesh;
    if (!obj || !mesh) return false;
    if (mesh.geometry.attributes['position'].count < 300) {
      this.app.ui?.refreshProperties();
      this.showToast("Ce modèle n'a pas assez de détails pour être sculpté. Utilisez « Ajouter des détails » d'abord.");
      return true;
    }
    this.target = mesh;
    this.stroking = true;
    this.lastStamp.set(1e9, 1e9, 1e9);
    this.grabDelta.set(0, 0, 0);
    this.snapshot(mesh);
    this.stamp(mesh, hit.point, info);
    return true;
  }

  moveStroke(info: PointerInfo): boolean {
    if (!this.stroking || !this.target) {
      this.updateCursor(info);
      return false;
    }
    const { raycaster } = this.app.raycastFromEvent(info.event);
    const hits = raycaster.intersectObject(this.target, false);
    if (hits.length === 0) return true;
    const hit = hits[0];
    if (hit.point.distanceTo(this.lastStamp) > this.settings.size * 0.25) {
      this.stamp(this.target, hit.point, info);
    }
    this.updateCursor(info);
    return true;
  }

  endStroke(): boolean {
    if (!this.stroking) return false;
    this.stroking = false;
    const mesh = this.target;
    this.target = null;
    if (mesh) {
      mesh.geometry.computeVertexNormals();
      this.app.pushHistory('Sculpture : ' + BRUSH_LABELS[this.settings.brush].name);
    }
    return true;
  }

  private resolveObject(o: THREE.Object3D): NObject | null {
    let cur: THREE.Object3D | null = o;
    while (cur) {
      const id = cur.userData['novaId'] as string | undefined;
      if (id) return this.app.objects.get(id) || null;
      cur = cur.parent;
    }
    return null;
  }

  private snapshot(mesh: THREE.Mesh): void {
    const geo = mesh.geometry;
    const key = 'novaSculptOriginal';
    if (!geo.userData[key]) {
      geo.userData[key] = (geo.attributes['position'].array as Float32Array).slice();
    }
  }

  private stamp(mesh: THREE.Mesh, worldPoint: THREE.Vector3, info: PointerInfo): void {
    const geo = mesh.geometry;
    const pos = geo.attributes['position'] as THREE.BufferAttribute;
    const nor = geo.attributes['normal'] as THREE.BufferAttribute;
    const settings = this.settings;
    const localPoint = mesh.worldToLocal(worldPoint.clone());
    const scale = mesh.getWorldScale(new THREE.Vector3());
    const localRadius = settings.size / Math.max(scale.x, 1e-6);

    mesh.updateWorldMatrix(true, false);
    const camDir = new THREE.Vector3();
    this.app.camera.getWorldDirection(camDir);
    const camUp = new THREE.Vector3().crossVectors(camDir, this.app.camera.up).normalize();

    const strength = settings.strength;
    const s = this.app;

    const applyStamp = (centerLocal: THREE.Vector3, mirror: 'none' | 'x' | 'y' | 'z') => {
      const idx = pos.count;
      const v = new THREE.Vector3();
      const avgN = new THREE.Vector3();
      let nCount = 0;
      for (let i = 0; i < idx; i++) {
        v.fromBufferAttribute(pos, i);
        if (v.distanceTo(centerLocal) < localRadius) {
          avgN.fromBufferAttribute(nor, i);
          nCount++;
        }
      }
      if (nCount > 0) avgN.divideScalar(nCount).normalize();

      if (settings.brush === 'deplacer') {
        const dx = info.event.movementX || 0;
        const dy = info.event.movementY || 0;
        const right = new THREE.Vector3().crossVectors(s.camera.getWorldDirection(new THREE.Vector3()), new THREE.Vector3(0, 1, 0)).normalize();
        if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
        const up = new THREE.Vector3().crossVectors(right, camDir).normalize();
        const worldStep = right.multiplyScalar(-dx * settings.size * 0.02).add(up.multiplyScalar(dy * settings.size * 0.02));
        worldStep.applyQuaternion(mesh.getWorldQuaternion(new THREE.Quaternion()).invert());
        if (mirror === 'x') worldStep.x *= -1;
        if (mirror === 'y') worldStep.y *= -1;
        if (mirror === 'z') worldStep.z *= -1;
        this.grabDelta.copy(worldStep);
      }

      const neighbors = settings.brush === 'lisser' || settings.brush === 'aplatir' ? buildAdjacency(geo) : null;

      for (let i = 0; i < idx; i++) {
        v.fromBufferAttribute(pos, i);
        const d = v.distanceTo(centerLocal);
        if (d > localRadius) continue;
        const t = 1 - d / localRadius;
        const falloff = t * t * (3 - 2 * t);
        const nrm = new THREE.Vector3().fromBufferAttribute(nor, i);
        if (mirror === 'x') nrm.x *= -1;
        if (mirror === 'y') nrm.y *= -1;
        if (mirror === 'z') nrm.z *= -1;

        switch (settings.brush) {
          case 'ajouter':
          case 'retirer': {
            const dir = settings.brush === 'ajouter' ? 1 : -1;
            v.addScaledVector(nrm, dir * falloff * strength * localRadius * 0.12);
            break;
          }
          case 'gonfler':
            v.addScaledVector(nrm, falloff * strength * localRadius * 0.14);
            break;
          case 'creuser':
            v.addScaledVector(nrm, -falloff * strength * localRadius * 0.16);
            break;
          case 'lisser': {
            const nb = neighbors![i];
            if (nb.length > 0) {
              const avg = new THREE.Vector3();
              nb.forEach((j) => avg.add(new THREE.Vector3().fromBufferAttribute(pos, j)));
              avg.divideScalar(nb.length);
              v.lerp(avg, falloff * strength * 0.6);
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
            v.addScaledVector(this.grabDelta, falloff);
            break;
          case 'pincer':
          case 'plis': {
            const radial = v.clone().sub(centerLocal);
            const radialInPlane = radial.clone().addScaledVector(avgN, -radial.dot(avgN));
            v.addScaledVector(radialInPlane.normalize(), -falloff * strength * localRadius * (settings.brush === 'plis' ? 0.18 : 0.1));
            if (settings.brush === 'plis') v.addScaledVector(avgN, -falloff * strength * localRadius * 0.05);
            break;
          }
          case 'details': {
            const seed = Math.sin(i * 127.1 + centerLocal.x * 311.7) * 43758.5453;
            const noise = (seed - Math.floor(seed)) - 0.5;
            v.addScaledVector(nrm, noise * falloff * strength * localRadius * 0.05);
            break;
          }
          case 'effacer': {
            const orig = geo.userData['novaSculptOriginal'] as Float32Array | undefined;
            if (orig) {
              v.set(orig[i * 3], orig[i * 3 + 1], orig[i * 3 + 2]).lerp(
                new THREE.Vector3().fromBufferAttribute(pos, i),
                1 - falloff
              );
            }
            break;
          }
        }
        pos.setXYZ(i, v.x, v.y, v.z);
      }
    };

    applyStamp(localPoint, 'none');
    const m = this.mirrorMap(mesh);
    if (settings.symX || settings.symY || settings.symZ) {
      const mirrored = localPoint.clone();
      let mirror: 'none' | 'x' | 'y' | 'z' = 'none';
      if (settings.symX) { mirrored.x *= -1; mirror = 'x'; }
      else if (settings.symY) { mirrored.y *= -1; mirror = 'y'; }
      else if (settings.symZ) { mirrored.z *= -1; mirror = 'z'; }
      let hasMirror = false;
      const mv = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        mv.fromBufferAttribute(pos, i);
        if (mv.distanceTo(mirrored) < localRadius && m[i] >= 0) { hasMirror = true; break; }
      }
      if (hasMirror) applyStamp(mirrored, mirror);
    }

    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    this.lastStamp.copy(worldPoint);
    this.app.markDirty();
    void camUp;
  }

  private updateCursor(info: PointerInfo): void {
    if (this.app.mode !== 'construction' || this.app.submode !== 'sculpter') {
      this.cursor.visible = false;
      return;
    }
    const { hits } = this.app.raycastFromEvent(info.event);
    const hit = hits.find((h) => (h.object as THREE.Mesh).isMesh && !h.object.userData['isBoneProxy']);
    if (hit) {
      this.cursor.visible = true;
      this.cursor.position.copy(hit.point);
      const n = hit.face ? hit.face.normal.clone() : new THREE.Vector3(0, 1, 0);
      n.transformDirection(hit.object.matrixWorld);
      this.cursor.lookAt(hit.point.clone().add(n));
      this.cursor.scale.setScalar(this.settings.size);
    } else {
      this.cursor.visible = false;
    }
  }

  showToast(msg: string): void {
    const evt = new CustomEvent('nova-toast', { detail: { msg, type: 'error' } });
    window.dispatchEvent(evt);
  }
}

function buildAdjacency(geo: THREE.BufferGeometry): number[][] {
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
  return neighbors.map((s) => Array.from(s));
}

export function subdivideForSculpting(app: App, obj: NObject): void {
  if (!obj.mesh) return;
  const geo = obj.mesh.geometry;
  const tris = (geo.index ? geo.index.count : geo.attributes['position'].count) / 3;
  if (tris > 300000) {
    window.dispatchEvent(new CustomEvent('nova-toast', { detail: { msg: 'Ce modèle est déjà très détaillé.', type: 'error' } }));
    return;
  }
  const detailed = loopSubdivide(geo);
  obj.mesh.geometry.dispose();
  obj.mesh.geometry = detailed;
  if (obj.kind === 'primitive') obj.kind = 'editable';
  obj.params = null;
  app.markDirty();
  app.emitChange();
  app.pushHistory('Ajout de détails (subdivision)');
}
