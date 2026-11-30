import * as THREE from 'three';
import assert from 'node:assert/strict';

import { buildPrimitiveGeometry, DEFAULT_PARAMS } from '../src/renderer/core/objects';
import { computeFaceGroups, findGroupAtFace, extrudeFaceGroup } from '../src/renderer/build/faces';
import { smoothGeometry, loopSubdivide, decimateByClustering, solidifyGeometry, repairGeometry } from '../src/renderer/build/modify';
import { computeAutoWeights, distanceToSegment } from '../src/renderer/skeleton/skinning';
import { buildHumanoidSkeleton, makeRig } from '../src/renderer/skeleton/skeleton';
import { buildCharacterGeometry, buildCharacterMaterials, CHARACTER_MORPHS } from '../src/renderer/character/character';
import { DEFAULT_CHARACTER, charProportions } from '../src/renderer/character/proportions';
import { MATERIAL_PRESETS, buildStandardMaterial } from '../src/renderer/materials/materials';
import { buildMechanicalClip, ANIMATION_PRESETS } from '../src/renderer/animation/presets';
import { generateTwoPoseClip } from '../src/renderer/animation/easy';
import { Evaluator, Brush, SUBTRACTION, ADDITION } from 'three-bvh-csg';
import { sculptStamp, buildAdjacency, prepareGeometryForSculpt } from '../src/renderer/sculpt/sculpt';
import { createTemplate, TEMPLATES } from '../src/renderer/build/templates';
import { createManualSkeleton, addBone } from '../src/renderer/animation/rig';
import { enterEditPoints, exitEditPoints, isEditingPoints } from '../src/renderer/build/editpoints';

let passed = 0;
function check(name, fn) {
  try { fn(); console.log('  OK  ' + name); passed++; }
  catch (e) { console.error('  FAIL ' + name + ' :: ' + e.message); process.exitCode = 1; }
}

const shapes = ['cube', 'sphere', 'cylinder', 'cone', 'plane', 'torus', 'capsule', 'tube', 'wheel', 'panel', 'vase'];

check('11 primitives produisent une géométrie valide', () => {
  for (const s of shapes) {
    const g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: s });
    assert.ok(g.attributes.position && g.attributes.position.count > 0, s);
    assert.ok(g.index || g.attributes.position.count % 3 === 0, s);
  }
});

check('groupes de faces + extrusion réelle d\'un cube', () => {
  const g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: 'cube' });
  const groups = computeFaceGroups(g, 1e-3);
  assert.ok(groups.length >= 6, 'au moins 6 groupes de faces, reçu ' + groups.length);
  const bb0 = new THREE.Box3().setFromBufferAttribute(g.attributes.position);
  const grp = groups[0];
  const geo2 = extrudeFaceGroup(g, grp, grp.normal, 1.0);
  const bb1 = new THREE.Box3().setFromBufferAttribute(geo2.attributes.position);
  const grown = new THREE.Vector3().subVectors(bb1.max, bb1.min)
    .sub(new THREE.Vector3().subVectors(bb0.max, bb0.min));
  assert.ok(grown.length() > 0.5, 'bbox agrandie par extrusion');
});

check('lisser / subdiviser / décimer', () => {
  let g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: 'sphere' });
  const n0 = g.attributes.position.count;
  const sub = loopSubdivide(g);
  assert.ok(sub.attributes.position.count > n0, 'subdivision ajoute des sommets');
  const dec = decimateByClustering(sub, 0.4);
  assert.ok(dec.attributes.position.count < sub.attributes.position.count, 'décimation réduit');
  const sm = smoothGeometry(g, 2, 0.6);
  assert.ok(sm.attributes.position.count === n0, 'lissage conserve le compte');
});

check('épaisseur (solidify) sur un plan', () => {
  const g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: 'plane' });
  const s = solidifyGeometry(g, 0.1);
  assert.ok(s, 'solidify renvoie une géométrie');
  const bb = new THREE.Box3().setFromBufferAttribute(s.attributes.position);
  assert.ok(bb.max.z - bb.min.z > 0.05, 'épaisseur créée suivant Z');
});

