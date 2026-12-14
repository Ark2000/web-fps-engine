# Camera hand-offs

`CameraTransition` moves one Three.js perspective camera from its displayed pose to a live destination. Both the package root and `web-fps-engine/motion` export `CameraPose`, `CameraTransition`, `CameraPoseLike` and `CameraTransitionOptions`. All poses use the same parent coordinate system. FOV is vertical, in degrees. Time is in seconds.

```js
import { CameraPose, CameraTransition } from 'web-fps-engine/motion'

const move = new CameraTransition(camera)
const closeUp = new CameraPose(camera)
closeUp.position.copy(panelEye)
closeUp.quaternion.copy(panelRotation)
closeUp.fov = 52
let focused = false

function setFocus(value) {
  focused = value
  move.start({
    duration: focused ? 0.52 : 0.41,
    path(pose, weight) {
      pose.position.y -= 0.03 * Math.sin(Math.PI * weight)
    },
  })
}

function update(dt, input, elapsed) {
  // Update the controller and rig first. The output camera can double as
  // the destination when the rig supplies a fresh pose on every frame.
  rig.update(dt, input, elapsed)
  if (move.active) move.update(dt, focused ? closeUp : camera)
  else if (focused) closeUp.apply(camera)
  // Now compute pick rays, viewmodel placement and the audio listener.
}
```

Call `start()` **before** the owner change. It snapshots the camera, or the supplied `from` pose, so starting again mid-move reverses or retargets from the current image. The default duration is 0.4 s. Zero commits on the next update. Negative or non-finite durations throw. Use `pause()` and `resume()` to hold or continue a move. A paused update restores the held pose over any rig writes. `cancel()` releases the camera at the displayed pose.

`progress` is elapsed fraction. `weight` applies cubic smoothstep. Each update reads the destination afresh and interpolates position, FOV and orientation. Quaternion interpolation chooses a short initial turn and keeps the turn direction if a moving target drifts across 180°. The optional `path(pose, weight, from, to, progress)` callback runs on intermediate samples. Adjust only `pose`. Endpoints are exact. The caller supplies an unobstructed trajectory and owns input routing. For incompatible spaces, exchange views behind an occluder.

`update(dt, destination)` returns `true` while active. The final update commits the destination and refreshes projection and world matrices before returning `false`. A subsequent idle update leaves the camera untouched. `CameraPose.copy(source)` captures a snapshot, `blend(a, b, weight)` samples an ordinary shortest-arc blend, and `apply(camera)` commits it.

For a keyed timeline, call `SequencePlayer.update(dt)` after the ordinary rig update. `skip()` runs remaining gameplay events once, discards remaining sound and caption cues, and holds the visible playhead while blending back to the live player pose. Use `stop()` for an immediate teardown behind a scene change.
