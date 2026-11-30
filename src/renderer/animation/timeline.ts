import * as THREE from 'three';
import type { App } from '../core/app';

export class Timeline {
  playing = false;
  time = 0;
  action: THREE.AnimationAction | null = null;

  constructor(private app: App) {}

  ensureMixer(): THREE.AnimationMixer {
    if (!this.mixerAlive()) {
      this.app.mixer = new THREE.AnimationMixer(this.app.contentRoot);
    }
    return this.app.mixer!;
  }

  private mixerAlive(): boolean {
    return !!this.app.mixer;
  }

  get activeClip(): THREE.AnimationClip | null {
    if (this.app.activeClipIndex < 0 || this.app.activeClipIndex >= this.app.clips.length) return null;
    return this.app.clips[this.app.activeClipIndex];
  }

  createClip(name: string): THREE.AnimationClip {
    let finalName = name;
    let n = 2;
    while (this.app.clips.some((c) => c.name === finalName)) finalName = `${name} ${n++}`;
    const clip = new THREE.AnimationClip(finalName, 4, []);
    this.app.clips.push(clip);
    this.app.activeClipIndex = this.app.clips.length - 1;
    this.time = 0;
    this.playing = false;
    this.bindAction();
    this.app.markDirty();
    return clip;
  }

  selectClip(index: number): void {
    this.app.activeClipIndex = index;
    this.time = 0;
    this.playing = false;
    this.bindAction();
  }

  deleteActiveClip(): void {
    if (this.activeClip) {
      this.stopAction();
      this.app.clips.splice(this.app.activeClipIndex, 1);
      this.app.activeClipIndex = this.app.clips.length - 1;
      this.time = 0;
      this.bindAction();
      this.app.markDirty();
    }
  }

  setDuration(d: number): void {
    const clip = this.activeClip;
    if (!clip) return;
    clip.duration = Math.max(0.2, d);
    this.app.markDirty();
  }

  private stopAction(): void {
    if (this.action) {
      this.action.stop();
      this.action = null;
    }
    if (this.app.mixer) this.app.mixer.stopAllAction();
  }

  bindAction(): void {
    this.stopAction();
    const clip = this.activeClip;
    if (!clip) return;
    const mixer = this.ensureMixer();
    this.action = mixer.clipAction(clip);
    this.action.setLoop(THREE.LoopRepeat, Infinity);
    this.action.clampWhenFinished = true;
    this.action.paused = !this.playing;
    this.action.time = this.time;
    this.action.play();
    if (!this.playing) mixer.update(0);
  }

  play(): void {
    if (!this.activeClip) return;
    this.playing = true;
    this.bindAction();
    if (this.action) this.action.paused = false;
  }

  pause(): void {
    this.playing = false;
    if (this.action) this.action.paused = true;
  }

  stop(): void {
    this.playing = false;
    this.time = 0;
    this.bindAction();
  }

  setTime(t: number): void {
    const clip = this.activeClip;
    if (!clip) return;
    this.time = THREE.MathUtils.clamp(t, 0, clip.duration);
    if (this.action) {
      this.action.paused = true;
      this.playing = false;
      this.action.time = this.time;
      this.ensureMixer().update(0);
    }
  }

  // ---------- Keys ----------

  addKeyForSelection(): boolean {
    const clip = this.activeClip;
    if (!clip) return false;
    let count = 0;
    const obj = this.app.getSelectedObject();
    if (!obj) return false;
    if (this.app.selectedBone) {
      const bone = this.app.getSelectedBone();
      if (!bone) return false;
      count += this.upsertVectorTrack(clip, `${bone.name}.position`, [bone.position.x, bone.position.y, bone.position.z], false);
      count += this.upsertQuatTrack(clip, `${bone.name}.quaternion`, bone.quaternion);
    } else {
      const root = obj.root;
      count += this.upsertVectorTrack(clip, `${root.name}.position`, [root.position.x, root.position.y, root.position.z], false);
      count += this.upsertQuatTrack(clip, `${root.name}.quaternion`, root.quaternion);
      count += this.upsertVectorTrack(clip, `${root.name}.scale`, [root.scale.x, root.scale.y, root.scale.z], false);
    }
    if (count > 0) {
      this.bindAction();
      this.app.markDirty();
    }
    return count > 0;
  }

