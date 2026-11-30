import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { App, NObject } from '../core/app';
import { newId } from '../core/app';
import { mergeAll } from '../core/geometry-utils';
import { buildStandardMaterial, getPreset } from '../materials/materials';

export function smoothGeometry(geo: THREE.BufferGeometry, passes = 1, strength = 0.5): THREE.BufferGeometry {
  const out = geo.clone();
  const index = out.index;
  if (!index) return out;
  const pos = out.attributes['position'] as THREE.BufferAttribute;
  const n = pos.count;
  const neighbors: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  const arr = index.array as ArrayLike<number>;
  for (let i = 0; i < arr.length; i += 3) {
    const a = arr[i], b = arr[i + 1], c = arr[i + 2];
    neighbors[a].add(b); neighbors[a].add(c);
    neighbors[b].add(a); neighbors[b].add(c);
    neighbors[c].add(a); neighbors[c].add(b);
  }
  const v = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let p = 0; p < passes; p++) {
    const base = (pos.array as Float32Array).slice();
    for (let i = 0; i < n; i++) {
      if (neighbors[i].size === 0) continue;
      sum.set(0, 0, 0);
      neighbors[i].forEach((j) => {
        sum.x += base[j * 3]; sum.y += base[j * 3 + 1]; sum.z += base[j * 3 + 2];
      });
      sum.divideScalar(neighbors[i].size);
      v.set(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]).lerp(sum, strength);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    pos.needsUpdate = true;
  }
  out.computeVertexNormals();
  return out;
}

export function loopSubdivide(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const indexed = geo.index ? geo : (geo.clone() as THREE.BufferGeometry);
  if (!indexed.index) {
    const count = indexed.attributes['position'].count;
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    indexed.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  const pos = indexed.attributes['position'] as THREE.BufferAttribute;
  const index = indexed.index!;
  const triCount = index.count / 3;
  const P: number[] = Array.from(pos.array as Float32Array);

  interface EdgeInfo { a: number; b: number; opp: number[]; boundary: boolean; mid: number }
  const edgeMap = new Map<string, EdgeInfo>();
  const getEdge = (a: number, b: number): EdgeInfo => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let e = edgeMap.get(key);
    if (!e) {
      e = { a: Math.min(a, b), b: Math.max(a, b), opp: [], boundary: true, mid: -1 };
      edgeMap.set(key, e);
    }
    return e;
  };

  for (let t = 0; t < triCount; t++) {
    const a = index.getX(t * 3), b = index.getX(t * 3 + 1), c = index.getX(t * 3 + 2);
    for (const [u, v, w] of [[a, b, c], [b, c, a], [c, a, b]] as [number, number, number][]) {
      const e = getEdge(u, v);
      e.opp.push(w);
    }
  }
  edgeMap.forEach((e) => {
    if (e.opp.length >= 2) e.boundary = false;
  });

  const newPositions: number[] = P.slice();
  edgeMap.forEach((e) => {
    const mid = newPositions.length / 3;
    const ax = P[e.a * 3], ay = P[e.a * 3 + 1], az = P[e.a * 3 + 2];
    const bx = P[e.b * 3], by = P[e.b * 3 + 1], bz = P[e.b * 3 + 2];
    let mx: number, my: number, mz: number;
    if (!e.boundary && e.opp.length >= 2) {
      const o1 = e.opp[0] * 3, o2 = e.opp[1] * 3;
      mx = (6 * (ax + bx) + (P[o1] + P[o2])) / 16;
      my = (6 * (ay + by) + (P[o1 + 1] + P[o2 + 1])) / 16;
      mz = (6 * (az + bz) + (P[o1 + 2] + P[o2 + 2])) / 16;
    } else {
      mx = (ax + bx) / 2; my = (ay + by) / 2; mz = (az + bz) / 2;
    }
    e.mid = mid;
    newPositions.push(mx, my, mz);
  });

  const neighbors: number[][] = Array.from({ length: pos.count }, () => []);
  const onBoundary = new Set<number>();
  edgeMap.forEach((e) => {
    neighbors[e.a].push(e.b);
    neighbors[e.b].push(e.a);
    if (e.boundary) { onBoundary.add(e.a); onBoundary.add(e.b); }
  });

  for (let i = 0; i < pos.count; i++) {
    const nb = neighbors[i];
    if (nb.length === 0) continue;
    if (onBoundary.has(i) && nb.length >= 2) {
      const bn = nb.filter((j) => onBoundary.has(j));
      if (bn.length === 2) {
        const p = i * 3;
        for (let k = 0; k < 3; k++) {
          newPositions[p + k] = (10 / 16) * P[p + k] + (3 / 16) * (P[bn[0] * 3 + k] + P[bn[1] * 3 + k]);
        }
      }
      continue;
    }
    const n = nb.length;
    const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
    const p = i * 3;
    for (let k = 0; k < 3; k++) {
      let s = 0;
      for (const j of nb) s += P[j * 3 + k];
      newPositions[p + k] = (1 - n * beta) * P[p + k] + beta * s;
    }
  }

  const triangles: number[] = [];
  for (let t = 0; t < triCount; t++) {
    const a = index.getX(t * 3), b = index.getX(t * 3 + 1), c = index.getX(t * 3 + 2);
    const mab = edgeMap.get(a < b ? `${a}_${b}` : `${b}_${a}`)!.mid;
    const mbc = edgeMap.get(b < c ? `${b}_${c}` : `${c}_${b}`)!.mid;
    const mca = edgeMap.get(c < a ? `${c}_${a}` : `${a}_${c}`)!.mid;
    triangles.push(a, mab, mca, mab, b, mbc, mca, mbc, c, mab, mbc, mca);
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPositions, 3));
  if (indexed.attributes['uv']) {
    const uv = indexed.attributes['uv'] as THREE.BufferAttribute;
    const uvArr = Array.from(uv.array as Float32Array);
    edgeMap.forEach((e) => {
      uvArr.push((uvArr[e.a * 2] + uvArr[e.b * 2]) / 2, (uvArr[e.a * 2 + 1] + uvArr[e.b * 2 + 1]) / 2);
    });
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  }
  out.setIndex(triangles);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

