# Ari’s hands in the apartment

The earlier contact tests could pass with the right fingertip touching an object and a visibly pinched wrist behind it. The pickup interpolation was overwriting its own destination quaternion. This kept some props in their pickup orientation during carry and use. Forearm rotation, finger contact and the object’s world orientation are now checked independently.

Ari uses the purchased 52-joint rig at 1.7272 m barefoot. Per-object joint rotations shape the original skinned hands. There is one measured lift point per required hand, including two for the carton. No fingers are resized during gameplay.

## Eight objects

| Object | Change or check | In-game evidence |
| --- | --- | --- |
| Closed equipment case | The thumb settles alongside the base of the index finger. Bent fingers bear under the handle. The forearm shares the hand’s roll. | In matched carry captures the thumb–index skin gap fell from 71.37 to 2.32 mm. The narrowest sampled wrist chord improved from 67% to 98% of its bind-pose length. |
| Steel tumbler | Each digit follows the taper with its own curl. The thumb opposes the finger pads. The lift and return carry the glass with the hand. | The sampled thumb-shaft width varied by 0.11% through the interaction. At the lips, the narrowest sampled wrist chord rose from 41% to 91% of bind width and the wrist angle fell from 65° to 29° in matched views. The seated and standing checks measure the lower lip against the rim. |
| TV remote | The hand cradles the long housing. Ari turns toward the screen, raises the remote and operates its red key with his thumb. | Right-wrist bend fell from 35° to 10° in matched carries. In the measured press the remote pointed at the centre of the screen and the thumb-to-key gap reached 0.04 mm. |
| Serving ladle | The thumb, index and middle finger stabilize the shaft. Ari raises the bowl above the saucepan, lowers it, stirs once and lifts it clear. | The full circle passes through four quadrants. At the submerged part of the turn, the bowl centre is 48 mm below the rim and the bowl edge clears the wall by 43 mm. Use is gated by reach. |
| Bath bucket | The pail hangs low from the hooked fingers. At a wall or narrow doorway the arm brings the load across and permits it to slide along the obstacle. The dipper’s hook straddles the lip. | The route takes the pail through the open bathroom doorway in both directions. Sections of the dipper body at three rim heights clear the bucket by at least 5.43 mm. |
| Moving box | Fingers support the underside of both handles. The carton rises above the dining-table edge during the last step and touches down before Ari lets go. | Three fingers per hand are within 4 mm of the handle undersides. The right and left carry angles fell from about 88° each to 27°. Both hands are checked again beyond the bedroom door and at release. |
| Water bottle | The 58 mm body has a narrower grasp than the tumbler. The corrected forearm follows the tilted bottle and keeps the cap clear. | In the carry sample the closest hand skin was 48 mm from the cap. The maximum error at the five selected pads was 0.80 mm. |
| Paperback | The thumb rests on the cover while the other fingers bear against the lower face. | All five target areas were within 0.9 mm of their intended surfaces in the measured carry. |

## Empty hands and seated support

Once the pelvis has settled, the palm and fingers meet the posed trouser leg. The solver samples the upper surface of each thigh and eases the wrist and knuckles down. On the sofa Ari reclines into the back cushion. On the bed he sits upright on the mattress edge. Independent ray tests use the actual hand skin and the trouser triangles on both sides.

| Settled posture | Right palm | Left palm | Closest right fingertip | Closest left fingertip |
| --- | ---: | ---: | ---: | ---: |
| Sofa | 1.00 mm | −0.25 mm | 3.00 mm | 2.77 mm |
| Bed | 1.00 mm | 1.00 mm | 1.80 mm | 2.80 mm |

Negative clearance indicates a small mesh overlap. Skin pressure, material stiffness and tendon forces are outside these geometry measurements. Fingers can occlude one another in a single view. The private visual comparison includes front, oblique and underside views and an eight-angle orbit of the case grip.

The packaged build passed all 82 checks across four tours in a visible Chrome WebGL 2 tab. [Recorded measurements and tested revision](evidence/object-handling-verification.json)

## Reproduce the checks

Run `node tests/run-all.mjs` with the licensed character installed. It covers physics, the rig and apartment inputs, three fixed display rates, a repeatable variable-rate handling tour and startup failure handling. The variable run also samples twenty finger-bone segments across idle, approach, carry, use and release.

Build with `python3 tools/pack.py`. Open `qa.html?scenario=handling` in the served build for the keyboard-driven WebGL tour. Use `scenario=tumbler`, `scenario=posture` and `scenario=apartment` for the other routes. The results include wrist contours, contact errors, screen alignment, both handoffs and stir clearance. Wrist bend is the angle between elbow-to-wrist and wrist-to-middle-knuckle. The matched captures compare the preceding PR revision `4e7a2e2` with this revision using the same model and actor-facing cameras. The build behind the originally submitted screenshots was unidentified.