  deleteNearestKeyForSelection(): boolean {
    const clip = this.activeClip;
    if (!clip) return false;
    const obj = this.app.getSelectedObject();
    if (!obj) return false;
    const prefix = this.app.selectedBone
      ? this.app.getSelectedBone()?.name
      : obj.root.name;
    if (!prefix) return false;
    let removed = false;
    const tolerance = 0.2;
    for (const track of clip.tracks) {
      if (!track.name.startsWith(prefix + '.')) continue;
      const times = Array.from(track.times);
      let best = -1;
      let bestD = Infinity;
      times.forEach((t, i) => {
        const d = Math.abs(t - this.time);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best >= 0 && bestD <= clip.duration * tolerance + 0.01) {
        const newTimes: number[] = [];
        const newValues: number[] = [];
        const vps = track.getValueSize();
        for (let i = 0; i < times.length; i++) {
          if (i === best) continue;
          newTimes.push(times[i]);
          for (let k = 0; k < vps; k++) newValues.push((Array.from(track.values))[i * vps + k]);
        }
        if (newTimes.length === 0) {
          clip.tracks.splice(clip.tracks.indexOf(track), 1);
        } else {
          const TrackCtor = track.constructor as new (name: string, times: number[], values: number[]) => THREE.KeyframeTrack;
          const nt = new TrackCtor(track.name, newTimes, newValues);
          clip.tracks[clip.tracks.indexOf(track)] = nt;
        }
        removed = true;
      }
    }
    if (removed) {
      this.bindAction();
      this.app.markDirty();
    }
    return removed;
  }

  moveNearestKey(trackName: string, fromTime: number, toTime: number): void {
    const clip = this.activeClip;
    if (!clip) return;
    const track = clip.tracks.find((t) => t.name === trackName);
    if (!track) return;
    const times = Array.from(track.times);
    const idx = times.findIndex((t) => Math.abs(t - fromTime) < 1e-4);
    if (idx < 0) return;
    times[idx] = Math.max(0, Math.min(clip.duration, toTime));
    const order = times.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
    const vps = track.getValueSize();
    const values = Array.from(track.values);
    const newTimes = order.map((o) => o.t);
    const newValues: number[] = [];
    order.forEach((o) => {
      for (let k = 0; k < vps; k++) newValues.push(values[o.i * vps + k]);
    });
    const TrackCtor = track.constructor as new (name: string, times: number[], values: number[]) => THREE.KeyframeTrack;
    clip.tracks[clip.tracks.indexOf(track)] = new TrackCtor(track.name, newTimes, newValues);
    this.bindAction();
    this.app.markDirty();
  }

  private upsertVectorTrack(clip: THREE.AnimationClip, trackName: string, value: number[], additive: boolean): number {
    let track = clip.tracks.find((t) => t.name === trackName) as THREE.VectorKeyframeTrack | undefined;
    if (!track) {
      track = new THREE.VectorKeyframeTrack(trackName, [this.time], value);
      clip.tracks.push(track);
      return 1;
    }
    const times = Array.from(track.times);
    const values = Array.from(track.values);
    const vps = value.length;
    const existing = times.findIndex((t) => Math.abs(t - this.time) < 1e-4);
    if (existing >= 0) {
      for (let k = 0; k < vps; k++) values[existing * vps + k] = value[k];
    } else {
      times.push(this.time);
      values.push(...value);
      const order = times.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
      const newTimes = order.map((o) => o.t);
      const newValues: number[] = [];
      order.forEach((o) => { for (let k = 0; k < vps; k++) newValues.push(values[o.i * vps + k]); });
      const nt = new THREE.VectorKeyframeTrack(trackName, newTimes, newValues);
      clip.tracks[clip.tracks.indexOf(track)] = nt;
    }
    void additive;
    return 1;
  }

  private upsertQuatTrack(clip: THREE.AnimationClip, trackName: string, quat: THREE.Quaternion): number {
    let track = clip.tracks.find((t) => t.name === trackName) as THREE.QuaternionKeyframeTrack | undefined;
    const value = [quat.x, quat.y, quat.z, quat.w];
    if (!track) {
      track = new THREE.QuaternionKeyframeTrack(trackName, [this.time], value);
      clip.tracks.push(track);
      return 1;
    }
    const times = Array.from(track.times);
    const values = Array.from(track.values);
    const existing = times.findIndex((t) => Math.abs(t - this.time) < 1e-4);
    if (existing >= 0) {
      for (let k = 0; k < value.length; k++) values[existing * value.length + k] = value[k];
    } else {
      times.push(this.time);
      values.push(...value);
      const order = times.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
      const newTimes = order.map((o) => o.t);
      const newValues: number[] = [];
      order.forEach((o) => { for (let k = 0; k < 4; k++) newValues.push(values[o.i * 4 + k]); });
      const nt = new THREE.QuaternionKeyframeTrack(trackName, newTimes, newValues);
      clip.tracks[clip.tracks.indexOf(track)] = nt;
    }
    return 1;
  }

  upsertMorphTrack(meshName: string, morphIndex: number, value: number): void {
    const clip = this.activeClip;
    if (!clip) return;
    const trackName = `${meshName}.morphTargetInfluences[${morphIndex}]`;
    let track = clip.tracks.find((t) => t.name === trackName) as THREE.NumberKeyframeTrack | undefined;
    if (!track) {
      clip.tracks.push(new THREE.NumberKeyframeTrack(trackName, [this.time], [value]));
      return;
    }
    const times = Array.from(track.times);
    const values = Array.from(track.values);
    const existing = times.findIndex((t) => Math.abs(t - this.time) < 1e-4);
    if (existing >= 0) values[existing] = value;
    else {
      times.push(this.time);
      values.push(value);
      const order = times.map((t, i) => ({ t, i })).sort((a, b) => a.t - b.t);
      const nt = new THREE.NumberKeyframeTrack(trackName, order.map((o) => o.t), order.map((o) => values[o.i]));
      clip.tracks[clip.tracks.indexOf(track)] = nt;
    }
  }

  // Keys of selected target for drawing
  getSelectedTargetTracks(): { track: THREE.KeyframeTrack; times: number[] }[] {
    const clip = this.activeClip;
    if (!clip) return [];
    const obj = this.app.getSelectedObject();
    if (!obj) return [];
    const prefix = this.app.selectedBone ? this.app.getSelectedBone()?.name : obj.root.name;
    if (!prefix) return [];
    return clip.tracks
      .filter((t) => t.name.startsWith(prefix + '.'))
      .map((t) => ({ track: t, times: Array.from(t.times) }));
  }

  update(dt: number): void {
    if (this.playing && this.activeClip) {
      this.time = this.action ? (this.action.time % this.activeClip.duration) : this.time;
    }
    void dt;
  }
}
