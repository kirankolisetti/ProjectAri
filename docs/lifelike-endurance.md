# Apartment motion and endurance review

The starting revision was `c36f44cae6cf1af5b7fd6644d18bf50c572be6ce`. The player and the QA page use the same 172.72 cm, 52-joint Ari and six facial shapes. The licensed rig's SHA-256 is `b0c6693dfa95a63638627a2a33103dde2873d2dc58cc7546c72b1dd5cd7c89a1`.

| Gate | Result | Measurement |
| --- | --- | --- |
| Sofa and hand regression | Pass | On the settled sofa, 0 of 2,940 right and 0 of 2,967 left forearm and hand samples penetrated the shirt by more than 0.5 mm. The loaded rise showed 0.25 s of forward lean before seat-off. The free ladle carry measured 64.1° elbow flexion. The bowl cleared the pan wall by 43 mm throughout the tested stir. |
| Interaction continuity | Pass in source and native rendering | Six scored runs in each direction around the coffee table. Six seated sips in each direction, six interruption recoveries, six carries through the bedroom door, six bed transfers, six ladle cycles and six remote presses. Every scored block used all apartment fixtures. The seven household objects and tumbler passed pickup and support-transfer checks. |
| Rendered comparison | Pass for sampled gameplay | Matched four-view, 15 fps private films at normal and half speed show the early gaze, sofa transfer, cup at the lip and ladle set-down. At 3.75 s the player requested the cup. Across 30 Hz pose samples the fitted downward-eye shape first crossed 0.20 at +217 ms on baseline and +17 ms on candidate. This measures a blendshape threshold. |
| Regression suites | Pass | Source suites including 30/60/120 Hz and seeded frame variation. Four packaged tours on native ANGLE/SwiftShader passed 26 apartment, 20 posture, 43 handling and 9 tumbler checks. |
| Simulated endurance | Pass | Five simulated minutes of warm-up followed by 3,600 simulated seconds, one continuous instance, seed 108, six checkpoints and zero failed scored actions. At each native checkpoint there were 146 physics bodies, seven household props, 242 geometries, 46 textures and 57 programs. The final native run took 267.6 seconds of host time and issued 1,766 sampled game draws. The follow camera returned to its initial heading within 0.90° at every checkpoint. |
| Desktop Chrome access | Pass | The Mac launcher served the verified standalone QA file on loopback. Visible, focused Chrome 158 used ANGLE Metal on an Apple M1 Max. Ari rendered with 52 bones, walked 0.294 m, paused and resumed. |
| Foreground Chrome endurance | Incomplete | Before the continuous-walking changes, Chrome completed 3,360.63 of 3,600 scored seconds and five ten-minute checkpoints. The window lost focus in block six. The revised walk has completed the hour on a simulated clock. |
| Export parity | Pass in glTF replay | The five existing clips and the recorded gameplay sequence cover 1,410 samples of all 52 joints and six facial weights. Maximum world-space replay errors were 0.035 mm and 0.0051°. |
| Blender desktop access | Pass | Blender 4.0.1 imported the animated GLB from macOS Terminal in 0.24 s. The isolated command session had no default Metal device. The desktop launcher supplies the working execution context. |
| Blender playback | Pass | Desktop Blender 4.0.1 evaluated all six imported actions. The corrected review selected the face mesh `Skin.001` and compared all 52 joint positions and six facial weights on each of the 817 frames of the 27.2 s tumbler sequence. Maximum errors were 0.04211 mm in joint position and 0.00007876 in facial weight, within the respective 0.1 mm and 0.0001 limits. |

## Continuous walking

Holding forward in the earlier player could produce two identical screen positions when the display refreshed between 120 Hz physics ticks. The character and follow camera now draw between consecutive collision-resolved positions. The pelvis also eases into each change of supporting foot, reducing the jolt transmitted to the head. The endurance driver keeps steering through ordinary route bends and brakes for the actual interaction.

| Walking measurement | Earlier player | Revised player |
| --- | ---: | ---: |
| Repeated root positions across 138 cruising frames, forward held at 144 Hz | 23 | 0 |
| Mean absolute error in visible forward speed, both character and follow camera, at 144 Hz | 0.477 m/s | Below 0.001 m/s |
| Largest frame-to-frame change in vertical eye speed at foot contact, 60 Hz straight walk | 0.441 m/s | 0.107 m/s |
| Lowest speed near the first and second kitchen approach corners, respectively | 0.08 and 0.03 m/s | 1.32 and 0.91 m/s |

