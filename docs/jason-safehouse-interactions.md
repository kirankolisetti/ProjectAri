# Jason’s safehouse tour and Ari’s apartment

Robbin Rams’s *GTA 6 – Jason’s Safehouse Tour* runs 7 minutes 38 seconds. Its clearest reference for Ari is a 17-second sequence from the refrigerator to the bathroom. Jason chooses a bottle, walks away with it, takes a drink at the doorway, lowers it and continues carrying it. The bottle and the hand tell the player what they can do at every stage. [Watch the source](https://www.youtube.com/watch?v=5Z9SMSXWSqM)

## Reading the motion

| Time | What the recording shows | A lesson for Ari |
| --- | --- | --- |
| [0:55–0:56](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=55s) | Fingers descend around a remote resting on wood. The following close view shows the remote in Jason’s hand alongside the lit television. | Show a hand traveling the last few centimeters to a small prop. The television is already lit in these shots, so the footage does not establish when the remote powered it. |
| [2:19](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=139s) | In the doorway Jason brings one hand to the back of his head. His other arm hangs down. | A small one-sided gesture gives an ordinary transition character. In Ari’s home, idle gestures should yield to whatever that hand is carrying. |
| [2:56](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=176s) | Jason bends toward a work area with the drill in one hand and the other hand close to the bit or fastener. The close view makes the hands’ different jobs readable. | Give a free hand its own role when the task needs two hands. A light water tumbler needs only one. |
| [4:15](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=255s) | On the bed, the pillows support Jason’s back, one knee rises higher than the other, and he holds a phone within his line of sight. | Furniture determines which parts of the body bear weight. A sitting pose needs different hand and eye targets when holding an object. |
| [4:32–4:35](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=272s) | Jason leans down to the open refrigerator. A choice of drinks appears beside the shelf. By 4:35 the door is closed, he is upright and the selected bottle is visible in his right hand. | Choosing an object should produce a durable held state. Keep the same object when the player leaves the pickup point. |
| [4:38–4:41](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=278s) | Jason carries the bottle low as he turns into the hall. Drink and Put Down remain available by the bathroom. The camera shows the approaching doorway while he carries it. | Walking, carrying, taking a sip and putting the cup down are distinct decisions. One use of the object should leave the other choices available. |
| [4:43–4:49](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=283s) | The side view reveals the raised right elbow, the tilted bottle neck at the lips and the free left hand down at his side. At 4:45 the bottle is descending in front of his chest. At 4:49 he carries it low beside the washbasin. | Preserve grip through lift, contact and recovery. A steel tumbler has a wide rim, so align its drinking edge with Ari’s lips and choose the tilt for that shape. The visible Put Down prompt establishes the option. The placement path for Ari’s counter is our design. |
| [4:57](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=297s) and [5:42](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=342s) | The mirror view brings the face forward for grooming. The basketball view shows Jason, his hands, the ball and the hoop. | Choose framing by the information a player needs. A profile view lets a tester inspect mouth contact. A wider view lets them judge the approach and the return to walking. |
| [6:55–6:57](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=415s) | Jason faces a closed panel, crosses the threshold with the panel open to one side, then stands inside the workshop. | A door action should finish with a usable passage. These frames establish the body and panel sequence. Knob forces and the instant of finger release are not measurable from this view. |

This creator-uploaded recording shows on-screen prompts, changes of view and edits. It leaves controller latency, stick curves and the underlying animation system unknown. The measurements below come from Ari's game.

## What changed in Ari

Pick up the steel tumbler at the dining table with **E / Xbox A**. Walk into the hall, then press **F / Xbox X** or click **Drink**. Ari lifts the cup from his side, tilts it to his lower lip, lowers it and keeps hold of it. The full movement takes 1.65 seconds. The player can keep walking during the sip. Near the open end of the dining table or the clear section of the kitchen counter, **E / A** sets it down upright. Away from those surfaces the same button releases it under gravity.

![Ari carrying, raising, tipping and lowering the steel tumbler](tumbler-sip-preview.gif)

The preview uses poses recorded through the game's pickup and drink controls. It shows the fitted character mesh and steel tumbler from a separate, CPU-rendered camera angle that keeps the elbow and cup rim visible.

On the bedroom and bathroom doors, Ari now reaches for the knob on his side of the panel. He begins the swing after his hand arrives, follows the moving knob through the start of its arc, then lets go. Opening, closing and approaching from the other room each change which way the hand has to travel.

## How the changes were checked

| Check | Result |
| --- | --- |
| Cup against the fitted face | At full tilt the rim came within 3 mm of Ari’s skinned lower lip, including while walking at 30, 60 and 120 Hz. The rim rose about 58 cm and the tumbler tilted about 40°. |
| Shoulder and elbow in profile | The first pass put the elbow 28 cm above the shoulder even though the rim reached the lip. In the corrected pose the elbow is 9.2 cm below and 28.7 cm in front of the shoulder at full tilt. A regression checks both elbow height and forward placement. |
| Placement and recovery | The cup settled upright on the 76 cm dining table and 90 cm counter and could be picked up again. The input tests also cover pausing mid-sip, holding the drink button, resetting mid-sip and releasing away from a landing area. |
| Palm against a moving door knob | Across both sides of both doors, opening and closing at three update rates, the worst palm-marker to knob-center gap 100 ms into the swing fell from 28.4 cm to 1.8 cm. The check measures the palm marker, so individual fingertip contacts remain a visual judgment. |

Run `node tests/physics.mjs`, `node tests/apartment.mjs` and `node character/verify.cjs` from the repository root. Run `DOOR_TEST_HZ=30 node tests/input.mjs` and repeat with `60` and `120` for the full input/contact check. These runs exercise the production rig, meshes and input handlers with simulated controller input. Physical controller feel and GPU frame pacing need a device session.

To watch the controls exercise the entire routine in a WebGL browser, open the test build and choose **Run tumbler test**, or use `qa.html?scenario=tumbler` on a server running this revision. The route picks up the cup, drinks, returns to the table, sets the cup down and picks it up again. [Browser test instructions](browser-testing.md)
