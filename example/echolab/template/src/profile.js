// Edit the playable defaults here. Keep the room's physical three digit
// wheels, four piano keys and 88–108 MHz receiver in mind when retuning.
export const PIN = '417'
export const HZ = 94.7
export const NOTES = Object.freeze([1, 3, 2, 1])
export const SIGNAL = { start: 89.4, tolerance: 0.15, dialRadians: 0.453 }
export const PLAYER = {
  walkSpeed: 1.826,
  sprintSpeed: 3.937,
  crouchSpeed: 0.954,
  eye: 1.604,
  crouchEye: 1.06,
  radius: 0.251,
  accel: 10.27,
}
export const CAMERA = {
  eyeHeight: PLAYER.eye,
  crouchEyeHeight: PLAYER.crouchEye,
  crouchSpeed: 10.4,
  bobVertical: 0.038,
  bobLateral: 0.024,
  rollAngle: 1.12,
  stepLength: 0.713,
  walkSpeed: 1.86,
  seed: 417,
  traumaDecay: 1.36,
}
// Resource durations in seconds. Other rates are fractions per second.
export const LIGHT_SECONDS = { battery: 145, scope: 68, fuel: 118 }
export const BODY = {
  sprintCost: 0.155,
  recovery: 0.096,
  safeRecovery: 0.31,
  exhaustedAt: 0.01,
  resumeAt: 0.36,
  darknessCost: 0.032,
  dangerCost: 0.01,
  lightRecovery: 0.038,
  sanityRecovery: 0.16,
  breathCost: 0.172,
  breathRecovery: 0.22,
  gaspSeconds: 2.131,
  pulse: 64,
  stressPulse: 86,
  sprintPulse: 9,
  hallucinationAt: 9.54,
  hallucinationInterval: 6.74,
  investigateAt: 19.28,
}
export const REEL = { graceSeconds: 3.84, escapeThreshold: 4.91 }
export const SAVE = { prefix: 'wfe.echo.07', interval: 17 }
