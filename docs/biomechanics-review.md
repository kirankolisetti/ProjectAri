# Ari’s apartment biomechanics

The 40-page thesis uses the household-handling build as its anatomical reference. Its five archived animation clips came from the earlier revision `4e7a2e2`. This review compared the live rig at `4f2d155` with the revised game under the same speed, target and animation timing. Both use the purchased 52-joint anatomical skin with SHA-256 `b0c6693dfa95a63638627a2a33103dde2873d2dc58cc7546c72b1dd5cd7c89a1`. The bind-pose sole-to-scalp height is 172.72 cm. Each foot measures 25.73 cm and the registered neck-width error is 1.55 mm RMS.

## What changed on the body

| Measured action | Prior PR head | Revised | Measurement |
| --- | ---: | ---: | --- |
| Right / left forefoot extension | 0.00° / 0.02° | 16.32° / 16.28° | Terminal stance in a 1.40 m/s walk at 60 Hz |
| Ball of foot slipping on tile | 2.87 mm | 0.84 mm | Largest horizontal excursion of the same skinned ball landmark during flat support at 60 Hz |
| Heel above ball before toe-off | 33.16 mm | 49.47 mm | Heel and ball vertices on the same skin |
| Middle / upper trunk contribution | 0.08° / 0.08° | 6.78° / 6.84° | Local quaternion excursions in a matched floor reach |
| Lower neck / head contribution | 59.57° / 43.79° | 27.84° / 20.98° | Same target and time, relative to quiet stance |
| Reaching shoulder-girdle contribution | 0.03° | 8.84° | Right clavicle proxy, separate from the upper arm |

The old foot solver flattened the toe rotation after each ankle solve. The revised sole rolls from heel to ball around skin-derived pivots, holds position and heading through midstance, and includes the toe weights when finding clearance. A foot approaching the shower lip samples the width and length of its own footprint. A blending distance raises the moving foot before the edge. The pelvis follows the two support heights. The six sampled heel, ball and toe points cleared the 80 mm threshold into and out of the shower in Chrome. Independent feet occupied different tile levels during both crossings.

The old spine solver assigned nearly the same world-space pitch to three successive links. Most of the lean then appeared at the first link, and the neck did most of the work of holding the face over the reach. The revised hinge recruits all three trunk controls. The neck bridges the chest and head orientations. A reaching shoulder advances before the arm finishes the reach. The arm solver still uses the purchased segment lengths.

## Fixture contact

Previously, seven household devices could switch on elapsed gesture time. Measuring the index tip at the state change on the previous head gave an 88–128 mm separation from the six existing physical controls. The bedside lamp had a target in space. It now has a switch on the stem.

Each control now supplies a moving contact point from its visible geometry. The distal index pad must reach the rocker, lever or mixer handle and guide its travel before the device changes state. Movement during an unfinished stroke restores the previous mechanism position. A free left hand can reach a control while the right hand maintains a one-handed carry. Two-handed cartons retain both hands.

In Chrome, the right index finished within 0.25–1.47 mm across all seven fixtures in both directions. The left index finished a fan press 1.81 mm from the switch while the right-hand tumbler pad error was 0.50 mm. The tests also exercised camera switching, cancellation before contact, and a local input replay that interrupts a moving kitchen lever before water flows.

## How the thesis was checked

| Thesis pages | Apartment verification |
| --- | --- |
| 3–19, asset and regional joints | Re-ran the named anthropometry checks, closed skin and neck seams, bilateral grip fits, local joint lengths and scales. The rotation audit covers all 52 joints in all five clips. |
| 20–26, support and locomotion | Measured skinned heel, ball and toe landmarks, step clearance, braking, stationary pivots, pelvis motion, and the shower threshold. The optional body-center diagnostic uses the thesis’s segment mass shares and approximate segment midpoints. It excludes the carried object. |
| 27, soft seating | Chrome recorded 57.93 mm of seat compression and 23.15 mm at the sofa back at 20.49° recline. The bed compressed 38.92 mm with 2.39° recline. Both surfaces recovered after rising. The tests include partial sit reversal, foot drift, lap support, drinking and forward lean before liftoff. |
| 28–34, grasp and concurrent tasks | Replayed eight props, thumb and finger geometry, use, two-hand carton pickup and placement, carried-doorway clearance, seated sips, blocked actions and free-hand fixture operation. |
| 35–37, reproducibility | Baked and reloaded five current clips at 30 frames/s. Every one of 593 frames matched all 52 joint world positions and rotations and the facial weights within the export tolerances. The carry clip starts with the grip already established. |

Contact gaps, sole clearance, cushion displacement and joint rotations are geometric measurements. The body-center trace depends on assumed segment mass fractions and midpoints. Calibrated forces, grip pressure, muscle activity, a speed-matched human trajectory and a blinded realism assessment remain unmeasured. The thesis labels running with a flight phase, full stairs, ramps, jumping, crawling and vehicle entry as open-world extensions. This build exercises the apartment’s indoor gait and its single raised shower tray.

## Reproduce

With the purchased GLB restored locally, run these commands from the repository root.

```sh
node tests/run-all.mjs
python3 tools/measure_anthropometry.py character/ari.glb --check
node tools/export_motion.mjs Ari-5ft8-Motion.glb /tmp/ari-clip-audit.json
python3 tools/pack.py
```

The standalone browser test has four routes. The packaged Chrome run passed 33 handling, 18 posture, 26 apartment and 9 tumbler checks. Several checks, including startup, occur on more than one route. The local suites also cover 30, 60 and 120 Hz, a variable frame clock, and expected startup and graphics-loss failures. The local Blender 4.0.1 process stopped during Metal initialization before importing the file. Independent glTF replay verified the baked motion. [Measured results](evidence/biomechanics-verification.json) · [All joint rotations](evidence/biomechanics-clips.json)
