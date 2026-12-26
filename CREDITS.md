# Credits

Sound recordings are listed in [src/fx/sounds/CREDITS.md](src/fx/sounds/CREDITS.md).

Pictures in `src/assets` are photographs, resized and repacked by `scripts/bake-assets.py`.

| File | Source | Licence |
|---|---|---|
| `sky.jpg` | [Kloofendal 48d Partly Cloudy, Pure Sky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky), Greg Zaal and Jarod Guest, Poly Haven | CC0 1.0 |
| `sky_night.jpg` | [Kloppenheim 02, Pure Sky](https://polyhaven.com/a/kloppenheim_02_puresky), Poly Haven | CC0 1.0 |
| `sky_grey.jpg` | [Mud Road, Pure Sky](https://polyhaven.com/a/mud_road_puresky), Poly Haven | CC0 1.0 |
| `snow_n.jpg` | [Snow 02](https://polyhaven.com/a/snow_02), Poly Haven | CC0 1.0 |
| `asphalt_*` | [Clean Asphalt](https://polyhaven.com/a/clean_asphalt), Poly Haven | CC0 1.0 |
| `grass_*` | [Leafy Grass](https://polyhaven.com/a/leafy_grass), Charlotte Baglioni, Poly Haven | CC0 1.0 |
| `verge_*` | [Forrest Ground 01](https://polyhaven.com/a/forrest_ground_01), Rob Tuytel, Poly Haven | CC0 1.0 |
| `gravel_*` | [Rocky Trail](https://polyhaven.com/a/rocky_trail), Amal Kumar, Poly Haven | CC0 1.0 |
| `weathered_*` | [Plaster Grey 04](https://polyhaven.com/a/plaster_grey_04), Poly Haven | CC0 1.0 |
| `concrete_*` | [Concrete034](https://ambientcg.com/view?id=Concrete034), ambientCG | CC0 1.0 |
| `steel_*` | [Metal041A](https://ambientcg.com/view?id=Metal041A), ambientCG | CC0 1.0 |
| `bark_*` | [Bark Brown 02](https://polyhaven.com/a/bark_brown_02), Poly Haven, as shipped with EZ-Tree | CC0 1.0 |
| `leaf_*` | [EZ-Tree](https://github.com/dgreenheck/ez-tree), Daniel Greenheck | MIT |

The Poly Haven and ambientCG files were taken from the npm package `com.mavrodiev.asset-library`, which lists them in its `Third Party Notices.md`.
`src/world/treeGen.ts` follows the method and settings of EZ-Tree.

The flames in `src/fx/fire.webp` are our own fluid simulation, `scripts/bake-fire.py`.

## His place

`src/home/assets` is built by `scripts/home/bake.mjs` from [Poly Haven](https://polyhaven.com), all CC0 1.0:

- Furniture in `things.glb`: Gothic Bed 01, Classic Nightstand 01, Alarm Clock 01, Desk Lamp Arm 01, Metal Office Desk, Dining Chair 02, Boombox, Dartboard, Wooden Bookshelf Worn, Book Encyclopedia Set 01, Potted Plant 04, Throw Pillows 01, Trashbag, Industrial Wall Sconce, Planter Box 01, Garden Hose Wall Mounted 01.
- Surfaces: `wallpaper` is Decrepit Wallpaper, `floor` Old Wooden Floor 02, `siding` Weathered Plank Siding, `slates` Roof Slates 03, `damask` Quatrefoil Jacquard Fabric.

## People

`src/drivers/people/assets`, `src/round/cop` and `src/round/moves.json` are built by `scripts/people` from:

- Bodies, faces, skins, clothes and hair: [MakeHuman](http://www.makehumancommunity.org) (Data Collection AB, Joel Palmius, Jonas Hauquier) and its community packs suits01 and hair01 (Margaret Toigo and others), CC0 1.0, taken from the npm package `ara3d-data`.
- Movement: "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217." It is free to use in products that are sold, but the movement data itself may not be resold.

## FidelityFX Super Resolution 1.0

`src/graphics/enlarge.ts` follows the first pass (EASU) of AMD's [FidelityFX Super Resolution 1.0](https://github.com/GPUOpen-Effects/FidelityFX-FSR). Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved. MIT License, with the same words as below.

## EZ-Tree licence

MIT License

Copyright (c) 2024 Daniel Greenheck

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