The corner comparison replays the earlier desktop inputs and follows the same route with the revised driver at 60 Hz. Both reached the kitchen tumbler and stopped for pickup. The full source suite, 98 packaged WebGL checks and six workload blocks at 30, 60, 120 Hz and variable timing passed. A timed run with variable frame intervals completed five simulated warm-up minutes and 60 simulated scored minutes with zero failed or missing scored actions. In the first desktop warm-up, the connected controller supplied movement and camera input alongside the scripted keys. A desktop input capture recorded full deflection on both sticks. The keyboard-driven endurance page now ignores the live gamepad. Ordinary play still accepts controller movement, camera and buttons. The earlier foreground timings below precede these changes.

[Watch the four-second route comparison at normal speed](evidence/continuous-walking.mp4)

## Walking head shake

The December 3 desktop recording captured Ari's inputs up to a viewport change 34.73 seconds into warm-up. Replaying its first 11 seconds reproduced the shake before the sofa interaction. Small diagonal corrections changed the body heading immediately, the turn rate added a second twist to the neck, and the head also followed the instantaneous key direction. The player now eases its facing toward the direction of travel, filters the turn contribution through the torso and neck, and anticipates turns from actual travel velocity. Explicit interaction targets and first-person look retain their own gaze controls.

The same recorded inputs drove both revisions at each frame rate. A reversal means two consecutive yaw steps in opposite directions, each exceeding 2°. The measurement excludes frames below 0.6 m/s or with an interaction gaze target. These are replay measurements on the game rig.

| Replay rate | Qualifying moving frames | Head reversals before → after | Head relative to chest before → after |
| --- | ---: | ---: | ---: |
| 30 Hz | 195 | 99 → 1 | 71 → 0 |
| 60 Hz | 408 | 118 → 0 | 41 → 0 |
| 120 Hz | 856 | 136 → 0 | 11 → 0 |

At 60 Hz the largest immediate head reversal fell from 35.10° to 0.43°. The follow camera stayed below the 2° reversal threshold in both runs. A separate keyboard regression alternates diagonal corrections during a forward walk at 30, 60 and 120 Hz. The short replay checks the reported motion defect. The December 3 foreground attempt below used this correction. The Blender playback and the earlier ten-minute measurements used previous builds.

## Foreground Chrome measurements

### December 3 walking-fix build

Desktop Chrome 158 ran player `ec31ac105468bfba69da6c408528c1e59494ed6a` on Apple M1 Max Metal, WebGL 2, at 1440 × 720 CSS and canvas pixels (DPR 1).

| Start (Eastern) | Warm-up | Scored time | Last completed action | End of attempt |
| --- | ---: | ---: | --- | --- |
| 11:14:59 a.m. | 300.01 s | 276.16 s | Placed TV remote on its support | Window lost focus at 11:24:35 a.m. |
| 11:56:41 a.m. | 300.02 s | 501.78 s | Released paperback after the loaded bedroom crossing and bed transfer | Window lost focus at 12:10:03 p.m. |
| 1:19:04 p.m. | 300.02 s | 1,904.59 s | Completed the fourth counterclockwise cup route and set the tumbler on the dining table | Window lost focus at 1:55:49 p.m. |
| 2:05:31 p.m. | 300.02 s | 796.29 s | Completed the interruption recovery in block two | Window lost focus at 2:23:47 p.m. |
| 2:27:20 p.m. | 300.02 s | 106.54 s | Completed the counterclockwise cup route in block one | Window lost focus at 2:34:06 p.m. |
| 2:34:13 p.m. | 300.01 s | 3,360.63 s | Operated the shower in block six | Window lost focus at 3:35:14 p.m. |

The 2:34 p.m. run completed five ten-minute checkpoints with P95 callback intervals of 17.3, 17.7, 17.7, 18.2 and 18.2 ms. The only recorded failure was loss of focus. [Five-checkpoint measurements and raw run hash](evidence/foreground-2026-12-03-1434.json)

The 1:19 p.m. run completed four clockwise and four counterclockwise routes, each with a seated sip and rise. It completed three interruption recoveries, three ladle stirs, three TV remote presses, three loaded bedroom door crossings, three bed transfers and two case pickups. During the fourth block, Chrome lost focus after Ari finished the second cup route. 7 other attempts in this session ended during warm-up and contributed zero scored time.

