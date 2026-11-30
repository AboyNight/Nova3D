import * as THREE from 'three';
import type { SkeletonBoneData, SkeletonRig, CharacterParams } from '../core/types';
import { charProportions } from '../character/proportions';

export const HUMAN_BONES = [
  'Bassin', 'Colonne', 'Torse', 'Cou', 'Tête',
  'ÉpauleG', 'BrasG', 'AvantBrasG', 'MainG',
  'ÉpauleD', 'BrasD', 'AvantBrasD', 'MainD',
  'CuisseG', 'TibiaG', 'PiedG',
  'CuisseD', 'TibiaD', 'PiedD'
];

export function buildHumanoidSkeleton(p: CharacterParams): { rig: SkeletonRig; segments: { boneName: string; a: THREE.Vector3; b: THREE.Vector3 }[] } {
  const pr = charProportions(p);
  const legLen = pr.legLen;
  const torsoLen = pr.torsoLen;
  const neckLen = pr.neckLen;
  const headR = pr.headR;
  const hipY = pr.hipY;
  const spineY = pr.spineY;
  const chestY = pr.chestY;
  const neckY = pr.neckY;
  const headY = pr.neckY + neckLen;
  const shoulderY = pr.shoulderY;
  const shoulderX = pr.shoulderX;
  const upperArm = pr.upperArm;
  const foreArm = pr.foreArm;
  const hipX = pr.hipX;
  const thighLen = pr.thighLen;
  const shinLen = pr.shinLen;

  const bones: THREE.Bone[] = [];
  const byName = new Map<string, THREE.Bone>();
  const segments: { boneName: string; a: THREE.Vector3; b: THREE.Vector3 }[] = [];

  const mk = (name: string, parent: THREE.Bone | null, pos: THREE.Vector3): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.copy(pos);
    if (parent) parent.add(b);
    bones.push(b);
    byName.set(name, b);
    return b;
  };

  const bassin = mk('Bassin', null, new THREE.Vector3(0, hipY, 0));
  const colonne = mk('Colonne', bassin, new THREE.Vector3(0, spineY - hipY, 0));
  const torse = mk('Torse', colonne, new THREE.Vector3(0, chestY - spineY, 0));
  const cou = mk('Cou', torse, new THREE.Vector3(0, neckY - chestY, 0));
  const tete = mk('Tête', cou, new THREE.Vector3(0, headY - neckY + headR * 0.5, 0));

  for (const side of ['G', 'D'] as const) {
    const s = side === 'G' ? 1 : -1;
    const epaule = mk('Épaule' + side, torse, new THREE.Vector3(s * shoulderX * 0.55, shoulderY - chestY, 0));
    const bras = mk('Bras' + side, epaule, new THREE.Vector3(s * shoulderX * 0.45, 0, 0));
    const avantBras = mk('AvantBras' + side, bras, new THREE.Vector3(s * upperArm, 0, 0));
    const main = mk('Main' + side, avantBras, new THREE.Vector3(s * foreArm, 0, 0));
    mk('Doigt' + side + '1', main, new THREE.Vector3(s * 0.03, 0, 0.012));
    mk('Doigt' + side + '2', main, new THREE.Vector3(s * 0.03, 0.012, 0));
    mk('Doigt' + side + '3', main, new THREE.Vector3(s * 0.03, 0, -0.012));
    segments.push({ boneName: 'Bras' + side, a: new THREE.Vector3(s * shoulderX, shoulderY, 0), b: new THREE.Vector3(s * (shoulderX + upperArm), shoulderY, 0) });
    segments.push({ boneName: 'AvantBras' + side, a: new THREE.Vector3(s * (shoulderX + upperArm), shoulderY, 0), b: new THREE.Vector3(s * (shoulderX + upperArm + foreArm), shoulderY, 0) });
    segments.push({ boneName: 'Main' + side, a: new THREE.Vector3(s * (shoulderX + upperArm + foreArm), shoulderY, 0), b: new THREE.Vector3(s * (shoulderX + upperArm + foreArm + 0.05), shoulderY, 0) });
  }

  for (const side of ['G', 'D'] as const) {
    const s = side === 'G' ? 1 : -1;
    const cuisse = mk('Cuisse' + side, bassin, new THREE.Vector3(s * hipX, 0, 0));
    const tibia = mk('Tibia' + side, cuisse, new THREE.Vector3(0, -thighLen, 0));
    mk('Pied' + side, tibia, new THREE.Vector3(0, -shinLen, 0));
    segments.push({ boneName: 'Cuisse' + side, a: new THREE.Vector3(s * hipX, hipY, 0), b: new THREE.Vector3(s * hipX, hipY - thighLen, 0) });
    segments.push({ boneName: 'Tibia' + side, a: new THREE.Vector3(s * hipX, hipY - thighLen, 0), b: new THREE.Vector3(s * hipX, hipY - thighLen - shinLen, 0) });
    segments.push({ boneName: 'Pied' + side, a: new THREE.Vector3(s * hipX, hipY - thighLen - shinLen, 0), b: new THREE.Vector3(s * hipX, 0, 0.06) });
  }

  segments.push({ boneName: 'Bassin', a: new THREE.Vector3(0, hipY, 0), b: new THREE.Vector3(0, hipY + 0.02, 0) });
  segments.push({ boneName: 'Colonne', a: new THREE.Vector3(0, hipY, 0), b: new THREE.Vector3(0, chestY, 0) });
  segments.push({ boneName: 'Torse', a: new THREE.Vector3(0, chestY, 0), b: new THREE.Vector3(0, neckY, 0) });
  segments.push({ boneName: 'Cou', a: new THREE.Vector3(0, neckY, 0), b: new THREE.Vector3(0, headY, 0) });
  segments.push({ boneName: 'Tête', a: new THREE.Vector3(0, headY, 0), b: new THREE.Vector3(0, headY + headR * 2, 0) });

  const rig = makeRig(bones[0], bones);
  return { rig, segments };
}

