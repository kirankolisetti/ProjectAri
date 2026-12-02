# Ari’s Apartment

A standalone WebGL game set in a first-floor, one-bedroom apartment in Hyderabad. The sixteen supplied images establish the furnishings, materials and lighting direction. One continuous floor plan connects the hall and dining area, kitchen, bedroom and bathroom.

[Watch Ari and Jason side by side](docs/evidence/ari-jason-motion.mp4) · [Live motion tests and measurements](docs/motion-review.md)

## Character setup

Ari uses a character model derived from a purchased rig. To run the game from this public checkout, copy the licensed `character/ari.glb` from your original AriApartment project or your private `Aris-Apartment-Source.zip` into this checkout at the same path. The expected Git blob ID is `8e0bc037e1cfbb16ead98a4b794a38ddd8fd7ccc`. If you already have the original standalone HTML, you can play that file directly with its embedded character.

## Play

After restoring the model, run `python3 tools/pack.py`, then open the generated `Aris-Apartment.html` in a desktop browser with WebGL enabled and choose **Enter apartment**. The downloadable HTML includes the game, photographs, model and rendering dependencies and can be opened directly from disk. In the title or pause menu, **Photo references** opens all sixteen room photographs and Ari’s character sheet.

| Action | Keyboard and mouse | Xbox controller |
| --- | --- | --- |
| Move | W, A, S, D or Up / Down | Left stick |
| Look | Drag the view or turn with Left / Right | Right stick |
| Walk briskly | Hold Shift | Hold left bumper |
| Interact or stand up | E or click the action prompt | A |
| Drink while holding the tumbler | F or click Drink | X |
| Change camera | C | Y |
| Pause / resume | Escape | Menu |

Touch devices have an on-screen movement stick, drag-to-look and contextual action buttons. Try picking up the steel tumbler at the dining table. Walk into the hall and take a sip. At the open end of the dining table or the clear section of kitchen counter, use **Put tumbler on…** to set it down upright. Elsewhere, **Release steel tumbler** drops it. Ari can also sit on the sofa or bed, switch on the television, operate the taps and shower, open and close both interior doors, and control the fans and bedside lamp. [Safehouse movement study](docs/jason-safehouse-interactions.md)

## Source

The app uses Three.js r160 and cannon-es. The playable character in `character/ari.glb` derives from the supplied MaleBasemesh asset. It retains the original 52-joint skeleton and skin weights. The game adds a fitted head, portrait texture, clothing and procedural poses. The 3D character includes inverse-kinematics walking, sitting and reaching, foot roll, blink and expression morphs. Walking, contact with walls and furniture, the shower step, and the steel tumbler run on a fixed 120 Hz simulation. Small decorative props are fixed in place.

Run from the source directory:

```sh
python3 tools/pack.py
```

This produces a static `dist/` folder and a standalone `Aris-Apartment.html` one level above the source folder. To work on the original ES modules, serve the project directory with `python3 -m http.server 8000 --bind 127.0.0.1` and open `http://127.0.0.1:8000/`.

The local acceptance suite uses Node 22.15 or later.

```sh
node tests/run-all.mjs
```

The tests exercise simulation, the actual furnished floor plan, gameplay input and the skinned character. Automated input tests substitute browser display and input devices. The generated `ProjectAri-Browser-Test.html` includes a 21-step apartment tour. Choose **Run full apartment tour** to run it with your browser’s WebGL renderer. [Local acceptance results, room comparisons and gameplay video](docs/apartment-acceptance.md)

## Asset provenance

The user's 16 apartment reference images, a generated Ari character sheet and a generated courtyard view are included in the game. Furnishing textures include sampled reference details. The clothed in-game character is derived from the purchased Realistic Male Base Mesh – Rigged and an existing Tiny City fitted head. The original purchased archive is retained in the owner's workspace. Three.js and cannon-es licenses are included under `vendor/`.

Ari’s portrait turn supplies the face, eyelids, ears, hair and nape texture. The game fits it to the restored `character/ari.glb` at load time. The checked-in atlas is ready to use. To rebuild it from the original headshot and portrait-turn video, run `python3 character/bake_portrait.py headshot.png portrait-turn.mp4` with Pillow, NumPy and FFmpeg available. [Reference analysis, before-and-after views and movement measurements](docs/ari-likeness-motion.md)
