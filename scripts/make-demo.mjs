import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

class FileReaderShim {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      if (this.onloadend) this.onloadend({ target: this });
      if (this.onload) this.onload({ target: this });
    });
  }
}
globalThis.FileReader = FileReaderShim;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'modeles');
mkdirSync(outDir, { recursive: true });

function geometryJSON(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  if (!g.attributes.uv) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(n * 2).fill(0), 2));
  }
  return {
    position: Array.from(g.attributes.position.array),
    normal: Array.from(g.attributes.normal.array),
    uv: Array.from(g.attributes.uv.array),
    index: []
  };
}

const materials = [
  { id: 'standard', name: 'Standard', color: '#9aa3b2', roughness: 0.65, metalness: 0.05, opacity: 1 },
  { id: 'metal', name: 'Métal', color: '#b8c0cc', roughness: 0.25, metalness: 0.9, opacity: 1 },
  { id: 'plastique', name: 'Plastique', color: '#e05a4e', roughness: 0.4, metalness: 0, opacity: 1 },
  { id: 'verre', name: 'Verre', color: '#aee3f5', roughness: 0.08, metalness: 0, opacity: 0.35 }
];

function prim(id, name, shape, mat, pos, extra = {}) {
  return {
    id, name, kind: 'primitive', visible: true, materialId: mat,
    transform: { position: pos, quaternion: [0, 0, 0, 1], scale: [1, 1, 1] },
    params: { shape, width: 1, height: 1, depth: 1, radius: 0.6, segments: 24, ...extra },
    geometry: geometryJSON(shapeGeo(shape, extra))
  };
}

function shapeGeo(shape, extra) {
  const w = extra.width ?? 1, h = extra.height ?? 1, r = extra.radius ?? 0.6;
  switch (shape) {
    case 'cube': return new THREE.BoxGeometry(w, h, extra.depth ?? 1);
    case 'sphere': return new THREE.SphereGeometry(r, 24, 16);
    case 'cylinder': return new THREE.CylinderGeometry(r, r, h, 24);
    case 'roue': return new THREE.TorusGeometry(r, r * 0.28, 16, 24);
    default: return new THREE.BoxGeometry(1, 1, 1);
  }
}

const doc = {
  version: 1,
  meta: { name: 'Scene de demonstration', app: 'NOVA 3D', savedAt: Date.now() },
  camera: { position: [4, 3.2, 5.5], target: [0, 0.6, 0] },
  materials,
  objects: [
    prim('demo_cube_1', 'Socle', 'cube', 'standard', [0, 0.5, 0], { width: 2.4, height: 1, depth: 2.4 }),
    prim('demo_sphere_1', 'Boule', 'sphere', 'metal', [-0.7, 1.45, -0.3], { radius: 0.55 }),
    prim('demo_cyl_1', 'Colonne', 'cylinder', 'plastique', [0.85, 1.3, 0.4], { radius: 0.28, height: 1.6 }),
    prim('demo_roue_1', 'Roue', 'roue', 'verre', [0.2, 1.9, -0.8], { radius: 0.5, width: 0.3 })
  ],
  animations: [],
  settings: { gridVisible: true, axesVisible: true, shading: 'materiaux', performanceMode: false }
};

writeFileSync(join(outDir, 'demo-scene.nova3d'), JSON.stringify(doc));
console.log('modeles/demo-scene.nova3d écrit');

const scene = new THREE.Scene();
const grp = new THREE.Group();
grp.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 1, 2.4)));
const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 24, 16));
s.position.set(-0.7, 1.45, -0.3);
grp.add(s);
const c = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.6, 24));
c.position.set(0.85, 1.3, 0.4);
grp.add(c);
scene.add(grp);

const exporter = new GLTFExporter();
exporter.parse(scene, (glb) => {
  writeFileSync(join(outDir, 'demo-objets.glb'), Buffer.from(glb));
  console.log('modeles/demo-objets.glb écrit (' + glb.byteLength + ' octets)');
}, (err) => { console.error('Echec GLB :', err); process.exit(1); }, { binary: true });