| Scored minutes | Callbacks | Median | P95 | P99 | Longest | Callbacks over 25 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 0–10 | 35,965 | 16.7 ms | 16.8 ms | 18.6 ms | 116.6 ms | 1 |
| 10–20 | 35,970 | 16.7 ms | 18.1 ms | 18.7 ms | 19.3 ms | 0 |
| 20–30 | 35,970 | 16.7 ms | 17.6 ms | 18.7 ms | 19.4 ms | 0 |

At all three checkpoints the scene held 146 physics bodies, 7 household props, 242 geometries, 47 textures and 57 shader programs. The sampled median JavaScript heap for successive blocks was 118.1, 123.1 and 125.3 MiB. A full closing block is still needed to assess one-hour memory and callback pacing. The historical baseline below ran at a different display scale. [Checkpoint measurements and raw run hash](evidence/foreground-2026-12-03-1319.json)

The raw JSON SHA-256 digests for the first two scored attempts are `28b57ae4ac39f3ce6bb876cd45b93355334223573559f953cdf44da233846718` and `fb23cb64972404b0a74d2727862dc67440dbd795f34f2d39e4250654e788c70d`.

### Earlier builds

Chrome 158 on the Apple M1 Max used ANGLE Metal, WebGL 2 and a 1440 × 720 CSS-pixel game viewport at device pixel ratio 2. Both measurements below cover the first ten-minute block after five minutes of warm-up. A late callback exceeded 25 ms.

| First scored block | Callbacks | Median | P95 | P99 | Longest | Late |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Historical baseline | 35,467 | 16.7 ms | 17.7 ms | 17.8 ms | 249.9 ms | 0.62% |
| Candidate with the original route | 35,223 | 16.7 ms | 18.3 ms | 32.5 ms | 347.9 ms | 1.16% |

The historical baseline failed the ladle set-down, dropped-remote pickup and paperback pickup during scoring. The candidate completed its opening block without an action failure. Those different outcomes prevent a matched performance verdict. The partial run also has no closing block for a sixty-minute pacing or memory comparison.

In the second block the candidate finished the seated bed transfer and placed the tumbler in the kitchen. On the bedroom case approach, Ari stalled at (7.273, 3.687) beside the parked carton while aiming for (8.45, 4.02). The eight-direction keyboard driver now steers along short sections of each leg and aligns with the room for the case approach. It corrects camera turns after long frames. The bucket returns to the far end of the shower tray so its settled collision volume clears the next approach to the mixer. These changes preserve the packaged game and its collision geometry.

The repaired driver completed 3,600 simulated scored seconds at each of 30 Hz, 60 Hz and a seeded variable cadence with occasional 200 ms frames. Each run completed six checkpoints, both case pickups and all twelve shower-control operations with zero failed or missing scored actions.

Two earlier attempts ended during warm-up. Chrome reported a viewport change at 52.4 s on the baseline and a hidden document at 83.1 s on the candidate. Each recorded zero scored seconds.

## What changed in the player

A selected object, seat or control now guides the eyes, head and neck during the approach. Breathing follows walking pace and eases during contact. An impending blink can wait up to 0.32 s during precision work. First-person camera input continues to drive the view.

The old ladle set-down stopped about 25 cm in front of the counter target. The hand now lifts the inclined object's lowest point above the worktop and begins turning it before crossing the edge. Floor-level hand sockets get a closer stance and additional leg flexion. Surface placement checks floor clearance for a closer stance, and a loose prop moving during the approach can update the foot destination. Attachment and release use the existing socket, support and collision checks. In the matched baseline block, ladle placement, recovery of a dropped remote and pickup of a flat paperback failed. The candidate completed all three.

## Reproduce

Use Node 22.15 or newer with the private game rig available at `character/ari.glb`. Supply separate output directories for the baseline and candidate. The following examples run from the candidate checkout.

```sh
node tests/run-all.mjs
python3 tools/pack.py --output /private/tmp/ari-candidate
node tests/endurance-local.mjs /private/tmp/ari-candidate/simulated-hour.json hour
node tests/endurance-local.mjs /private/tmp/ari-candidate/hero.json hero . /private/tmp/ari-candidate/hero-poses.json
node tools/export_motion.mjs /private/tmp/ari-candidate/motion.glb /private/tmp/ari-candidate/export.json /private/tmp/ari-candidate/hero-poses.json
python3 tools/endurance_build.py /path/to/baseline/ProjectAri-Browser-Test.html /private/tmp/ari-candidate/ProjectAri-Browser-Test.html /private/tmp/ari-pair
```

