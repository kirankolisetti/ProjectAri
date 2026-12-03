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
| Foreground Chrome reliability, memory and pacing | Pending | The short access test recorded zero scored endurance minutes. The matched 10-minute baseline and 60-minute candidate are available from the launcher. Desktop P95, P99, late-frame fraction and heap trend await those runs. |
| Export parity | Pass in glTF replay | The five existing clips and the recorded gameplay sequence cover 1,410 samples of all 52 joints and six facial weights. Maximum world-space replay errors were 0.035 mm and 0.0051°. |
| Blender desktop access | Pass | Blender 4.0.1 imported the animated GLB from macOS Terminal in 0.24 s. The isolated command session had no default Metal device. The desktop launcher supplies the working execution context. |
| Blender playback | Pass | Desktop Blender 4.0.1 evaluated all six imported actions. The corrected review selected the face mesh `Skin.001` and compared all 52 joint positions and six facial weights on each of the 817 frames of the 27.2 s tumbler sequence. Maximum errors were 0.04211 mm in joint position and 0.00007876 in facial weight, within the respective 0.1 mm and 0.0001 limits. |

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

Use **Run matched foreground endurance** on the launcher to run both builds in sequence. It fixes the game viewport at up to 1440 × 720 CSS pixels, keeps the game visible, and saves each completed or interrupted record in this Chrome profile. **Saved foreground records** lets you download the JSON again. The candidate still runs if the baseline reports a gameplay failure. For a candidate-only retry, open `/?run=foreground&build=candidate` on the same launcher.

Use `--blender-only` to repeat the motion review independently, `--blender /path/to/Blender` for another installed executable, or `--check` to verify the input files.

## Interpreting the motion

In the three earlier digital reels, the body orbit at 20–25 s shows the settle and onset of rising. The face orbit at 15 s exposes the back of the neckline. The matched apartment captures keep a full-body, frontal, rear-neck and right-hand view together. At 13.97 s the seated rim reaches the fitted lower-lip landmark. At 15.32 s in the kitchen capture the candidate transfers the ladle to the counter. The opening and closing gameplay screenshot strips show the same six events from the production follow camera. The test uses arrow input to restore its starting heading after first-person movement. The two-handed carton passes through the center of the bedroom doorway with both hand contacts active. The worktop obscures part of the legs in that kitchen angle. The hand close-up exposes the transfer.

The human references informed what to inspect. The chair-rise sequence provides forward trunk motion, seat-off, extension and stabilization as observable phases. The hand dataset separates reach, manipulation and release. The gait dataset separates overground and treadmill trials by speed. Ari's short indoor walk measured 129 steps/min in the existing posture tour. The different stride lengths, load, seat and recording conditions preclude a subject-matched numerical fit. Pose geometry and contact distances are the measurements used here. [Chair-rise phases](https://pubmed.ncbi.nlm.nih.gov/2217543/) · [Hand recordings](https://zenodo.org/records/3337890) · [Walking dataset](https://doi.org/10.6084/m9.figshare.5722711.v6)
