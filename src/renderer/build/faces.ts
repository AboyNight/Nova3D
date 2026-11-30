import * as THREE from 'three';

export interface FaceGroup {
  tris: number[];
  normal: THREE.Vector3;
  point: THREE.Vector3;
  vertices: Set<number>;
}

export function computeFaceGroups(geo: THREE.BufferGeometry, epsilon = 1e-3): FaceGroup[] {
  const index = geo.index;
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const triCount = index ? index.count / 3 : pos.count / 3;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), n = new THREE.Vector3();
  const groups: FaceGroup[] = [];
  const map = new Map<string, FaceGroup>();

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    n.copy(ab.subVectors(b, a)).cross(ac.subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    n.normalize();
    const d = n.dot(a);
    const key = `${Math.round(n.x / epsilon)}_${Math.round(n.y / epsilon)}_${Math.round(n.z / epsilon)}_${Math.round(d / epsilon / 8)}`;
    let g = map.get(key);
    if (!g) {
      g = { tris: [], normal: n.clone(), point: a.clone(), vertices: new Set() };
      map.set(key, g);
      groups.push(g);
    }
    g.tris.push(t);
    g.vertices.add(i0); g.vertices.add(i1); g.vertices.add(i2);
  }
  return groups;
}

export function findGroupAtFace(groups: FaceGroup[], faceIndex: number): FaceGroup | null {
  for (const g of groups) {
    if (g.tris.includes(faceIndex)) return g;
  }
  return null;
}

export function groupCentroid(geo: THREE.BufferGeometry, g: FaceGroup): THREE.Vector3 {
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  let count = 0;
  g.vertices.forEach((vi) => {
    c.x += pos.getX(vi); c.y += pos.getY(vi); c.z += pos.getZ(vi);
    count++;
  });
  if (count > 0) c.divideScalar(count);
  return c;
}

export function extrudeFaceGroup(geo: THREE.BufferGeometry, group: FaceGroup, direction: THREE.Vector3, distance: number): THREE.BufferGeometry {
  const out = geo.clone();
  const indexAttr = out.index;
  if (!indexAttr) return out;
  const oldIndex = indexAttr.array as ArrayLike<number>;
  const pos = out.attributes['position'] as THREE.BufferAttribute;
  const vertexCount = pos.count;

  const used = new Set<number>();
  for (const t of group.tris) {
    used.add(oldIndex[t * 3]); used.add(oldIndex[t * 3 + 1]); used.add(oldIndex[t * 3 + 2]);
  }

  const topOf = new Map<number, number>();
  const newPositions: number[] = [];
  const newNormals: number[] = [];
  const newUVs: number[] = [];
  const uv = out.attributes['uv'] as THREE.BufferAttribute | undefined;
  const nor = out.attributes['normal'] as THREE.BufferAttribute | undefined;

  used.forEach((vi) => {
    const topId = vertexCount + topOf.size;
    topOf.set(vi, topId);
    newPositions.push(pos.getX(vi) + direction.x * distance, pos.getY(vi) + direction.y * distance, pos.getZ(vi) + direction.z * distance);
    if (nor) newNormals.push(nor.getX(vi), nor.getY(vi), nor.getZ(vi));
    if (uv) newUVs.push(uv.getX(vi), uv.getY(vi));
  });

  const triangles: number[] = [];
  const groupSet = new Set(group.tris);
  for (let t = 0; t < oldIndex.length / 3; t++) {
    const i0 = oldIndex[t * 3], i1 = oldIndex[t * 3 + 1], i2 = oldIndex[t * 3 + 2];
    if (groupSet.has(t)) {
      triangles.push(topOf.get(i0)!, topOf.get(i1)!, topOf.get(i2)!);
    } else {
      triangles.push(i0, i1, i2);
    }
  }

  const directedEdges = new Map<string, [number, number]>();
  for (const t of group.tris) {
    const i0 = oldIndex[t * 3], i1 = oldIndex[t * 3 + 1], i2 = oldIndex[t * 3 + 2];
    const edges: [number, number][] = [[i0, i1], [i1, i2], [i2, i0]];
    for (const [a, b] of edges) {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (directedEdges.has(key)) directedEdges.delete(key);
      else directedEdges.set(key, [a, b]);
    }
  }

  const posArr = pos.array as Float32Array;
  const norArr = nor ? (nor.array as Float32Array) : null;
  const uvArr = uv ? (uv.array as Float32Array) : null;

  directedEdges.forEach(([a, b]) => {
    const ta = topOf.get(a)!, tb = topOf.get(b)!;
    triangles.push(a, b, tb);
    triangles.push(a, tb, ta);
    if (norArr) {
      const nx = group.normal.x, ny = group.normal.y, nz = group.normal.z;
      for (const vi of [a, b, ta, tb]) {
        norArr[vi * 3] = (norArr[vi * 3] + nx) * 0.5;
        norArr[vi * 3 + 1] = (norArr[vi * 3 + 1] + ny) * 0.5;
        norArr[vi * 3 + 2] = (norArr[vi * 3 + 2] + nz) * 0.5;
      }
    }
    if (uvArr) {
      for (const vi of [a, b, ta, tb]) {
        if (uvArr[vi * 2] === 0 && uvArr[vi * 2 + 1] === 0) {
          uvArr[vi * 2] = (posArr[vi * 3] + posArr[vi * 3 + 2]) * 0.5;
          uvArr[vi * 2 + 1] = (posArr[vi * 3 + 1] + posArr[vi * 3 + 2]) * 0.5;
        }
      }
    }
  });

  const finalPos = new Float32Array(posArr.length + newPositions.length);
  finalPos.set(posArr, 0);
  finalPos.set(newPositions, posArr.length);
  out.setAttribute('position', new THREE.BufferAttribute(finalPos, 3));

  if (norArr) {
    const finalNor = new Float32Array(norArr.length + newNormals.length);
    finalNor.set(norArr, 0);
    finalNor.set(newNormals, norArr.length);
    out.setAttribute('normal', new THREE.BufferAttribute(finalNor, 3));
  }
  if (uvArr) {
    const finalUV = new Float32Array(uvArr.length + newUVs.length);
    finalUV.set(uvArr, 0);
    finalUV.set(newUVs, uvArr.length);
    out.setAttribute('uv', new THREE.BufferAttribute(finalUV, 2));
  }

  out.setIndex(triangles);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}
