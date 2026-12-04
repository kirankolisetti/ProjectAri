# Ari’s Apartment

A standalone WebGL game set in a first-floor, one-bedroom apartment in Hyderabad. The sixteen supplied images establish the furnishings, materials and lighting direction. One continuous floor plan connects the hall and dining area, kitchen, bedroom and bathroom.

[Watch Ari and Jason side by side](docs/evidence/ari-jason-motion.mp4) · [Live motion tests and measurements](docs/motion-review.md) · [Household grips and soft seating](docs/hand-and-seating.md)

## Character setup

Ari is 5′8″ (1.7272 m) barefoot from sole to scalp in the bind pose. Build the character from your purchased **Realistic Male Base Mesh – Rigged** archive using Python, NumPy and Pillow. Supply the original ZIP or its `MaleBasemesh.glb`.

```sh
python3 character/build_character.py --stock /path/to/MaleBasemesh.zip
```

This creates `character/ari.glb` with Ari’s photographed eyes on the animated face, portrait skin and hair, and textured palms and fingernails. Rebuild from the purchased archive to upgrade an older private GLB. The current private playtest package already contains the rebuilt character. Its textures, skin weights, skeleton and facial shape keys are embedded. For visual inspection in Blender, use **File → Import → glTF 2.0** and switch to Material Preview. The standalone apartment HTML contains the same model.

For an editable copy with five clips, run `node tools/export_motion.mjs Ari-5ft8-Motion.glb`. The export samples the game rig during idle, walking, a floor reach, a sofa transfer and a sip. Each clip can be selected in Blender’s Action Editor. The exporter replays all 593 frames and checks each joint’s world position and rotation, along with the facial morph weights. [Biomechanics review](docs/biomechanics-review.md)

The anthropometry review compares the corrected model with the supplied atlas and Ari’s portraits. It includes the skin measurements, grip and seating results, and commands for rerunning them. [Model measurements and verification](docs/anthropometry-review.md)

## Play

After restoring the model, run `python3 tools/pack.py`, then open the generated `Aris-Apartment.html` in a desktop browser with WebGL enabled and choose **Enter apartment**. The downloadable HTML includes the game, photographs, model and rendering dependencies and can be opened directly from disk. In the title or pause menu, **Photo references** opens all sixteen room photographs and Ari’s character sheet.

| Action | Keyboard and mouse | Xbox controller |
| --- | --- | --- |
| Move | W, A, S, D or Up / Down | Left stick |
| Look | Drag the view or turn with Left / Right | Right stick |
| Walk briskly | Hold Shift | Hold left bumper |
| Interact or stand up | E or click the action prompt | A |
| Drink or use the held item | F or click the use prompt | X |
| Cycle nearby interactions | Q | Right bumper |
| Change camera | C | Y |
| Inspect Ari’s eyes | Hold V | Press and hold the right stick (R3) |
| Pause / resume | Escape | Menu |

Touch devices have an on-screen movement stick, drag-to-look and contextual action buttons. Try picking up the steel tumbler at the dining table. Walk into the hall and take a sip. At the open end of the dining table or the clear section of kitchen counter, use **Put tumbler on…** to set it down upright. Elsewhere, **Release steel tumbler** drops it. Ari can also sit on the sofa or bed, switch on the television, operate the taps and shower, open and close both interior doors, and control the fans and bedside lamp. [Safehouse movement study](docs/jason-safehouse-interactions.md)

## Source

The app uses Three.js r160 and cannon-es. Ari’s face, scalp, neck, shoulders, torso and limbs share the purchased surface. The builder smooths that surface, fits the jaw, interpolates skin weights for new vertices and uniformly scales the original 52-joint skeleton, bind matrices and clothing. The game animates walking, sitting and reaching with inverse kinematics. It also drives foot roll, blinks and expressions. Walking, contact with walls and furniture, the shower step and the steel tumbler run on a fixed 120 Hz simulation. Small decorative props are fixed in place.

Run from the source directory:

```sh
python3 tools/pack.py
```

This produces a static `dist/` folder and a standalone `Aris-Apartment.html` one level above the source folder. To work on the original ES modules, serve the project directory with `python3 -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/`.

For a close-up, open [Ari’s appearance](./appearance.html) on the local server. Orbit from the face to either profile or the nape. Switch between apartment lighting and a moving neutral light, change the gaze and trigger a blink. In either hand view, **Close fist** curls the fingers and **Turn forearm** rotates the palm. Orbit to inspect the thumb side and the knuckles. Choose **Enter apartment** to check the same character sitting, carrying the remote, stirring or drinking. [Matched views from the published build and this revision](docs/evidence/ari-photorealism.jpg)

Ari’s irises, pupils, whites and small reflections come from the same portrait used in the published apartment. The facial shape keys move the gaze and close the lids. To inspect the eyes where Ari is standing or sitting, hold **V** or the **right stick (R3)**. Release to return to your camera. The [Eyes view](./appearance.html?view=eyes) also lets you move the light, direct the gaze and trigger a blink. Run `python3 tests/eye_pigment.py` with the character builder’s dependencies to check the exported eyes against the portrait. [Published, previous PR and restored eyes in the apartment](docs/evidence/ari-eye-clarity.jpg)

The [left ear](./appearance.html?view=left-ear) and [right ear](./appearance.html?view=right-ear) views follow the head. Move the light across each profile to see the rolled rim, the branching inner fold and the hollow in front of it. In the exported mesh, the centre of that hollow sits 6.44 mm below the adjacent folds on the left and 8.15 mm on the right. These measurements describe the model. The portrait views show the outer ear and its opening, with limited detail inside the canal. Run `node tests/ears.mjs` to measure both branches of the inner fold and check the attachment during head turns. [Portrait references](docs/evidence/ari-ear-relief.jpg)

During pickup the visible finger pads must support the item for at least 30 ms before its weight transfers. The ladle uses the thumb, index and middle fingers. The remote and book require a thumb above and fingers beneath. The box requires both handles. Run `node tests/hand-coordination.mjs` to check contact on each hand, opening and closing, and wrist motion through a rotation reversal. [Ear geometry, fist closure and apartment grips](docs/evidence/ari-ear-and-grip.jpg)

The local acceptance suite uses Node 22.15 or later.

```sh
node tests/run-all.mjs
```

The tests exercise simulation, the actual furnished floor plan, gameplay input and the skinned character. Automated input tests substitute browser display and input devices. The generated `ProjectAri-Browser-Test.html` includes a 22-check apartment tour. Choose **Run full apartment tour** to run it with your browser’s WebGL renderer. [Local acceptance results, room comparisons and gameplay video](docs/apartment-acceptance.md)

## Asset provenance

The user's 16 apartment reference images, a generated Ari character sheet and a generated courtyard view are included in the game. Furnishing textures include sampled reference details. The owner supplies the original purchased character archive. Three.js and cannon-es licenses are included under `vendor/`.

Ari’s headshot and portrait turn supply color for his face, eyelids, ears, hair and nape. The character builder fits this color to the purchased geometry and embeds it in the GLB. It also grows the hairstyle from the same scalp. To regenerate the source atlas, run `python3 character/bake_portrait.py headshot.png portrait-turn.mp4` with Pillow, NumPy and FFmpeg, then rebuild the character. [Earlier portrait and motion study](docs/ari-likeness-motion.md)
