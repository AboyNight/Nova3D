import * as THREE from 'three';
import type { App } from '../core/app';
import type { SkeletonRig } from '../core/types';

type SampleFn = (t: number, set: (boneName: string, euler: [number, number, number]) => void, setPos: (boneName: string, pos: [number, number, number]) => void) => void;

function sampleClip(
  name: string,
  duration: number,
  sampler: SampleFn
): THREE.AnimationClip {
  const steps = Math.max(16, Math.round(duration * 15));
  const quatData = new Map<string, number[]>();
  const posData = new Map<string, number[]>();
  const times: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const basePos = new Map<string, THREE.Vector3>();

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    times.push(t);
    const collect: { name: string; e: [number, number, number] }[] = [];
    const collectPos: { name: string; p: [number, number, number] }[] = [];
    sampler(t, (boneName, euler) => collect.push({ name: boneName, e: euler }), (boneName, pos) => collectPos.push({ name: boneName, p: pos }));
    for (const c of collect) {
      e.set(c.e[0], c.e[1], c.e[2]);
      q.setFromEuler(e);
      let arr = quatData.get(c.name);
      if (!arr) { arr = []; quatData.set(c.name, arr); }
      arr.push(q.x, q.y, q.z, q.w);
    }
    for (const c of collectPos) {
      let arr = posData.get(c.name);
      if (!arr) { arr = []; posData.set(c.name, arr); }
      arr.push(c.p[0], c.p[1], c.p[2]);
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];
  quatData.forEach((values, boneName) => {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${boneName}.quaternion`, times, values));
  });
  posData.forEach((values, boneName) => {
    tracks.push(new THREE.VectorKeyframeTrack(`${boneName}.position`, times, values));
  });
  void basePos;
  return new THREE.AnimationClip(name, duration, tracks);
}

export interface PresetDef {
  id: string;
  name: string;
  needsRig: boolean;
  build(app: App): THREE.AnimationClip | null;
}

function getRig(app: App): { objName: string; rig: SkeletonRig } | null {
  const obj = app.getSelectedObject();
  if (!obj || !obj.skeletonRig) return null;
  return { objName: obj.mesh?.name || obj.name, rig: obj.skeletonRig };
}

export const ANIMATION_PRESETS: PresetDef[] = [
  {
    id: 'marche', name: 'Marche', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Marche', 1.6, (t, set, setPos) => {
        const ph = (t / 1.6) * Math.PI * 2;
        set('CuisseG', [Math.sin(ph) * 0.55, 0, 0]);
        set('CuisseD', [Math.sin(ph + Math.PI) * 0.55, 0, 0]);
        set('TibiaG', [-Math.max(0, Math.sin(ph + Math.PI * 0.6)) * 0.85, 0, 0]);
        set('TibiaD', [-Math.max(0, Math.sin(ph + Math.PI + Math.PI * 0.6)) * 0.85, 0, 0]);
        set('BrasG', [0, Math.sin(ph + Math.PI) * 0.4, -1.15]);
        set('BrasD', [0, Math.sin(ph) * 0.4, 1.15]);
        set('AvantBrasG', [0, 0, -0.35]);
        set('AvantBrasD', [0, 0, 0.35]);
        set('Torse', [0.06, Math.sin(ph) * 0.08, 0]);
        set('Tête', [-0.04, Math.sin(ph + Math.PI) * 0.05, 0]);
        setPos('Bassin', [0, 0.845 + Math.abs(Math.sin(ph)) * 0.025, 0]);
      });
    }
  },
  {
    id: 'course', name: 'Course', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Course', 1, (t, set, setPos) => {
        const ph = (t / 1) * Math.PI * 2;
        set('CuisseG', [Math.sin(ph) * 1.05, 0, 0]);
        set('CuisseD', [Math.sin(ph + Math.PI) * 1.05, 0, 0]);
        set('TibiaG', [-Math.max(0.15, Math.sin(ph + Math.PI * 0.55)) * 1.5, 0, 0]);
        set('TibiaD', [-Math.max(0.15, Math.sin(ph + Math.PI + Math.PI * 0.55)) * 1.5, 0, 0]);
        set('BrasG', [0, Math.sin(ph + Math.PI) * 0.7, -0.9]);
        set('BrasD', [0, Math.sin(ph) * 0.7, 0.9]);
        set('AvantBrasG', [0, 0, -1.1]);
        set('AvantBrasD', [0, 0, 1.1]);
        set('Torse', [0.22, Math.sin(ph) * 0.1, 0]);
        setPos('Bassin', [0, 0.845 + Math.abs(Math.sin(ph)) * 0.05, 0]);
      });
    }
  },
  {
    id: 'saut', name: 'Saut', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      const d = 1.6;
      return sampleClip('Saut', d, (t, set, setPos) => {
        const k = t / d;
        let crouch = 0;
        let air = 0;
        if (k < 0.25) crouch = k / 0.25;
        else if (k < 0.5) { crouch = 1 - (k - 0.25) / 0.25; air = (k - 0.25) / 0.25; }
        else if (k < 0.75) air = 1;
        else if (k < 0.9) air = 1 - (k - 0.75) / 0.15;
        const bend = crouch * 0.9 + air * 0.25;
        set('CuisseG', [-bend * 0.9, 0, 0]);
        set('CuisseD', [-bend * 0.9, 0, 0]);
        set('TibiaG', [bend * 1.3, 0, 0]);
        set('TibiaD', [bend * 1.3, 0, 0]);
        set('BrasG', [0, 0, -1.2 - air * 1.4 + crouch * 0.3]);
        set('BrasD', [0, 0, 1.2 + air * 1.4 - crouch * 0.3]);
        set('Torse', [crouch * 0.35 - air * 0.1, 0, 0]);
        setPos('Bassin', [0, 0.845 - crouch * 0.22 + air * 0.45, 0]);
      });
    }
  },
  {
    id: 'salut', name: 'Salut de la main', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Salut', 2, (t, set) => {
        const ph = (t / 2) * Math.PI * 4;
        set('BrasG', [0, 0, -2.6]);
        set('AvantBrasG', [0, 0, Math.sin(ph) * 0.45 - 0.2]);
        set('MainG', [0, 0, Math.sin(ph) * 0.3]);
        set('Torse', [0, 0, -0.08]);
        set('Tête', [0, 0.15, 0]);
      });
    }
  },
  {
    id: 'tete', name: 'Mouvement de tête', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Tête', 3, (t, set) => {
        const ph = (t / 3) * Math.PI * 2;
        set('Tête', [Math.sin(ph) * 0.15, Math.sin(ph * 0.7) * 0.5, Math.sin(ph * 0.5) * 0.08]);
        set('Cou', [0, Math.sin(ph * 0.7) * 0.15, 0]);
      });
    }
  },
  {
    id: 'bras', name: 'Mouvement des bras', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Bras', 2.4, (t, set) => {
        const ph = (t / 2.4) * Math.PI * 2;
        set('BrasG', [0, 0, -1.2 + Math.sin(ph) * 0.6]);
        set('BrasD', [0, 0, 1.2 - Math.sin(ph) * 0.6]);
        set('AvantBrasG', [0, 0, -0.2 - Math.max(0, Math.sin(ph)) * 0.7]);
        set('AvantBrasD', [0, 0, 0.2 + Math.max(0, Math.sin(ph)) * 0.7]);
      });
    }
  },
  {
    id: 'respiration', name: 'Respiration', needsRig: true,
    build(app) {
      const r = getRig(app);
      if (!r) return null;
      return sampleClip('Respiration', 4, (t, set, setPos) => {
        const ph = (t / 4) * Math.PI * 2;
        set('Torse', [Math.sin(ph) * 0.02, 0, 0]);
        set('Cou', [Math.sin(ph + 0.5) * 0.015, 0, 0]);
        set('BrasG', [0, 0, -1.15 + Math.sin(ph) * 0.02]);
        set('BrasD', [0, 0, 1.15 - Math.sin(ph) * 0.02]);
        setPos('Bassin', [0, 0.845 + Math.sin(ph) * 0.004, 0]);
      });
    }
  },
  {
    id: 'rotation', name: 'Rotation', needsRig: false,
    build(app) {
      const obj = app.getSelectedObject();
      if (!obj) return null;
      const nodeName = obj.root.name;
      const steps = 24;
      const times: number[] = [];
      const values: number[] = [];
      const q = new THREE.Quaternion();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * 4;
        times.push(t);
        q.setFromEuler(new THREE.Euler(0, (i / steps) * Math.PI * 2, 0));
        values.push(q.x, q.y, q.z, q.w);
      }
      return new THREE.AnimationClip('Rotation', 4, [new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values)]);
    }
  },
  {
    id: 'ouverture', name: 'Ouverture / fermeture', needsRig: false,
    build(app) {
      const obj = app.getSelectedObject();
      if (!obj) return null;
      const nodeName = obj.root.name;
      const base = obj.root.position.clone();
      const steps = 24;
      const times: number[] = [];
      const qv: number[] = [];
      const pv: number[] = [];
      const q = new THREE.Quaternion();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * 3;
        const k = Math.sin((i / steps) * Math.PI);
        times.push(t);
        q.setFromEuler(new THREE.Euler(0, k * 1.3, 0));
        qv.push(q.x, q.y, q.z, q.w);
        pv.push(base.x, base.y, base.z);
      }
      return new THREE.AnimationClip('Ouverture', 3, [
        new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, qv),
        new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, pv)
      ]);
    }
  },
  {
    id: 'vehicule', name: 'Véhicule (roues + cabriole)', needsRig: false,
    build(app) {
      const obj = app.getSelectedObject();
      if (!obj) return null;
      const nodeName = obj.root.name;
      const base = obj.root.position.clone();
      const steps = 30;
      const times: number[] = [];
      const qv: number[] = [];
      const pv: number[] = [];
      const q = new THREE.Quaternion();
      for (let i = 0; i <= steps; i++) {
        const t = (i / steps) * 3;
        const k = i / steps;
        times.push(t);
        q.setFromEuler(new THREE.Euler(k * Math.PI * 6, 0, Math.sin(k * Math.PI * 4) * 0.03));
        qv.push(q.x, q.y, q.z, q.w);
        pv.push(base.x, base.y + Math.abs(Math.sin(k * Math.PI * 4)) * 0.02, base.z);
      }
      return new THREE.AnimationClip('Véhicule', 3, [
        new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, qv),
        new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, pv)
      ]);
    }
  }
];

export function buildMechanicalClip(
  nodeName: string,
  base: { position: THREE.Vector3; quaternion: THREE.Quaternion },
  mode: 'rotation' | 'oscillation' | 'translation',
  axis: 'x' | 'y' | 'z',
  amount: number,
  duration: number
): THREE.AnimationClip {
  const steps = Math.max(16, Math.round(duration * 15));
  const times: number[] = [];
  const qv: number[] = [];
  const pv: number[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * duration;
    const k = i / steps;
    times.push(t);
    let angle = 0;
    let offset = 0;
    if (mode === 'rotation') angle = amount * k;
    else if (mode === 'oscillation') angle = Math.sin(k * Math.PI * 2) * amount;
    else offset = Math.sin(k * Math.PI * 2) * amount;
    if (mode === 'translation') {
      const p = base.position.clone();
      p[axis] += offset;
      pv.push(p.x, p.y, p.z);
      qv.push(base.quaternion.x, base.quaternion.y, base.quaternion.z, base.quaternion.w);
    } else {
      e.set(0, 0, 0);
      e[axis] = angle;
      q.setFromEuler(e).multiply(base.quaternion);
      qv.push(q.x, q.y, q.z, q.w);
      pv.push(base.position.x, base.position.y, base.position.z);
    }
  }
  const tracks: THREE.KeyframeTrack[] = [
    new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, qv),
    new THREE.VectorKeyframeTrack(`${nodeName}.position`, times, pv)
  ];
  return new THREE.AnimationClip('Mouvement mécanique', duration, tracks);
}
