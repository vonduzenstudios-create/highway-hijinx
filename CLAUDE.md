# Highway Hijinx

Three.js + TypeScript + Vite, WebGL 2. The goal is photoreal looks, realistic crashes and drivers who react like people.

## Commands
- `npm run check` runs types, tests and the build. CI runs the same on every PR.
- `npm run build && npm run shot shots close wall` saves pictures of named scenes (`SCENES` in `scripts/shot.mjs`), or pass your own code as the scene. It fails on shader errors, page errors or NaN positions. Look at the pictures after any visual change. `LEVEL=low` in front draws at that graphics level. It uses software rendering, so ignore its draw speed. `STRICT=1` in front finds maths that software rendering forgives and some graphics cards do not: run it after any shader change.
- Every merge to `main` is checked and published to https://vonduzenstudios-create.github.io/highway-hijinx/ by `.github/workflows/pages.yml`. The site sits in a subfolder, so load files by relative path.
- Page options: `?seed=7` replays the same traffic, `?pr=1` sets pixel ratio, `?manual` stops the clock so scripts step it, and turns rounds off unless you add `?rounds`. `?level=low` picks a graphics level; `?manual` and `?measure` use high unless told. `?drive` starts at the wheel of the getaway car, with the usual odds of police (`?busted&drive` makes them certain). `?weather=night-rain` picks the weather (names in `FORECASTS`); scripts have a clear day unless they ask. `window.game` is the running game.

## Who owns what
Work is split across parallel threads. Stay in your folders. If you need a change elsewhere, keep it small and additive.

| Area | Folders | Main entry points |
|---|---|---|
| Graphics and environment | `src/graphics`, `src/world`, `src/assets` | `Graphics`, `Post` (`post.ts`), `Environment`, `worldMaterial()` (`materials.ts`), `Woods` |
| Vehicles, damage, crash physics | `src/physics`, `src/vehicles` | `PhysicsWorld`, `buildBig`, `HAULS`, `SoftBody`, `Vehicle`, `DamageSystem`, `shape.ts`, `carMaterial.ts` |
| Drivers | `src/drivers` | `DriverBrain.think()`, `Person`, `DriverFigures`, `people/` |
| Throwing, items, effects, sound, HUD | `src/throwing`, `src/fx`, `src/style.css` | `CATALOG`, `ItemSystem`, `Player`, `Effects`, `GameAudio` |
| Rounds, instant replay, getaway | `src/round` | `RoundSystem`, `rules.ts` (pacing, bust odds), `shots.ts` (camera moves), `Getaway`, `Hijack`, `Arrest`, `Vanish`, `Bust`, `Runner`, `Figure`, `Cop` |
| Police chase | `src/police`, `src/vehicles/policeCar.ts` | `Pursuit`, `Officer` |
| Driving the getaway car | `src/drive`, `src/world/bend.ts` | `Drive`, `Handling`, `DriveHud` |
| Menu, settings, main loop | `src/menu`, `src/main.ts` | `Menu`, `Settings`, `Pace` |
| Weather: look, sound, who chooses | `src/weather`, `src/core/weather.ts` | `ctx.weather`, `Game.forecast` |
| Shared | `src/core`, `src/game.ts`, `src/world/road.ts` | `GameContext`, `System`, `GameEvents` |

## How modules talk
- Each part is a `System` (`src/core/context.ts`) with optional `init`, `preStep`, `postStep`, `render`. `game.ts` lists them in run order: environment, drivers, traffic, damage, items, player, round, effects, audio.
- Modules tell each other things only through `ctx.events` (`src/core/events.ts`). Add an event there rather than reaching into another module. Event vectors are reused: clone to keep.
- Drivers only write `vehicle.controls` (throttle, brake, steer, hazards, horn, door, doors). Tyres and damage decide what the car does.
- `DriverBrain.mood` and `gaze` are what the figure should show; `vehicle.accel` is what throws bodies around.
- `DamageSystem` is the only reader of raw contacts. Everyone else uses `vehicleHit`, `itemHitVehicle` and so on.
- New throwable: add one `ItemDef` to `CATALOG`. It gets a button, a held model, physics and breakage. `price`, `kind`, `pitch` and `starter` are for the store; `photograph()` (`photo.ts`) takes its picture.

## Conventions
- Metres, kilograms, seconds, newtons. World: the road runs along z, the bridge along x, y up. `dir` +1 drives toward +z on the x < 0 side.
- Car frame: x left, y up, z forward, origin on the road under the middle. `vehicle.toWorld()` and `toLocal()` convert.
- Use `ctx.random()`, not `Math.random()`, for anything that affects play, so seeds replay.
- Lane and bridge numbers come from `src/world/road.ts`. Visuals and physics both read it.
- `src/physics` and all driving logic must run without a DOM, so tests can use them.