export function decimateByClustering(geo: THREE.BufferGeometry, cellSize: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  const pos = nonIndexed.attributes['position'] as THREE.BufferAttribute;
  const uvAttr = nonIndexed.attributes['uv'] as THREE.BufferAttribute | undefined;
  const rep = new Map<string, { x: number; y: number; z: number; u: number; v: number; c: number; id: number }>();
  const remap = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x / cellSize)}_${Math.round(y / cellSize)}_${Math.round(z / cellSize)}`;
    let r = rep.get(key);
    if (!r) {
      r = { x: 0, y: 0, z: 0, u: 0, v: 0, c: 0, id: rep.size };
      rep.set(key, r);
    }
    r.x += x; r.y += y; r.z += z; r.c++;
    if (uvAttr) { r.u += uvAttr.getX(i); r.v += uvAttr.getY(i); }
    remap[i] = r.id;
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  rep.forEach((r) => {
    positions.push(r.x / r.c, r.y / r.c, r.z / r.c);
    uvs.push(r.u / r.c, r.v / r.c);
  });
  const triangles: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    const i0 = remap[i], i1 = remap[i + 1], i2 = remap[i + 2];
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;
    a.set(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
    b.set(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
    c.set(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
    if (ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq() < 1e-14) continue;
    triangles.push(i0, i1, i2);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(triangles);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

export function repairGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = geo.clone();
  try {
    out = mergeVertices(out, 1e-4);
  } catch { /* keep as-is */ }
  out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

export function solidifyGeometry(geo: THREE.BufferGeometry, thickness: number): THREE.BufferGeometry | null {
  const g = geo.clone();
  g.computeVertexNormals();
  const index = g.index;
  if (!index) return null;
  const pos = g.attributes['position'] as THREE.BufferAttribute;
  const nor = g.attributes['normal'] as THREE.BufferAttribute;
  const uv = g.attributes['uv'] as THREE.BufferAttribute | undefined;

  const edgeCount = new Map<string, [number, number, number]>();
  const arr = index.array as ArrayLike<number>;
  for (let t = 0; t < arr.length; t += 3) {
    for (const [a, b] of [[arr[t], arr[t + 1]], [arr[t + 1], arr[t + 2]], [arr[t + 2], arr[t]]] as [number, number][]) {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = edgeCount.get(key);
      if (e) e[2]++;
      else edgeCount.set(key, [a, b, 1]);
    }
  }
  const boundary: [number, number][] = [];
  edgeCount.forEach((e) => { if (e[2] === 1) boundary.push([e[0], e[1]]); });
  if (boundary.length === 0) return null;

  const vertexCount = pos.count;
  const positions = Array.from(pos.array as Float32Array);
  const normals = Array.from(nor.array as Float32Array);
  const uvs = uv ? Array.from(uv.array as Float32Array) : null;

  const innerOf = new Map<number, number>();
  for (let i = 0; i < vertexCount; i++) {
    const inner = vertexCount + (innerOf.size);
    innerOf.set(i, inner);
    positions.push(
      positions[i * 3] - nor.getX(i) * thickness,
      positions[i * 3 + 1] - nor.getY(i) * thickness,
      positions[i * 3 + 2] - nor.getZ(i) * thickness
    );
    normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    if (uvs) uvs.push(uvs[i * 2], uvs[i * 2 + 1]);
  }

  const triangles: number[] = [];
  for (let t = 0; t < arr.length; t += 3) {
    triangles.push(arr[t], arr[t + 1], arr[t + 2]);
  }
  for (let t = 0; t < arr.length; t += 3) {
    triangles.push(innerOf.get(arr[t])!, innerOf.get(arr[t + 2])!, innerOf.get(arr[t + 1])!);
  }
  for (const [a, b] of boundary) {
    const ia = innerOf.get(a)!, ib = innerOf.get(b)!;
    triangles.push(a, ia, ib);
    triangles.push(a, ib, b);
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  if (uvs) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(triangles);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

export function separateComponents(app: App, obj: NObject): number {
  const mesh = obj.mesh;
  if (!mesh) return 0;
  const geo = mesh.geometry;
  const index = geo.index;
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  if (!index) return 0;
  const n = pos.count;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  const arr = index.array as ArrayLike<number>;
  for (let t = 0; t < arr.length; t += 3) {
    union(arr[t], arr[t + 1]); union(arr[t + 1], arr[t + 2]);
  }
  const compVerts = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let list = compVerts.get(root);
    if (!list) { list = []; compVerts.set(root, list); }
    list.push(i);
  }
  if (compVerts.size <= 1) return 0;

  const srcPos = pos.array as Float32Array;
  const srcNor = geo.attributes['normal'] ? (geo.attributes['normal'].array as Float32Array) : null;
  const srcUV = geo.attributes['uv'] ? (geo.attributes['uv'].array as Float32Array) : null;
  const created: NObject[] = [];
  compVerts.forEach((verts) => {
    const used = new Set<number>();
    verts.forEach((v) => used.add(v));
    const localIdx = new Map<number, number>();
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const triangles: number[] = [];
    const remap = (v: number): number => {
      let li = localIdx.get(v);
      if (li === undefined) {
        li = localIdx.size;
        localIdx.set(v, li);
        positions.push(srcPos[v * 3], srcPos[v * 3 + 1], srcPos[v * 3 + 2]);
        if (srcNor) normals.push(srcNor[v * 3], srcNor[v * 3 + 1], srcNor[v * 3 + 2]);
        if (srcUV) uvs.push(srcUV[v * 2], srcUV[v * 2 + 1]);
      }
      return li;
    };
    for (let t = 0; t < arr.length; t += 3) {
      if (!used.has(arr[t])) continue;
      triangles.push(remap(arr[t]), remap(arr[t + 1]), remap(arr[t + 2]));
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (srcNor) out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    if (srcUV) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    out.setIndex(triangles);
    out.computeVertexNormals();

    const partMesh = new THREE.Mesh(out, (mesh.material as THREE.Material).clone());
    partMesh.castShadow = true;
    partMesh.receiveShadow = true;
    const newObj: NObject = {
      id: newId('obj'),
      name: app.uniqueName(obj.name + ' — partie'),
      kind: 'editable',
      root: new THREE.Group(),
      mesh: partMesh,
      params: null,
      materialId: obj.materialId,
      visible: true
    };
    partMesh.userData['novaId'] = newObj.id;
    newObj.root.position.copy(obj.root.position);
    newObj.root.quaternion.copy(obj.root.quaternion);
    newObj.root.scale.copy(obj.root.scale);
    newObj.root.add(partMesh);
    created.push(newObj);
  });

  app.beginHistoryBatch();
  try {
    app.removeObject(obj.id);
    created.forEach((o) => app.addObject(o));
  } finally {
    app.endHistoryBatch();
  }
  app.setSelection(created.map((o) => o.id));
  app.pushHistory('Séparation des parties');
  return created.length;
}

export function mergeSelected(app: App): NObject | null {
  const objs = app.getSelectedObjects().filter((o) => o.mesh);
  if (objs.length < 2) return null;
  const geos: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  for (const o of objs) {
    o.root.updateWorldMatrix(true, true);
    o.root.traverse((child) => {
      const cm = child as THREE.Mesh;
      if (cm.isMesh && cm.userData['novaId'] === o.id) {
        const g = cm.geometry.clone();
        cm.updateWorldMatrix(true, false);
        m.copy(cm.matrixWorld).premultiply(new THREE.Matrix4().copy(o.root.matrixWorld).invert());
        void m;
        g.applyMatrix4(cm.matrixWorld);
        if (g.attributes['color']) g.deleteAttribute('color');
        if (g.attributes['tangent']) g.deleteAttribute('tangent');
        geos.push(g);
      }
    });
  }
  if (geos.length < 2) return null;
  const merged = mergeAll(geos, false);
  const first = objs[0];
  const mat = buildStandardMaterial(getPreset(first.materialId));
  const mesh = new THREE.Mesh(merged, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const obj: NObject = {
    id: newId('obj'),
    name: app.uniqueName('Objet fusionné'),
    kind: 'editable',
    root: new THREE.Group(),
    mesh,
    params: null,
    materialId: first.materialId,
    visible: true
  };
  mesh.userData['novaId'] = obj.id;
  obj.root.position.set(0, 0, 0);
  obj.root.add(mesh);
  app.beginHistoryBatch();
  try {
    objs.forEach((o) => app.removeObject(o.id));
    app.addObject(obj);
  } finally {
    app.endHistoryBatch();
  }
  app.select(obj.id);
  app.pushHistory('Fusion de ' + objs.length + ' objets');
  return obj;
}
