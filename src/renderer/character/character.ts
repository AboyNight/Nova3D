import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import { newId } from '../core/app';
import type { CharacterParams } from '../core/types';
import { DEFAULT_CHARACTER, charProportions } from './proportions';
import { buildHumanoidSkeleton } from '../skeleton/skeleton';
import type { SkeletonRig } from '../core/types';
import { computeAutoWeights, type BoneSegment } from '../skeleton/skinning';
import { mergeAll } from '../core/geometry-utils';

export const CHARACTER_MORPHS = ['Cligner des yeux', 'Ouvrir la bouche', 'Sourire', 'Sourcils levés', 'Tristesse'] as const;

interface Part {
  geo: THREE.BufferGeometry;
  mat: number;
  tag: string;
  rigidHead: boolean;
}

const MAT_SKIN = 0, MAT_EYE = 1, MAT_IRIS = 2, MAT_LIP = 3, MAT_HAIR = 4, MAT_TOP = 5, MAT_BOTTOM = 6, MAT_SHOES = 7;

function capsuleY(r: number, length: number, x: number, y: number, z: number, topR?: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(topR !== undefined ? topR : r, r, length, 14, 4);
  g.translate(x, y, z);
  return g;
}

function capsuleX(r: number, length: number, x: number, y: number, z: number, side: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, length, 12, 3);
  g.rotateZ(Math.PI / 2 * side);
  g.translate(x, y, z);
  return g;
}

function sphereAt(r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, 18, 14);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