## How the weather works
- `ctx.weather` (`src/core/weather.ts`, no DOM) is one object that everybody reads: `kind`, `night`, how hard it falls, `wet`, `cover`, `sight`, `wind`. It holds still during a round. `Game.reset()` changes it before traffic is refilled, the menu at any moment through `game.forecast`. `weatherChanged` tells.
- Round 1 is a clear day, then `nextForecast()` draws one, never the same twice in a row. It has dice of its own, so a seed gives the same traffic in any weather.
- `coverAt(weather, x)` says how white the road is at `x`. Tyres and the road's shader both follow it.

## How crashes work
- Untouched cars are `driven`: a cheap tyre model moves them. First contact hands the body to the solver (`soft`), with the same tyre model, so an injured car can still brake and steer.
- A car is a grid of about 120 heavy nodes joined by 1,000 beams (`lattice.ts`), solved 960 times a second. A beam bends for good when its force passes `yield`. Tune crash feel with the yields and the cabin factor in `lattice.ts`, not with visual tricks.
- The GPU bends the visible body: every vertex stores its place in the grid (`aLatt`), and node positions arrive in one float texture, a row per car. Any mesh in the car frame works if it has `aLatt` from `latticeCoords()`. On the CPU, `vehicle.deform(x, y, z)` gives the same answer.
- Thrown objects are `rigid`: they answer contacts as a whole, all touching points solved together, so rebound equals `restitution`. Old overlap is eased out without adding speed.
- Wheels touch loose objects in `Vehicle.runOver()`: the tyre squashes, climbs with its tread (`Wheel.rise`) and presses the thing into the road. `round` items (tyres) get past the `flimsy` skin at the front and are what launches cars. Measured at 24 to 30 m/s with a tyre in a wheel's path: about 1 in 6 cars rolls over, 4 in 10 lift a wheel over half a metre.
- A `hull` (`hull.ts`) gives an item true flat faces. Wheels climb them in `Vehicle.climb()`, and the car's frame rides on them (`solveRamp`), as long as the item lies lower than the car's middle. The skate ramp uses it. It weighs 120 kg, as one of aluminium that size would. A bumper that meets a slope shoves it along unless the slope is gentle and the feet grip: 16 degrees stays put, 21 did not, and then nobody flies. Judge changes by throws from the bridge into live traffic, not by single cars: in the running game 18 of 20 throws put a car in the air with no wheel on the road (3 of 15 with the old, steeper ramp). A ramp still gets shoved when it is hit before it has landed, and sometimes by a car already on its way up. A sedan at 29 m/s flies about 36 m off a slope like a tow truck's, as one did in reality.
- The 95 kg safe rolls about 3 in 100 cars that hit it. That is right: it is 6% of a car's weight, too tall to climb and gets pushed along, so it takes 2 m/s off the car and lifts nothing.
- Contacts between a hard object and a car have no bounce of their own. Adding it pumps energy into pinned objects until positions become NaN.
- Car into car, checked at closing speeds of 15 to 45 m/s: noses shorten by 0.3 to 1.1 m and end speeds follow momentum. Keep it that way when tuning.
- Worked metal hardens (`HARDEN`), and the first half metre at each end is soft (`TIP`), so a narrow object bites in and a wall does not.
- Small hits add a `Dent`, finer than the grid. Cracks, chipped paint, dirt, soot and splatter are drawn per pixel in `carMaterial.ts` from rest-pose position. `bend.ts` repeats what the vertex shader and `hhPane()` do there: change them together.
- Game time moves in whole 1/960 s substeps, so slow motion is the same simulation, not a blend. More than 40 substeps in a frame slows the game instead of piling up.

