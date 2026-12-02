# Indoor movement in Ari’s apartment

A reference study of Zizzy’s 2 minute 46 second upload, *Inside Jason’s House in GTA 6 – Full Key Lento Safehouse Tour!*, compared with the playable ProjectAri baseline. The observations below use the video player’s timestamps. The recording shows the body, environment and on-screen controls. It has no synchronized recording of the player’s hands or sticks, so input latency, stick curves, joint forces and the underlying animation technique cannot be measured from it. [Watch the tour](https://www.youtube.com/watch?v=79pcdD3XGl4) · [Ari baseline](https://github.com/kirankolisetti/ProjectAri/commit/18e8ec8fa7254d2dcd964421888c6f4d7fac4797)

## What the player sees and controls

| Moment | What is visible | What it means for Ari |
| --- | --- | --- |
| [0:25–0:31 · Deck to interior](https://www.youtube.com/watch?v=79pcdD3XGl4&t=25s) | Jason faces the closed glass panel at 0:26. It is partway open at 0:27, and at 0:28 a Close prompt sits beside the displaced handle. Inside, he occupies the left of the picture while the dining furniture and passage by the kitchen remain visible ahead. | Keep Ari, the opening and the action target readable at the same time. The door control should follow the moving handle. A wall behind the camera should bring the view closer without an abrupt change of viewpoint. |
| [0:39–0:46 · Bedside and floor stash](https://www.youtube.com/watch?v=79pcdD3XGl4&t=39s) | Rest appears over the mattress and Stash lower in the same view. At 0:42 Jason has turned away from the bed. At 0:45 his hips are down, one knee is raised and his torso leans toward the floor. At 0:46 the open compartment fills the view, with part of his shoulder, arm and shoe still visible. | The same patch of floor serves two intentions. Ari needs to look toward the chosen object, take his last step and lower his weight to an appropriate height. The camera should let the player follow that change. The frames do not resolve an exact hand-to-floorboard contact distance. |
| [0:51–0:59 · Operating the stash](https://www.youtube.com/watch?v=79pcdD3XGl4&t=51s) | The open compartment stays in the room. Amount, Withdraw and Back are available while Jason stays low. By 0:59 the floor is closed again with his hands and shoe still in view. | Starting an action, using an object and leaving it are separate player decisions. A corresponding apartment action could let Ari deliberately set the steel tumbler on a counter, release it after contact and recover from the reach. |
| [1:05–1:14 · Resting and using the phone](https://www.youtube.com/watch?v=79pcdD3XGl4&t=65s) | Jason rests against the pillows with one knee raised and the other leg extended. His eyes are directed down at the handset. Phone, Sleep and Get Up are available from that pose. The closer phone view still shows his hand around the device and the bedroom behind it. | For Ari, sitting on the edge of the mattress and reclining against the pillows deserve different support points. Looking at or using an object should work from the settled pose. The phone itself is unnecessary to test the principle. |
| [1:53–2:05 · Returning to standing](https://www.youtube.com/watch?v=79pcdD3XGl4&t=113s) | There is a bedside close-up in darker light. By 2:05 Jason is upright beside the fan and another contextual control is visible. | For Ari, give the player a clear path back to walking, with both feet available to support his weight and room to stand. The edited footage gives no reliable input-to-standing duration. |
| [2:26–2:39 · Wardrobe and return to the deck](https://www.youtube.com/watch?v=79pcdD3XGl4&t=146s) | The wardrobe view shows Jason from head to shoes with the selected outfit visible. The patterned shirt is still on him when the tour returns to the deck. | Camera framing serves the decision. A wide view helps with a whole-body choice, while a closer view helps with a small object. Building a wardrobe menu can wait until the existing apartment actions feel convincing. |

## What Ari does today

The baseline has a continuous, collision-tested apartment, analog movement, a 52-joint skinned character and distinct sitting, reaching and carrying poses. Walk direction can interrupt an automated approach. Keyboard E and Xbox A activate the nearby action. Once seated, the available action is Stand up. Once holding the tumbler, it is Release. The short approach and fixed-step simulation are good starting points for richer interactions. [Game input, actions and camera](../game.mjs) · [Rig and motion](../character/ari.js) · [Physics](../simulation.mjs)

**Feet.** The original character test checked whether a sole reached the floor. Ari’s body could move forward even as the animation reduced his leg travel at low speed. A foot could consequently pass the floor-height check while sliding in plain sight. The first change gives Ari shorter steps at low speed and matches each supporting leg’s travel to the distance his body covers in that step. His upper body can still move more quietly when he walks slowly.

The new regression check follows one fixed point of the actual skin beneath each midfoot through the middle of the planted part of each step (cycle phase 0.12–0.40). Each run lasts 20 seconds, with 3 seconds to settle. The values are the **largest horizontal drift across both feet and 30, 60 and 120 updates per second**, rounded to centimeters with two decimal places. The acceptance limit is 2 cm. These are measurements of Ari on level ground at a steady speed. Turning, braking, hardware input latency and live GPU frame rate require separate checks. [Reproducible rig test](../character/verify.cjs)

| Walking speed | Original maximum | Corrected maximum |
| --- | ---: | ---: |
| 0.20 m/s | 21.14 cm | 0.10 cm |
| 0.40 m/s | 14.38 cm | 0.21 cm |
| 0.60 m/s | 6.56 cm | 0.32 cm |
| 1.40 m/s | 0.48 cm | 0.48 cm |

![Original and revised Ari walking side by side at 0.40 m/s over a fixed 20 cm grid](slow-walk-comparison.gif)

The three-second comparison uses the same rig, speed, camera and floor grid in both panels. The orange marker stays at the initial midstance location and the green dot follows that same skin vertex. This CPU rendering isolates the motion. The apartment’s WebGL materials and lighting are outside the comparison.

The physics, furnished apartment, gameplay input and character suites all passed after the change. The normal apartment route covered all four rooms, 59 colliders and 11 furniture and fixture actions. The input suite used a simulated controller.

**Hands and doors.** In the baseline, selecting an interior door snapshots the reaching target. The hand extends to that point and the door starts rotating when the gesture timer reaches 0.52 seconds. In a hall-side opening test the distance from the center of the palm to the nearest knob center was 6.8 cm at actuation and 13.9 cm 100 ms later for the bedroom door. For the bathroom door the readings were 6.6 and 13.8 cm. The knobs have roughly a 3.3 cm radius. The growing gap during full reach makes the door appear to move under its own power. [Hinges and knobs](../world/apartment.mjs) · [Gesture timing and target capture](../game.mjs)

**Hips, eyes and camera.** The furniture already supplies seat height, approach position and facing. Ari’s root moves between the approach and seat positions, while the animation bends him into a seated pose. Looking toward the target is strongest during a reach. The third-person camera pulls in against walls, then switches to eye height, hides the body and changes field of view from 56° to 64° at a camera distance under 49 cm. Close doorways are the place to test whether the player loses sight of the handle or Ari’s shoulder. [Seats](../world/living.mjs) · [Motion and camera transitions](../game.mjs)

## One apartment sequence to validate next

Use the existing bedroom doorway. Approach from the hall at low stick deflection, stop on the tile, turn toward the correct side of the knob, open the door, release the knob and walk through. Repeat from the bedroom side, then interrupt the approach and try again. This small route exercises feet, gaze, hand contact, hinge collision, camera clearance and the return of player control.

1. **Approach.** Track horizontal and vertical sole travel through the supporting part of each step at 0.20, 0.40, 0.60 and 1.40 m/s. Compare 30, 60 and 120 updates per second. For turns and stops, mark the last planted toe on the tile and check whether it rotates or slides before the other foot takes weight.
2. **Reach and release.** Identify the near-side knob surface and the palm contact point. Make the hand follow the moving knob until an explicit release. Gate motion on reaching the knob. Test both sides and an obstructed swing. A request during the approach should be cancellable. Once the knob is released, the hinge can continue within its existing collision limits.
3. **Show the action.** Review the last two steps, reach, door sweep and first step over the threshold at full speed and in slow motion. Keep the knob and the working arm visible wherever the geometry permits. Record which frame accepts movement after release and check for doubled actions when the interaction button is held.
4. **Then test the bed.** From each accessible side, have Ari turn, place his feet, sit, settle and stand again. Check that his hips meet the mattress when his feet unload, that he does not sink into the frame, and that he can choose to stand while the room remains visible. Introduce a reclined pose only after this short loop feels right.
