# Physical interaction

Use `web-fps-engine/items` or the engine root. A scene supplies the geometry, hit tests, player clearance and access rules. WFE owns gesture intent, projection, constrained movement and feedback. These opt-in classes require no HTML controls or automatic game loop.

## Add a sliding part

This example attaches a drawer to an existing WFE `Input`. Bind `use` to `KeyE` and gamepad A, and `gripTrigger` to RT (standard button 7). The caller supplies `pick`. Return a world-space contact on an accessible handle, or `null` for other targets. With a locked pointer or gamepad use the crosshair. With an unlocked pointer, test the actual client coordinates against the canvas.

~~~ts
import { GripInput, LinearTravel, projectTrack, RailStroke } from 'web-fps-engine/items'
import type { Input, LookRates, Vec3Like } from 'web-fps-engine'
import type { PerspectiveCamera } from 'three/webgpu'

export function drawer(
  input: Input,
  camera: PerspectiveCamera,
  pick: (event: PointerEvent | null, centered: boolean) => Vec3Like | null,
) {
  const part = new LinearTravel({ metres: 0.5, pixels: 180, follow: 26 })
  const axis = { x: 1, y: 0, z: 0 }
  const look = { dx: 0, dy: 0 }
  const pan = { dx: 0, dy: 0 }
  let stroke: RailStroke | null = null
  const grip = new GripInput(input, {
    start(source, event, centered) {
      const contact = pick(event, centered)
      if (!contact) return false
      stroke = new RailStroke(part, projectTrack(camera, contact, axis), {
        source, stamp: event?.timeStamp, pixels: source === 'touch' ? 98 : part.pixels,
      })
      return true
    },
    move(dx, dy) { stroke?.move(dx, dy) },
    end(cancel, stamp) {
      stroke?.finish(cancel, stamp)
      stroke = null
    },
  })

  function tick(dt: number, rates: LookRates, gain: number, maxOpening = 1) {
    input.update(dt)
    input.lookRadians(look, rates, gain, undefined, pan)
    grip.padGrip(pan, rates.stick * gain)
    if (stroke) {
      look.dx = look.dy = pan.dx = pan.dy = 0
      stroke.advance(dt)
    } else if ((input.pressed('use') || grip.pressed('use')) && pick(null, true)) {
      part.toggle()
    }
    part.step(dt, 0, maxOpening)
    // Read look and pan for the camera. Use part.value * part.metres as
    // the local offset from the rest position, along the opening axis.
    grip.endFrame()
    input.endFrame()
  }

  function suspend() {
    grip.releaseAll()
    input.releaseAll()
  }
  return { tick, suspend, grip, part, look, pan }
}
~~~

Update the camera matrix before picking. Integrate the sample into the existing frame loop so each input channel is consumed once. One `GripInput` can route to many mechanisms. Pick one target in `start` and keep it until `end`. On scene teardown call `grip.dispose()` before disposing of the corresponding `Input`.

## The interaction contract