check('repairGeometry ne casse pas un tore', () => {
  const g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: 'torus' });
  const r = repairGeometry(g);
  assert.ok(r.attributes.position.count > 0);
});

check('poids automatiques somment à 1', () => {
  const { rig, segments } = buildHumanoidSkeleton(DEFAULT_CHARACTER);
  const g = buildPrimitiveGeometry({ ...DEFAULT_PARAMS, shape: 'capsule' });
  const res = computeAutoWeights(g.attributes.position.array, segments);
  const w = res.skinWeight.array;
  for (let i = 0; i < w.length / 4; i++) {
    let sum = 0; for (let k = 0; k < 4; k++) sum += w[i * 4 + k];
    assert.ok(Math.abs(sum - 1) < 1e-3, 'somme poids = ' + sum);
  }
  assert.ok(distanceToSegment(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 1, 0)) < 1e-6);
});

check('squelette humanoïde : bassin→tête + 2 bras + 2 jambes', () => {
  const { rig } = buildHumanoidSkeleton(DEFAULT_CHARACTER);
  const names = rig.bones.map((b) => b.name);
  for (const expected of ['Bassin', 'Torse', 'Tête', 'BrasG', 'BrasD', 'CuisseG', 'CuisseD']) {
    assert.ok(names.some((n) => n.includes(expected) || n === expected), 'os manquant : ' + expected + ' dans [' + names.join(', ') + ']');
  }
});

check('personnage : géométrie fusionnée, 8 matériaux, 5 morphs', () => {
  const built = buildCharacterGeometry(DEFAULT_CHARACTER);
  assert.ok(built.materials.length === 8, 'matériaux = ' + built.materials.length);
  assert.ok(built.partRanges.length > 5, 'parties');
  assert.ok(built.geometry.morphAttributes.position.length === CHARACTER_MORPHS.length,
    'morphs = ' + built.geometry.morphAttributes.position.length);
  assert.ok(built.geometry.attributes.skinIndex, 'attributs de skinning présents');
  const mats = buildCharacterMaterials(DEFAULT_CHARACTER);
  assert.ok(mats.length === 8);
});

check('CSG volumétrique réel : soustraction et union', () => {
  const ev = new Evaluator();
  const a = new Brush(new THREE.BoxGeometry(1, 1, 1)); a.updateMatrixWorld();
  const b = new Brush(new THREE.BoxGeometry(0.4, 0.4, 0.4)); b.updateMatrixWorld();
  const sub = ev.evaluate(a, b, SUBTRACTION);
  const uni = ev.evaluate(a, b, ADDITION);
  assert.ok(sub.geometry.index.count / 3 > a.geometry.index.count / 3, 'soustraction crée des faces internes');
  assert.ok(uni.geometry.index.count / 3 < a.geometry.index.count / 3 * 2, 'union raisonnable');
});

check('clip mécanique : temps bornés + quaternions valides', () => {
  const clip = buildMechanicalClip('Roue', { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }, 'rotation', 'x', Math.PI * 2, 2);
  assert.ok(clip.duration === 2);
  const tr = clip.tracks[0];
  assert.ok(tr.name === 'Roue.quaternion');
  for (let i = 0; i < tr.times.length; i++) assert.ok(tr.times[i] >= 0 && tr.times[i] <= 2);
  const q = new THREE.Quaternion(tr.values[0], tr.values[1], tr.values[2], tr.values[3]);
  assert.ok(Math.abs(q.length() - 1) < 1e-4);
});

check('10+ presets d\'animation définis', () => {
  assert.ok(ANIMATION_PRESETS.length >= 10, 'presets = ' + ANIMATION_PRESETS.length);
});

