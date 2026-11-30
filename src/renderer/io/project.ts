import * as THREE from 'three';
import type { App, NObject } from '../core/app';
import { newId } from '../core/app';
import type { NovaDoc, SerializedObject, CharacterParams } from '../core/types';
import { buildPrimitiveGeometry } from '../core/objects';
import { buildStandardMaterial, getPreset } from '../materials/materials';
import { buildCharacterObject } from '../character/character';
import { DEFAULT_CHARACTER } from '../character/proportions';
import { deserializeSkeleton } from '../skeleton/skeleton';

export function serializeDocument(app: App): NovaDoc {
  const objects: SerializedObject[] = [];
  app.objects.forEach((obj) => {
    const so: SerializedObject = {
      id: obj.id,
      name: obj.name,
      kind: obj.kind,
      visible: obj.visible,
      materialId: obj.materialId,
      transform: {
        position: obj.root.position.toArray() as [number, number, number],
        quaternion: obj.root.quaternion.toArray() as [number, number, number, number],
        scale: obj.root.scale.toArray() as [number, number, number]
      },
      params: obj.params ? JSON.parse(JSON.stringify(obj.params)) : null
    };

    if (obj.kind === 'character') {
      const params = (obj.mesh?.userData['charParams'] as CharacterParams) || (obj.params as unknown as CharacterParams);
      so.params = JSON.parse(JSON.stringify(params));
      if (obj.skeletonRig) {
        so.skeleton = obj.skeletonRig.bones.map((b) => {
          const parent = b.parent as THREE.Bone | null;
          return {
            name: b.name,
            parent: parent && (parent as THREE.Bone).isBone ? parent.name : null,
            position: [b.position.x, b.position.y, b.position.z] as [number, number, number],
            quaternion: [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w] as [number, number, number, number]
          };
        });
      }
    } else if (obj.mesh) {
      const geo = obj.mesh.geometry;
      const pos = geo.attributes['position'] as THREE.BufferAttribute;
      const nor = geo.attributes['normal'] as THREE.BufferAttribute | undefined;
      const uv = geo.attributes['uv'] as THREE.BufferAttribute | undefined;
      const idx = geo.index;
      if (pos) {
        so.geometry = {
          position: Array.from(pos.array as Float32Array),
          normal: nor ? Array.from(nor.array as Float32Array) : [],
          uv: uv ? Array.from(uv.array as Float32Array) : [],
          index: idx ? Array.from(idx.array as ArrayLike<number>) : []
        };
      }
      if (Array.isArray(obj.mesh.material)) {
        so.materialIds = (obj.mesh.material as THREE.MeshStandardMaterial[]).map((m) => m.userData['materialId'] as string || obj.materialId);
      }
    }
    objects.push(so);
  });

  return {
    version: 1,
    meta: { name: app.projectName, app: 'NOVA 3D', savedAt: Date.now() },
    camera: {
      position: app.camera.position.toArray() as [number, number, number],
      target: app.controls.target.toArray() as [number, number, number]
    },
    materials: [],
    objects,
    animations: app.clips.map((c) => c.toJSON()),
    settings: {
      gridVisible: app.gridVisible,
      axesVisible: app.axesVisible,
      shading: app.shading,
      performanceMode: app.performanceMode
    }
  };
}

export function clearDocument(app: App): void {
  const ids = Array.from(app.objects.keys());
  ids.forEach((id) => app.removeObject(id));
  app.selection = [];
  app.selectedBone = null;
  app.clips = [];
  app.activeClipIndex = -1;
  app.mixer = null;
  app.timeline.action = null;
  app.overlayRoot.clear();
  app.tcontrols.detach();
}

export function loadDocument(app: App, doc: NovaDoc): void {
  clearDocument(app);
  app.projectName = doc.meta?.name || 'Sans titre';

  for (const so of doc.objects || []) {
    try {
      if (so.kind === 'character') {
        loadCharacter(app, so);
      } else {
        loadMeshObject(app, so);
      }
    } catch (err) {
      console.error('Chargement objet impossible :', so.name, err);
    }
  }

  app.clips = (doc.animations || []).map((a) => THREE.AnimationClip.parse(a as unknown as Parameters<typeof THREE.AnimationClip.parse>[0]));
  app.activeClipIndex = app.clips.length > 0 ? 0 : -1;

  if (doc.camera) {
    app.camera.position.set(doc.camera.position[0], doc.camera.position[1], doc.camera.position[2]);
    app.controls.target.set(doc.camera.target[0], doc.camera.target[1], doc.camera.target[2]);
    app.controls.update();
  }
  if (doc.settings) {
    app.gridVisible = doc.settings.gridVisible;
    app.axesVisible = doc.settings.axesVisible;
    app.shading = doc.settings.shading;
    app.performanceMode = doc.settings.performanceMode;
    applyGridAxes(app);
  }
  app.dirty = false;
  app.syncSelectionVisuals();
  app.emitChange();
}