## How cars are built and come apart
- `shape.ts` is the source for everything about a body: `DESIGNS` holds the numbers per model and `Shape` is a distance field of the outside. `lattice.ts`, `cuts.ts`, `bodyMesh.ts` and `fx/surfaces.ts` all read it, so mesh, physics and debris agree.
- `mesher.ts` turns the field into triangles and cuts it along `cuts.ts` into real panels with gaps and folded edges. Never draw seams in the shader: they turn into blocks of black pixels at corners. Built at start in about 3 s.
- `FleetRenderer` picks a mesh per car when the picture is drawn: four levels (`LODS`) by distance and lens, at most 3 close-ups, nothing outside the view. Cars nothing has happened to use the `clean` shader, which has all damage compiled out. Shadows come from their own small shapes (`buildShade`). Look at every level up close after changing the mesher: set `game.traffic.fleet.steps` to force one. Built-in graphics chips struggle, so keep new detail in the first level only and count triangles (`tris` in `npm run shot`).
- `under.ts` builds the underside: floor, exhaust, tank, axles, springs, frame and spare wheel, at three levels. Only cars something has happened to draw it. The others draw a flat floor instead: `belly` and `covered` in `BodyGeometry` say which indices belong to whom, so keep that order. The shadow shape has its floor pushed in, or an overturned car would shade its own underside. `loft()`, `pipe()`, `beam()` and `can()` make cheap parts for any vehicle. The cabin must stay 13 cm above `clearance`, or it shows through.
- `cabin.ts` builds the inside: `furnish()` places dashboard, dials, screen, console, seats, door cards, roof and floor from the numbers of the model. It is only in the first level (about 30,000 triangles); the others keep the plain `cabin()` in `bodyMesh.ts`. `tests/cabin.test.ts` fails when something pokes through the body. Dials and switches are pictures from one drawn sheet (`sheet.ts`), and needles are drawn in the shader: `DIAL` must match the numbers on the dial.
- The screen in the dashboard is a GPS (`gps.ts`, `game.gps`), one picture for all cars, redrawn 7 times a second for the car the player looks out of. `chart()` puts world positions on the map with the bends of `bend.ts`, so it shows the road ahead as it comes; Overpass Rd is the real bridge. Side streets, lakes and parks are made up. `Reports` (`src/drive/reports.ts`) decides when it says "Police reported ahead": before the spot where they join, in a third of the drives without any police, and when one gets in front. Police are never drawn on it.
- Inside materials are those of `Mat` from `soft` on, and none of them creases in a crash (`padded`). `hhScheme()` in `carMaterial.ts` picks one of four colour schemes by number plate; patrol cars are always black. `hhRoom` is how much sky reaches a place in the cabin.
- `mirrorPlan.ts` says where each mirror's glass sits and how it is turned, from the driver's eyes (`EYE` in `spec.ts`). The housings are built around it and `Mirrors` (`mirrors.ts`) fills it in. Move the eyes only there.
- `aInfo` on each vertex: part number, material (`Mat`), metres to the nearest gap or glass rim, extra. The texture row of a car holds nodes, then state, dents, parts and splats; offsets are at the top of `carMaterial.ts`.
- `parts.ts` says how each panel hangs: hinge, lock, and the strain (`lockAt`, `tearAt`) or blow (`shock`) that opens it or tears it off. Parts go `fixed`, `loose`, `gone`. A torn panel becomes a rigid `Panel` that keeps its bent shape, chips and splatter.
- From the seats, whole glass is not drawn and cracks glow with daylight (`fragmentGlass`). Trim of the cabin (`padded` in `hhDeform`) bends with the frame but does not crease, or pieces poke through one another.
- `controls.door` (0 to 1) opens the driver's door unless `vehicle.doorJammed`. `controls.doors` are the other three (front right, rear left, rear right), and `Part.jammed` says which of them are stuck.
- `DamageSystem.snapshot()` and `restore()` put torn panels and fires on the replay's tape. `vehicle.airbags` is false on older cars.
- `Fires` burn for a minute or two and raise `vehicle.soot`. A crushed engine catches fire 3 times in 10.
- To throw something on the paint, push to `vehicle.splats` (at most `MAX_SPLATS`, car frame).

