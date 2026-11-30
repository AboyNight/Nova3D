import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Mode, NovaDoc, ObjectKind, PointerInfo, PrimitiveParams, ShadingMode, SkeletonRig, SubMode } from './types';
import { serializeDocument, loadDocument } from '../io/project';
import { Timeline } from '../animation/timeline';

export interface NObject {
  id: string;
  name: string;
  kind: ObjectKind;
  root: THREE.Object3D;
  mesh: THREE.Mesh | THREE.SkinnedMesh | null;
  params: PrimitiveParams | Record<string, unknown> | null;
  materialId: string;
  visible: boolean;
  skeletonRig?: SkeletonRig;
  importedFile?: { ext: string; b64: string; name: string };
}

export interface AppUI {
  refreshOutliner(): void;
  refreshProperties(): void;
  refreshHistory(): void;
  setModeUI(): void;
  refreshTimeline(): void;
  updateBrushHud(): void;
}

let idCounter = 1;
export function newId(prefix: string): string {
  return prefix + '_' + (idCounter++) + '_' + Math.random().toString(36).slice(2, 7);
}

export class App {
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  renderer!: THREE.WebGLRenderer;
  controls!: OrbitControls;
  tcontrols!: TransformControls;
  contentRoot = new THREE.Group();
  overlayRoot = new THREE.Group();

  objects = new Map<string, NObject>();
  selection: string[] = [];
  selectedBone: { objectId: string; boneName: string } | null = null;

  mode: Mode = 'construction';
  submode: SubMode = 'construire';
  activeTool = 'select';
  shading: ShadingMode = 'materiaux';
  performanceMode = false;
  gridVisible = true;
  axesVisible = true;

  grid!: THREE.GridHelper;
  axes!: THREE.AxesHelper;
  lights: THREE.Object3D[] = [];

  projectName = 'Sans titre';
  projectPath: string | null = null;
  dirty = false;

  history: { label: string; doc: string }[] = [];
  historyIndex = -1;
  private historyLock = 0;

  mixer: THREE.AnimationMixer | null = null;
  clips: THREE.AnimationClip[] = [];
  activeClipIndex = -1;
  timeline: Timeline = new Timeline(this);
  frameCallbacks: (() => void)[] = [];

  ui: AppUI | null = null;
  pointerDownHandlers: ((info: PointerInfo) => boolean)[] = [];
  pointerMoveHandlers: ((info: PointerInfo) => boolean)[] = [];
  pointerUpHandlers: ((info: PointerInfo) => boolean)[] = [];

  private clock = new THREE.Clock();
  private raycaster = new THREE.Raycaster();
  private container!: HTMLElement;
  private downPos = { x: 0, y: 0 };
  private dragged = false;
  private activePointerInfo: PointerInfo | null = null;

  init(container: HTMLElement): void {
    this.container = container;

    const lowPower = navigator.hardwareConcurrency ? navigator.hardwareConcurrency <= 4 : false;
    this.performanceMode = lowPower;

    this.renderer = new THREE.WebGLRenderer({ antialias: !lowPower, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1 : 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !lowPower;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1a1d24);

    this.camera = new THREE.PerspectiveCamera(50, container.clientWidth / container.clientHeight, 0.05, 2000);
    this.camera.position.set(4, 3, 6);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.target.set(0, 1, 0);

    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x3a2f28, 0.9);
    const dir = new THREE.DirectionalLight(0xffffff, 2.2);
    dir.position.set(5, 9, 6);
    dir.castShadow = !lowPower;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.left = -12;
    dir.shadow.camera.right = 12;
    dir.shadow.camera.top = 12;
    dir.shadow.camera.bottom = -12;
    const dir2 = new THREE.DirectionalLight(0x8899ff, 0.5);
    dir2.position.set(-6, 4, -5);
    this.lights = [hemi, dir, dir2];
    this.scene.add(hemi, dir, dir2);

    this.grid = new THREE.GridHelper(40, 40, 0x3a3f4b, 0x262a32);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.55;
    this.scene.add(this.grid);

    this.axes = new THREE.AxesHelper(1.2);
    this.axes.position.y = 0.001;
    this.scene.add(this.axes);

    this.scene.add(this.contentRoot);
    this.scene.add(this.overlayRoot);
    this.overlayRoot.add(this.selBoxGroup);

    this.tcontrols = new TransformControls(this.camera, this.renderer.domElement);
    this.tcontrols.setSize(0.9);
    this.scene.add(this.tcontrols.getHelper());
    this.tcontrols.addEventListener('dragging-changed', (e) => {
      const dragging = (e as unknown as { value: boolean }).value;
      this.controls.enabled = !dragging;
      if (!dragging) {
        this.markDirty();
        this.pushHistory('Transformation');
      }
    });

    this.renderer.domElement.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    this.renderer.domElement.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.renderer.domElement.addEventListener('pointerup', (e) => this.onPointerUp(e));

    this.renderer.setAnimationLoop(() => this.tick());
  }

