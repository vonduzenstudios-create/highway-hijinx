# How the people are made

Builds everything in `src/drivers/people/assets`. Only needed to change a person or a movement.

1. Make a data folder and set `PEOPLE_DATA` to it:
   - `ara3d-data/`: the npm package `ara3d-data` 1.4.0 (MakeHuman body, clothes, hair, CC0). Unpack it, do not run its tools.
   - `makehuman/data/targets.npz`: from the PyPI package `makehuman` 1.3.2 (body and face shapes, CC0).
   - `cmu.h5`: https://storage.googleapis.com/dm_control/cmu_2020_dfe3e9e0.h5 (CMU motion capture).
2. In an empty folder with `npm i meshoptimizer` and Python with numpy, scipy, pillow and h5py, run
   `people.py`, `topack.py`, `node lod.mjs`, then `retarget.py`. Results land in `out/`.

`PEOPLE` in `people.py` lists everyone: body, clothes, hair, eyes and which parts of the shirt can be dyed.
The policeman (`people.py cop`) is not a driver: move his three files to `src/round/cop`, not to the drivers' assets.
`moves.py` makes the player's cartwheel and needs only `cmu.h5`.
The clip list is in `retarget.py`. The bone order must match `RIG` in `src/drivers/people/rig.ts`, and `CAST` in
`src/drivers/person.ts` must list the ids in alphabetical order.