Open `Baseline-Endurance.html` and then `Candidate-Endurance.html` in desktop Chrome. Enter the apartment in each page. Keep one run visible and focused until the JSON download. Both pages warm up for five minutes. The baseline then measures ten minutes and the candidate measures sixty. Each records normal control events, focus loss, context loss, actual simulation time, frame-interval percentiles, memory where available and quiet checkpoints. A stall or clock discontinuity over five seconds stops scoring. Use `node tools/compare_endurance.mjs BASELINE.json CANDIDATE.json` on the two downloads. The comparison checks matching presentation and completed workloads before reporting the 110% P95, 120% P99 and +1 percentage point late-frame budgets.

For independent Blender playback, run `blender -b --factory-startup --python-exit-code 1 -P tools/review_blender.py -- motion.glb hero-poses.json blender-review.json`. The review script checks the six imported actions and the captured hero joints and facial weights.

### Start the desktop validation page

From a regular macOS Terminal in the checkout, run the following command with the private evidence directory containing `Run-manifest.json`.

```sh
python3 tools/desktop_validation.py /absolute/path/to/private/evidence
```

The launcher checks the SHA-256 of the player, the QA and endurance pages, the six-motion GLB and the recorded poses. It serves the packaged pages on the Mac's loopback address, opens Chrome, and runs the installed Blender in the background. Chrome tests the game through its ordinary controls. The terminal prints the URL and a fresh result directory with `chrome.json`, `blender-status.json`, and the Blender log and measurements. Leave that terminal open to use the player or the endurance pages. Control-C stops the server.

Add `--foreground` to the launcher command to open the paired test directly. It writes minute progress and both final JSON records in the Terminal result directory. The paired launcher suppresses the embedded pages’ automatic downloads, so Chrome can keep focus without a Save dialog. It retries a failed result write twice and keeps a second copy in browser storage when available. You can also select **Run matched foreground endurance** on the desktop validation page. It fixes the game viewport at up to 1440 × 720 CSS pixels, keeps the game visible, and saves each completed or interrupted record in this Chrome profile. **Saved foreground records** lets you download the JSON again. If Chrome loses focus, hides the page or changes the viewport during warm-up, the launcher saves that attempt and starts a fresh five-minute warm-up after the full game view fits and Chrome has held focus at a stable size and scale for three seconds. Every interrupted attempt keeps its measured duration and failure. The paired test stops the affected build after scoring loses focus or changes presentation. The candidate still runs if the baseline reports a gameplay failure. Use `--foreground-candidate` to launch the five-minute warm-up and 60-minute candidate directly. In this mode an interruption of the window during scoring is saved, then a fresh page waits for focus and restarts the entire run. Gameplay and performance failures end the test. For a candidate-only retry on an existing server, open `/?run=foreground&build=candidate` on the same launcher.

Use `--blender-only` to repeat the motion review independently, `--blender /path/to/Blender` for another installed executable, or `--check` to verify the input files.

## Interpreting the motion

In the three earlier digital reels, the body orbit at 20–25 s shows the settle and onset of rising. The face orbit at 15 s exposes the back of the neckline. The matched apartment captures keep a full-body, frontal, rear-neck and right-hand view together. At 13.97 s the seated rim reaches the fitted lower-lip landmark. At 15.32 s in the kitchen capture the candidate transfers the ladle to the counter. The opening and closing gameplay screenshot strips show the same six events from the production follow camera. The test uses arrow input to restore its starting heading after first-person movement. The two-handed carton passes through the center of the bedroom doorway with both hand contacts active. The worktop obscures part of the legs in that kitchen angle. The hand close-up exposes the transfer.

The human references informed what to inspect. The chair-rise sequence provides forward trunk motion, seat-off, extension and stabilization as observable phases. The hand dataset separates reach, manipulation and release. The gait dataset separates overground and treadmill trials by speed. Ari's short indoor walk measured 129 steps/min in the existing posture tour. The different stride lengths, load, seat and recording conditions preclude a subject-matched numerical fit. Pose geometry and contact distances are the measurements used here. [Chair-rise phases](https://pubmed.ncbi.nlm.nih.gov/2217543/) · [Hand recordings](https://zenodo.org/records/3337890) · [Walking dataset](https://doi.org/10.6084/m9.figshare.5722711.v6)