## Big vehicles and trailers
- `BIG` in `spec.ts` holds the semi, its box trailer, coach, motorhome, camper, boat trailer (`cradle`) and boat. `HAULS` (`rig.ts`) says what drives on the road: one vehicle or a train of up to three, with its share. `HEAVY_SHARE` is how much of each lane is big traffic (none in the fast lane).
- A train is separate vehicles held together by a `Joint` (`src/physics/joint.ts`): kingpin, ball hitch or straps. A joint holds up to `most` newtons, then breaks, so trailers tear off and boats leave their trailer. `v.tug` pulls `v`, `v.tows` hangs behind it, `wholeRig(v)` is all of them. Put, move and remove a train as a whole: `Traffic.haul()` and `Vehicle.place()` on the front one do.
- `crewless` marks what has no driver and no engine. Never assume that a car has a driver, two axles, a bonnet or doors: ask `spec.crewless`, `axles`, `cuts.built`, `lacks`.
- `buildBig()` (`big.ts`) builds the meshes. Curved bodies (semi cab, coach) are a `Shape` like cars, flat ones are put together from the pieces in `walls.ts`. The motorhome is the front of the van with a house behind it (`spec.front`). `curve()` overshoots between far-apart points: give long straight stretches extra points at their ends, or the side bulges out of the mesher's grid and gets a hole.
- `livery.ts` holds paint schemes and lettering, all made-up names, on the same drawn sheet as the police lettering (`SHEET_ROWS`).
- A body's strength grows with its mass, and that is too much for thin walls: `stiffness` brings coach, box, motorhome and camper back down, so that a semi at 27 m/s crushes a coach by 0.5 to 1 m. `tests/rig.test.ts` checks that every train stands, brakes straight, crushes and breaks.
- Lorry drivers keep more distance and stay out of the fast lane (`big` in `brain.ts`). Check calm traffic over several seeds after changing them: 26 minutes without a crash is what it did. Pile-ups with big vehicles cost about a third more simulation time than without, almost all of it in `solveBeams()`.
- `npm run shot shots semi semiBack coach motorhome boat camper` shows them. In your own scene code, `haul("boat", z, speed, lane, plate)` puts one on the road; set `v.pilot = "none"` to make it crash into something.

## How the picture is made
- The scene is drawn in high range to `Post`, which adds corner shading, glow, optional depth of field (`gfx.post.focus` in metres, `null` for off), film response and grain. Materials must not tone map themselves.
- `sky.jpg` is a photograph. Its sun was removed and measured, and `Graphics.sun` replaces it, so sun and sky have true relative strength. Both use `SUN` in `sky.ts`.
- The first `draw()` photographs everything in `scene` marked `userData.scenery` into the reflection map. Moving things are left out.
- `chunks.ts` changes three's own shaders for every material: haze by direction, less skylight under the bridge, no infinite pixels.
- Road, concrete, steel and ground have no texture coordinates. `worldMaterial()` decides each pixel from world position. Lane paint, cracks and stains are in the `ROAD` shader.
- Trees within `quality.trees` metres (`quality.ts`) are models, the rest are pictures taken of those models at start. The pictures also throw the shadows of every tree. Grass is laid in patches around the camera, so what is behind it is skipped. Tree trunks are listed in `environment.trunks`.
- Pixels that hold no real number show up as black squares with white rims, on some cards only. In shaders, never raise a number that may be negative with `pow()` (multiply instead), and never let the two edges of `smoothstep()` meet, as `fwidth()` can be 0. `hhBroken()` in `chunks.ts` and `clean()` in `post.ts` catch what slips through by looking at the bits, because drivers may drop a test like `x != x`.
- Assets come from `scripts/bake-assets.py`; list new ones in `CREDITS.md`. Use CC0 or MIT only.
- Draw order (`renderOrder`): cars, then road and bridge, then tree pictures nearest first, then sky, so hidden pixels are not shaded. Keep it when adding large things.
- `Mirrors` draws the road behind into each mirror of `mirrors.car` that can be seen: the car being driven, or the one whose driver's eyes the replay borrows (`Game.seat()`). Pictures are as sharp as they are large on screen, share the main picture's shadows and show in the next frame. Low draws one mirror a frame, and every second frame on a chip that is too busy (`quality.mirrors`). It cost about 6 to 11% on Low in software rendering. What cannot be made out in a mirror is left out through `mirrored(on)`, and `userData.least` on a camera keeps cars from using their finest mesh.
- `hhN()` and `hhF()` read a small noise texture. A shader that uses `NOISE` needs `NOISE_MAP` as `hhNoiseMap`.
- `LEVELS` in `quality.ts` says what low, medium and high draw. Assign `Graphics.level` to change it at any moment. `quality.level` is set before anything loads. `levelFor()` guesses the first level from the name of the graphics card, low when unsure. New costly work needs a cheap answer for low, which is for built-in graphics chips that overheat easily.
- On low, `simple.ts` rebuilds shaders with `HH_SIMPLE` (fewer patterns, one shadow lookup, car paint without its lacquer layer) and, for scenery without gloss, `HH_MATTE` (sun and sky only, no reflections). Pass a new large material that lives as long as the game through `canSimplify()`, and put costly parts of its shader in `#ifndef HH_SIMPLE`. Check both with `LEVEL=low npm run shot`.
- On slow graphics cards `adapt()` goes below the level in the order of `sacrifices()` in `graphics.ts`, to stay above 30 frames a second, and on low to leave the card idle about half the time. Off with `?manual`.
- `?measure` times the picture with each part left out, on the card at hand, and shows a table. Run it before and after changes that cost speed. Software rendering ranks costs differently from a real card.