  private tick(): void {
    const dt = this.clock.getDelta();
    this.controls.update();
    if (this.mixer) this.mixer.update(dt);
    this.timeline.update(dt);
    this.frameCallbacks.forEach((fn) => fn());
    if (this.selBoxEntries.length > 0) this.refreshSelectionBoxes();
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  // ---------- Picking ----------

  raycastFromEvent(event: PointerEvent | MouseEvent): { raycaster: THREE.Raycaster; hits: THREE.Intersection[] } {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    this.objects.forEach((obj) => {
      if (obj.visible) targets.push(obj.root);
    });
    const hits = this.raycaster.intersectObjects(targets, true);
    return { raycaster: this.raycaster, hits };
  }

  pickObjectAt(event: PointerEvent | MouseEvent): NObject | null {
    const { hits } = this.raycastFromEvent(event);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o) {
        const id = o.userData['novaId'] as string | undefined;
        if (id && this.objects.has(id)) return this.objects.get(id)!;
        o = o.parent;
      }
    }
    return null;
  }

  // ---------- Selection ----------

  select(id: string, additive = false): void {
    if (additive) {
      if (!this.selection.includes(id)) this.selection.push(id);
    } else {
      this.selection = [id];
    }
    this.selectedBone = null;
    this.syncSelectionVisuals();
    this.emitChange();
  }

  setSelection(ids: string[]): void {
    this.selection = ids.filter((i) => this.objects.has(i));
    this.selectedBone = null;
    this.syncSelectionVisuals();
    this.emitChange();
  }

  selectBone(objectId: string, boneName: string): void {
    this.selection = [objectId];
    this.selectedBone = { objectId, boneName };
    const obj = this.objects.get(objectId);
    if (obj && obj.skeletonRig) {
      const bone = obj.skeletonRig.byName.get(boneName);
      if (bone) {
        this.tcontrols.attach(bone);
        this.tcontrols.setMode('rotate');
      }
    }
    this.emitChange();
  }

  clearSelection(): void {
    this.selection = [];
    this.selectedBone = null;
    this.syncSelectionVisuals();
    this.emitChange();
  }

  getSelectedObject(): NObject | null {
    if (this.selection.length === 0) return null;
    return this.objects.get(this.selection[this.selection.length - 1]) || null;
  }

  getSelectedObjects(): NObject[] {
    return this.selection.map((id) => this.objects.get(id)).filter((o): o is NObject => !!o);
  }

  getSelectedBone(): THREE.Bone | null {
    if (!this.selectedBone) return null;
    const obj = this.objects.get(this.selectedBone.objectId);
    if (!obj || !obj.skeletonRig) return null;
    return obj.skeletonRig.byName.get(this.selectedBone.boneName) || null;
  }

  private selBoxGroup = new THREE.Group();
  private selBoxEntries: { obj: NObject; box: THREE.Box3; helper: THREE.Box3Helper }[] = [];

  private updateSelectionBoxes(): void {
    for (const e of this.selBoxEntries) {
      this.selBoxGroup.remove(e.helper);
      e.helper.dispose();
    }
    this.selBoxEntries = [];
    if (this.selectedBone) return;
    const color = this.selection.length > 1 ? 0x33c9a8 : 0x7c5cff;
    for (const obj of this.getSelectedObjects()) {
      if (!obj.root.children.length) continue;
      const box = new THREE.Box3().setFromObject(obj.root);
      if (box.isEmpty()) continue;
      box.expandByScalar(0.03);
      const helper = new THREE.Box3Helper(box, new THREE.Color(color));
      this.selBoxGroup.add(helper);
      this.selBoxEntries.push({ obj, box, helper });
    }
  }

  private refreshSelectionBoxes(): void {
    for (const e of this.selBoxEntries) e.box.setFromObject(e.obj.root);
  }

  syncSelectionVisuals(): void {
    const single = this.getSelectedObject();
    if (single && !this.selectedBone) {
      if (this.mode === 'construction' && this.submode === 'construire') {
        this.tcontrols.attach(single.root);
      } else if (this.mode === 'animation') {
        this.tcontrols.attach(single.root);
      }
    } else if (!this.selectedBone) {
      this.tcontrols.detach();
    }
    this.updateSelectionBoxes();
  }

  // ---------- Objects ----------

  addObject(obj: NObject): void {
    this.objects.set(obj.id, obj);
    this.contentRoot.add(obj.root);
    this.emitChange();
  }

  removeObject(id: string): void {
    const obj = this.objects.get(id);
    if (!obj) return;
    this.contentRoot.remove(obj.root);
    if (obj.skeletonRig) obj.skeletonRig.dispose();
    this.objects.delete(id);
    this.selection = this.selection.filter((s) => s !== id);
    this.syncSelectionVisuals();
    this.emitChange();
  }

  uniqueName(base: string): string {
    const names = new Set<string>();
    this.objects.forEach((o) => names.add(o.name.toLowerCase()));
    if (!names.has(base.toLowerCase())) return base;
    let n = 2;
    while (names.has((base + ' ' + n).toLowerCase())) n++;
    return base + ' ' + n;
  }

  // ---------- Modes ----------

  setMode(mode: Mode): void {
    this.mode = mode;
    this.tcontrols.detach();
    this.selectedBone = null;
    this.activeTool = mode === 'animation' ? 'pose' : 'select';
    this.emitChange();
  }

  setSubmode(sub: SubMode): void {
    this.submode = sub;
    if (sub === 'sculpter') {
      this.tcontrols.detach();
    }
    this.emitChange();
  }

  // ---------- History ----------

  beginHistoryBatch(): void { this.historyLock++; }
  endHistoryBatch(): void { this.historyLock = Math.max(0, this.historyLock - 1); }

  pushHistory(label: string): void {
    if (this.historyLock > 0) return;
    const doc = JSON.stringify(serializeDocument(this));
    if (this.historyIndex >= 0 && this.history[this.historyIndex].doc === doc) return;
    this.history = this.history.slice(0, this.historyIndex + 1);
    this.history.push({ label, doc });
    if (this.history.length > 30) this.history.shift();
    this.historyIndex = this.history.length - 1;
    this.dirty = true;
    if (this.ui) {
      this.ui.refreshHistory();
      this.ui.refreshOutliner();
      this.ui.refreshTimeline();
    }
  }

  undo(): void {
    if (this.historyIndex <= 0) return;
    this.historyIndex--;
    this.applyHistoryState();
  }

  redo(): void {
    if (this.historyIndex >= this.history.length - 1) return;
    this.historyIndex++;
    this.applyHistoryState();
  }

  jumpTo(index: number): void {
    if (index < 0 || index >= this.history.length) return;
    this.historyIndex = index;
    this.applyHistoryState();
  }

  private applyHistoryState(): void {
    const entry = this.history[this.historyIndex];
    if (!entry) return;
    this.beginHistoryBatch();
    try {
      loadDocument(this, JSON.parse(entry.doc) as NovaDoc);
    } finally {
      this.endHistoryBatch();
    }
    this.dirty = false;
    if (this.ui) {
      this.ui.refreshHistory();
      this.ui.refreshOutliner();
      this.ui.refreshProperties();
      this.ui.refreshTimeline();
    }
  }

  // ---------- Dirty / persistence ----------

  markDirty(): void { this.dirty = true; }

  // ---------- Events ----------

  private changeListeners: (() => void)[] = [];
  onChange(fn: () => void): void { this.changeListeners.push(fn); }
  emitChange(): void {
    this.changeListeners.forEach((fn) => fn());
    if (this.ui) {
      this.ui.refreshOutliner();
      this.ui.refreshProperties();
    }
  }

  // ---------- Pointer plumbing ----------

  private onPointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    this.downPos = { x: e.clientX, y: e.clientY };
    this.dragged = false;
    const info: PointerInfo = { event: e, raycaster: this.raycaster, processed: false };
    this.activePointerInfo = info;
    for (const fn of this.pointerDownHandlers) {
      if (fn(info)) { info.processed = true; break; }
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (Math.abs(e.clientX - this.downPos.x) + Math.abs(e.clientY - this.downPos.y) > 4) this.dragged = true;
    if (!this.activePointerInfo) return;
    const info = this.activePointerInfo;
    (info as { event: PointerEvent }).event = e;
    for (const fn of this.pointerMoveHandlers) {
      if (fn(info)) break;
    }
  }

  private onPointerUp(e: PointerEvent): void {
    if (!this.activePointerInfo) return;
    const info = this.activePointerInfo;
    (info as { event: PointerEvent }).event = e;
    for (const fn of this.pointerUpHandlers) {
      if (fn(info)) break;
    }
    if (!info.processed && !this.dragged && e.button === 0) {
      this.handleSceneClick(e);
    }
    this.activePointerInfo = null;
  }

  private handleSceneClick(e: PointerEvent): void {
    if (this.tcontrols.dragging) return;
    const picked = this.pickObjectAt(e);
    if (picked) {
      this.select(picked.id, e.shiftKey);
    } else {
      this.clearSelection();
    }
  }

  // ---------- Camera views ----------

  setView(view: 'front' | 'side' | 'top' | 'back' | 'center'): void {
    const target = new THREE.Vector3();
    const obj = this.getSelectedObject();
    let dist = 8;
    if (obj) {
      const box = new THREE.Box3().setFromObject(obj.root);
      if (!box.isEmpty()) {
        box.getCenter(target);
        dist = Math.max(3, box.getSize(new THREE.Vector3()).length() * 1.6);
      } else {
        obj.root.getWorldPosition(target);
      }
    } else {
      const box = new THREE.Box3().setFromObject(this.contentRoot);
      if (!box.isEmpty()) box.getCenter(target);
      else target.set(0, 1, 0);
    }
    switch (view) {
      case 'front': this.camera.position.set(target.x, target.y, target.z + dist); break;
      case 'back': this.camera.position.set(target.x, target.y, target.z - dist); break;
      case 'side': this.camera.position.set(target.x + dist, target.y, target.z); break;
      case 'top': this.camera.position.set(target.x, target.y + dist, target.z + 0.01); break;
      case 'center': this.camera.position.copy(target).add(new THREE.Vector3(dist * 0.5, dist * 0.4, dist * 0.7)); break;
    }
    this.controls.target.copy(target);
    this.controls.update();
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
  }
}
