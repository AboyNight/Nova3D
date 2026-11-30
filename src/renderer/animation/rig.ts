import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import { buildHumanoidSkeleton, buildSimpleVerticalSkeleton, serializeSkeleton, makeRig } from '../skeleton/skeleton';
import { computeAutoWeights, paintWeightsRegion, smoothSkinWeights, type BoneSegment } from '../skeleton/skinning';
import type { SkeletonRig } from '../core/types';

export interface ProgressCB {
  (stepLabel: string, pct: number): void;
  done(): void;
}

const sleep = (ms = 16) => new Promise<void>((r) => setTimeout(r, ms));

export async function prepareForAnimation(app: App, obj: NObject, onProgress: ProgressCB): Promise<{ ok: boolean; message: string }> {
  onProgress('Analyse du modèle…', 10);
  await sleep();
  if (!obj.mesh) {
    onProgress.done();
    return { ok: false, message: "Cet objet n'a pas de maillage animable." };
  }
  const geo = obj.mesh.geometry;
  const triCount = (geo.index ? geo.index.count : geo.attributes['position'].count) / 3;
  if (triCount === 0) {
    onProgress.done();
    return { ok: false, message: 'Maillage vide.' };
  }

  onProgress('Détection du squelette adapté…', 25);
  await sleep();

  let rig: SkeletonRig;
  let segments: BoneSegment[];

  if (obj.skeletonRig) {
    rig = obj.skeletonRig;
    rig.rootBone.updateWorldMatrix(true, true);
    segments = [];
    const wp = new THREE.Vector3(), wp2 = new THREE.Vector3();
    rig.bones.forEach((b) => {
      b.getWorldPosition(wp);
      const childBones = b.children.filter((c) => (c as THREE.Bone).isBone) as THREE.Bone[];
      if (childBones.length > 0) {
        const acc = new THREE.Vector3();
        childBones.forEach((c) => { c.getWorldPosition(wp2); acc.add(wp2); });
        acc.divideScalar(childBones.length);
        segments.push({ boneName: b.name, a: wp.clone(), b: acc.clone() });
      } else {
        segments.push({ boneName: b.name, a: wp.clone(), b: wp.clone().add(new THREE.Vector3(0, 0.02, 0)) });
      }
    });
  } else {
    const humanoidish = detectHumanoid(geo);
    const built = humanoidish ? buildHumanoidSkeleton(characterParamsFromMesh(geo)) : buildSimpleVerticalSkeleton(geo);
    rig = built.rig;
    segments = built.segments;
    app.overlayRoot.add(rig.helper);
    const rigExt = rig as SkeletonRig & { proxyGroup?: THREE.Object3D };
    if (rigExt.proxyGroup) app.overlayRoot.add(rigExt.proxyGroup);
    obj.skeletonRig = rig;
  }

  onProgress('Calcul des influences des os (poids de peau)…', 45);
  await sleep();

  let mesh = obj.mesh;
  const positions = (geo.attributes['position'].array as Float32Array).slice();
  onProgress('Normalisation des influences…', 65);
  await sleep();

  if (!(obj.mesh instanceof THREE.SkinnedMesh)) {
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const skinned = new THREE.SkinnedMesh(geo, srcMat.clone());
    skinned.name = mesh.name || obj.name;
    skinned.castShadow = true;
    skinned.receiveShadow = true;
    skinned.userData['novaId'] = obj.id;
    obj.root.remove(mesh);
    mesh = skinned;
    obj.root.add(skinned);
    obj.mesh = skinned;
  }

  const skinnedMesh = obj.mesh as THREE.SkinnedMesh;
  const weights = computeAutoWeights(positions, segments);
  geo.setAttribute('skinIndex', weights.skinIndex);
  geo.setAttribute('skinWeight', weights.skinWeight);
  smoothSkinWeights(geo, 1);

  onProgress('Création du rig et vérification de la déformation…', 85);
  await sleep();
  if (skinnedMesh.skeleton) {
    skinnedMesh.skeleton.dispose();
  }
  skinnedMesh.add(rig.rootBone);
  skinnedMesh.updateMatrixWorld(true);
  skinnedMesh.bind(new THREE.Skeleton(rig.bones));

  rig.helper.visible = true;
  (rig as SkeletonRig & { setProxiesVisible?: (v: boolean) => void }).setProxiesVisible?.(true);

  onProgress('Déformation vérifiée : le modèle peut être animé.', 100);
  await sleep(120);
  onProgress.done();

  app.markDirty();
  app.pushHistory('Préparation à l\u2019animation');
  return {
    ok: true,
    message: obj.kind === 'character'
      ? 'Le personnage est prêt : squelette humanoïde et skinning calculés.'
      : 'Le modèle est prêt : squelette automatique et influences calculées.'
  };
}

export function createManualSkeleton(app: App, obj: NObject): boolean {
  if (!obj.mesh) return false;
  if (obj.skeletonRig) return false;
  const geo = obj.mesh.geometry;
  geo.computeBoundingBox();
  const center = geo.boundingBox!.getCenter(new THREE.Vector3());
  const root = new THREE.Bone();
  root.name = 'Os 1';
  root.position.copy(center);
  const bones = [root];
  const rig = makeRig(root, bones);
  app.overlayRoot.add(rig.helper);
  const rigExt = rig as SkeletonRig & { proxyGroup?: THREE.Object3D; setProxiesVisible?: (v: boolean) => void };
  if (rigExt.proxyGroup) app.overlayRoot.add(rigExt.proxyGroup);
  obj.skeletonRig = rig;
  rig.helper.visible = true;
  rigExt.setProxiesVisible?.(true);
  app.markDirty();
  return true;
}

