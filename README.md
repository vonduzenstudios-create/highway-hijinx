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

Hold the mouse button to wind up and release to throw. WASD walks, the wheel picks an item, the right button zooms, Q is slow motion, R starts afresh. After five throws, or a good pile-up, you get an instant replay from several angles, including the driver's own. E skips ahead to it, Space skips the camera work.

Everything you cause raises the heat. After each replay you choose: click to keep streaming for more money and viewers, or press B to ride home on your bike with what you have. B also works while you throw. When the meter is full, the police are seconds away. Stay too long and your character has to run, steal a car and lose them. If they catch him, the pay for that stream is gone.

How the code fits together is in [CLAUDE.md](CLAUDE.md).