export function buildCharacterGeometry(p: CharacterParams): {
  geometry: THREE.BufferGeometry;
  materials: THREE.MeshStandardMaterial[];
  partRanges: { tag: string; start: number; count: number; rigidHead: boolean; mat: number }[];
} {
  const pr = charProportions(p);
  const parts: Part[] = [];
  const add = (geo: THREE.BufferGeometry, mat: number, tag: string, rigidHead = false) => {
    parts.push({ geo, mat, tag, rigidHead });
  };

  const { hipY, chestY, shoulderY, neckY, neckLen, headCY, shoulderX, upperArm, foreArm, handLen, armR, hipX, thighLen, shinLen, legR, headR, total } = pr;

  for (const side of [-1, 1] as const) {
    const s = side;

    add(capsuleY(legR * 1.2, thighLen * 0.98, s * hipX, hipY - thighLen / 2, 0), MAT_SKIN, 'cuisse');
    add(capsuleY(legR * 0.92, shinLen * 0.98, s * hipX, hipY - thighLen - shinLen / 2, 0), MAT_SKIN, 'tibia');
    add(sphereAt(legR * 1.2, s * hipX, hipY, 0, 1, 0.8, 1), MAT_SKIN, 'cuisse');

    const shoulderWX = s * shoulderX;
    add(capsuleX(armR * 1.05, upperArm, s * (shoulderX + upperArm / 2), shoulderY, 0, s), MAT_SKIN, 'bras');
    add(capsuleX(armR * 0.88, foreArm, s * (shoulderX + upperArm + foreArm / 2), shoulderY, 0, s), MAT_SKIN, 'avantbras');
    add(sphereAt(armR * 1.05, shoulderWX, shoulderY, 0), MAT_SKIN, 'bras');

    const handX = s * (shoulderX + upperArm + foreArm + handLen * 0.55);
    add(boxAt(handLen * 1.1, handLen * 0.75, handLen * 0.45, handX, shoulderY, 0), MAT_SKIN, 'mains');
    for (let f = -1; f <= 1; f++) {
      const fg = new THREE.CapsuleGeometry(handLen * 0.1, handLen * 0.55, 4, 8);
      fg.rotateZ(Math.PI / 2 * s);
      fg.translate(handX + s * handLen * 0.8, shoulderY + f * handLen * 0.16, 0);
      add(fg, MAT_SKIN, 'doigts');
    }
  }

  add(capsuleY(shoulderX * 0.55, (shoulderY - hipY) * 0.98, 0, hipY + (shoulderY - hipY) / 2, 0, shoulderX * 0.62), MAT_SKIN, 'corps');
  add(sphereAt(shoulderX * 0.68, 0, chestY - pr.torsoLen * 0.05, 0, 1.05, 0.62, 0.72), MAT_SKIN, 'corps');
  add(sphereAt(hipX * 1.15, 0, hipY + 0.01, 0, 1.1, 0.55, 0.8), MAT_SKIN, 'bassin');
  if (p.belly > 0.02) {
    add(sphereAt(total * 0.09 * p.belly, 0, hipY + pr.torsoLen * 0.35, total * 0.02, 1, 0.9, 0.8), MAT_SKIN, 'ventre');
  }

  add(capsuleY(headR * 0.32, neckLen + headR * 0.5, 0, neckY + neckLen / 2 + headR * 0.2, 0), MAT_SKIN, 'cou');
  add(sphereAt(headR, 0, headCY, 0, p.jawWidth, 1.08, 0.96), MAT_SKIN, 'tete');
  add(sphereAt(headR * 0.82, 0, headCY - headR * 0.45, headR * 0.12, p.jawWidth * 1.02, 0.72, 0.9), MAT_SKIN, 'tete');

  const eyeR = headR * 0.155 * p.eyeSize;
  const eyeY = headCY + headR * 0.12 + headR * 0.18 * p.eyeHeight;
  const eyeX = headR * 0.42 * p.eyeSpacing;
  const faceZ = (y: number) => Math.sqrt(Math.max(0.0001, headR * headR - ((y - headCY) * 1.05) ** 2)) * 0.92;

  for (const side of [-1, 1] as const) {
    const ex = side * eyeX;
    add(sphereAt(eyeR, ex, eyeY, faceZ(eyeY) + eyeR * 0.1, 1, 1, 0.65), MAT_EYE, 'oeil', true);
    add(sphereAt(eyeR * 0.48, ex, eyeY, faceZ(eyeY) + eyeR * 0.5, 1, 1, 0.5), MAT_IRIS, 'iris', true);

    const lid = new THREE.SphereGeometry(eyeR * 1.12, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    lid.translate(ex, eyeY + eyeR * 0.25, faceZ(eyeY) + eyeR * 0.1);
    add(lid, MAT_SKIN, 'paupiere', true);

    const brow = new THREE.BoxGeometry(eyeR * 1.7, Math.max(0.004, headR * 0.045 * p.browThickness), headR * 0.05);
    brow.translate(ex, eyeY + eyeR * 1.7, faceZ(eyeY + eyeR * 1.7) + headR * 0.03);
    add(brow, MAT_HAIR, 'sourcil', true);

    const ear = new THREE.SphereGeometry(headR * 0.22 * p.earSize, 10, 8);
    ear.scale(0.45, 1, 0.8);
    ear.translate(side * headR * 0.98 * p.jawWidth, headCY, headR * 0.05);
    add(ear, MAT_SKIN, 'oreilles', true);
  }

  const noseLen = headR * 0.3 * p.noseSize;
  const nose = new THREE.ConeGeometry(headR * 0.1 * p.noseSize, noseLen, 10);
  nose.rotateX(Math.PI / 2);
  nose.translate(0, headCY - headR * 0.08, faceZ(headCY - headR * 0.08) + noseLen * 0.4);
  add(nose, MAT_SKIN, 'nez', true);

  const mouthY = headCY - headR * 0.42;
  const mouthW = headR * 0.42 * p.mouthWidth;
  const lipT = Math.max(0.004, headR * 0.05 * p.lipThickness);
  const gap = headR * 0.06 * (0.4 + p.mouthHeight);
  add(boxAt(mouthW, lipT, headR * 0.07, 0, mouthY + gap / 2 + lipT / 2, faceZ(mouthY) + headR * 0.06), MAT_LIP, 'boucheH', true);
  add(boxAt(mouthW, lipT, headR * 0.07, 0, mouthY - gap / 2 - lipT / 2, faceZ(mouthY) + headR * 0.06), MAT_LIP, 'boucheB', true);

  addHairAndClothes(p, pr, add);

  const geos = parts.map((pt) => pt.geo);
  const merged = mergeAll(geos, true);

  const partRanges: { tag: string; start: number; count: number; rigidHead: boolean; mat: number }[] = [];
  let offset = 0;
  for (const pt of parts) {
    const count = pt.geo.index ? pt.geo.index.count : pt.geo.attributes['position'].count;
    partRanges.push({ tag: pt.tag, start: offset, count, rigidHead: pt.rigidHead, mat: pt.mat });
    offset += count;
  }

  const positions = merged.attributes['position'].array as Float32Array;
  const segs: BoneSegment[] = [];
  const { segments } = buildHumanoidSkeleton(p);
  segments.forEach((s) => segs.push(s));

  const skinIndex = new Uint16Array(positions.length / 3 * 4);
  const skinWeight = new Float32Array(positions.length / 3 * 4);
  const boneNameToIdx = new Map<string, number>();
  segs.forEach((s, i) => boneNameToIdx.set(s.boneName, i));
  const headIdx = boneNameToIdx.get('Tête') ?? 0;

  const p3 = new THREE.Vector3();
  const segCount = segs.length;
  const dists = new Float64Array(segCount);
  for (const range of partRanges) {
    if (range.rigidHead) {
      for (let k = 0; k < range.count; k++) {
        skinIndex[(range.start + k) * 4] = headIdx;
        skinWeight[(range.start + k) * 4] = 1;
      }
      continue;
    }
    for (let k = 0; k < range.count; k++) {
      const i = range.start + k;
      p3.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      for (let s = 0; s < segCount; s++) {
        const sg = segs[s];
        const abx = sg.b.x - sg.a.x, aby = sg.b.y - sg.a.y, abz = sg.b.z - sg.a.z;
        const lenSq = abx * abx + aby * aby + abz * abz;
        let t = 0;
        if (lenSq > 1e-10) {
          t = ((p3.x - sg.a.x) * abx + (p3.y - sg.a.y) * aby + (p3.z - sg.a.z) * abz) / lenSq;
          t = Math.max(0, Math.min(1, t));
        }
        const dx = p3.x - sg.a.x - abx * t, dy = p3.y - sg.a.y - aby * t, dz = p3.z - sg.a.z - abz * t;
        dists[s] = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 1e-4);
      }
      const order: number[] = [];
      for (let s = 0; s < segCount; s++) order.push(s);
      order.sort((a, b) => dists[a] - dists[b]);
      const w: number[] = [];
      for (let k2 = 0; k2 < Math.min(4, segCount); k2++) w.push(1 / Math.pow(dists[order[k2]], 4));
      const totalW = w.reduce((a2, b2) => a2 + b2, 0) || 1;
      for (let k2 = 0; k2 < w.length; k2++) {
        skinIndex[i * 4 + k2] = order[k2];
        skinWeight[i * 4 + k2] = w[k2] / totalW;
      }
    }
  }

  merged.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  merged.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));

  const morphNames = CHARACTER_MORPHS as unknown as string[];
  const morphData: Float32Array[] = morphNames.map(() => new Float32Array(positions.length));
  for (const range of partRanges) {
    for (let k = range.start; k < range.start + range.count; k++) {
      const x = positions[k * 3], y = positions[k * 3 + 1], z = positions[k * 3 + 2];
      if (range.tag === 'paupiere') {
        morphData[0][k * 3 + 1] = -eyeR * 1.9;
      } else if (range.tag === 'boucheB') {
        morphData[1][k * 3 + 1] = -(gap + lipT * 2.6);
      } else if (range.tag === 'boucheH' || range.tag === 'boucheB') {
        const corner = Math.abs(x) > mouthW * 0.32;
        if (corner) {
          morphData[2][k * 3] = Math.sign(x) * mouthW * 0.12;
          morphData[2][k * 3 + 1] = mouthW * 0.14;
          morphData[4][k * 3] = Math.sign(x) * mouthW * 0.1;
          morphData[4][k * 3 + 1] = -mouthW * 0.16;
        }
      } else if (range.tag === 'sourcil') {
        morphData[3][k * 3 + 1] = headR * 0.18;
      }
      void z;
    }
  }
  merged.morphAttributes['position'] = morphData.map((d) => new THREE.Float32BufferAttribute(d, 3));

  const materials = buildCharacterMaterials(p);
  return { geometry: merged, materials, partRanges };
}

