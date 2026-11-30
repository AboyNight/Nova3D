import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import type { App, NObject } from '../core/app';
import { newId } from '../core/app';
import { mergeAll } from '../core/geometry-utils';
import { buildStandardMaterial } from '../materials/materials';

export async function importFile(app: App, data: ArrayBuffer, fileName: string): Promise<NObject | null> {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  let root: THREE.Object3D;

  if (ext === 'glb' || ext === 'gltf') {
    root = await new Promise<THREE.Object3D>((resolve, reject) => {
      new GLTFLoader().parse(data, '', (gltf) => resolve(gltf.scene), (err) => reject(err));
    });
  } else if (ext === 'obj') {
    const text = new TextDecoder().decode(data);
    root = new OBJLoader().parse(text);
  } else if (ext === 'fbx') {
    root = new FBXLoader().parse(data, '');
  } else {
    throw new Error("Format non pris en charge. Formats acceptés : GLB, glTF, OBJ, FBX.");
  }

  const pieces: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      const g = m.geometry.clone();
      g.applyMatrix4(m.matrixWorld);
      if (g.attributes['color']) g.deleteAttribute('color');
      if (g.attributes['tangent']) g.deleteAttribute('tangent');
      if (g.attributes['uv2']) g.deleteAttribute('uv2');
      if (!g.attributes['normal']) g.computeVertexNormals();
      if (!g.attributes['uv']) {
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes['position'].count * 2), 2));
      }
      const srcMat = Array.isArray(m.material) ? m.material[0] : m.material;
      pieces.push({ geo: g, mat: convertMaterial(srcMat) });
    }
  });

  if (pieces.length === 0) throw new Error('Aucun maillage trouvé dans ce fichier.');

  const geos = pieces.map((p) => p.geo);
  const merged = mergeAll(geos, true);
  const materials = pieces.map((p) => p.mat);
  const mesh = new THREE.Mesh(merged, materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const box = new THREE.Box3().setFromBufferAttribute(merged.attributes['position'] as THREE.BufferAttribute);
  const center = box.getCenter(new THREE.Vector3());
  merged.translate(-center.x, -box.min.y, -center.z);

  const obj: NObject = {
    id: newId('import'),
    name: app.uniqueName(fileName.replace(/\.[^.]+$/, '')),
    kind: 'imported',
    root: new THREE.Group(),
    mesh,
    params: null,
    materialId: 'standard',
    visible: true
  };
  mesh.userData['novaId'] = obj.id;
  mesh.traverse((o) => { o.userData['novaId'] = obj.id; });
  obj.root.add(mesh);
  app.addObject(obj);
  app.select(obj.id);
  app.pushHistory('Importation : ' + fileName);
  return obj;
}

function convertMaterial(src: THREE.Material | undefined): THREE.MeshStandardMaterial {
  if (src instanceof THREE.MeshStandardMaterial) {
    const m = src.clone();
    m.side = THREE.FrontSide;
    return m;
  }
  const color = (src as THREE.MeshPhongMaterial | undefined)?.color?.clone() || new THREE.Color(0xb8bcc8);
  const m = buildStandardMaterial({
    id: 'imported', name: 'Importé',
    color: '#' + color.getHexString(),
    roughness: 0.6, metalness: 0.05, opacity: 1
  });
  const map = (src as THREE.MeshPhongMaterial | undefined)?.map;
  if (map) m.map = map;
  return m;
}
