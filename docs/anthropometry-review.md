# Ari’s 5 ft 8 in model review

This page records the first atlas revision. The subsequent hand and seating review measures finger width through motion and garment contact on the deformable sofa and bed. [Household grasp and seating measurements](hand-and-seating.md)

The supplied *ProjectAri 5ft8 Anthropometry Atlas* identifies the previous private GLB by SHA-256 `8fcbbe6f55ccf222cdf750cb7f086f8acdc45513312844f6a0a400485e1c967f`. The corrected GLB is `87bbecf6db1732f5056594c1d02abb688550ad1ad3b27d9cbfb834cbb198b611`. Both use the same purchased skeleton. The corrected skin is one connected, closed surface from scalp to soles.

| Measurement | Previous | Corrected | Protocol |
| --- | ---: | ---: | --- |
| Barefoot stature | 172.72 cm | 172.72 cm | Minimum sole to maximum scalp on the neutral skin |
| Neck width error | 22.85 mm | 1.55 mm | RMS full-width difference across ten exposed rows of Ari’s registered portrait |
| Upper neck girth | 41.40 cm | 38.53 cm | Closed horizontal skin contour 150 cm above the soles |
| Girth below the estimated laryngeal prominence | 40.63 cm | 36.99 cm | Plane perpendicular to the neck axis, 5 mm below the projected prominence |
| Shirt shoulder-width error | 52.10 mm | 4.49 mm | RMS across seven upper-sleeve rows, registered to eye and floor in the standing photo |
| Outer deltoid breadth | 50.57 cm | 45.48 cm | Bare upper-arm caps with both arms directed downward |
| Shoulder-joint separation | 35.50 cm | 35.50 cm | Distance between arm pivots |
| Largest full-blink margin gap | 1.39 mm | 0.22 mm | 3D distance between the visible upper and lower margins sampled at four columns per eye |
| Palm penetration in steady carry | About 32 mm | 0.40 mm | Deepest sampled skin vertex inside the tapered outer wall |
| Rear trouser clearance over the bed | 10.1 mm | Under 0.1 mm | Settled garment over the finite mattress footprint at 30, 60 and 120 Hz |

The neck and deltoid changes taper into the purchased surface. Clothing is fitted after those changes. The new eyelid motion closes both margins along the same curved line. The apartment blends a small closed-lid sample from the existing portrait atlas onto the same material during each blink. Generic GLB viewers play the geometric shape key. The photographed closed-lid blend is applied by the apartment renderer.

The right thumb and four distal fingers are posed around the steel tumbler’s 62–74 mm tapered grip area. The calibrated grip rotates with the vessel through a sip. During the local sip sweep, pad error and penetration each peaked at 0.40 mm. Minimum thumb opposition to the index and middle pads was 148.4 degrees. The in-game cup stays attached to the measured hand offset when it meets a door jamb or is released.

## What the measurements mean

The two feet each measure 25.73 cm heel to longest projected toe. The closed chest, waist and seat contours at the atlas heights are 100.33, 80.07 and 100.30 cm. Painted eye openings measure 29.71 × 10.85 and 30.51 × 10.45 mm in image order. Pupil separation is 69.06 mm. These are measurements of this character. Skeletal joint centres, external landmarks and projected photographic widths are recorded separately.

The left hip-to-knee and knee-to-ankle joint distances are 41.98 and 36.87 cm. Surface markers lateral to those pivot levels span 37.06 cm. The ends of the femoral epicondyle and lateral malleolus cannot be identified with confidence on this surface. The upright, right-angle hard-seat diagnostic measures 94.66 cm from rigid support to scalp. The atlas gives independent population estimates of 85.0 and 90.9 cm. The torso-to-leg split and real soft-tissue compression remain uncertain. The game preserves the purchased segment lengths.

## Reproduce the checks

Build the character from the owner’s original archive, then run these commands from the project root. The measurement script uses the character builder’s NumPy and Pillow environment.

```sh
python3 character/build_character.py --stock /path/to/MaleBasemesh.zip
python3 tools/measure_anthropometry.py character/ari.glb --check
node tests/run-all.mjs
node tools/export_motion.mjs Ari-Atlas-Motion.glb
```

All local suites passed, including walking, planted-foot turns, both braking rates, interrupted floor reaches, sit-to-stand, door and tap interaction, tumbler handling and four expected start-up failures. Chrome WebGL2 passed 47 checks on the packaged build across posture (16), the apartment tour (22) and tumbler handling (9). Peak ankle travel through the live sofa and bed transfers was 1.8 and 1.1 mm. The final apartment and tumbler tours each measured 0.40 mm pad error at the sip.

Eight orthographic views and the private reference comparisons are in the accompanying review. The motion exporter replayed five clips and compared the head, hand, thumb, index finger and foot with their in-game positions. Native Blender 4.0.1 exited during Metal initialization before importing the file.