export function applyGridAxes(app: App): void {
  app.grid.visible = app.gridVisible;
  app.axes.visible = app.axesVisible;
}

function applyTransform(obj: NObject, so: SerializedObject): void {
  obj.root.position.set(so.transform.position[0], so.transform.position[1], so.transform.position[2]);
  obj.root.quaternion.set(so.transform.quaternion[0], so.transform.quaternion[1], so.transform.quaternion[2], so.transform.quaternion[3]);
  obj.root.scale.set(so.transform.scale[0], so.transform.scale[1], so.transform.scale[2]);
  obj.root.name = so.name;
  obj.root.visible = so.visible;
}

function loadMeshObject(app: App, so: SerializedObject): void {
  if (!so.geometry) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(so.geometry.position, 3));
  if (so.geometry.normal.length > 0) geo.setAttribute('normal', new THREE.Float32BufferAttribute(so.geometry.normal, 3));
  if (so.geometry.uv.length > 0) geo.setAttribute('uv', new THREE.Float32BufferAttribute(so.geometry.uv, 2));
  if (so.geometry.index.length > 0) geo.setIndex(so.geometry.index);
  if (!geo.attributes['normal']) geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = buildStandardMaterial(getPreset(so.materialId));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const obj: NObject = {
    id: so.id || newId('obj'),
    name: so.name,
    kind: so.kind,
    root: new THREE.Group(),
    mesh,
    params: (so.params as typeof obj.params) || null,
    materialId: so.materialId,
    visible: so.visible
  };
  mesh.userData['novaId'] = obj.id;
  obj.root.add(mesh);
  applyTransform(obj, so);
  app.objects.set(obj.id, obj);
  app.contentRoot.add(obj.root);
}

function loadCharacter(app: App, so: SerializedObject): void {
  const params: CharacterParams = { ...DEFAULT_CHARACTER, ...(so.params as CharacterParams) };
  const obj = buildCharacterObject(app, params, so.name);
  obj.id = so.id || obj.id;
  obj.mesh!.userData['novaId'] = obj.id;
  obj.mesh!.name = so.name;
  obj.root.name = so.name;
  obj.visible = so.visible;
  obj.root.visible = so.visible;
  applyTransform(obj, so);

  if (so.skeleton && so.skeleton.length > 0) {
    const oldRig = obj.skeletonRig!;
    oldRig.dispose();
    const { rig } = deserializeSkeleton(so.skeleton);
    obj.skeletonRig = rig;
    app.overlayRoot.add(rig.helper);
    const rigExt = rig as typeof rig & { proxyGroup?: THREE.Object3D };
    if (rigExt.proxyGroup) app.overlayRoot.add(rigExt.proxyGroup);
    const mesh = obj.mesh as THREE.SkinnedMesh;
    mesh.remove(oldRig.rootBone);
    mesh.add(rig.rootBone);
    mesh.bind(new THREE.Skeleton(rig.bones));
  }
}

export async function saveProject(app: App, saveAs: boolean): Promise<string | null> {
  const doc = serializeDocument(app);
  const json = JSON.stringify(doc);
  const api = (window as unknown as { nova: { saveProjectDialog(content: string, saveAs?: boolean, suggestedName?: string): Promise<{ path: string; name: string } | null>; setProjectPath(p: string | null): void } }).nova;
  if (!api) {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = app.projectName + '.nova3d';
    a.click();
    URL.revokeObjectURL(url);
    return app.projectName;
  }
  const result = await api.saveProjectDialog(json, saveAs, app.projectName);
  if (result) {
    app.projectName = result.name;
    app.projectPath = result.path;
    app.dirty = false;
    api.setProjectPath(result.path);
  }
  return result ? result.name : null;
}

export async function openProjectDialog(app: App): Promise<boolean> {
  const api = (window as unknown as { nova: { openProjectDialog(): Promise<{ path: string; name: string; content: string } | null> } }).nova;
  if (!api) return false;
  const result = await api.openProjectDialog();
  if (!result) return false;
  try {
    const doc = JSON.parse(result.content) as NovaDoc;
    loadDocument(app, doc);
    app.projectName = result.name;
    app.projectPath = result.path;
    app.history = [];
    app.historyIndex = -1;
    app.pushHistory('Ouverture : ' + result.name);
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
}

export function newProject(app: App): void {
  clearDocument(app);
  app.projectName = 'Sans titre';
  app.projectPath = null;
  app.camera.position.set(4, 3, 6);
  app.controls.target.set(0, 1, 0);
  app.history = [];
  app.historyIndex = -1;
  app.pushHistory('Nouveau projet');
  app.emitChange();
}

export function startAutosave(app: App, intervalMs = 90000): void {
  window.setInterval(() => {
    if (!app.dirty) return;
    const api = (window as unknown as { nova?: { autosaveWrite(content: string): Promise<boolean> } }).nova;
    if (!api) return;
    const json = JSON.stringify(serializeDocument(app));
    api.autosaveWrite(json).then(() => { app.dirty = false; });
  }, intervalMs);
}