function torsoAdjust(p: CharacterParams): number {
  return (p.torsoLength - 1) * 0.05;
}
void torsoAdjust;

function addHairAndClothes(p: CharacterParams, pr: ReturnType<typeof charProportions>, add: (g: THREE.BufferGeometry, m: number, t: string, r?: boolean) => void): void {
  const { headR, headCY, shoulderX, shoulderY, upperArm, foreArm, armR, hipY, hipX, thighLen, shinLen, legR, torsoLen, chestY, ankleY } = pr;
  const off = 0.012;

  if (p.hair === 'courte' || p.hair === 'longue' || p.hair === 'chignon') {
    const cap = new THREE.SphereGeometry(headR * 1.1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
    cap.scale(p.jawWidth, 1.05, 1);
    cap.translate(0, headCY, -headR * 0.03);
    add(cap, MAT_HAIR, 'cheveux', true);
  }
  if (p.hair === 'longue') {
    add(boxAt(headR * 2.15, headR * 2.4, headR * 0.55, 0, headCY - headR * 1.1, -headR * 0.85), MAT_HAIR, 'cheveux', true);
  }
  if (p.hair === 'chignon') {
    add(sphereAt(headR * 0.42, 0, headCY + headR * 1.15, -headR * 0.5), MAT_HAIR, 'cheveux', true);
  }
  if (p.hair === 'crete') {
    add(boxAt(headR * 0.4, headR * 0.7, headR * 1.9, 0, headCY + headR * 1.05, -headR * 0.1), MAT_HAIR, 'cheveux', true);
  }

  if (p.top !== 'nu') {
    const o = off;
    const topGeo = new THREE.CylinderGeometry(shoulderX * 0.66 + o, hipX * 1.42 + o, torsoLen * 0.96, 16, 4);
    topGeo.translate(0, hipY + torsoLen * 0.48, 0);
    add(topGeo, MAT_TOP, 'haut');
    add(sphereAt(shoulderX * 0.75 + o, 0, chestY - torsoLen * 0.05, 0, 1.05, 0.62, 0.74), MAT_TOP, 'haut');
    if (p.top === 'tshirt') {
      for (const s of [-1, 1]) {
        const sl = new THREE.CylinderGeometry(armR * 1.35, armR * 1.3, upperArm * 0.6, 12);
        sl.rotateZ(Math.PI / 2 * s);
        sl.translate(s * (shoulderX + upperArm * 0.32), shoulderY, 0);
        add(sl, MAT_TOP, 'haut');
      }
    } else if (p.top === 'pull') {
      for (const s of [-1, 1]) {
        const sl = new THREE.CylinderGeometry(armR * 1.3, armR * 1.15, upperArm + foreArm, 12);
        sl.rotateZ(Math.PI / 2 * s);
        sl.translate(s * (shoulderX + (upperArm + foreArm) / 2), shoulderY, 0);
        add(sl, MAT_TOP, 'haut');
      }
    }
  }

  if (p.bottom === 'pantalon' || p.bottom === 'short') {
    const len = p.bottom === 'pantalon' ? ankleY : hipY - thighLen * 0.85;
    for (const s of [-1, 1]) {
      const leg = new THREE.CylinderGeometry(legR * 1.3, legR * 1.15, hipY - len + 0.02, 12);
      leg.translate(s * hipX, (hipY + len) / 2, 0);
      add(leg, MAT_BOTTOM, 'bas');
    }
  } else if (p.bottom === 'jupe') {
    const jupe = new THREE.CylinderGeometry(hipX * 1.45, hipX * 2.3, pr.legLen * 0.42, 18);
    jupe.translate(0, hipY - pr.legLen * 0.21, 0);
    add(jupe, MAT_BOTTOM, 'bas');
  }

  if (p.shoes) {
    for (const s of [-1, 1]) {
      const shoe = new THREE.BoxGeometry(legR * 2.2, legR * 1.15, legR * 3.1);
      shoe.translate(s * hipX, ankleY + legR * 0.4, legR * 0.75);
      add(shoe, MAT_SHOES, 'chaussures');
    }
  }
}

export function buildCharacterMaterials(p: CharacterParams): THREE.MeshStandardMaterial[] {
  const mk = (color: string, roughness: number, metalness = 0): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color: new THREE.Color(color), roughness, metalness });
  return [
    mk(p.skinColor, 0.62),
    mk('#f4f4f6', 0.25),
    mk(p.eyeColor, 0.3),
    mk(shiftColor(p.skinColor, -0.35), 0.5),
    mk(p.hairColor, 0.75),
    mk(p.topColor, 0.85),
    mk(p.bottomColor, 0.85),
    mk('#2e3036', 0.6)
  ];
}