check('animation 3 étapes : interpolation entre deux poses', () => {
  const poseA = { bones: { BrasG: [0, 0, 0, 1] }, roots: { Corps: { position: [0, 0, 0], quaternion: [0, 0, 0, 1] } } };
  const poseB = { bones: { BrasG: [0, 0, Math.sin(Math.PI / 4), Math.cos(Math.PI / 4)] }, roots: { Corps: { position: [0, 0.5, 0], quaternion: [0, 0, 0, 1] } } };
  const clip = generateTwoPoseClip('Test', poseA, poseB, 1.5);
  assert.ok(clip.duration === 1.5);
  const qTrack = clip.tracks.find((t) => t.name === 'BrasG.quaternion');
  const pTrack = clip.tracks.find((t) => t.name === 'Corps.position');
  assert.ok(qTrack && qTrack.times.length >= 2, 'track quaternion');
  assert.ok(pTrack && pTrack.times.length >= 2, 'track position');
  const node = new THREE.Object3D(); node.name = 'Corps';
  const mixer = new THREE.AnimationMixer(node);
  mixer.clipAction(clip).play();
  mixer.setTime(0.75);
  assert.ok(Math.abs(node.position.y - 0.25) < 1e-3, 'interpolation du milieu : y = ' + node.position.y);
  const bone = new THREE.Bone(); bone.name = 'BrasG';
  const mixer2 = new THREE.AnimationMixer(bone);
  mixer2.clipAction(clip).play();
  mixer2.setTime(0.75);
  assert.ok(Math.abs(bone.quaternion.z - Math.sin(Math.PI / 8)) < 1e-2, 'interpolation slerp quaternion : z = ' + bone.quaternion.z);
});

check('matériaux : au moins 9 presets et instances valides', () => {
  assert.ok(MATERIAL_PRESETS.length >= 9, 'presets = ' + MATERIAL_PRESETS.length);
  const ids = MATERIAL_PRESETS.map((m) => m.id);
  assert.ok(new Set(ids).size === ids.length, 'ids uniques');
  const m = buildStandardMaterial(MATERIAL_PRESETS[0]);
  assert.ok(m.isMeshStandardMaterial);
});

check('proportions cohérentes', () => {
  const pr = charProportions(DEFAULT_CHARACTER);
  assert.ok(pr.hipY > 0 && pr.shoulderY > pr.chestY && pr.chestY > pr.hipY, 'empilement vertical');
  assert.ok(pr.headCY > pr.shoulderY);
});

check('sculpture : soudure des sommets (cube 24 → 8 sommets, sans coutures)', () => {
  const cube = new THREE.BoxGeometry(1, 1, 1);
  assert.equal(cube.attributes.position.count, 24, 'cube brut = 24 sommets (doublons aux coutures)');
  const welded = prepareGeometryForSculpt(cube);
  assert.equal(welded.attributes.position.count, 8, 'cube soudé = 8 sommets');
  assert.ok(welded.index, 'géométrie soudée indexée');
  const adj = buildAdjacency(welded);
  assert.equal(adj.length, 8);
  assert.ok(adj.every((n) => n.length >= 3), 'chaque sommet a au moins 3 voisins');
});

check('sculpture : 20 tampons au même point n’explosent pas le maillage', () => {
  const sphere = prepareGeometryForSculpt(new THREE.SphereGeometry(1, 48, 32));
  const before = (sphere.attributes.position.array).slice();
  const center = new THREE.Vector3(0, 1, 0);
  const adj = buildAdjacency(sphere);
  for (let i = 0; i < 20; i++) {
    sculptStamp(sphere, center, 0.4, 'ajouter', 1, 'none', adj);
  }
  const pos = sphere.attributes.position;
  let maxDelta = 0;
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - before[i * 3];
    const dy = pos.getY(i) - before[i * 3 + 1];
    const dz = pos.getZ(i) - before[i * 3 + 2];
    maxDelta = Math.max(maxDelta, Math.sqrt(dx * dx + dy * dy + dz * dz));
  }
  assert.ok(maxDelta < 0.4, 'déplacement max = ' + maxDelta.toFixed(3) + ' (< rayon 0.4, pas d’explosion)');
  assert.ok(Number.isFinite(maxDelta), 'aucun NaN après 20 tampons');
});

