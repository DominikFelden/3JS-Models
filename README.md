# 3JS-Models
A collection of 3D models created from simple ThreeJS geometries, for use in browser web games.

## Use as a submodule
```
git submodule add https://github.com/DominikFelden/3JS-Models.git libs/3JS-Models
```
```js
import { SimpleTree } from './libs/3JS-Models/src/index.ts';
scene.add(new SimpleTree());
```
`three` (>= 0.170) and [`lamina`](https://www.npmjs.com/package/lamina) are peer dependencies: the host project provides them (`npm install three lamina`). Geometries, materials and textures are created once and shared by all instances.

## Optional model impostors

The importing game chooses which model variants to bake and when to swap to their impostors. Bake once for each reusable combination of seed and visual options, then create a two-triangle proxy per placement that shares the baked textures, material and geometry. Models you don't explicitly bake are unchanged.

```js
import { House, bakeModelImpostor } from '3js-models';

const model = new House({ seed: 42 });
const asset = bakeModelImpostor(model, { renderer, frameSize: 128 });
const proxy = asset?.createMesh();
// Keep the proxy and 3D model under the same placement transform.
placement.add(model);
if (proxy) placement.add(proxy);

function updateLod(distance) {
  model.visible = !proxy || distance < 25;
  if (proxy) proxy.visible = !model.visible;
}
updateLod(0);
// At teardown, remove all proxies before calling asset?.dispose().
```

The bake captures the current pose of a static mesh hierarchy, including views from above and below, but ignores the root's position, rotation and scale. The atlas captures base color and normals for scene lighting; it does not reproduce animation, blended transparency or custom material effects. Proxies do not cast shadows. Baking uses WebGL and returns `null` when no canvas or renderer is available; keep the original model in that case. `Forest` keeps its own batched LOD system.

In the viewer, enable **Preview impostor** and zoom out past **Distance** (25 world units by default), or set the distance to `0` to inspect the impostor up close. The preview is separate from the Forest controls.

## Models
| Class | Options besides position/rotation/size | Description | Collider tags (in order) |
|---|---|---|---|
| `SimpleTree` | – | Trunk + sphere; always wears the first bark and foliage textures | `trunk`, `foliage` |
| `PineTree` | `complexity` 0-20, `seed`, tree style options | Trunk + 3 cones; with complexity: whorls of branches and sub-branches with needle tufts | `trunk`, `crown`, then `branch`* |
| `OakTree` | `complexity` 0-20, `seed`, tree style options | Thick trunk + 3 spheres; with complexity: spreading limbs, sub-branches, leaf blobs on tips | `trunk`, `crown`, then `branch`* |
| `LeafTree` | `complexity` 0-20 (default 4), `seed`, `leafType`, tree style options | Trunk, limbs forking into branches and twigs, ending in hanging flat `Leaf` objects: oak (several ovals), maple (several triangles), birch, willow, ginkgo, clover, ash (see `LEAF_TYPES`) | `trunk`, `crown`, then `branch`* |
| `StylizedTree` | `complexity` 0-10 (default 2), `seed`, `lowPoly`, `stature`, `leader`, tree style options | Stylized tree for big forests and mobile: every leaf clump is a small dark foliage blob deep inside a shell of camera-facing leaf cards (hand-inked clumps, alpha-cut), with enough cards to hide the blob from every side (below and above too), lit as one soft volume without specular sheen. Every leaf on a tree has the same length and width. The seed picks its shape (oval, slender, round, pointed); square cards show four arrangements (rosette, spray, hanging fan, loose cluster), rotated and mirrored without stretching. `leafSize` scales all leaves together; every card has side length `CARD_SIZE` times `leafSize` at every complexity. 0-4: one crown, complexity = share of the cards needed to hide the core (`STYLIZED_COVER`: 0, 50, 65, 80, 90%; 0 = full-size blobs only). 5: first-level branching, the trunk splits into 3-4 limbs that each end in their own leaf clump. 6-10: every limb forks into twigs grown by an L-system (Lindenmayer system): 6 = two twigs per limb, each further level splits the twig tips into one or two finer twigs, and every twig ends in its own leaf clump (dozens at 10); twigs are scaled so the crown keeps its size. From 5 on each clump gets as many cards as it needs to hide its core. Half of the seeds (`leader`, pin it with `true` / `false`) grow a trunk that continues through a taller crown: from 5 on 2-3 tiers of side branches leave it (bark collars smooth the joints), the trunk gets a little thinner after every tier and higher branches are shorter, until it splits into its final limbs and ends in a top clump; every branch ends in leaves (~1.8x the triangles). `lowPoly` = same tree with 20-sided blobs, capless branches and 60% of the (same-size) cards. Size (trunk height and thickness) varies a lot per seed; `stature` 0..1 (short and stout .. tall) sets it. About 730 / 850 / 1300 / 3000 triangles at 2 / 5 / 6 / 8, ~6500 at 10 (~2x fewer `lowPoly`), always 3 draw calls | `trunk`, `branch`, `foliage` |
| `Bush` | `seed`, `lowPoly`, `leafSize`, `leafColor` | 3–6 clumps of dark core blobs wrapped in the stylized-tree leaf cards, optional berries; ~500-2100 triangles. `lowPoly` = the same bush for distances from 25 m: 20-sided blobs, 1.6x bigger leaf cards, 30% as many (~3.6x fewer triangles) | `sphere` |
| `Fern`, `Bracken`, `TallGrass`, `Hosta` | – | a handful of alpha-cut frond cards from one shared atlas (about 60–100 triangles, one draw call) | `cylinder` (tag `plant`) |
| `Rock` | `seed` | Randomly displaced icosahedron; the seed picks one of 64 shared shapes (`seed % 64`) | `convex` |
| `House` | `type` (`'cottage'`, `'longhouse'`, `'towerhouse'`), `seed` | Box walls, pyramid or gable roof, door, windows on all walls | `body`, `roof` |
| `Castle` | `complexity` 0-5 (default 1), `seed` | Keep, curtain walls, towers, gates, halls, windows (see below) | `keep`, `tower`, `roof`, `wall`, `hall`, `turret` |
| `Wall`, `Door`, `Window`, `GlassDoor` ("Glass Door", tall window leading to a balcony), `Column`, `Roof` (`type`: gable/hip/flat), `Chimney`, `Stairs`, `Railing`, `Balcony` | size options, `seed` | Building parts, each a standalone model usable as a building block | per part |
| `Grass`, `BirdsNest`, `Flower` | `seed` | Plant parts | one shape each |
| `Mountain`, `Hill`, `Cliff`, `CaveEntrance`, `Pond`, `Waterfall`, `Crystal` (`crystals`: one mesh per crystal), `IceSpire` | size options (`height`, `radius`, `peaks`, `count`, ...), `seed` | Landscape pieces (`src/models/Landscape.ts`) | per model |
| `Well`, `Windmill` (`setSailAngle`, `animate`), `Watchtower`, `Bridge`, `Fence` (`FENCE_STYLES`), `Signpost`, `MarketStall`, `Tent` (`TENT_STYLES`), `Mine` | size/style options, `seed` | Settlement pieces (`src/models/Settlement.ts`) | per model |
| `WizardTower`, `Temple`, `Obelisk`, `Portal` (the swirl mesh has `userData.portalSwirl`, spin it for animation), `Ruins` (`complexity` 0-4), `Gravestone`, `Shrine`, `Pyramid` | size options, `seed` | Fantasy structures (`src/models/Structures.ts`) | per model |
| `Campfire`, `Torch`, `Lantern`, `Chest`, `Barrel`, `Crate`, `Banner`, `Cart`, `Anvil`, `Table`, `Chair`, `Bed` | size options, `lit`/`open`, `seed` | Props (`src/models/Props.ts`) | per model |
| `Mushroom`, `GiantMushroom`, `Cactus`, `PalmTree`, `Stump`, `Log`, `Reeds`, `Pumpkin`, `Rowboat`, `Ship` | size options, `seed` | Flora and boats (`src/models/Flora.ts`) | per model |
| `ThatchedCottage`, `TimberBarn`, `StiltedGranary`, `StoneChapel`, `VillageTavern`, `VillageGatehouse`, `Watermill` | `seed`, plus `clearance` (granary), `opening` (gatehouse), `paddles` (mill) | Static medieval village buildings | per model |
| `BlacksmithForge`, `BreadOven`, `GrainSack`, `Haystack`, `FlowerPlanter`, `QuenchBarrel`, `WaterTrough`, `Wheelbarrow`, `LampPost`, `WallSconce`, `WoodenGate`, `WheatPatch`, `VillageGroundTile` | `seed`, `lit` (forge, lamp post, wall sconce), plus style options below | Static medieval village props, crops and ground tiles | per model |
| `PalisadeWall`, `PalisadeGate`, `LogStore` | `seed`, plus `length` (wall, gate), `open` (gate), `fill` (log store) | Static homestead structures (`src/models/HomesteadStructures.ts`) | per model |

`Forest` (`src/Forest.js`) builds thousands of `LeafTree`s (or, with `treeType: 'stylized'`, `StylizedTree`s) cheaply enough to fly over on a phone. Only the nearest trees are real 3D trees; farther away the forest is an illusion, in tiers chosen per tree by its distance:

With `plants` (a count), `Forest` scatters seeded `Fern`, `Bracken`, `TallGrass`, `Hosta` and `Bush` variants between the trunks without moving any trees. Plants keep their full geometry up to `plantLodDistance` (25 m by default), then dither into lit, camera-facing impostors baked from side and overhead views of the same variants. Only in-range, in-view impostors are submitted, at two triangles per plant in one shared draw call. Plants fade out at `plantDistance` (60 m; ferns at 85%, grass and hostas at 70%). Auto Detail can shorten the outer range without affecting the fully detailed band.

`meadow: true` (off by default) adds grass to the forest floor. Choose a mode with `meadowOptions.type`:

| Grass type | Cost and appearance |
|---|---|
| `'ground'` | Tiled grass texture in one ground draw call; no clump geometry or CPU placement work. |
| `'simple'` | The same ground plus one instanced batch of sparse four-triangle tufts within roughly 24 m. Tufts have no procedural blade cutouts or shadow-map sampling. |
| `'detailed'` (API default) | The original painted ground shader, six-triangle crossed cards with procedural blade cutouts up close, and larger, sparser clumps fading out around 50 m. |

`meadowOptions.length` is a height multiplier (0.25–3, default 1) for the 3D grass in Simple and Detailed; it does not change placement or width. Clumps are seeded per chunk and independent of tree placement. Other options include `density`, `distance`, `color` and (in Detailed) `nearDistance` and `farShare`. The viewer's **Grass type** control includes **Off** as a baseline and defaults to **Simple tufts**. Use **Grass length (3D)** to adjust tuft height. To compare frame rates from the same view, turn off **Auto detail** so tree and plant ranges don't adapt between runs. `stats.clumps` counts submitted clumps.

`plantLodDistance: Infinity` disables plant LOD. `plantImpostors` defaults to the forest's `impostors` setting. If disabled or WebGL baking is unavailable, distant bushes use the `lowPoly` mesh and the other plants stay 3D. `plantShadows` (off by default) enables simple shadows from nearby 3D plants, not impostors. `stats.plants` counts each selected plant once, even during the cross-fade.

| Tier | Distance (default) | What is drawn | Cost |
|---|---|---|---|
| 3D levels | 0-12 / 12-25 | a few seed `variants` (spread over short and tall trees, `sizeVariety`), each at several levels of detail (`FOREST_LEVELS`, `STYLIZED_FOREST_LEVELS`: complexity 5 near, the same tree `lowPoly` farther), as `InstancedMesh`es (the meshes of a variant level share one instance buffer, sized for what is drawn; only its used part is uploaded); only the nearest level casts shadows | `variants * levels * 2` draw calls, triangles per tree |
| Impostors | 80-300 | one camera-facing card per tree showing a picture of its variant, baked at start-up from 8 directions around it and 4 heights (side to straight above) into an atlas with baked normals, so the cards are lit like the trees | 1 draw call, 2 triangles per tree |
| Canopy | 300 and beyond | one surface over the whole forest: a dome over every crown, coloured like its tree, wearing the hand-drawn `canopy` texture (treetops seen from above) | 1 draw call, independent of the tree count |

Neighbouring tiers cross-fade with a screen-space dither over a band of `fade` (12 %) of the boundary distance, so trees dissolve into their next form instead of popping. Trees are sorted into square chunks (`chunkSize`) that are culled as a whole before single trees are tested. Call `forest.update(camera)` once per frame; it does all of this on the CPU in well under a millisecond for 40 000 trees.

Options: `count`, `area` (side of the square), `treeType` (`'leaf'` default, `'stylized'`), `complexity` (of the nearest 3D trees; the farther level follows: stylized = same tree `lowPoly`, leaf = complexity - 4), `variants`, `levels` (overrides `complexity`), `lodDistances` (default `[12]`), `lod`, `impostors`, `impostorDistance` (25, end of real trees), `impostorResolution` (pixels per picture, 128), `canopy`, `canopyDistance` (600, end of impostors), `maxDistance` (default unlimited), `fade`, `detail`, `chunkSize`, `shadows`, `textures` (pin the `canopy` variant), `treeOptions` (passed to every tree), `heightAt(x, z)`, `minScale`/`maxScale` (default 0.7 / 1.35, middle sizes most common), `sizeVariety` (default 1, 0 = trees as their seeds make them), `renderer` (bake impostors with your renderer instead of a private one). Without WebGL (Node) nothing is baked and impostors are plain cards.

**Keeping the frame rate.** `detail` (0.2-1) scales the 3D and impostor distances; call `forest.adaptDetail(fps)` about twice a second with the measured frame rate (target 50 fps by default) and it lowers `detail` while the device struggles and raises it again when there is headroom. `forest.ranges()` returns the current distances of every tier. `forest.stats` reports 3D trees, trees per level, impostors, whether the canopy is drawn, triangles, draw calls, `detail` and chunks; `getPlacements()` lists the trees for your own collision code. On phones also cap the pixel ratio (the viewer uses 1.5).

Tree style options (all trees, optional, otherwise seed-driven): `trunkHeight`, `trunkThickness`, `leafSize` (factors, 1 = default) and `trunkColor`, `leafColor` (any three.js colour; they recolour the bark / foliage texture, leave them out to keep the colours of the picked texture). `leafType` (key of `LEAF_TYPES`) is for `LeafTree`; for `StylizedTree` `leafSize` scales the leaf cards. Branching of `PineTree`, `OakTree` and `LeafTree` is an L-system (`lsystem()` / `runTurtle()` in `src/models/branching.ts`). Above complexity 5 branching generations grow slowly (20 = 8 generations); extra complexity adds more limbs and foliage.

\* Branch colliders are only present when `complexity > 0` and only cover the first 3 branch generations (finer twigs are visual only).

All models are built only from ThreeJS primitives with low segment counts and shared geometries/materials (cached per model type, or per seed for rocks). Their surfaces wear a small pool of shared, hand-drawn textures (see [Textures](#textures)). Creating 1000 trees therefore costs 1000 small `Mesh` objects but no extra GPU buffers and no extra textures. For very large forests consider `InstancedMesh` in your game.

### Stairs
`Stairs` accepts `steps` (positive integer, default 7), `width` (1.4), `rise` (0.2 per step), `run` (0.35 per step), `material` (`'stone'` default or `'wood'`), `railing` (false by default), and independent `railingMaterial` (`'wood'` default or `'stone'`). Dimensions must be positive and finite. The viewer exposes step count, step material, railing on/off and railing material.

Stone steps remain solid masonry. Wooden steps are thin, open treads attached to timber side stringers, supported by legs and rear cross-braces like the watchtower. Railings follow the incline on both sides without closing either landing. Geometry is merged per material (at most two meshes); individual `stairs`, `stringer`, `leg`, `brace`, `railing-post` and oriented `railing` boxes expose the visible construction without filling the open space beneath the treads.

```js
new Stairs({ seed: 7, steps: 12, material: 'wood', railing: true, railingMaterial: 'stone' });
```

## Complexity, randomness and seeds
Trees and castles take a `complexity` option (integer, clamped to the model's range; invalid values fall back to the default):
```js
new OakTree({ complexity: 0 });   // trunk + simple crown, no branches
new OakTree({ complexity: 4 });   // branches that fork into sub-branches 4 times
new Castle({ complexity: 5 });    // many walls, towers, an outer ring and courtyard halls
```
Randomness: every model picks a **fresh random `seed` by default**, so two models with identical options (e.g. two oaks with `complexity: 5`) never look exactly the same. For reproducible results pass `seed` yourself; read the seed of any model from `model.seed` to rebuild it later:
```js
const a = new Castle({ complexity: 5 });
const copy = new Castle({ complexity: 5, seed: a.seed }); // identical to `a`
```
The same seed with a different `complexity` gives a related-but-different model (the random numbers are consumed in a different order), so don't rely on that.

Small decorations (window and door styles, flower boxes, iron fittings, wares, tints of repeated parts) draw from a second random stream derived from the same seed (`detailRand`, `detailChance`, `detailInt`, `detailPick`, `detailTint` in `WorldModel`). Adding decorations there leaves the shape and colliders that an existing seed builds unchanged.

### Trees
| complexity | PineTree / OakTree |
|---|---|
| 0 | No branches. Trunk with cones / sphere cluster. |
| 1 | One generation of branches. |
| 2..5 | Every branch forks into 2 (15% chance: 3) sub-branches, `complexity` generations deep (`PineTree` caps at 3 generations to keep it cheap). Branches get shorter, thinner and bend randomly; leaves/needles sit on the outermost tips. |

Branched trees grow somewhat taller and wider than the simple tree (up to ~7 units high at `size` 1). Cost (approximate, at `size` 1): complexity 3 about 2-3k vertices, complexity 5 about 8k vertices. All branches and leaves are merged into **one mesh per material (2 draw calls)**. Every branch is also exposed as a `cylinder` collider tagged `branch` (position at the branch centre, `radius`, `height`, and `quaternion` giving its direction), so collision code sees what is drawn. The foliage is exposed as a single `crown` bounding shape.

### Castles
| complexity | Content |
|---|---|
| 0 | A single keep with a pyramid roof, door and windows |
| 1 | + 12x12 curtain wall, 4 corner towers, 4 wall pieces with a gate gap at +Z (the previous default layout) |
| 2 | + extra towers along the walls, gate towers, taller keep |
| 3 | + outer 20x20 wall ring with towers and its own gate, 4 turrets on the keep |
| 4 | + more wall towers, 2 halls in the courtyard |
| 5 | + 4 halls and the most wall towers (about 35 towers, 30 wall pieces, ~8k vertices, 4 draw calls) |

Castles are deliberately asymmetric: wall corners are pushed outwards by random amounts (the front wall and gates stay on the `+Z` axis), towers differ in radius, height and style (conical roof or battlements), wall segments differ in height, and the keep has an off-centre door, a stair turret (`turret` collider) and a banner. Merlons have separate colliders so the gaps between them stay open. Hall sizes/positions, window placement and stone and roof colours are random too. The gates (at `x = 0` on the `+Z` side of both rings) are open below their lintels; halls keep clear of the path to the keep.

### Windows
Houses, castles and village buildings have windows: recessed glass in a wooden frame with a sill (arched in castles, optional shutters on houses, about a quarter lit warmly). Each model picks one style from its seed: cross, leaded lattice or grid glazing; a stone, timber or plain head (or none); and sometimes flower boxes. Doors have planks, iron fittings, a surround and a collidable step (`doorstep`), in a strap, ledged, studded, grille or panelled style. Pass `glazing`, `header`, `flowerBox` or `style` to `addWindow`/`addDoor` to choose one. They are part of the merged geometry. Window data is exposed in world space:
```js
castle.getWindows(); // [{ position:[x,y,z], normal:[x,y,z], width, height }, ...]
```
`position` is the window centre on the wall surface, `normal` the unit vector pointing out of the wall. Windows are **not** colliders; they are decoration (use them e.g. for lighting or AI).
Each entry also includes `lit`, the seeded choice of whether that pane uses warm emission. Emissive panes, lantern glass and flames stay visible as the world darkens, but do not illuminate nearby surfaces. Lit medieval forge embers, lamp posts and wall sconces can be disabled with `{ lit: false }`; this option does not change window choices.

### Evening and night lighting
Time of day belongs to the importing game, not an individual model. Recolor the scene's existing ambient and directional lights, background and fog; existing emissive surfaces then contrast against a dimmer night without point lights, extra shadows or per-model materials. This example assumes the game already owns a hemisphere light (`fill`) and a directional sun (`sun`):
```js
function setTimeOfDay({ sky, ground, fillIntensity, sunlight, sunIntensity, atmosphere }) {
  fill.color.set(sky);
  fill.groundColor.set(ground);
  fill.intensity = fillIntensity;
  sun.color.set(sunlight);
  sun.intensity = sunIntensity;
  scene.background.set(atmosphere);
  scene.fog.color.set(atmosphere);
}

setTimeOfDay({ // warm evening sun and fill; shadows stay distinct
  sky: 0xffc2a0, ground: 0x68474a, fillIntensity: 0.72,
  sunlight: 0xff6845, sunIntensity: 2.4, atmosphere: 0xb87971,
});
setTimeOfDay({ // subdued cool night; existing emissive windows and lanterns remain warm
  sky: 0x8293c9, ground: 0x303443, fillIntensity: 0.3,
  sunlight: 0x8196cf, sunIntensity: 0.28, atmosphere: 0x202a42,
});
```
Keep the desired daytime values to restore them when the transition ends. Emission only colors the source surface: it adds no light spill, glow halo or bloom. Model impostors bake color and normals, not emission, so distant windows do not stay lit on billboards. Keep important glowing buildings in 3D farther out if needed; a game can choose its own LOD trade-off.

### Houses
```js
new House({ type: 'cottage' });    // 3.5 x 3 footprint, pyramid roof
new House({ type: 'longhouse' });  // 2.8 x 6, gable roof, ridge along Z
new House({ type: 'towerhouse' }); // 2.4 x 2.4, 5 high, pyramid roof, two window rows
```
Proportions, wall and roof colours and window layout vary per instance. The door is on the `+Z` side. Colliders include the solid `body`, the shaped `roof`, separate `chimney` shaft and cap boxes, the foundation and doorstep, and balcony floors and rails when present. The door is not a gap in the body collider.

### Medieval village

These are original procedural models inspired by the asset selection in [Polyfork's Medieval Village Kit](https://github.com/lucas-martinic/polyfork-catalog/blob/main/kits/medieval-village-kit-ca0b43.md). No Polyfork files are used. Buildings face `+Z`; `VillageGatehouse` has a passable arch along Z. The waterwheel and farm gate are static; `open: true` selects an open gate pose at construction.

```js
scene.add(new VillageGatehouse({ seed: 42, opening: 3 }));
scene.add(new QuenchBarrel({ seed: 42, filled: false, position: [4, 0, 0] }));
scene.add(new VillageGroundTile({ seed: 42, surface: 'cobble', width: 2 }));
```

`lit` toggles the look of `BlacksmithForge`, `LampPost` and `WallSconce` without adding a light. `filled` controls static water in `QuenchBarrel` and `WaterTrough`; the trough also takes `length`. `FlowerPlanter` takes `flowers`, `WheatPatch` takes `stalks`, and `WoodenGate` takes `width`. `VillageGroundTile` accepts `'dirt'`, `'grass'` or `'cobble'` and has an exact square footprint for grid placement.

### Homestead

Original procedural structures for a survival homestead, inspired by the theme of [Polyfork's Chronos Hearth kit](https://github.com/lucas-martinic/polyfork-catalog). No Polyfork files are used. The outside of a palisade faces `+Z`.

```js
scene.add(new PalisadeWall({ seed: 7, length: 6 }));              // log segment, ends line up along X
scene.add(new PalisadeGate({ seed: 7, open: true, length: 8 }));  // counterweight gate, leaf raised
scene.add(new LogStore({ seed: 7, fill: 0.5, position: [6, 0, 0] }));
```

`PalisadeWall` segments are `length` long (2-10 m) and line up end to end along X for any seed. `PalisadeGate` exposes `passage: { width, height, open }`; when `open`, the passage is free of meshes and colliders up to `height`. `LogStore` is a shed, gable roof or open rack; `fill` (0-1) sets the stack height, exposed as `stack: { fill, top }`.

### Cleaning up
Trees, houses and castles own merged geometries (shared unit geometries are never freed). Call `model.dispose()` when you permanently remove one, e.g. when the viewer rebuilds a model. Not calling it only leaks memory; it never breaks rendering. Textures and their materials are shared by all models and are not freed by `dispose()`; call `disposeTextures()` when a whole world is discarded.

## Textures
Surfaces wear a **fixed pool of hand-drawn textures** that every model shares: 18 kinds with 5 variants each, every one a seamless 256 × 256 picture with ink outlines, hatching, a watercolour wash and paper grain. The pool needs about 27 MB of GPU memory however many models you create, and all models wearing a variant share one material.

| Kind | Painted on | The 5 variants |
|---|---|---|
| `bark` | tree trunks and branches | brown, grey, red-brown, white birch (never on pines), tan |
| `foliage` | oak crowns, bushes, `SimpleTree` | light green, dark green, olive, autumn orange (rarer), teal (rarer) |
| `needles` | pine needles | five conifer greens (one rarer) |
| `leaf` | `LeafTree` leaves and leaf models (one picture per leaf, not tiled) | like `foliage` |
| `canopy` | far `Forest` canopy: a closed roof of treetops seen from above, lit from one side, shaded between crowns | like `foliage` |
| `rock` | rocks | grey, sandstone, slate, charcoal, greenish |
| `brick`, `stone`, `cobble`, `mossy`, `plaster`, `planks` | walls of houses, castles and wall parts; `planks` also railings, balconies, door leaves, window frames and shutters; `stone` also door surrounds and sills | five colourways each |
| `shingle` | roofs | red, slate blue, brown, green, terracotta |
| `glass` | window panes: diagonal reflections and pen hatching | blue, teal, grey-blue, green, violet |
| `lamp` | the warmly lit windows | amber, gold, orange, pale yellow, ruddy |
| `grass` | turf on hills, mountains, cliffs, ponds and graves: painted blades with tiny flowers | meadow (white flowers), dark green (yellow), olive (pink), blue-green (blue, rarer), dry (rarer) |
| `cloth` | banners, bedding, sacks, sails, tents and awnings: woven canvas | canvas, red, blue, striped canvas, green |
| `water` | ponds, waterfalls and pools: ripples and highlights | blue, teal, deep blue, pond green, tropical |

**Random pick.** A model picks one variant per kind from its `seed` (same seed, same textures) and wears it on all its parts, so one tree has one kind of bark. The pick uses its own random stream, so it never changes a model's shape: every seed builds the same shapes as before textures existed. Pin variants with the `textures` option (unknown kinds and invalid numbers are ignored):
```js
new OakTree({ seed: 3 });                                  // bark and foliage picked from the pool
new OakTree({ seed: 3, textures: { bark: 3 } });           // the same tree with white birch bark
new House({ type: 'cottage', textures: { shingle: 1 } }); // slate roof, the rest picked
oak.textureVariants();                                     // { bark: 3, foliage: 0 }
```
**Colours.** Without a colour option a model keeps the colours its variant was painted in. `trunkColor` / `leafColor` (trees) recolour the texture so its average matches yours; the drawing stays.

**Efficient by design.** The textures are made once, not per model: each kind is a [lamina](https://github.com/pmndrs/lamina) layer stack (a drawing layer, a seamless noise wash and paper grain) that is rendered into a texture per variant the first time a kind is needed, a few hundred milliseconds per kind even on a software renderer. Every model reuses those textures: its UVs are scaled when the geometry is merged, so a texture keeps the same size in the world whatever the size of the part, and there is still **one mesh and draw call per material**. To avoid a hiccup in the middle of a game, bake the pool while loading, ideally with the renderer you already have:
```js
import { preloadTextures } from './libs/3JS-Models/src/index.ts';
await preloadTextures({ renderer, onProgress: (p, kind) => { bar.value = p; } }); // one kind per tick
```
**Without WebGL** (Node, tests) nothing can be baked: models get plain colours (the average colour of their variant) and no UVs, shapes, colliders and seeds are unchanged, and `preloadTextures` resolves to `false`.

The pool is also available for your own meshes (all exported from `src/index.ts`):

| Export | |
|---|---|
| `TEXTURE_KINDS`, `TEXTURE_VARIANTS` | the 18 kind names and the number of variants (5) |
| `pickVariant(kind, random?, allowed?)` | a variant number, weighted (autumn and teal foliage are rarer). Pass a seeded random function for a reproducible pick; `allowed` limits the choice to some variants |
| `getTexture(kind, variant)` | the shared `Texture` (`null` without WebGL) |
| `pooledMaterial(kind, variant, { color, flatShading, vertexColors, roughness, opacity })` | the shared `MeshStandardMaterial` wearing it; the same arguments always return the same instance. `opacity` below 1 makes it transparent (water) |
| `preloadTextures({ kinds, renderer, onProgress })` | bake now (async), see above |
| `disposeTextures()` | free all pooled textures and materials |

To change the look, edit the palettes (`RECIPES`) and how a kind is laid on geometry (`MAPPING`) in `src/textures/recipes.js`; the drawing code of each kind is in `src/textures/kinds.js`.

## Toon shading
Optional global cel shading (banded sun light, crisp shadow edges, cool shade tint, rim light) plus ink outlines. Nothing changes until you call it.
```js
import { setToonShading, ToonOutlines } from './libs/3JS-Models/src/index.ts';
setToonShading({ steps: 2, rimStrength: 0.35 });   // before the first render
const outlines = new ToonOutlines(renderer);         // optional post pass
// on resize:  outlines.setSize(width, height);
// each frame: outlines.render(scene, camera);       // instead of renderer.render
```
**`setToonShading(options)`** patches three.js' shader chunks once, so every `MeshStandardMaterial` / `MeshPhysicalMaterial` (all models, the texture pool, your own meshes) is toon shaded; Lambert/Phong are untouched. Call it **before the first render**: programs compiled earlier keep the plain lighting. All values are live uniforms, so later calls (e.g. a settings slider) cost no recompile. It returns the current settings; `toonSettings()` reads them, `resetToonShading()` restores the defaults.

| Option | Default | |
|---|---|---|
| `enabled` | `true` | `false` falls back to the normal PBR lighting |
| `steps` | 2 | light bands (1-4) |
| `threshold` | 0.08 | N·L where light starts |
| `softness` | 0.025 | width of the band edge (0 = hard) |
| `gradient` | 0.5 | how much of the smooth N·L falloff stays inside the bands (0 = flat bands) |
| `shadowSoftness` | 0.12 | crispness of shadow-map edges |
| `rimStrength`, `rimWidth`, `rimColor` | 0.35, 0.28, `0xfff4e0` | lit rim along silhouettes |
| `shadeTint` | `(0.78, 0.82, 1.05)` | multiplier for ambient light in the shade (cool shadows) |

Custom `ShaderMaterial`s that include `lights_physical_pars_fragment` must merge `TOON_UNIFORMS` into their uniforms.

**`ToonOutlines(renderer, options)`** renders the scene into an MSAA target and draws it with dark lines at depth jumps (silhouettes) and creases: one full-screen pass, no extra draw calls or geometry. Options (all but `samples` can be changed later with `outlines.set()`): `thickness` (1.25 px, × pixel ratio), `darkness` (0.3, line = darkened surface colour), `ink` / `inkMix` (`0x2a1e2e`, 0.35), `threshold` (0.035, relative depth jump), `creases` (0.6, 0 = silhouettes only), `fade` (`[40, 160]`, distance range where lines fade out), `opacity` (0.9), `saturation` (1.12), `samples` (4, MSAA; lower on weak mobile GPUs). Set `outlines.enabled = false` to render directly; `dispose()` frees the target.

## Placing models: position, size, rotation
All models extend `WorldModel` (a `THREE.Group`) and take the same options:
```js
import { PineTree, Rock, Castle } from './libs/3JS-Models/src/index.ts';
scene.add(new PineTree({ position: [4, 0, -2], size: 1.5, rotation: Math.PI / 3 }));
scene.add(new Rock({ seed: 7, position: { x: 1, y: 0, z: 1 }, rotation: { x: 0, y: 1, z: 0 } }));
scene.add(new Castle({ size: 2 }));
```
- `position`: `[x,y,z]` or `{x,y,z}`; the model's base centre (y = 0 is the ground).
- `rotation`: a number (yaw around Y, radians), `{x,y,z}` Euler angles, or a `THREE.Euler`.
- `size`: **uniform** scale (default 1); values below 1 shrink the model and values above 1 enlarge it. Visuals and colliders scale together around the model's base without changing its position or seeded geometry. Non-uniform scaling is unsupported so that cylinders and spheres stay exact.
Since models are normal `Group`s you can still move them later with `model.position`, `model.rotation`, `model.scale.setScalar()`.

## Geometric information (for physics / collision in other projects)
In the viewer, **Show colliders** replaces the rendered model and ground with just the model's collision shapes. For Forest entries, this shows the single area box exposed by `getColliders()`, not individual tree colliders.

No physics is implemented here. Instead each model exposes analytic shapes in **world space**:
```js
const castle = new Castle({ position: [20, 0, 0], rotation: 0.5, size: 2 });
castle.getColliders();    // array of shapes, current world transform
castle.getColliderTags(); // label per shape, same order, e.g. 'trunk', 'branch', 'tower', 'wall'
castle.getBounds();       // conservative AABB {min:[x,y,z], max:[x,y,z]}
```
Every shape has `type`, `position:[x,y,z]` (shape centre) and `quaternion:[x,y,z,w]` (world orientation), plus:

| type | extra fields | notes |
|---|---|---|
| `cylinder` | `radius`, `height` | axis = local Y of the shape, centred |
| `cone` | `radius` (base), `height` | axis = local Y, centred on the middle of the height |
| `sphere` | `radius` | |
| `box` | `size:[x,y,z]` | full extents, oriented by `quaternion` |
| `convex` | `points:[[x,y,z],...]` | world-space hull vertices; `quaternion` is identity |

Sizes include the model's and ancestors' uniform scale. Call `getColliders()` again after moving or rotating the model; transforms aren't cached. A composite returns its own colliders first, then those of descendant `WorldModel`s in scene-graph order, including descendants nested inside plain three.js groups.

**Simple vs. complex models.** A simple cylinder (e.g. a trunk) needs only position, rotation and radius. A complex object such as a castle is *decomposed into many simple primitives*: each tower is a cylinder, each wall a rotated box, the keep a box. The gate is a real gap between two wall boxes, so a character can pass it. Use the tags (every model has them) to treat e.g. roofs differently (ignore them, or use them as triggers). Rocks expose a convex hull instead, which fits the GJK/SAT style of collision checks.

`StylizedTree` uses separate cylinders for the trunk and branches and one small convex hull per opaque blob instead of a single `crown` collider. Leaf cards are visual only. Filter by `trunk` for trunk-only collision, add `branch` for limbs, and include `foliage` if the clumps should collide. The other procedural tree models retain their `crown` proxies.

Stylized tree shadows project the trunk/branches and a full-size, 20-triangle envelope per leaf clump using the scene's shadow-casting light. These invisible envelopes (`userData.shadowOnly`) approximate the crown without rendering individual leaves into shadow maps; they add no screen triangles or draw calls and are excluded from impostor baking. Forests instance them only at the nearest LOD when `shadows` is enabled. The visible foliage cores and leaf cards do not cast shadows.

The temple exposes three `base` tiers at their actual tread heights. Its `roof` colliders follow the gable, the sloping tile panels, and the ridge; they don't fill the air above the eaves. The shrine uses several thin hulls to follow the curve of its roof. Windmill `sail` and `sail-spar` colliders follow `setSailAngle()` and `animate()`; read them again after rotating the sails.

Windmill openings have tapered masonry reveals joined into the tower (`opening-masonry` hulls), and a supported `axle` and `bearing` connect the cap to the rotor outside the wall's footprint. Watchtower ladders climb outside the platform edge into an 80 cm railing opening, with handholds above the deck; `ladder-rail` and `ladder-rung` boxes expose their geometry.

## Adding a model
1. Subclass `WorldModel` in `src/models/`, call `super(name, options)`.
2. Create geometry via `shared(key, factory)` and materials via `material(color, flat)` so they are reused. For textured surfaces use `this.surface(kind)` (e.g. `this.surface('bark')`): it returns the shared material of the texture variant this model picked for that kind (see [Textures](#textures)); pass `uv` to `MergeBuilder.add` if the default mapping of the kind does not fit a part.
3. Add meshes with `addMesh()` (few, shared parts) or collect many parts in a `MergeBuilder` and call `builder.build(this)` (one mesh per material; use this for anything with dozens of parts). Add matching collision shapes with `addShape(type, data, position, rotation, tag)` (local space; `WorldModel` applies position/rotation/size).
3b. Use `this.random()` / `this.rand(min, max)` for all randomness (never `Math.random()`), so `seed` makes the model reproducible; use `this.addWindow()` for windows. Texture picks come from a separate stream (`this.surface()` / `this.variant(kind)`), so choosing a texture never shifts the random numbers that shape the model.
4. Export it from `src/index.ts`, register it in `src/registry.js`, add a test.

## Viewer
```
npm install
npm run dev
```
Open the printed URL and pick a model in the menu. While the shared textures are painted at start-up a progress overlay is shown. For models that support it a **Complexity slider** appears (trees: up to 20). Every model has a **Parameters…** modal with a **Size** slider (0.1-5 in steps of 0.05, default 1), plus its model-specific controls: trunk height/thickness, leaf size, leaf type (Leaf-Tree), trunk (Stylized-Tree: auto / continues / splits) and trunk/leaf colour pickers (*auto* keeps the colours of the picked texture). Size scales the model and its colliders live without rebuilding geometry, keeps the camera unchanged, and is remembered per model. The library's `size` option is not limited to the slider's range. A **Textures** section lists the variants of every kind the model uses; click a thumbnail to pin it to this model, click it again to return to the random pick. Tick *Show below* to pin a control under the 3D view. **Re-roll** randomizes the other parameters and unpins the textures while preserving Size and complexity. Other sliders rebuild the model live while keeping the current seed; Re-roll picks a new seed. The seed of the shown model is displayed next to the button. **Forest (fly-over)** (30 000 trees on 1 km², seen from high above) shows a live overlay (fps, 3D trees, plants, trees per level, impostors, canopy, detail, draw calls, triangles), a *Complexity* slider (0-6, complexity of the nearest stylized trees; Leaf-Tree forests keep their levels) and has *Tree type* (stylized / Leaf-Tree), *Trees*, *Plants* (undergrowth count), *Plant range*, *Area*, *Size variety*, *Distance LOD*, *Impostors*, *Canopy*, *Shadows* and *Auto detail* (`adaptDetail`) controls, to check performance in a (mobile) browser. On touch devices the viewer renders at most 1.5 pixels per CSS pixel. The viewer uses [toon shading](#toon-shading): the *Toon shading* and *Outlines* checkboxes compare it with the plain look (`?toon=0` / `?outlines=0` in the URL start without), and `window.setToonShading({...})` / `window.outlines.set({...})` tweak it live from the console. New models are registered in `src/registry.ts`.

## Tests
`npm test`

## Realism tricks

- **Denser foliage:** oaks get a cluster of overlapping blobs on every branch tip and fork, pines stacked needle skirts; bushes are 8 blobs (sometimes with berries).
- **Vertex colours:** every part gets its own random tint (leaves lighter at the top, stone per block), baked into the merged mesh, so there is no extra draw call. `MergeBuilder.add` accepts `tint` (a number, an `[r, g, b]` multiplier or a function `(x, y, z) => number | [r, g, b]` evaluated per vertex in model space, e.g. for stripes, moss on top or darkening into a tunnel), `grime` (darker, mossy near the ground), `uv` (how a texture is laid on the part) and `detail` (pattern density, for small parts).
- **Hand-drawn textures:** all stone, brick, plaster, wood, bark, foliage and roof surfaces use the shared texture pool (see [Textures](#textures)); under Node they are plain colours.
- **Details:** merlons, plinths, string courses, chimneys, timber framing, stone foundations, root flares, roof ridge caps, flags.
- **Viewer:** soft shadows, hemisphere sky light, fog, tone mapping and a grass ground. All models cast/receive shadows.

## Viewer
`npm run dev` opens the viewer. Models in `src/registry.js` are listed alphabetically; type in the search box to filter the drop-down.
