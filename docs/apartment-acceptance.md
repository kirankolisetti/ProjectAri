# Ari’s apartment · local acceptance

December 2, 2026. Branch `qa/apartment-realism` starts at `38d6329` on ProjectAri’s main branch. The playable build uses the original purchased 52-joint rig and the furnished four-room apartment.

All 21 steps in the continuous apartment tour passed at 30, 60 and 120 simulated updates per second. At the end Ari was within 4 cm of his starting point. In a separate run, the packaged game drew the entire route through its production Three.js renderer on local software graphics. A physical Xbox controller, browser compositor and display timing still need testing on the intended device.

[Room references beside game renders](evidence/room-comparison.jpg) · [Eight views from the player camera](evidence/gameplay-tour.jpg) · [Seated interaction video](evidence/sofa-interaction.webm) · [Measurements](evidence/apartment-run.json)

## What Ari can do

| Place or system | Cases exercised | Observed result |
| --- | --- | --- |
| Living and dining room | Start, walk around the furniture, use the television and ceiling fan, approach the sofa, sit, drink, stand and move away | The prompts work from reachable positions. The camera keeps Ari visible on the sofa. Seated movement stays anchored. |
| Bedroom | Operate the door from the hall and bedroom, sit at the bed edge with the cup, drink, stand, operate the fan and bedside lamp | Both hands can operate the near-side knob. The bed supports his hips and both feet reach the tile. The lamp and fan respond in both directions. |
| Kitchen | Carry the cup through the doorway, set it on the granite, pick it back up, drop it on the floor, retrieve it and operate the tap | The cup settles with its bottom at 0.900 m on the counter. Low pickup uses the bent-knee reach. |
| Bathroom | Operate the door from each side, run the basin and shower, walk up, stop on and step down from the raised tray | The shower step uses Ari’s collision radius for support along its edge. The doorway blocks the player and cup when closed. |
| Tumbler | Pick up at a table edge or floor level, walk and drink, sit and drink, drop, place on either support, repick, reset mid-sip | At full tilt the rim comes within 3 mm of the skinned lower lip. The cup stays in the right hand while the left hand opens doors. Dining table height is 0.760 m. |
| Locomotion, input and camera | Creep, walk briskly, stop, pivot in either direction, slide diagonally, turn the camera, switch viewpoints, use keyboard and synthetic Xbox or touch input | Both feet take a step when turning in place. Dead zone, bumper, both sticks, interaction buttons, view toggle, held buttons, touch cancellation, a competing pointer and pad disconnect were exercised. |
| Interruptions and menus | Cancel a reach, regain steering on knob release, pause with a key held, lose focus, hide for 45 seconds, restart seated or during a sip or door swing, open and close all reference photos | Pause freezes Ari. A release while hidden clears movement. Restart restores the character, cup and doors. The 16 photos and character sheet open, wrap and return focus. |
| Graphics startup and loss | Missing model, unavailable WebGL, context lost during asset load, shader compilation or play | A missing model reports a failed start. Graphics loss shows a reload message and disables entry. The running scene freezes. |
| Physical boundaries | 59 furnished colliders, closed windows and ceilings, doorway lintels, full-speed walls, sliding along furniture, gravity, settling and occupied door arcs | Ten physics groups passed. Twelve door-and-loose-cup sweeps and a deterministic 20-minute stress run passed. |

## Defects measured and fixed

| Case | What happened before | Result on this branch |
| --- | --- | --- |
| Standing half-turn | The soles rotated across the floor with the root. The measured support-foot travel on a slow half-turn was 50.40–50.41 cm. | Ari plants a foot, shifts his weight and lifts the other. A slow or fast half-turn produced at most 0.54 cm of cumulative support-foot travel. Ordinary 0.20–1.40 m/s walking stayed within 0.48 cm of horizontal drift per measured midstance. |
| Door hitting a resting cup | A sleeping cup stayed put as the leaf crossed it. | Each opening and closing sweep woke and moved the cup. Across both doors and three rates it travelled 57.7–66.7 cm and settled on the floor. A person in the arc stops the leaf until they move clear. |
| Carrying into the next action | The held-cup prompt overrode the doors and seats. At a jamb the cup could move away from the right palm. | Ari keeps the occupied arm and cup clear of the jamb together. The working palm stayed within 3.4 cm of the moving knob center across 48 trials spanning both hands, doors, sides, directions and frame rates. The sofa and bed support a complete drink and stand sequence. |
| Losing sight of a drink | The third-person camera showed an empty sofa or dining table during the sip. | The seated camera anchor clears the sofa back. The camera checks shoulder angles for clearance while preserving the input heading. The standing, sofa and bed sips keep Ari visible on the tour. |
| A slow foreground frame | The 75 ms frame cap discarded most of a 200 ms stall. Tight contacts could also put the player into the shower edge or a furniture gap. | The same 200 ms input produced 0.121 m of travel in one frame and in twelve regular frames. Four five-minute mixed-rate walks sampled 22,833 positions with no penetration exceeding the 1 mm test tolerance. |
| Lighting and fine lines | The bedroom lamp washed out the wall. Kitchen grille bars and hardware showed stair-stepping in the offscreen render. | In a fixed bedside crop the nearly white area fell from 15.28% to 0.04%. The mean high-contrast kitchen edge error against a 2× resolution reference fell from 14.65 to 12.83 out of 255. |

The turn test tracks skinned midfoot vertices. It sums the shorter travel of the two feet that remain near the tile between consecutive turn samples. Door measurements use the rendered knob center and a point between wrist and middle finger. These tests establish contact and timing. Finger pressure, grip strength and the subjective feel of the animation still need human evaluation.

## Reading the visual evidence

The room comparison uses one supplied photograph per room. The game half uses inspection cameras and a posed character to show the furnishings. The eight gameplay views and the sofa video use the normal player camera and keyboard-driven interactions. A simulated DOM and clock drove the local tour. Three.js, its scene, shaders, shadow maps, floor reflections, decoded textures, Canvas artwork and character skinning rendered through ANGLE and SwiftShader on an offscreen OpenGL ES 3.1 surface.

The controlled kitchen comparison used 34,418 high-contrast pixels in a 720 × 440 frame and a 1440 × 880 reference downsampled with Lanczos filtering. The bedroom crop spans pixels 15–169 horizontally and 160–254 vertically. A pixel counted as almost white when every RGB channel exceeded 235. The 4× multisampled HDR target, 8-bit colour fallback, single-sample fallback and reduced-resolution target all rendered successfully.

The reference photos still show softer cushion compression, more variation in cotton folds and finer hair and skin detail. Cabinet faces and some furniture edges look too uniform in close-up. The courtyard view repeats across windows. The kitchen rack can obscure the hand at the tap from some camera angles. Water is a fixture effect and the room’s small decorative objects remain fixed. The local runs establish interaction and collision coverage for the current apartment. Photographic likeness, physical-controller feel and hardware frame pacing remain open.

## Reproduce

Restore the licensed GLB as described in the project README. Run from the repository root with Node 22.15 or later and Python 3.

```sh
node tests/run-all.mjs
python3 tools/pack.py
```

The first command runs the physics, apartment, rig, input, tour and startup failure cases. The injected failures should report the expected blocked or failed status before the overall test succeeds. For a desktop browser run, open the generated `ProjectAri-Browser-Test.html` and choose **Run full apartment tour**. The panel reports each step and its measurements. [Browser test and automation details](browser-testing.md)
