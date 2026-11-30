import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import type { App } from '../core/app';

export type ExportFormat = 'glb' | 'gltf' | 'obj';

export interface ExportResult {
  ok: boolean;
  message: string;
}

export async function exportModels(
  app: App,
  format: ExportFormat,
  scope: 'scene' | 'selection',
  includeAnimations: boolean
): Promise<ExportResult> {
  let targets: THREE.Object3D[];
  if (scope === 'selection') {
    const objs = app.getSelectedObjects();
    if (objs.length === 0) return { ok: false, message: 'Sélectionnez au moins un objet à exporter.' };
    targets = objs.map((o) => o.root);
  } else {
    if (app.objects.size === 0) return { ok: false, message: 'La scène est vide.' };
    targets = [app.contentRoot];
  }

  const api = (window as unknown as {
    nova?: { exportFile(data: ArrayBuffer, defaultName: string, extensions: string[], label: string): Promise<boolean> };
  }).nova;
  if (!api) return { ok: false, message: "L'exportation de fichiers n'est disponible que dans l'application de bureau." };

  const baseName = app.projectName.replace(/[^\w\-àâäéèêëïîôöùûüç ]/gi, '') || 'NOVA3D';

  try {
    if (format === 'obj') {
      const exporter = new OBJExporter();
      const root = targets.length === 1 ? targets[0] : wrapForObj(targets);
      const text = exporter.parse(root);
      const ok = await api.exportFile(new TextEncoder().encode(text).buffer as ArrayBuffer, baseName + '.obj', ['obj'], 'Modèle OBJ (géométrie seule)');
      return { ok, message: ok ? 'Fichier OBJ exporté (géométrie, sans matériaux ni animations).' : 'Exportation annulée.' };
    }

    const exporter = new GLTFExporter();
    const options = {
      binary: format === 'glb',
      onlyVisible: true,
      animations: includeAnimations ? app.clips : [],
      includeCustomExtensions: false
    };
    const input = targets.length === 1 ? targets[0] : targets;

    const result = await new Promise<ArrayBuffer | { [key: string]: unknown }>((resolve, reject) => {
      exporter.parse(input, (res) => resolve(res as ArrayBuffer | { [key: string]: unknown }), (err) => reject(err), options);
    });

    if (format === 'glb') {
      const ok = await api.exportFile(result as ArrayBuffer, baseName + '.glb', ['glb'], 'Modèle 3D binaire GLB (recommandé)');
      return {
        ok,
        message: ok
          ? 'GLB exporté avec succès : géométrie, matériaux, UV' + (includeAnimations && app.clips.length > 0 ? `, squelettes, morphs et ${app.clips.length} animation(s)` : '') + '.'
          : 'Exportation annulée.'
      };
    }
    const json = JSON.stringify(result, null, 2);
    const ok = await api.exportFile(new TextEncoder().encode(json).buffer as ArrayBuffer, baseName + '.gltf', ['gltf'], 'Modèle 3D glTF (JSON)');
    return { ok, message: ok ? 'Fichier glTF exporté avec succès.' : 'Exportation annulée.' };
  } catch (err) {
    console.error(err);
    return { ok: false, message: "L'exportation a échoué : " + (err instanceof Error ? err.message : 'erreur inconnue') };
  }
}

function wrapForObj(targets: THREE.Object3D[]): THREE.Group {
  targets.forEach((t) => t.updateWorldMatrix(true, true));
  const group = new THREE.Group();
  targets.forEach((t) => {
    const copy = t.clone(true);
    copy.matrix.copy(t.matrixWorld);
    copy.matrix.decompose(copy.position, copy.quaternion, copy.scale);
    copy.matrix.identity();
    copy.updateMatrixWorld(true);
    group.add(copy);
  });
  return group;
}