| API | Behaviour |
| --- | --- |
| `projectTrack(camera, contact, worldAxis, fallback?)` | Returns a unit `{ axisX, axisY }` for increasing travel. X points right and Y down. Works with perspective or orthographic views fitted to the viewport. End-on tracks default to a downward pull. |
| `new LinearTravel(options, position?)` | Normalized position defaults to 0. `metres` and `pixels` must be positive. `follow` and `assist` are rates per second. `coast` caps a flick's remaining travel, default 0.047. Set it to 0 for precise stops. |
| `part.step(dt, lo = 0, hi = 1)` | Apply fresh collision limits each frame. An obstacle discards excess travel. A newly tighter limit leaves a stationary part in place. Read `value`, signed `velocity` in m/s, smoothed `speed`, `level` in 0–1, `blocked`, and `sound` for this step. Sound events are `slide`, `stop` or `blocked` with a normalized level. |
| `part.toggle()` | A keyboard or accessible tap can command an end stop. A new grip arrests assisted motion at its current position. |
| `new RailStroke(part, direction, options?)` | Fixes the projected direction at contact. Feed relative input to `move(dx, dy)`. Pass player displacement along the opening axis in metres to `walk(distance)`. Use the actual displacement after collision resolution. |
| `stroke.advance(dt, transfer = true)` | Transfer queued input to the traveller before `step`. Pass `false` during a key turn or handoff to buffer motion. On failure cancel the grip. |
| `stroke.finish(cancel?, stamp?, suppressTap?)` | Flushes the last sample even between frames. Returns `tap`, `hold`, `drag` or `cancel`. The first finish wins. A drag never triggers click assist. Cancellation freezes the part. Suppress tap after unlocking a mechanism. |
| `new GripMemory(id, pose, now, options?)` | After a manual release, `resolve(interaction, pose, eye, now)` can recover a moving WFE target. It respects the current hover, distance, enabled state and line of sight. Defaults are 0.72 s, 0.14 m and 0.105 radians. Discard on teleport or overlay changes. Recheck access rules at acquisition. |
| `gripReach(target, shoulder, radius)` | In camera-local coordinates multiply the target by the returned factor to preserve screen alignment within reach. Zero indicates no reachable contact. |

Use seconds for simulation time. Pass the browser's millisecond `timeStamp` for both ends of a pointer gesture. A stationary press shorter than 0.34 seconds can toggle a part. Default movement thresholds are 4 CSS pixels for mouse, 7 for touch and 1.5 for pad. Set `tapAssist: false` for drag-only hardware. Pad assist is off by default.

## Canvas controls, tracking loss and gamepads

A Canvas control can forward `grip.canvasButton(actionName, phase, pointerEvent)`. Claim and capture the pointer at hit time, then forward `down`, `move`, `up` or `cancel` by original pointer ID. Send each event once. Unclaimed pointers pass through to the scene. A Canvas `use` button first tries a centred grip. If declined, combine the Canvas `grip.down(name)` and `grip.pressed(name)` flags with WFE's matching action methods.

The owner ends on release, cancellation, loss of scene capture, pointer unlock, blur or a hidden document. Call `grip.cancelGrip()` when the player walks out of reach. Pair `releaseAll` calls when disabling input. `padGrip` converts continuous pan to physical pixels independently of look gain and inversion. It consumes the pan until the stick returns to neutral. Keep the trigger binding distinct from pause and use actions.

## Rotary controls and levers

Construct one device gesture per pointerdown with the initial client coordinates. Call `move(clientX, clientY)` on movement and once on pointerup. The return value follows the control. Let `moved` consume the following click. Cancelled dials can restore `initial`.

~~~ts
import { DetentedDial, LeverStroke } from 'web-fps-engine/items'

const wheel = new DetentedDial(160, 120, { initial: 3, detentPixels: 18 })
const tuner = new DetentedDial(220, 120, {
  initial: 9, min: 0, max: 20, cx: 160, cy: 120, radius: 60,
  unitsPerRadian: 2, finePerPixel: 0.04,
})
const lever = new LeverStroke(80, 190, { travel: 90, threshold: 0.68 })
~~~

A stepped wheel uses hysteresis around each boundary. Its value can exceed the label range, so wrap it in the host if the digits repeat. A continuous dial turns clockwise from the rim and accepts fine linear motion near the spindle. Crossing the centre resets the reference angle. A lever travels upward by default. Call `lever.release(cancel)` once to request a latch. If the host declines or the throw is incomplete, drive the rebound with `lever.step(dt)` until it returns to zero.

Run `npm run build` and `node --test test/physical-interaction.test.mjs` to verify both package entry points, projection, contact reach, motion, collisions, input ownership and gestures.


For a real Chromium input check, set `CHROME_PATH` to your local browser executable and run `node --test test/physical-interaction.browser.mjs`. It exercises trusted pointer and keyboard input, pointer lock, Canvas gestures, Chromium touch emulation, and a simulated standard gamepad on an isolated canvas.