function shiftColor(hex: string, amount: number): string {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, Math.min(1, hsl.s + 0.15), THREE.MathUtils.clamp(hsl.l + amount, 0, 1));
  return '#' + c.getHexString();
}

export function createCharacter(app: App): NObject {
  const params: CharacterParams = { ...DEFAULT_CHARACTER };
  return buildCharacterObject(app, params, 'Personnage');
}

export function buildCharacterObject(app: App, params: CharacterParams, name: string, existingRig?: SkeletonRig): NObject {
  const built = buildCharacterGeometry(params);
  const { rig } = existingRig ? { rig: existingRig } : buildHumanoidSkeleton(params);

  const mesh = new THREE.SkinnedMesh(built.geometry, built.materials);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.morphTargetInfluences = new Array(CHARACTER_MORPHS.length).fill(0);

  mesh.add(rig.rootBone);
  mesh.bind(new THREE.Skeleton(rig.bones));

  const obj: NObject = {
    id: newId('char'),
    name: app.uniqueName(name),
    kind: 'character',
    root: new THREE.Group(),
    mesh,
    params: { ...params },
    materialId: 'peau',
    visible: true,
    skeletonRig: rig
  };
  mesh.userData['novaId'] = obj.id;
  mesh.userData['charParams'] = params;
  mesh.traverse((o) => { o.userData['novaId'] = obj.id; });
  obj.root.add(mesh);

  if (!existingRig) {
    app.overlayRoot.add(rig.helper);
    const rigExt = rig as SkeletonRig & { proxyGroup?: THREE.Object3D };
    if (rigExt.proxyGroup) app.overlayRoot.add(rigExt.proxyGroup);
  }
  app.addObject(obj);
  app.select(obj.id);
  app.pushHistory('Personnage créé');
  return obj;
}