## How the menu and the main loop work
- `main.ts` runs the loop only while the menu is closed. Opening it (Esc, losing the mouse, switching window or tab) stops drawing, simulation and sound altogether. One still picture stays behind it, redrawn only when a setting or the window size changes, with `gfx.draw(true)`.
- `Pace` skips screen refreshes to hold the frame rate chosen. Everything done per frame gets rarer with it; crash physics keeps its 1/960 s steps. `gfx.period` tells `adapt()` that the waiting is on purpose.
- While the menu is open it swallows keys, wheel and mouse at the window, so game code can listen there without asking whether the game is paused.
- Settings are kept in the browser (`settings.ts`). A new one needs a line in `Settings`, `parse()` and `Menu`.

## How items, effects and sound work
- An item is rigid. `crush` (newtons) makes it soft metal: `Item.crumple()` turns the energy of a blow into a dent, in the model and in its collision spheres. `sheds` names model parts that fly off, `breakAt` and `breaks` split it with `fracture.ts`, `spill` is what leaks out. Pieces over about a kilo stay real physics items (`id: 'piece'`), lighter ones go to `Effects`.
- `level` items leave the hands flat. `seenFrom` is how close drivers must be to make a thing out on the road; without it they steer round the ramp in time.
- Copies of an item share shapes and materials (`stock.ts`). Broken pieces look like normal objects but are drawn in one batch per material (`rubble.ts`); `Effects.render()` syncs them last.
- `Tray` photographs each item in the real scene at start, which also gets its shaders ready. An item that spills on a car adds a `Splat` to `vehicle.splats`.
- `Effects` owns everything small: `Chunks` and `Shards` (`debris.ts`), `Smoke` and `Sparks` (`smoke.ts`), `Marks` on the road (`marks.ts`). Smoke is lit by the scene's sun, so give `color` as the colour of the stuff itself.
- `petrol` (litres) in an `ItemDef` makes it burn where it breaks. `Burning` (`burning.ts`, `game.burning`) owns the pools and the petrol on cars: how they spread, drip, light cars that stop in them, and burn out after 11 to 17 s. It runs without a DOM. `hearths` is what drivers and people keep away from, `shown` is what was last drawn, for smoke and sound. Engine fires are still `Fires` in `src/vehicles`; `vehicle.alight` is petrol, `vehicle.fire` the engine.
- Every flame is drawn by `Flames` (`flames.ts`): pictures of a small fluid simulation (`scripts/bake-fire.py` makes `fire.webp`), all in one batch. `share()` says how many of them a graphics level draws, under half on low. Lamps for the light of fires are borrowed from `Fires`, so there are never more than its few.
- `GameAudio` layers short recordings (`src/fx/sounds`, sources in its `CREDITS.md`) with sound built in `synth.ts`. To give an event a sound, add a recipe in `audio.ts`.
- Drivers cry out through the `voice` event, in made-up words (`src/fx/voices`, performed by `scripts/bake-voices.py`; never use words or recordings from other games). The one exception is the policeman's line in English, kind `line`; `mouth` in `voices.json` moves his lips to it. `voices.ts` plays them in game time without dropping the pitch in slow motion, and lands the scream of a `panic` on the impact. `GameAudio.cut()` silences everything when the picture jumps.
- `throwSpeed()` and `leanOut()` in `player.ts` set how a throw feels: half a wind-up gives 84% of the speed, and the camera leans past the railing when the player looks down beside it.
- `WindowThrower` (`window.ts`, `game.window`) throws the things in `loot.ts` out of the getaway car. Whoever drives calls `enter(ctx, car)`, each frame `view(ctx, realDt)` right after placing the camera at the driver's eyes and then `act(ctx, stance, runner, realDt)`, and `leave(ctx)`. `act` puts his right arm (`arm.ts`) into the stance from `sit()`: off the passenger seat, wound up, across his body and out. The thing flies when the arm says so, about 0.2 s after the click is let go. A thing just thrown passes through its own car (`body.spares`) for 0.7 s.
- In a model that breaks into `parts`, `userData.whole` keeps a group together and `userData.kg` says what a part weighs.
- Every car with `vehicle.police.siren` above 0 is heard wailing.
- `tackle` lands `TACKLE_LANDS` (0.35 s) after the event, so animation must match. `fart` is synthesised on the spot to the length asked for.

