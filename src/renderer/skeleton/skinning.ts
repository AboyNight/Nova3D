import * as THREE from 'three';

export interface BoneSegment {
  boneName: string;
  a: THREE.Vector3;
  b: THREE.Vector3;
}

export function distanceToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = p.x - a.x, apy = p.y - a.y, apz = p.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  let t = 0;
  if (lenSq > 1e-10) {
    t = (apx * abx + apy * aby + apz * abz) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }
  const dx = apx - abx * t, dy = apy - aby * t, dz = apz - abz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export interface WeightResult {
  skinIndex: THREE.BufferAttribute;
  skinWeight: THREE.BufferAttribute;
}

export function computeAutoWeights(
  positions: Float32Array,
  segments: BoneSegment[],
  rigidBone: string | null = null,
  rigidFrom = -1,
  rigidTo = -1,
  maxInfluences = 4,
  power = 4
): WeightResult {
  const count = positions.length / 3;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  const dists = new Float64Array(segments.length);

  for (let i = 0; i < count; i++) {
    p.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    if (rigidBone !== null && i >= rigidFrom && i < rigidTo) {
      const ri = segments.findIndex((s) => s.boneName === rigidBone);
      skinIndex[i * 4] = ri >= 0 ? ri : 0;
      skinWeight[i * 4] = 1;
      continue;
    }
    for (let s = 0; s < segments.length; s++) {
      dists[s] = distanceToSegment(p, segments[s].a, segments[s].b);
    }
    const idx: number[] = [];
    for (let s = 0; s < segments.length; s++) idx.push(s);
    idx.sort((x, y) => dists[x] - dists[y]);
    const weights: number[] = [];
    for (let k = 0; k < Math.min(maxInfluences, idx.length); k++) {
      const d = Math.max(dists[idx[k]], 1e-4);
      weights.push(1 / Math.pow(d, power));
    }
    let total = 0;
    for (const w of weights) total += w;
    for (let k = 0; k < weights.length; k++) {
      skinIndex[i * 4 + k] = idx[k];
      skinWeight[i * 4 + k] = weights[k] / (total || 1);
    }
  }
  return {
    skinIndex: new THREE.BufferAttribute(skinIndex, 4),
    skinWeight: new THREE.BufferAttribute(skinWeight, 4)
  };
}

export function smoothSkinWeights(
  geo: THREE.BufferGeometry,
  passes = 1
): void {
  const index = geo.index;
  const si = geo.attributes['skinIndex'] as THREE.BufferAttribute;
  const sw = geo.attributes['skinWeight'] as THREE.BufferAttribute;
  if (!index || !si || !sw) return;
  const count = si.count;
  const neighbors: Set<number>[] = Array.from({ length: count }, () => new Set<number>());
  const arr = index.array as ArrayLike<number>;
  for (let i = 0; i < arr.length; i += 3) {
    for (const [a, b] of [[arr[i], arr[i + 1]], [arr[i + 1], arr[i + 2]], [arr[i + 2], arr[i]]] as [number, number][]) {
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
  }
  for (let pass = 0; pass < passes; pass++) {
    const baseI = new Uint16Array((si.array as ArrayLike<number>).length);
    const baseW = new Float32Array((sw.array as Float32Array).length);
    baseI.set(si.array as ArrayLike<number>);
    baseW.set(sw.array as Float32Array);
    for (let i = 0; i < count; i++) {
      if (neighbors[i].size === 0) continue;
      const acc = new Map<number, number>();
      neighbors[i].forEach((j) => {
        for (let k = 0; k < 4; k++) {
          const bIdx = baseI[j * 4 + k];
          const bW = baseW[j * 4 + k];
          if (bW > 0) acc.set(bIdx, (acc.get(bIdx) || 0) + bW);
        }
      });
      for (let k = 0; k < 4; k++) {
        const bIdx = baseI[i * 4 + k];
        const bW = baseW[i * 4 + k];
        const nAvg = (acc.get(bIdx) || 0) / neighbors[i].size;
        const blended = bW * 0.5 + nAvg * 0.5;
        si.setX(i * 4 + k, bIdx);
        sw.setX(i * 4 + k, blended);
      }
      let total = 0;
      for (let k = 0; k < 4; k++) total += sw.getX(i * 4 + k);
      if (total > 0) for (let k = 0; k < 4; k++) sw.setX(i * 4 + k, sw.getX(i * 4 + k) / total);
    }
    si.needsUpdate = true;
    sw.needsUpdate = true;
  }
}

export function paintWeightsRegion(
  geo: THREE.BufferGeometry,
  center: THREE.Vector3,
  radius: number,
  boneIndex: number,
  mode: 'renforcer' | 'reduire' | 'lisser'
): void {
  const si = geo.attributes['skinIndex'] as THREE.BufferAttribute;
  const sw = geo.attributes['skinWeight'] as THREE.BufferAttribute;
  if (!si || !sw) return;
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < si.count; i++) {
    p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const d = p.distanceTo(center);
    if (d > radius) continue;
    const falloff = 1 - d / radius;
    if (mode === 'lisser') {
      let total = 0;
      for (let k = 0; k < 4; k++) total += sw.getX(i * 4 + k);
      const target = 1 / 4;
      for (let k = 0; k < 4; k++) {
        const w = sw.getX(i * 4 + k);
        sw.setX(i * 4 + k, w + (target - w) * falloff * 0.5);
      }
      void total;
    } else {
      let found = -1;
      for (let k = 0; k < 4; k++) if (si.getX(i * 4 + k) === boneIndex) { found = k; break; }
      const delta = falloff * 0.3;
      if (mode === 'renforcer') {
        if (found >= 0) {
          sw.setX(i * 4 + found, Math.min(1, sw.getX(i * 4 + found) + delta));
        } else {
          for (let k = 0; k < 4; k++) if (sw.getX(i * 4 + k) === 0) { si.setX(i * 4 + k, boneIndex); sw.setX(i * 4 + k, delta); found = k; break; }
        }
      } else if (found >= 0) {
        sw.setX(i * 4 + found, Math.max(0, sw.getX(i * 4 + found) - delta));
      }
    }
    let total = 0;
    for (let k = 0; k < 4; k++) total += sw.getX(i * 4 + k);
    if (total > 0) for (let k = 0; k < 4; k++) sw.setX(i * 4 + k, sw.getX(i * 4 + k) / total);
  }
  sw.needsUpdate = true;
  si.needsUpdate = true;
}