export function rebuildCharacter(app: App, obj: NObject, newParams: CharacterParams): void {
  const params = { ...(obj.params as unknown as CharacterParams), ...newParams };
  const oldRig = obj.skeletonRig;
  const rigForReuse = oldRig;
  obj.params = params;

  const built = buildCharacterGeometry(params);
  const oldMesh = obj.mesh as THREE.SkinnedMesh;

  const influences = oldMesh && oldMesh.morphTargetInfluences ? [...oldMesh.morphTargetInfluences] : new Array(CHARACTER_MORPHS.length).fill(0);

  const mesh = new THREE.SkinnedMesh(built.geometry, built.materials);
  mesh.name = oldMesh ? oldMesh.name : obj.name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.morphTargetInfluences = influences;

  obj.root.remove(oldMesh);
  oldMesh.geometry.dispose();
  (Array.isArray(oldMesh.material) ? oldMesh.material : [oldMesh.material]).forEach((m) => m.dispose());

  if (rigForReuse && skeletonNeedsRebuild(oldMesh?.userData['charParams'] as CharacterParams | undefined, params)) {
    rigForReuse.dispose();
    const { rig } = buildHumanoidSkeleton(params);
    obj.skeletonRig = rig;
    app.overlayRoot.add(rig.helper);
    const rigExt = rig as SkeletonRig & { proxyGroup?: THREE.Object3D };
    if (rigExt.proxyGroup) app.overlayRoot.add(rigExt.proxyGroup);
    rigForReuse.helper.removeFromParent();
    mesh.add(rig.rootBone);
    mesh.bind(new THREE.Skeleton(rig.bones));
  } else if (rigForReuse) {
    mesh.add(rigForReuse.rootBone);
    mesh.bind(new THREE.Skeleton(rigForReuse.bones));
  }

  mesh.userData['novaId'] = obj.id;
  mesh.userData['charParams'] = params;
  mesh.traverse((o) => { o.userData['novaId'] = obj.id; });
  obj.root.add(mesh);
  obj.mesh = mesh;
  app.markDirty();
  app.emitChange();
}

function skeletonNeedsRebuild(old: CharacterParams | undefined, cur: CharacterParams): boolean {
  if (!old) return true;
  const keys: (keyof CharacterParams)[] = ['height', 'headSize', 'neckLength', 'shoulderWidth', 'torsoLength', 'armLength', 'hipWidth', 'legLength'];
  return keys.some((k) => old[k] !== cur[k]);
}
