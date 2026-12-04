# Jason and Ari inside the apartment

Seven of twelve posture checks failed on the original PR head. All twelve passed after the changes in a live Chrome session on macOS. The largest visible difference was at the sofa. Ari had been turning and lowering himself at the same time, dragging an ankle about 44 cm. He now finishes his pivot, plants both feet and leans forward before his hips move back onto the cushion.

[Watch the 40-second side-by-side video](evidence/ari-jason-motion.mp4) · [Chapter player](motion-review.html) · [Ari’s uncut sofa transfer](evidence/sofa-transfer.webm) · [Browser measurements and repeat runs](evidence/live-posture.json)

![Matched frames of Jason and Ari walking, bending and sitting](evidence/ari-jason-postures.jpg)

## Watching the comparison

| Video chapter | Jason’s footage | Ari’s live gameplay |
| --- | --- | --- |
| 0:00 · Walk | Jason turns through the door and walks into the room. His shoulders and arms stay readable in the following camera. [Zizzy, 0:28–0:30](https://www.youtube.com/watch?v=79pcdD3XGl4&t=28s) | Ari turns, takes several steps across the living room and brakes. His pelvis rises as his weight passes over the supporting foot. |
| 0:10 · Carry | Jason comes through the hall with a bottle. The camera follows his upper body into the turn. [Robbin Rams, 4:38–4:40](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=278s) | Ari carries the steel tumbler through the kitchen doorway. The cup stays with his right palm while his left arm continues to swing. |
| 0:18 · Bend | At the floor stash, Jason lowers his hips, inclines his torso and leaves one knee raised. [Zizzy, 0:43–0:46](https://www.youtube.com/watch?v=79pcdD3XGl4&t=43s) | Ari reaches for a tumbler on the kitchen tile. His free palm comes to his thigh, his right hand reaches the cup and his legs lift him back up. Moving during the reach leaves the cup on the floor. |
| 0:29 · Sit | Jason rests against pillows, uses his phone and shifts forward. One knee starts higher than the other. [Robbin Rams, 4:14–4:16](https://www.youtube.com/watch?v=5Z9SMSXWSqM&t=254s) | Ari pivots, lowers himself onto the mattress edge with both feet on the tile, then stands. The cup remains in his hand. A pillow-supported recline is a separate pose that Ari still lacks. |

Each pair plays at recorded speed and then at half speed. The reference images come from short excerpts of the two creator uploads, sampled at their player timestamps at 6 or 12 frames per second. The right panel comes from a separate passing recording run of the packaged game. Corresponding moments are lined up by the visible action. A label identifies a held frame when one excerpt starts later or ends earlier.

## Measured changes in Ari

The two live measurement runs used the same route, keyboard controls and camera settings with recording disabled. The original gameplay at commit `1e035cd` ran with the same read-only joint sampler. Values below describe Ari’s rig. Jason’s footage supplies the visual reference.

| Measurement | Original | Revised |
| --- | ---: | ---: |
| Pelvis height in midstance relative to double support | 1.67 cm lower | 2.37 cm higher |
| Lateral shift toward the supporting leg | 0.33 cm | 2.12 cm |
| Peak upward pelvis speed when cancelling a floor reach | 10.15 m/s | 1.45 m/s |
| Free palm to thigh centerline at floor pickup | 12.75 cm | 5.63 cm |
| Reaching palm to cup center at first observed held frame | 3.12 cm | 2.74 cm |
| Turn still to complete when sofa descent began | 83.05° | 0.00° |
| Largest ankle displacement during sofa sit and rise | 43.97 cm | 0.05 cm |
| Forward trunk hinge during sofa transfer | 2.38° | 24.43° |
| Largest ankle displacement during bed sit and rise | 29.47 cm | 0.00 cm at displayed precision |
| First-person eye rise / neck rise on standing from bed | 40.00 / 20.34 cm | 23.25 / 23.26 cm |

The seat test measures the largest horizontal distance of either ankle joint from its position before descent, through the first standing frames. The floor test samples the palm, the cup center and the line between hip and knee. It measures proximity. Pressure, upholstery compression and finger contact forces require separate measurements.

The live four-room tour passed all 21 checks, including drinking while seated, using both doors with an occupied hand, placing the cup on granite and returning to spawn. The local gameplay and physics suites also passed at simulated 30, 60 and 120 updates per second. The test driver sent keyboard events. Physical controller response and player preference remain unmeasured.

## Repeat the test

Build the project with its licensed character file and serve the generated `dist` directory. Open `qa.html?scenario=posture` for the current 16 checks or append `&record=1` for downloadable walking, carrying, bending, sofa and bed clips. Open `motion-review.html` to watch the chaptered comparison. Run `node tests/run-all.mjs` for the complete local suite. [Current Ari reference and movement results](ari-likeness-motion.md)