check('modèles : épée fusionnée en un objet, voiture en pièces séparées', () => {
  const objects = new Map();
  const appMock = {
    objects,
    selection: [],
    uniqueName: (n) => n,
    pushHistory: () => {},
    beginHistoryBatch: () => {},
    endHistoryBatch: () => {},
    addObject: (o) => objects.set(o.id, o),
    removeObject: (id) => objects.delete(id),
    select: (id) => { appMock.selection = [id]; },
    clearSelection: () => { appMock.selection = []; },
    emitChange: () => {},
    markDirty: () => {},
    getSelectedObjects: () => appMock.selection.map((id) => objects.get(id)).filter(Boolean)
  };
  assert.ok(TEMPLATES.length >= 7, 'au moins 7 modèles proposés');
  const sword = createTemplate(appMock, 'epee');
  assert.ok(sword && sword.mesh, 'épée créée');
  assert.equal(objects.size, 1, 'épée = 1 objet fusionné, size = ' + objects.size);
  const sg = sword.mesh.geometry;
  const tris = sg.index ? sg.index.count / 3 : sg.attributes.position.count / 3;
  assert.ok(tris > 100, 'épée a de la géométrie : ' + tris + ' triangles');
  const car = createTemplate(appMock, 'voiture');
  assert.ok(car && car.mesh, 'voiture créée');
  assert.equal(objects.size, 9, 'épée (1) + voiture (8 pièces) = 9 objets, size = ' + objects.size);
  for (const o of objects.values()) {
    const g = o.mesh.geometry;
    assert.ok(g.attributes.position && g.attributes.position.count > 0, 'géométrie valide pour ' + o.name);
  }
});

check('squelette manuel : créé sur un objet, os enfant ajouté, prêt à fusionner', () => {
  const overlay = new THREE.Group();
  const objects = new Map();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  const obj = { id: 'x1', name: 'Cube', kind: 'editable', root: new THREE.Group(), mesh, params: null, materialId: 'standard', visible: true };
  objects.set(obj.id, obj);
  const appMock = {
    overlayRoot: overlay, objects, selection: [obj.id], markDirty: () => {},
    getSelectedObject: () => obj
  };
  assert.ok(createManualSkeleton(appMock, obj), 'squelette créé');
  assert.ok(obj.skeletonRig, 'rig présent');
  assert.equal(obj.skeletonRig.bones.length, 1, '1 os de départ');
  assert.ok(obj.skeletonRig.helper.visible, 'squelette visible');
  const child = addBone(appMock, obj.skeletonRig.rootBone, 'Os');
  assert.ok(child, 'os enfant ajouté');
  assert.equal(obj.skeletonRig.bones.length, 2, '2 os maintenant');
  obj.skeletonRig.dispose();
});

check('mode Points : entrée, sommets soudés, sortie propre', () => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  const obj = { id: 'x2', name: 'Cube 2', kind: 'primitive', root: new THREE.Group(), mesh, params: null, materialId: 'standard', visible: true };
  const appMock = { markDirty: () => {} };
  assert.ok(enterEditPoints(appMock, obj), 'entrée en mode Points');
  assert.ok(isEditingPoints());
  assert.equal(mesh.geometry.attributes.position.count, 8, 'sommets soudés : 8');
  assert.equal(obj.kind, 'editable', 'objet devenu éditable');
  assert.ok(mesh.children.some((c) => c.isPoints), 'visualisation des points présente');
  exitEditPoints();
  assert.ok(!isEditingPoints(), 'sortie propre');
  assert.ok(!mesh.children.some((c) => c.isPoints), 'points retirés du maillage');
});

check('sculpture : préparation automatique d’un cube non-indexé', () => {
  const cube = new THREE.BoxGeometry(1, 1, 1);
  cube.deleteAttribute('uv');
  const nonIndexed = cube.toNonIndexed();
  assert.ok(!nonIndexed.index, 'départ non-indexé');
  const ready = prepareGeometryForSculpt(nonIndexed);
  assert.ok(ready.index, 'géométrie soudée et indexée');
  assert.ok(ready.attributes.position.count < nonIndexed.attributes.position.count, 'sommets fusionnés');
  assert.ok(ready.attributes.normal, 'normales présentes');
  sculptStamp(ready, new THREE.Vector3(0.5, 0.5, 0), 0.3, 'gonfler', 0.5, 'none', buildAdjacency(ready));
  assert.ok(Number.isFinite(ready.attributes.position.getY(0)), 'tampon sans NaN après soudure');
});

console.log('\\nTests : ' + passed + ' réussis, ' + (process.exitCode ? 'ÉCHECS' : 'aucun échec'));
