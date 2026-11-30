import * as THREE from 'three';
import type { App } from '../core/app';

export interface PoseSnapshot {
  bones: Record<string, number[]>;
  roots: Record<string, { position: number[]; quaternion: number[] }>;
}

export function capturePose(app: App): PoseSnapshot {
  const pose: PoseSnapshot = { bones: {}, roots: {} };
  const obj = app.getSelectedObject();
  if (!obj) return pose;
  if (obj.skeletonRig) {
    obj.skeletonRig.bones.forEach((b) => {
      pose.bones[b.name] = [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
    });
  }
  pose.roots[obj.root.name] = {
    position: [obj.root.position.x, obj.root.position.y, obj.root.position.z],
    quaternion: [obj.root.quaternion.x, obj.root.quaternion.y, obj.root.quaternion.z, obj.root.quaternion.w]
  };
  return pose;
}

export function generateTwoPoseClip(name: string, poseA: PoseSnapshot, poseB: PoseSnapshot, duration: number): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const times = [0, duration];

  for (const [boneName, qa] of Object.entries(poseA.bones)) {
    const qb = poseB.bones[boneName];
    if (!qb) continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, [...qa, ...qb]));
  }
  for (const [rootName, ra] of Object.entries(poseA.roots)) {
    const rb = poseB.roots[rootName];
    if (rb) {
      tracks.push(new THREE.QuaternionKeyframeTrack(`${rootName}.quaternion`, times, [...ra.quaternion, ...rb.quaternion]));
      tracks.push(new THREE.VectorKeyframeTrack(`${rootName}.position`, times, [...ra.position, ...rb.position]));
    }
  }
  return new THREE.AnimationClip(name, duration, tracks);
}