export function makeRig(rootBone: THREE.Bone, bones: THREE.Bone[]): SkeletonRig {
  const byName = new Map<string, THREE.Bone>();
  bones.forEach((b) => byName.set(b.name, b));

  const helper = new THREE.SkeletonHelper(rootBone);
  (helper.material as THREE.LineBasicMaterial).linewidth = 2;
  (helper.material as THREE.LineBasicMaterial).color = new THREE.Color(0x33c9a8);
  helper.renderOrder = 10;
  helper.visible = false;

  const proxies: THREE.Object3D[] = [];
  const proxyGroup = new THREE.Group();
  proxyGroup.visible = false;
  const proxyGeo = new THREE.OctahedronGeometry(1, 0);
  const proxyMat = new THREE.MeshBasicMaterial({ color: 0x33c9a8, transparent: true, opacity: 0.9, depthTest: false });
  const selMat = new THREE.MeshBasicMaterial({ color: 0xffb454, transparent: true, opacity: 1, depthTest: false });
  bones.forEach((b) => {
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.renderOrder = 11;
    proxy.userData['boneName'] = b.name;
    proxy.userData['isBoneProxy'] = true;
    proxies.push(proxy);
    proxyGroup.add(proxy);
  });

  const tmpV = new THREE.Vector3();
  const update = () => {
    if (!helper.visible) return;
    bones.forEach((b, i) => {
      b.getWorldPosition(tmpV);
      proxies[i].position.copy(tmpV);
      const parent = b.parent as THREE.Bone | null;
      let size = 0.03;
      if (parent && (parent as THREE.Bone).isBone) {
        size = tmpV.distanceTo(parent.getWorldPosition(new THREE.Vector3())) * 0.22;
      }
      proxies[i].scale.setScalar(Math.max(0.012, Math.min(size, 0.05)));
      const selected = (proxies[i].userData['boneSelected'] as boolean) || false;
      (proxies[i] as THREE.Mesh).material = selected ? selMat : proxyMat;
    });
  };
  helper.visible = false;

  const rig: SkeletonRig = {
    rootBone,
    bones,
    byName,
    helper,
    proxies: proxyGroup.children,
    dispose() {
      helper.removeFromParent();
      proxyGroup.removeFromParent();
      proxyGeo.dispose();
      proxyMat.dispose();
      selMat.dispose();
    }
  };
  (rig as SkeletonRig & { update: () => void; proxyGroup: THREE.Object3D }).update = update;
  (rig as SkeletonRig & { proxyGroup: THREE.Object3D }).proxyGroup = proxyGroup;
  (rig as SkeletonRig & { setProxiesVisible: (v: boolean) => void }).setProxiesVisible = (v: boolean) => {
    proxyGroup.visible = v;
    if (v) update();
  };
  return rig;
}

