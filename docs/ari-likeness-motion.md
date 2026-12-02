# Ari’s likeness and apartment movement

The two supplied stills establish Ari’s face and standing silhouette. The 10.08-second portrait turn shows both profiles, the nape and an actual blink. The 4.04-second sofa clip shows a rise and the first step away. Both videos run at 24 frames per second. The apartment build keeps Ari’s purchased 52-joint skeleton.

[Matched portrait and full-body views](evidence/ari-portrait-comparison.jpg) · [Watch the movement comparison](evidence/ari-movement-comparison.mp4) · [Chrome test results and build fingerprints](evidence/ari-refit-live.json)

## What the footage changed

| Reference and time | What is visible | Change in the game |
| --- | --- | --- |
| Portrait still and 0.00–0.95 s of the turn | The upper lid obscures part of the iris at rest. At about 0.89 s the lash lines meet and the iris disappears. The brow stays in place. | Registered the eyes and brows to the frontal portrait. Both moving eyelids use an image sampled at closure. Eye movement fades into the blink, which closes faster than it opens. |
| Portrait turn at 2.68, 5.45 and 8.20 s | The ear bowl, sideburn, line under the jaw and low rear hairline become visible at different angles. The neck runs continuously into the collar. | Fitted both profiles and the rear of the head to the mesh. Rebuilt the gap between head and shirt as a continuous surface whose vertices follow the existing joints. |
| Full-body standing still | The head occupies more of the silhouette than it did on the previous model. The shirt falls over the waistband and the turned cuffs follow the ankles. | Raised the crown by 1.4 cm in the bind pose, broadened the head across the eye-to-ear region by about 5 mm, narrowed the shoulder caps and lower cuffs, and lowered the shirt hem by 2.9 cm. |
| Sofa clip, 0.36–1.44 s | Ari inclines his trunk and brings his hands toward his thighs while his hips are still on the cushion. | On both seats, the stand input first moves his torso and available hand forward. The pelvis starts rising after that preparation. A second input during descent can reverse a partial sit immediately. |
| Sofa clip, 1.44–3.95 s | The hips rise while the knees are still bent, the torso straightens and Ari takes his first step. | Retimed the extension through standing and kept the feet planted through the transfer. For walking and floor pickups, calibrated stride, braking and recovery against the game’s floor, cup and furniture. |

The supplied sofa clip contains a step out of the rise. Sustained walking, hard stops, pivots and the floor bend were evaluated with gameplay captures and skinned contact measurements. The game shortens the preparation seen in the sofa clip to keep the stand control responsive.

## Results

The visible Chrome 158 WebGL2 window ran the packaged branch locally. The posture tour passed all 16 checks, the four-room route all 21 and the tumbler route all 8. Each route includes startup, walking, pause and resume checks. An earlier batch lost tab visibility between routes. The foreground rerun completed all three.

| Measurement | Result |
| --- | --- |
| Steady indoor walking, live posture route | 118.4 steps/min, sampled over 82 successive frame pairs above 1.30 m/s |
| Normal stop from 1.4 m/s, maximum planted-sole travel | 4.52 cm on main, 0.11 cm on the branch |
| Abrupt stop from 1.4 m/s, maximum planted-sole travel | 9.05 cm on main, 0.04 cm on the branch |
| Lean before rising, sofa and bed | 27.8° and 27.8°. The measured preparation times were 0.25 s and 0.25 s. |
| Horizontal ankle travel across the full seat transfer | 0.20 cm on the sofa, 0.00 cm on the bed |
| Floor pickup | Hips lowered 58.46 cm. The grasping palm came within 3.58 cm of the cup’s center. The free palm came within 5.43 cm of the thigh’s centerline. |
| Interrupted floor reach | The cup stayed down. Peak upward pelvis speed during recovery was 1.16 m/s. |
| Blink after standing and switching cameras | The observed frame reached 1.00 closure on a 0–1 scale. The lids reopened in 0.18 s from that frame. |
| First-person seated and standing eye height | The old standing camera was about 7.7 cm below the refitted eyes. Both new camera heights matched the midpoint of the animated eyes to within 1 mm. The camera rose 23.05 cm between poses. |

For braking, the test follows the same midfoot skin vertex from flat midstance through the stop. It covers both feet, two world headings, two decelerations and 30, 60 and 120 updates per second. It verifies that the foot releases when walking resumes. The local suite also exercised slow walking, 90° and 180° pivots, seat reversal with the cup, collision at doorways, lost input and graphics-context recovery.

The portrait comparison uses the same apartment, lighting, lens and camera positions for both builds. The movement video uses the same scripted controls and camera for each build and plays at real time. It shows the hall walk, floor pickup and sofa transfer. Both comparisons use the game’s renderer. The close-up still shows angular edges in the hair and collar. The seat and hand measurements describe geometry contact. Cushion compression and individual finger pressure have no simulation in this build.

Run `node tests/run-all.mjs` for the local suites. The browser route is available at `qa.html?scenario=posture` in the packaged game.
