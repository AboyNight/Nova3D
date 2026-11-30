import type * as THREE from 'three';

export type Mode = 'construction' | 'animation';
export type SubMode = 'construire' | 'sculpter';
export type ShadingMode = 'solide' | 'materiaux' | 'rendu' | 'filaire';
export type ObjectKind = 'primitive' | 'editable' | 'character' | 'imported';

export interface MaterialDef {
  id: string;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  opacity: number;
  emissive?: string;
  emissiveIntensity?: number;
}

export interface PrimitiveParams {
  shape: 'cube' | 'sphere' | 'cylinder' | 'cone' | 'plane' | 'torus' | 'capsule' | 'tube' | 'roue' | 'panneau' | 'revolution';
  width: number;
  height: number;
  depth: number;
  radius: number;
  segments: number;
}

export interface SkeletonBoneData {
  name: string;
  parent: string | null;
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface CharacterParams {
  height: number;
  headSize: number;
  neckLength: number;
  shoulderWidth: number;
  torsoLength: number;
  belly: number;
  armLength: number;
  armThickness: number;
  hipWidth: number;
  legLength: number;
  legThickness: number;
  jawWidth: number;
  eyeSize: number;
  eyeSpacing: number;
  eyeHeight: number;
  noseSize: number;
  mouthWidth: number;
  mouthHeight: number;
  lipThickness: number;
  earSize: number;
  browThickness: number;
  hair: 'aucune' | 'courte' | 'longue' | 'chignon' | 'crete';
  hairColor: string;
  top: 'tshirt' | 'pull' | 'debardeur' | 'nu';
  bottom: 'pantalon' | 'short' | 'jupe' | 'nu';
  shoes: boolean;
  skinColor: string;
  topColor: string;
  bottomColor: string;
  eyeColor: string;
}

export interface SerializedObject {
  id: string;
  name: string;
  kind: ObjectKind;
  visible: boolean;
  materialId: string;
  transform: {
    position: [number, number, number];
    quaternion: [number, number, number, number];
    scale: [number, number, number];
  };
  params?: PrimitiveParams | CharacterParams | Record<string, unknown> | null;
  geometry?: {
    position: number[];
    normal: number[];
    uv: number[];
    index: number[];
  };
  materialIds?: string[];
  importedFile?: { ext: string; b64: string; name: string };
  skeleton?: SkeletonBoneData[];
  parentId?: string | null;
}

export interface NovaDoc {
  version: 1;
  meta: { name: string; app: 'NOVA 3D'; savedAt: number };
  camera: { position: [number, number, number]; target: [number, number, number] };
  materials: MaterialDef[];
  objects: SerializedObject[];
  animations: unknown[];
  settings: {
    gridVisible: boolean;
    axesVisible: boolean;
    shading: ShadingMode;
    performanceMode: boolean;
  };
}

export interface SkeletonRig {
  rootBone: THREE.Bone;
  bones: THREE.Bone[];
  byName: Map<string, THREE.Bone>;
  helper: THREE.Object3D;
  proxies: THREE.Object3D[];
  dispose(): void;
}

export interface PointerInfo {
  event: PointerEvent;
  raycaster: THREE.Raycaster;
  processed: boolean;
}

export type SelectionRef =
  | { type: 'object'; id: string }
  | { type: 'bone'; objectId: string; boneName: string }
  | null;