## How drivers work
- `DriverBrain` drives. `Person` is the same human's body and will: in the seat, climbing out, on foot, knocked down (`Ragdoll`) or getting up. Both run without a DOM. `DriverFigures` turns a `Person` into a pose and draws it.
- Until something is thrown (`unrest` false) people drive well and never crash. After that they misread stopped cars, look away and follow too closely, which is what makes pile-ups. Tune with `looms`, `headway` and the lapses, and measure: one throw should wreck 6 to 7 cars in 15 seconds on average, and calm traffic none.
- `steerTo()` aims from where the car is about to be (`LAG`), because a car answers the wheel later the faster it goes. Without that, cars above 30 m/s weave until they hit the side. People wrench the wheel only for something in their own way: a thrown thing, or a crash in their lane or coming into it. A crash in the next lane makes them brake, further off they only look.
- `brain.dodge()` is the fright: eyes lock on the thing ('notice'), then foot and hands go ('panic'), usually too late. `driverReacted` reports the moments, `voice` the cries.
- A pose is one rotation per bone, relative to rest, in the person's own frame (`people/rig.ts`). `SeatedBody` is springs and arm reaches driven by `vehicle.accel`; `FootBody` plays motion capture with reaches on top. To reuse the bodies elsewhere, start from `Crowd` (`load()`, `draw(figures, camera)`).
- To replay: `drivers.capture()` after each drawn frame, then set `drivers.replay = { a, b, t }`. `drivers.eyes()` gives a driver's view and `drivers.pointOfView` hides that driver's head.
- People open the door with `controls.door` (0 to 1) and stay in if `vehicle.doorJammed`. They belong to their car and vanish with it.
- The driver's airbag is `people/airbag.ts`: `bagAt(seconds since firing)` gives its shape, so any instant can be drawn. The same shape pushes the face back (`SeatedBody.meet`) and dents round it on the GPU. `Flesh` in `face.ts` squashes the face and sends waves through the skin (`pose.flesh`, drawn in `crowd.ts`).
- `eject.ts` throws people out of the car: through the windscreen, in spite of an airbag if it is hard enough, or the window beside them when it rolls or is struck. The odds grow with the force (`EJECT_ODDS` times force squared), and `EjectLuck` raises them after rounds without anybody in the air. Measured over 32 whole rounds with passengers, about half of them have somebody fly. Measure whole rounds again after changing traffic, items or crashes: most of a round's throws do little. Set `drivers.ejectOdds = 1` to see it in most rounds. `Cabin` is the inside of the car around them until they are clear, then the `Ragdoll` flies, hits cars and `Wall`s and lies still. Events: `driverEjected` at the glass, `bodyLanded`. `drivers.body(car, position)` gives the chest of anyone outside their car, live or in a replay.
- Someone who climbs out past burning petrol may catch fire (`Person.ignite()`, likelier the closer it is): act `blaze` runs a few seconds with arms flailing, then state `douse` is stop, drop and roll, timed by `DOWN`, `ROLLED` and `rolled()`. The road smothers the flames, also when they are knocked down. `personBurns` tells the stages (`alight`, `drop`, `out`). Nobody comes to harm: they get up sooty (`char`, drawn in `crowd.ts` from `pose.flesh[7]`), smoke a little and shout at the bridge. Passengers too: `seat` in the event says who. In 8 simulated direct hits in live traffic, 7 drivers caught fire.
- `people/glasses.ts` holds the glasses and their flight. `airbagHitFace` tells when the bag lands and whether glasses came off; `drivers.hasGlasses(car)` who set out with some.
- For 0.9 s after an airbag fires, `capture()` also keeps steps of 5 ms (`fine`), and playback uses `ctx.time` to find them, so very slow motion stays smooth.
- Hair swings in a crash (`hhFlesh` in `crowd.ts`) only where it hangs free, and stops at the head and clothes. The limits are in the fourth numbers of position and normal, and skin under hair is sunk; both come from `scripts/people/hair.py`. A person without that step does not load.
- Passengers: `places.ts` says where people can sit in each model, which door is theirs and how often somebody comes along (`ROOM`, a bit under half of the cars). Models that are not in `ROOM`, patrol cars and any car whose `pilot` is not 'traffic' when it appears carry a driver only, so the seat beside the player stays free. `drivers.people` holds the drivers, `drivers.riders` the passengers, `drivers.everyone()` both. Who comes along follows from the driver's `quirk`, so seeds replay.
- A `Rider` (`rider.ts`) is a passenger's head: looks out, chats, phones, dozes or films, sometimes sees the falling thing before the driver and cries out, then braces. It and `DriverBrain` both fill `Mind`, which is all a `Person` knows about either. Seat 0 is the driver in the `seat` of `driverEjected`, `bodyLanded` and `voice`, and in `drivers.body()`.
- After a crash passengers leave by their own door, and unhurt ones go to see how the driver is (`tend`). `drivers.vacant` leaves the seat beside a driver empty for a camera that sits there. On low, passengers beyond 80 m are not drawn.
- `scripts/people` builds the assets; read its README first.

