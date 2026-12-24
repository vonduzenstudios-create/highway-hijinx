# Highway Hijinx

First-person destruction game in Three.js. You stand on a bridge over a highway and throw junk at the traffic.

Play it: https://vonduzenstudios-create.github.io/highway-hijinx/ (updates itself after every merge to `main`)

```
npm install
npm run dev      # play at the address it prints
npm run check    # types, tests, production build
npm run shot     # after a build: headless pictures of set scenes, into shots/
```

The game opens on a menu with three graphics levels and a frame rate cap. Chips built into the processor start on Low at 30 frames a second. Esc pauses and brings the menu back; nothing is drawn while it is open.

Hold the mouse button to wind up and release to throw. WASD walks, the wheel picks an item, the right button zooms, Q is slow motion, R starts a new round. After five throws, or a good pile-up, you get an instant replay from several angles, including the driver's own, your character gloats, comes cartwheeling down the hill and steals a car, and a new round begins unless the police get him. E skips ahead to the replay, Space skips the camera work.

How the code fits together is in [CLAUDE.md](CLAUDE.md).