export function serializeSkeleton(rig: SkeletonRig): SkeletonBoneData[] {
  const out: SkeletonBoneData[] = [];
  rig.bones.forEach((b) => {
    const parent = b.parent as THREE.Bone | null;
    out.push({
      name: b.name,
      parent: parent && (parent as THREE.Bone).isBone ? parent.name : null,
      position: [b.position.x, b.position.y, b.position.z],
      quaternion: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]
    });
  });
  return out;
}

export function deserializeSkeleton(data: SkeletonBoneData[]): { rig: SkeletonRig; segments: { boneName: string; a: THREE.Vector3; b: THREE.Vector3 }[] } {
  const byName = new Map<string, THREE.Bone>();
  const bones: THREE.Bone[] = [];
  for (const bd of data) {
    const b = new THREE.Bone();
    b.name = bd.name;
    b.position.set(bd.position[0], bd.position[1], bd.position[2]);
    b.quaternion.set(bd.quaternion[0], bd.quaternion[1], bd.quaternion[2], bd.quaternion[3]);
    byName.set(bd.name, b);
    bones.push(b);
  }
  bones.forEach((b, i) => {
    const parentName = data[i].parent;
    if (parentName && byName.has(parentName)) byName.get(parentName)!.add(b);
  });
  const rootBone = bones.find((b) => !data[bones.indexOf(b)].parent) || bones[0];

  const segments: { boneName: string; a: THREE.Vector3; b: THREE.Vector3 }[] = [];
  const wp = new THREE.Vector3(), wp2 = new THREE.Vector3();
  rootBone.updateWorldMatrix(true, true);
  bones.forEach((b) => {
    b.getWorldPosition(wp);
    const children = b.children.filter((c) => (c as THREE.Bone).isBone) as THREE.Bone[];
    if (children.length > 0) {
      const c = children[0];
      c.getWorldPosition(wp2);
      segments.push({ boneName: b.name, a: wp.clone(), b: wp2.clone() });
    } else {
      segments.push({ boneName: b.name, a: wp.clone(), b: wp.clone().add(new THREE.Vector3(0, 0.01, 0)) });
    }
  });
  const rig = makeRig(rootBone, bones);
  return { rig, segments };
}

export function buildSimpleVerticalSkeleton(geo: THREE.BufferGeometry): { rig: SkeletonRig; segments: { boneName: string; a: THREE.Vector3; b: THREE.Vector3 }[] } {
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const h = Math.max(0.1, box.max.y - box.min.y);
  const names = ['Base', 'Centre', 'Haut'];
  const bones: THREE.Bone[] = [];
  const mk = (name: string, parent: THREE.Bone | null, y: number): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(0, y, 0);
    if (parent) parent.add(b);
    bones.push(b);
    return b;
  };
  const base = mk(names[0], null, box.min.y);
  mk(names[1], base, h / 2);
  mk(names[2], bones[1], h / 2);
  const segments = [
    { boneName: names[0], a: new THREE.Vector3(0, box.min.y, 0), b: new THREE.Vector3(0, box.min.y + h / 2, 0) },
    { boneName: names[1], a: new THREE.Vector3(0, box.min.y + h / 2, 0), b: new THREE.Vector3(0, box.max.y, 0) },
    { boneName: names[2], a: new THREE.Vector3(0, box.max.y, 0), b: new THREE.Vector3(0, box.max.y + 0.02, 0) }
  ];
  const rig = makeRig(base, bones);
  return { rig, segments };
}