## How a round works
- `RoundRules` counts throws (5) and crashes and decides when the pile-up has settled. Then `RoundSystem` moves through `play`, `aftermath`, `getaway`, `drive` and then `arrest` or `vanish`, and announces each with the `roundPhase` event.
- Everything after the replay is an `Act` (`acts.ts`): it moves people and the camera, and says when it is `told` and `done`. `round.drive` is the act in which the player drives. It starts from a `Handover`: a clean car on the hard shoulder with our man in it. While there is none, the round ends with the getaway.
- `vehicle.pilot` says who writes a car's `controls`: 'traffic' is its own `DriverBrain`, for the others it keeps its hands off. `traffic.deliver()` puts a car where a scene needs one, `drivers.oust()` takes the driver out of it, `sit()` (`seat.ts`) puts our man at the wheel.
- In the last two it sets `player.enabled = false` and owns the camera. `player.armed` is false once the throws are used up.
- A round ends in `Game.reset()`: every car and item is removed, traffic is refilled and `DamageSystem.clear()` and `Effects.clear()` run. Anything new that lingers on the road must be cleared there too.
- `aftermath` is an instant replay. While playing, `Tape` copies every car and item each frame (`Vehicle.snapshot()`, `Item.snapshot()`) and notes every sight and sound event. During the replay the simulation stands still: the tape puts old copies back into the same objects, the usual renderers draw them, and the events go again to `Effects` and `GameAudio` only. At the end the exact present is put back, so nobody else needs to know it happened.
- Anything new that is drawn on a car or item and changes over time must be added to its `snapshot` and `restore`. A new sight or sound event must be added to `CUES` in `tape.ts`.
- `Witness` picks the throw, then up to 8 of the other collisions in the order they happened, and `planReplay()` in `replay.ts` lists the angles, among them the airbag from the passenger's side when one went off. Space goes to the next angle, Enter past all of them.
- The tape holds 32 s. `Tape.pin()` keeps older seconds for good: `Witness.worth()` pins hard collisions (up to `HELD` seconds a round), and an ejection is always pinned. So `tape.start` is where the unbroken recording begins, and `tape.first(t)` is where the piece around `t` begins.
- Whoever is thrown out (`driverEjected`) always gets an angle. The first of them comes right after the first incident, where nobody has skipped yet. `Witness.watch()` notes the way of the body through `drivers.body()`, the replay waits until they lie still, and `chase.ts` plans a camera beside them that knows the whole way in advance and keeps cars out of the line of sight.
- A car set alight counts as wrecked, and the round waits for whoever is on fire (`Witness.burns`). The angle `Stop, drop and roll` follows them with the camera of `chase.ts`: right after the throw if it is the driver the bottle hit, otherwise at the end.
- The laughs on the bridge and the moves that go with them are timed in `gloat.ts`.
- `Getaway` films what follows: dab and laughs, skipping, down round the hill in cartwheels. `Hijack` takes over at the guard rail: he vaults it, stops a car, throws the driver out and gets in. `getaway.settle()` jumps to the end of that from any moment, which is what Space does.
- The odds are `bustChance(round)`, drawn with `ctx.random()` when the getaway starts, and handed to the drive as `pursued`. When the police catch him, `Arrest` plays the tackle beside his car, wherever that stands: it reads every place from the car and `ctx.vehicles`. A bust sets the round count back to 1. Without a drive, the car leaves by itself and the arrest follows down the road. To have the police every time, open the page with `?busted` or set `round.fate = true`.
- Body moves are told as keyframes in the frame of a car or a spot on the ground: `Move` in `keys.ts`.
- `traffic.closed` shuts lanes for a scene, so nobody drives through the camera. `drivers.bystanders` are people drivers must not run over.
- The character is built from distance fields in `figure.ts` and posed by `Runner`, which plants each foot on the ground and solves the legs from that. To put him in any other position, fill a `Stance` (trunk, hands, feet, in world space) and set `runner.hold` and `runner.held`.
- The cartwheel is motion capture (`moves.json`, made by `scripts/people/moves.py`). `Cartwheel` pins hands and feet to the real ground.
- When he gets away, `Vanish` plays: in the dark it moves the car (`Vehicle.shift()`, bent or not) to the hard shoulder just past the nearest bridge, where no bushes grow, and he skips up the bank into the woods with the camera behind him. `exit()` picks the clearest way between the trunks.
- `Bust` times the tackle and what follows with keys in seconds from the hit. `LAND` (0.35 s) must match the sound of the `tackle` event. Before the first fart the policeman says his `LINE` into the lens: `Bust.eye` is where the camera is, `stare()` turns chest, head and eyes to it.
- `Cop` is one of the realistic people, loaded with `crowd.enlist()` and drawn with `crowd.append()` after the drivers. His cap, belt, tie and moustache are distance fields in `cop.ts`.

