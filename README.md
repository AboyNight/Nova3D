# NOVA 3D — Logiciel de création 3D professionnel ultra-simple

![Icône NOVA 3D](assets/icon.png)

**NOVA 3D** est une application de bureau Windows 10/11 de création 3D destinée aux débutants,
construite avec **Electron + TypeScript + Three.js (WebGL)**. Elle fonctionne localement, sans
abonnement ni connexion permanente.

---

## Installation sur Windows

1. Installez [Node.js LTS](https://nodejs.org) (une seule fois).
2. Double-cliquez sur **`install.bat`** — installe les dépendances et crée les modèles de démonstration.
3. Double-cliquez sur **`launch.bat`** — démarre NOVA 3D.
4. (Optionnel) **`build.bat`** — compile un **.exe portable** dans `release/`.
   Pour un installeur classique : `npm run dist:installer`.

> Au premier lancement, un tutoriel interactif de 9 étapes vous accompagne.
> Vous pouvez le relancer à tout moment via **« ? Aide »**.

---

## Les deux modes

| Mode | Contenu |
|---|---|
| **CONSTRUCTION** | Sous-mode **Construire** : barre épurée — Choisir, Bouger, Tourner, Taille, Étirer (**extrusion de faces réelle** : cliquez une face, tirez), **Modèles** (menu : objets tout faits en 1 clic — Personnage, Épée, Pistolet, Voiture, Robot, Maison, Arbre), **Formes** (menu : 11 primitives), **Modifier** (menu : dupliquer, symétrie, lisser, arrondir, ajouter des détails, épaisseur, optimiser, réparer, supprimer), **Assembler** (menu : fusionner, souder, creuser, partie commune, couper, séparer — fusion volumétrique réelle), Personnage, Importer, **Affichage** (menu : grille, axes, 4 styles). Sous-mode **Sculpter** : 11 pinceaux (ajouter, retirer, lisser, aplatir, déplacer, gonfler, creuser, pincer, plis, détails, effacer) avec taille/intensité et **symétrie X/Y/Z**, « Ajouter des détails » (subdivision) et « Optimiser » (décimation). Touches **[** et **]** pour la taille du pinceau. La surface est préparée automatiquement (soudure + subdivision) au premier trait. |
| **ANIMATION** | « Préparer cet objet pour l'animation » (squelette humanoïde automatique), **FUSIONNER ET PRÉPARER** (skinning réel avec poids calculés + progression réelle), peinture des poids (renforcer/réduire/lisser + visualisation colorée), timeline complète (clés ajoutées/déplacées/supprimées, lecture/pause/stop, durée), **animation en 3 étapes** (pose départ → pose arrivée → générer), 10 animations prédéfinies exportables, générateur de mouvements mécaniques (rotation, oscillation, translation par axe), **animation faciale** (5 morph targets, 6 expressions prédéfinies). |

Autres outils : personnage humain paramétrique (proportions du corps + visage complet : crâne,
mâchoire, yeux, nez, bouche, lèvres, oreilles, sourcils ; cheveux, hauts, bas, chaussures,
couleurs — reconstruction en temps réel), bibliothèque de 14 matériaux avec glisser-déposer,
import **GLB/glTF/OBJ/FBX**, export **GLB/glTF/OBJ** (géométrie, matériaux, UV, squelettes,
animations, morph targets), projets natifs **`.nova3d`**, sauvegarde automatique avec
récupération après fermeture inattendue, vues (face/côté/dessus/arrière/centrer), grille/axes,
modes filaire/solide/matériaux/rendu, historique illimité (Ctrl+Z/Ctrl+Y).

---

## Raccourcis clavier

| Touche | Action |
|---|---|
| `G` / `R` / `S` | Déplacer / Tourner / Redimensionner |
| `F` | Centrer la caméra sur la sélection |
| `Ctrl+C` / `Ctrl+V` | Copier / Coller la sélection |
| `Ctrl+A` | Tout sélectionner |
| `Ctrl+D` | Dupliquer la sélection |
| `Suppr` | Supprimer la sélection |
| `[` / `]` | Réduire / Agrandir le pinceau de sculpture |
| `Ctrl+Z` / `Ctrl+Y` | Annuler / Rétablir |
| `Ctrl+S` | Enregistrer |
| `Échap` | Fermer une fenêtre / désélectionner |

## Mode Points (édition de maillage)

Dans **Construire**, sélectionnez un objet puis cliquez **Points** : les sommets apparaissent.
Cliquez un point pour le choisir (**Maj+clic** pour en garder plusieurs), tirez pour le déplacer.
Combiné avec **Étirer** (extrusion de faces) et **Ajouter des détails**, on peut passer d'un
simple carré à une forme complète, puis passer en **Sculpter** pour finir.

## Squelette manuel

En mode **Animation**, bouton **Squelette** : crée un premier os sur l'objet. Cliquez sur le
losange, **Ajouter un os enfant** à droite pour construire votre squelette, puis cliquez
**1. Préparer** : le squelette est fusionné avec la peau (poids calculés) et l'objet devient animable.
Pendant la sculpture, la caméra ne bouge plus quand le pinceau touche l'objet.

---

## Structure du projet

```
NOVA_3D/
├─ install.bat / launch.bat / build.bat    Scripts Windows
├─ src/main/        Process principal Electron (menu, dialogues, autosave)
├─ src/preload/     Pont sécurisé IPC (contextBridge)
├─ src/renderer/
│  ├─ core/         Moteur (app, types, primitives, utilitaires géométriques)
│  ├─ build/        Extrusion de faces, modifications, fusion CSG
│  ├─ sculpt/       Moteur de sculpture (11 pinceaux, symétrie)
│  ├─ character/    Personnage paramétrique + proportions + morphs
│  ├─ skeleton/     Squelettes + skinning (poids auto/peinture)
│  ├─ animation/    Timeline, presets, 3 étapes, facial, rig
│  ├─ io/           Projets .nova3d, import, export
│  ├─ materials/    Bibliothèque de matériaux
│  └─ ui/           Panneaux, icônes, dialogues, tutoriel
├─ scripts/         Compilation esbuild + génération des démos
├─ tests/           Tests automatisés (npm test)
├─ modeles/         Modèles de démonstration (.nova3d + .glb)
└─ assets/          Icône
```

## Commandes développeur

```bash
npm install        # dépendances
npm start          # build + lancement
npm run typecheck  # vérification TypeScript stricte
npm test           # tests (géométrie, skinning, CSG, animation, matériaux)
npm run dist       # .exe portable  → release/
npm run dist:installer  # installeur NSIS → release/
```

---

## Limitations de la version 1 (documentées honnêtement)

- **Mode « Rendu »** : utilise le même moteur de matériaux que le mode « Matériaux » (pas de
  rendu différé séparé) — fidèle mais sans ombres avancées supplémentaires.
- **Sculpture** : les pinceaux agissent sur la géométrie existante ; il n'y a pas de remeshing
  voxel automatique continu — utilisez « Ajouter des détails » (subdivision) avant de sculpter
  une zone fine.
- **Découper** : coupe volumétrique par un plan (axe X/Y/Z), pas par un plan libre orienté.
- **Visualisation des poids** : dégradé rouge pour l'os sélectionné (pas d'affichage multi-os
  simultané).
- **Import de modèles déjà « riggés »** (GLB/FBX avec squelette) : le squelette externe n'est
  pas conservé à l'import ; utilisez « Préparer cet objet pour l'animation » puis
  « FUSIONNER ET PRÉPARER » pour recréer un rig avec poids sur le modèle importé.
- **Import FBX** : dépend du chargeur FBX de Three.js ; les FBX très anciens ou binaires
  exotiques peuvent échouer.
- **Fusion « Optimiser » (décimation)** : approche par clustering de sommets — rapide mais
  moins préservatrice des détails qu'une décimation par arêtes.

## Tests et vérifications

`npm test` exécute 14 tests réels : les 11 primitives, l'extrusion de faces, la subdivision
Loop, la décimation, l'épaisseur, les poids automatiques (somme = 1), le squelette humanoïde,
le personnage (8 matériaux, 5 morphs), la fusion/soustraction CSG volumétrique, les clips
mécaniques, les 10+ presets d'animation, l'interpolation de l'animation 3 étapes (échantillonnée
avec un vrai `AnimationMixer`), les matériaux et les proportions.

---

Licence MIT.
