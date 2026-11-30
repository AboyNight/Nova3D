import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function ensureUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes['uv']) {
    const count = geo.attributes['position'].count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return geo;
}

export function mergeAll(geos: THREE.BufferGeometry[], useGroups = false): THREE.BufferGeometry {
  const prepared = geos.map((g) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    ensureUV(c);
    if (!c.attributes['normal']) c.computeVertexNormals();
    return c;
  });
  const merged = useGroups ? mergeGeometries(prepared, true) : mergeGeometries(prepared, false);
  if (!merged) throw new Error('Fusion des géométries impossible');
  return merged;
}

export function transformed(geo: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = geo.clone();
  g.applyMatrix4(m);
  return g;
}

export function roundedBoxGeometry(width: number, height: number, depth: number, radius: number, segments = 6): THREE.BufferGeometry {
  const r = Math.min(radius, width / 2 - 0.001, height / 2 - 0.001, depth / 2 - 0.001);
  const geo = new THREE.BoxGeometry(width, height, depth, segments, segments, segments);
  const pos = geo.attributes['position'] as THREE.BufferAttribute;
  const halfW = width / 2 - r;
  const halfH = height / 2 - r;
  const halfD = depth / 2 - r;
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    inner.set(
      THREE.MathUtils.clamp(v.x, -halfW, halfW),
      THREE.MathUtils.clamp(v.y, -halfH, halfH),
      THREE.MathUtils.clamp(v.z, -halfD, halfD)
    );
    dir.subVectors(v, inner);
    if (dir.lengthSq() > 1e-10) {
      dir.normalize().multiplyScalar(r);
      v.copy(inner).add(dir);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function pipeGeometry(outerR: number, innerR: number, height: number, seg = 32): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(outerR, 0),
    new THREE.Vector2(outerR, height),
    new THREE.Vector2(innerR, height),
    new THREE.Vector2(innerR, 0),
    new THREE.Vector2(outerR, 0)
  ];
  const geo = new THREE.LatheGeometry(pts, seg);
  geo.translate(0, -height / 2, 0);
  return geo;
}

export function wheelGeometry(radius: number, tireR: number, width: number, seg = 28): THREE.BufferGeometry {
  const tire = new THREE.TorusGeometry(radius - tireR, tireR, 14, seg);
  const rim = new THREE.CylinderGeometry(radius - tireR * 0.8, radius - tireR * 0.8, width, seg);
  const hub = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width * 1.06, 16);
  rim.rotateX(Math.PI / 2);
  hub.rotateX(Math.PI / 2);
  const merged = mergeAll([tire, rim, hub]);
  merged.rotateY(Math.PI / 2);
  return merged;
}

export function vaseGeometry(height: number, radius: number, bulge: number, seg = 40): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const r = radius * (0.45 + 0.55 * Math.sin(Math.PI * (0.15 + t * 0.85)) + bulge * 0.5 * Math.sin(Math.PI * t));
    pts.push(new THREE.Vector2(Math.max(0.02, r * (t > 0.92 ? (1 - t) * 10 : 1) * (t > 0.92 ? 1 : 1)), t * height));
  }
  pts[pts.length - 1].x = radius * 0.45;
  const geo = new THREE.LatheGeometry(pts, seg);
  geo.translate(0, -height / 2, 0);
  return geo;
}

export function cloneMeshGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  return mesh.geometry.index ? mesh.geometry.clone() : mesh.geometry.clone();
}

export function triangleCount(geo: THREE.BufferGeometry): number {
  return geo.index ? geo.index.count / 3 : geo.attributes['position'].count / 3;
}