## How the police chase works
- `POLICE` (`spec.ts`) is the sedan with a bigger engine. `policeCar.ts` adds light bar, push bumper, paint and lettering to the finished sedan body. `vehicle.police` marks a patrol car and holds lights and siren; the sound and `DriverBrain.heed()`, which moves traffic over, read it.
- `game.pursuit` does nothing by itself: whoever owns the drive calls `start(ctx, car)`, `preStep` each step before the cars move, and `clear`. `state` says how it ended, `hold` and `lost` (0 to 1) how close it is.
- `Pursuit` sends up to 5 cars, 3 at a time, deals out moves (`ram`, `pit`, `block`) and decides. Caught: standing still near a patrol car for 4.5 s, or creeping along beside one for 13 s. Escaped: nobody within 135 m for 6 s, or nobody left.
- `Officer` drives one car. It sees the player late, picks a line 10 times a second (`look`), and is shaken by hits (`struck`). Food in `vehicle.splats` on the windscreen blinds it until the wipers have cleared it. Hits add up (`fed`): each makes it slower for good, and after about three good ones it pulls over.
- Police that fall behind speed up (`RUSH`) and everyone tires with time, so a chase rarely lasts longer than two minutes. `tests/chase.ts` runs one on an endless road without a screen. In the real drive, a simulated driver who looks ahead, scrapes walls and never throws gets away about 4 times in 10.

## How the drive works
- `Drive` is the act `round.drive`: it starts from a `Handover`, owns the camera in the driver's seat, and sets `outcome`. Without police he is away after 1700 m, 100 s or a wreck. With them (`drive.chase`, the `Pursuit`) their `state` decides. `drive.window` is told each frame after the camera is placed. A new round calls `reset()`, which puts the road back.
- `Handling` turns keys into `controls`: above walking pace a held key sets the angle between car and road, not the wheel, and letting go straightens up and then holds that line. Too little steering travel or damping at speed makes the car swing to and fro: `tests/drive.test.ts` measures it at 20, 35 and 50 m/s. Frames are never equally long: divide a change by the length of the step it happened in, or the hands shake. What is seen of steering, the wheel and his hands, is `vehicle.helm`, a calm version of `controls.steer`. It has no DOM, and neither has `Drive` apart from its keys, so `tests/drive.test.ts` drives through real traffic.
- The road never ends. In physics it is straight and flat along z, without limit. Scenery repeats every `PERIOD` metres (`road.ts`) and is carried along with the camera while `environment.endless` is on. Anything placed or patterned along z must repeat too: use `wave(n)` for sines and `wrap(z)` for lookups.
- Bends and hills are only drawn: every vertex moves by `hhBend(z)` (`bend.ts`), and the sky turns the other way. `chunks.ts` does it for three's materials. A `ShaderMaterial` of your own that draws in the world must include `BEND`, add `hhBend(world.z)` to the world position and have the uniform `hhRoad: ROAD_BEND`. `drive` gives the car a slight pull to the outside of each bend (`vehicle.swing()`).
- `traffic.follow(ctx, car)` keeps cars coming around that car instead of around the bridge.
- `vehicle.tune` multiplies engine power, `vehicle.grip` the grip of the tyres, `controls.handbrake` locks the rear wheels, negative throttle reverses. The player's car takes 1.6 times the damage before wheels and engine give up (`tough` in `damage.ts`). Its bonnet never stays in the way: folds stay under `SEE_OVER`, and once sprung the wind tears it off over the roof.
- `npm run shot shots drive drive-back` shows it. In your own scene code, `drive(pursued)`, `press('KeyW')` and `lift('KeyW')` do the driving.

## Known gaps
- Seats and dashboard do not move in a crash. Bonnets and doors that swing do not collide until they tear off.
- Trees and lamps have no collision; only the listed statics in `road.ts` do.
