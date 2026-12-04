# Ari’s hands and seated posture

[Latest object-handling review and measurements](object-handling-review.md)

Ari uses the purchased 52-joint rig at 1.7272 m barefoot. Two different defects made the original interactions look weightless. During the tumbler grip, the skin spanning adjacent thumb joints narrowed even though the bones kept their length. At the sofa, the animation could finish while the back of Ari’s shirt still had air behind it. The cushion and mattress also stayed at their unloaded shapes throughout the transfer.

## How the hand approaches an object

A hand has several jobs during pickup. It clears the object on the way in, closes at the surface, supports the mass, and may need a free digit to operate a control. Observations of everyday manual work associate grip choice with the dimension being grasped, the mass and the task. Reach-to-grasp experiments also show that hand opening and arm travel are coordinated before contact. These studies informed the staging and grasp families below. The joint angles and timings are fitted to Ari and these specific props. [Yale GRASP taxonomy](https://www.eng.yale.edu/grablab/research_taxonomy.html) · [Feix, Bullock and Dollar](https://www.eng.yale.edu/grablab/pubs/Feix_TOH2014_2.pdf) · [Reach and aperture study](https://pubmed.ncbi.nlm.nih.gov/16217646/)

During approach, Ari turns the wrist and opens the fingers while the object stays on its support. The knuckles lead the final closure and the fingertips follow. The game checks each required hand against a contact point on the object before lift. During carry, the object follows the posed hand, including wrist rotation. At a clear supported landing Ari lowers the object. A free release returns it to gravity and collision. A bulky dropped object occupies its new position in the walking path.

| Object in the apartment | What to look for at the hand | What changes during use |
| --- | --- | --- |
| Steel tumbler, dining table | The thumb crosses to the far side of the tapered wall. The four fingers curl by different amounts, leaving the rim clear. | The wrist rolls the cup toward the lower lip. The contact patches travel with the cup through a seated or walking sip. |
| TV remote, coffee table | The fingers cradle the narrow housing from below and beside the edge. The thumb can move independently of those supports. | Three thumb joints take the pad to the red power key. The game checks the posed pad against the depressed key before the TV changes. |
| Water bottle, kitchen counter | The palm and thumb oppose the fingers around a 58 mm cylindrical body. The narrower diameter needs a different finger curl from the tumbler. | Ari raises and tilts the capped bottle for inspection while keeping hold of its body. |
| Serving ladle, kitchen sink | The thumb, index and middle finger guide the slim handle. The remaining fingers keep a looser curl. | The wrist describes a small stirring circle. The bowl stays clear of the palm. |
| Bath bucket, shower | Four bent fingers hook under the overhead handle. The thumb stays beside the handle, and the pail hangs below the hand. | The pail travels low beside the thigh. The carry adds a small swing with the stride. |
| Paperback, TV cabinet | The four fingers support the lower face and edge while the opposed thumb stabilizes the cover. | Ari raises and turns the cover toward his face. The broad, flat contact is visible from above. |
| Packed moving box, bedroom | Each hand takes its own side handle. Both hands must reach the carton before it can lift. | The 7.5 kg game mass selects a slower two-handed carry. Run input keeps Ari at a walk, and releasing the box restores its rigid-body collisions. |
| Closed equipment case, bedroom | Four fingers hook the bridge of the top handle with the case hanging beneath the wrist. | Ari carries and releases the closed case. This is the placeholder for the future firearm inventory item. |

## What changed in the thumb

The correction concentrates the purchased skin weights around each finger shaft while retaining shared weights at the joints. The grip rotates each finger joint. The bind mesh, finger bone lengths and local scales stay fixed. Camera foreshortening can still change the apparent width of a finger when Ari turns his wrist.

For the comparison, we measured the same kind of transverse chord through the middle segment of each digit on the actual skinned surface, relative to its bind width. In the previous tumbler carry, the worst sampled thumb chord narrowed **10.67%** and the little finger narrowed **14.13%**. In the corrected carry those values are **0.11%** and **2.59%**. Across approach, closure, sip and release the maximum absolute sampled change was **0.11% for the thumb** and **2.97% across the five fingers**. These are surface measurements across selected sections. Knuckle creases and screen silhouettes can change as joints flex.

The cup fit also checks the signed distance of the posed palm and fingertips from the tapered wall. The deepest sampled penetration and worst pad error each measure **0.40 mm** in the local grip sweep. Minimum measured thumb opposition is **160.4°**. The household tour checks contact on both hands for the box. A separate check measures the distal thumb against the remote’s power button during the press.

## How the seat takes Ari’s weight

| Phase | Sofa | Bed edge |
| --- | --- | --- |
| Approach and descent | Ari aligns with the seat, plants both feet and hinges forward as he lowers the pelvis. | Ari turns outward at the bed edge and keeps both feet planted. |
| Weight transfer | Two local pressure areas and a shallower thigh impression depress the upholstery. The pelvis settles with the seat. As the chest reclines, the back cushion also yields. | The mattress and the bedspread depress together under the pelvis. Ari stays upright at the edge. |
| Standing | The upper body comes forward before the pelvis lifts. The seat and back recover over time. | The torso tips forward to rise, then the local mattress depression recovers. |

A local 60 Hz seated transfer displaced actual sofa vertices by about **58 mm** at the seat and **22 mm** at the back. The hip-to-neck line was about **19° behind vertical**. The bed depressed about **39 mm** with the same line about **2.4° behind vertical**. Both top surfaces returned to within **0.1 mm** of their unloaded shapes at the post-rise sample. At rest the nearest sampled trouser-to-sofa and shirt-to-back gaps measured **0.55 mm** and **0.19 mm**. The bed garment clearance measured **1.07–1.19 mm** across the three local frame rates. The figures describe the modeled furniture and this actor. A published seating MRI case study illustrates how cushion material and posture affect deformation. The game’s spring settings have no measured foam specimen or pressure map behind them. [Seated foam and deformation study](https://pubmed.ncbi.nlm.nih.gov/34569437/)

## Reproducing the review

1. Build the licensed character using the command in the project README. Run `node tests/run-all.mjs` for physics, the rig, input, and apartment, posture and handling tours at 30, 60 and 120 Hz. The suite also exercises missing assets and WebGL recovery.
2. Run `python3 tools/pack.py`. Open the generated `ProjectAri-Browser-Test.html` and choose **Test household grips** or **Test walking, bending and sitting** for real WebGL. Keep the test tab visible while the keyboard-driven tour runs.
3. For visual inspection, use **E** to pick up or release an item, **F** to use it and **Q** to cycle overlapping prompts. Test a floor pickup, a sip on each seat, a remote placed and picked up again, and a box released across the walking path.

The grips are fitted to the listed objects. The selection of pads and skin sections verifies geometric contact and visible finger shape. It cannot measure human finger pressure, comfort, or the appearance of every in-between pose. Bucket swing is animated, loose props use collision proxies, and the sofa and bed use damped local deformation. Research on natural hand movement guides the animation, while visual likeness to Ari’s references remains a separate judgment.