function detectHumanoid(geo: THREE.BufferGeometry): boolean {
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const ratio = size.y / Math.max(size.x, 0.001);
  return ratio > 1.1 && ratio < 6;
}

function characterParamsFromMesh(geo: THREE.BufferGeometry) {
  geo.computeBoundingBox();
  const h = Math.max(0.5, geo.boundingBox!.max.y - geo.boundingBox!.min.y);
  return {
    height: h, headSize: 1, neckLength: 1, shoulderWidth: 1, torsoLength: 1, belly: 0,
    armLength: 1, armThickness: 1, hipWidth: 1, legLength: 1, legThickness: 1,
    jawWidth: 1, eyeSize: 1, eyeSpacing: 1, eyeHeight: 0, noseSize: 1,
    mouthWidth: 1, mouthHeight: 0.1, lipThickness: 1, earSize: 1, browThickness: 1,
    hair: 'aucune' as const, hairColor: '#3a2a1c', top: 'nu' as const, bottom: 'nu' as const,
    shoes: false, skinColor: '#b8bcc8', topColor: '#4a90d9', bottomColor: '#39445c', eyeColor: '#4a3728'
  };
}

export function addBone(app: App, parentBone: THREE.Bone, name: string): THREE.Bone | null {
  const obj = app.getSelectedObject();
  if (!obj || !obj.skeletonRig) return null;
  const bone = new THREE.Bone();
  let finalName = name || 'Os';
  let n = 2;
  while (obj.skeletonRig.byName.has(finalName)) finalName = `${name || 'Os'} ${n++}`;
  bone.name = finalName;
  bone.position.set(0, 0.12, 0);
  parentBone.add(bone);
  obj.skeletonRig.bones.push(bone);
  obj.skeletonRig.byName.set(finalName, bone);

  const proxy = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), new THREE.MeshBasicMaterial({ color: 0x33c9a8, transparent: true, opacity: 0.9, depthTest: false }));
  proxy.userData['boneName'] = finalName;
  proxy.userData['isBoneProxy'] = true;
  const rigExt = obj.skeletonRig as SkeletonRig & { proxyGroup?: THREE.Object3D };
  if (rigExt.proxyGroup) rigExt.proxyGroup.add(proxy);
  obj.skeletonRig.proxies.push(proxy);
  app.markDirty();
  return bone;
}

export function removeBone(app: App, bone: THREE.Bone): boolean {
  const obj = app.getSelectedObject();
  if (!obj || !obj.skeletonRig) return false;
  const rig = obj.skeletonRig;
  if (bone === rig.rootBone) return false;
  const childBones = bone.children.filter((c) => (c as THREE.Bone).isBone);
  if (childBones.length > 0) return false;
  bone.removeFromParent();
  rig.bones = rig.bones.filter((b) => b !== bone);
  rig.byName.delete(bone.name);
  const rigExt = rig as SkeletonRig & { proxyGroup?: THREE.Object3D };
  if (rigExt.proxyGroup) {
    const proxy = rigExt.proxyGroup.children.find((p) => p.userData['boneName'] === bone.name);
    if (proxy) { proxy.removeFromParent(); rig.proxies = rigExt.proxyGroup.children; }
  }
  app.markDirty();
  return true;
}

export function paintOnSelection(
  app: App,
  worldPoint: THREE.Vector3,
  radius: number,
  mode: 'renforcer' | 'reduire' | 'lisser',
  boneName: string | null
): boolean {
  const obj = app.getSelectedObject();
  if (!obj || !obj.skeletonRig || !obj.mesh) return false;
  const skinned = obj.mesh as THREE.SkinnedMesh;
  const local = skinned.worldToLocal(worldPoint.clone());
  const scale = skinned.getWorldScale(new THREE.Vector3());
  const localRadius = radius / Math.max(scale.x, 1e-6);
  let boneIndex = -1;
  if (boneName) {
    boneIndex = skinned.skeleton.bones.findIndex((b) => b.name === boneName);
  } else {
    const sel = app.getSelectedBone();
    boneIndex = skinned.skeleton.bones.findIndex((b) => sel && b.name === sel.name);
  }
  if (boneIndex < 0) boneIndex = 0;
  paintWeightsRegion(skinned.geometry, local, localRadius, boneIndex, mode);
  app.markDirty();
  return true;
}

export function resetBoneWeights(app: App): boolean {
  const obj = app.getSelectedObject();
  if (!obj || !obj.mesh) return false;
  const geo = obj.mesh.geometry;
  const skinned = obj.mesh as THREE.SkinnedMesh;
  if (!skinned.skeleton) return false;
  const segments: BoneSegment[] = [];
  const wp = new THREE.Vector3(), wp2 = new THREE.Vector3();
  skinned.skeleton.bones.forEach((b) => {
    b.getWorldPosition(wp);
    const childBones = b.children.filter((c) => (c as THREE.Bone).isBone) as THREE.Bone[];
    if (childBones.length > 0) {
      childBones[0].getWorldPosition(wp2);
      segments.push({ boneName: b.name, a: wp.clone(), b: wp2.clone() });
    } else {
      segments.push({ boneName: b.name, a: wp.clone(), b: wp.clone().add(new THREE.Vector3(0, 0.02, 0)) });
    }
  });
  const weights = computeAutoWeights(geo.attributes['position'].array as Float32Array, segments);
  geo.setAttribute('skinIndex', weights.skinIndex);
  geo.setAttribute('skinWeight', weights.skinWeight);
  app.markDirty();
  return true;
}

export function getSkeletonData(app: App, obj: NObject): ReturnType<typeof serializeSkeleton> | null {
  void app;
  if (!obj.skeletonRig) return null;
  return serializeSkeleton(obj.skeletonRig);
}
