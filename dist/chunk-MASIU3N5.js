import {
  clamp,
  damp
} from "./chunk-SDDOPDKJ.js";

// src/motion/CameraRig.ts
import * as THREE from "three/webgpu";
var DEG = Math.PI / 180;
var TAU = Math.PI * 2;
var Spring = class {
  value;
  velocity = 0;
  target;
  /** Angular frequency ω (rad/s). */
  frequency;
  /** Damping ratio ζ (1 = critical). */
  damping;
  constructor(value = 0, frequency = 14, damping = 1) {
    this.value = value;
    this.target = value;
    this.frequency = frequency;
    this.damping = damping;
  }
  update(dt) {
    const w = this.frequency;
    const z = this.damping;
    let rem = Math.min(dt, 0.1);
    while (rem > 1e-6) {
      const h = Math.min(rem, 1 / 240);
      const a = -w * w * (this.value - this.target) - 2 * z * w * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
      rem -= h;
    }
    return this.value;
  }
  /** Velocity impulse that yields a peak displacement ≈ `amount` for a critically damped spring. */
  kick(amount) {
    this.velocity += amount * this.frequency * Math.E;
  }
  reset(v = this.target) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }
  get settled() {
    return Math.abs(this.value - this.target) < 1e-4 && Math.abs(this.velocity) < 1e-3;
  }
};
var _right = new THREE.Vector3();
var _euler = new THREE.Euler(0, 0, 0, "YXZ");
var CameraRig = class {
  camera;
  state;
  tune;
  onFootstep;
  onLand;
  // Angular springs (degrees) + positional springs (m) + fov spring (deg).
  punchPitch = new Spring(0, 11, 0.75);
  punchYaw = new Spring(0, 11, 0.75);
  punchRoll = new Spring(0, 11, 0.75);
  punchPos = new Spring(0, 16, 0.85);
  fovKick = new Spring(0, 9, 0.9);
  zoom = new Spring(0, 10, 1);
  land = new Spring(0, 9, 0.62);
  lookTarget = null;
  lookWeight = 0;
  lookSpeed = 3;
  lookBlend = 0;
  lookYaw = 0;
  lookPitch = 0;
  prevY = NaN;
  airVy = 0;
  wasGrounded = true;
  stepIndex = -1;
  seeds;
  lastFov = -1;
  constructor(camera, o = {}) {
    this.camera = camera;
    this.tune = {
      eyeHeight: o.eyeHeight ?? 1.6,
      crouchEyeHeight: o.crouchEyeHeight ?? 1.04,
      crouchSpeed: o.crouchSpeed ?? 12,
      fov: o.fov ?? camera.fov,
      stepLength: o.stepLength ?? 0.78,
      bobVertical: o.bobVertical ?? 0.032,
      bobLateral: o.bobLateral ?? 0.022,
      walkSpeed: o.walkSpeed ?? 2.3,
      rollAngle: o.rollAngle ?? 1.2,
      rollSpeed: o.rollSpeed ?? 3.8,
      landDip: o.landDip ?? 0.022,
      maxLandDip: o.maxLandDip ?? 0.16,
      landThreshold: o.landThreshold ?? 2.2,
      shakeAngles: o.shakeAngles ?? [2.6, 2.6, 3.5],
      shakeOffset: o.shakeOffset ?? 0.045,
      traumaDecay: o.traumaDecay ?? 0.9,
      motionScale: o.motionScale ?? 1
    };
    this.onFootstep = o.onFootstep;
    this.onLand = o.onLand;
    const s = (o.seed ?? 7) * 0.618034;
    this.seeds = [s * 13.1, s * 7.7, s * 3.3, s * 17.9, s * 5.1, s * 11.3];
    this.state = {
      eyeHeight: this.tune.eyeHeight,
      bobPhase: 0,
      bobWeight: 0,
      bobX: 0,
      bobY: 0,
      roll: 0,
      trauma: 0,
      landOffset: 0,
      speed: 0,
      footsteps: 0,
      grounded: true,
      fov: this.tune.fov
    };
  }
  /** Additive view punch in degrees (Source `ViewPunch`); optional FOV kick in degrees. */
  punch(pitch, yaw = 0, roll = 0, fovKick = 0) {
    this.punchPitch.kick(pitch);
    this.punchYaw.kick(yaw);
    this.punchRoll.kick(roll);
    if (fovKick) this.fovKick.kick(fovKick);
  }
  /** Positional kick along camera-down (m) — e.g. heavy door slam rattling the view. */
  jolt(amount) {
    this.punchPos.kick(amount);
  }
  /** Add shake trauma (0..1, accumulates & clamps). Shake strength is trauma². */
  addTrauma(amount) {
    this.state.trauma = Math.min(1, Math.max(0, this.state.trauma + amount));
  }
  /** Spring zoom by `fovDelta` degrees (negative = zoom in). 0 releases. */
  setZoom(fovDelta, frequency) {
    this.zoom.target = fovDelta;
    if (frequency) this.zoom.frequency = frequency;
  }
  /** Soft attention pull toward a world point (weight 0..1 of the full angle). `null` releases. */
  lookAt(target, weight = 0.35, speed = 3) {
    if (!target) {
      this.lookWeight = 0;
      this.lookSpeed = speed;
      return;
    }
    if (!this.lookTarget) this.lookTarget = new THREE.Vector3();
    this.lookTarget.set(target.x, target.y, target.z);
    this.lookWeight = weight;
    this.lookSpeed = speed;
  }
  /** Trigger a landing explicitly (when the game knows the fall speed). */
  landed(fallSpeed) {
    const t = this.tune;
    const dip = Math.min(t.maxLandDip, fallSpeed * t.landDip);
    this.land.kick(-dip);
    if (fallSpeed > 5) this.punch(Math.min(4, fallSpeed * 0.35), 0, 0);
    this.onLand?.(fallSpeed);
  }
  /** Reset transient motion (teleports, cutscene exit). */
  reset() {
    this.punchPitch.reset(0);
    this.punchYaw.reset(0);
    this.punchRoll.reset(0);
    this.punchPos.reset(0);
    this.fovKick.reset(0);
    this.land.reset(0);
    this.state.trauma = 0;
    this.state.bobWeight = 0;
    this.stepIndex = Math.floor((this.state.bobPhase - Math.PI / 2) / Math.PI);
    this.lastFov = -1;
    this.prevY = NaN;
  }
  update(dt, input, elapsed = 0, gait) {
    const t = this.tune;
    const s = this.state;
    const ms = t.motionScale;
    const step = Math.max(0, Math.min(dt, 0.1));
    let vy = input.vy;
    if (vy === void 0) vy = Number.isNaN(this.prevY) || step <= 0 ? 0 : (input.y - this.prevY) / step;
    this.prevY = input.y;
    const grounded = input.grounded ?? vy > -1.2;
    if (!grounded) this.airVy = Math.min(this.airVy, vy);
    if (grounded && !this.wasGrounded) {
      const fall = -this.airVy;
      if (fall >= t.landThreshold) this.landed(fall);
      this.airVy = 0;
    }
    this.wasGrounded = grounded;
    s.grounded = grounded;
    const cy = Math.cos(input.yaw);
    const sy = Math.sin(input.yaw);
    _right.set(cy, 0, -sy);
    if (gait) {
      s.eyeHeight = gait.eyeHeight;
      s.speed = Math.hypot(input.vx, input.vz);
      s.bobPhase = gait.bobPhase;
      s.bobWeight = gait.bobWeight;
      s.bobX = gait.bobX * ms;
      s.bobY = gait.bobY * ms;
      s.roll = gait.roll * ms;
      this.stepIndex = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI);
    } else {
      const eyeTarget = input.crouch ? t.crouchEyeHeight : t.eyeHeight;
      s.eyeHeight += (eyeTarget - s.eyeHeight) * (1 - Math.exp(-t.crouchSpeed * step));
      const speed = Math.hypot(input.vx, input.vz);
      s.speed = speed;
      const moving = grounded && speed > 0.15;
      const weightTarget = moving ? Math.min(1.4, speed / t.walkSpeed) : 0;
      s.bobWeight += (weightTarget - s.bobWeight) * (1 - Math.exp(-8 * step));
      if (moving) {
        const stride = t.stepLength * (input.sprint ? 1.25 : input.crouch ? 0.75 : 1);
        s.bobPhase += speed * step / stride * Math.PI;
        const idx = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI);
        if (idx > this.stepIndex) {
          this.stepIndex = idx;
          s.footsteps++;
          this.onFootstep?.((idx & 1) === 0 ? "right" : "left", speed);
        }
      } else {
        this.stepIndex = Math.floor((s.bobPhase - Math.PI / 2) / Math.PI);
      }
      s.bobX = Math.sin(s.bobPhase) * t.bobLateral * s.bobWeight * ms;
      s.bobY = (Math.cos(2 * s.bobPhase) - 1) * 0.5 * t.bobVertical * s.bobWeight * ms;
      const side = input.vx * _right.x + input.vz * _right.z;
      const rollTarget = -Math.sign(side) * Math.min(1, Math.abs(side) / t.rollSpeed) * t.rollAngle * DEG * ms;
      s.roll += (rollTarget - s.roll) * (1 - Math.exp(-10 * step));
    }
    this.punchPitch.update(step);
    this.punchYaw.update(step);
    this.punchRoll.update(step);
    this.punchPos.update(step);
    this.fovKick.update(step);
    this.zoom.update(step);
    s.landOffset = this.land.update(step);
    s.trauma = Math.max(0, s.trauma - t.traumaDecay * step);
    const shake = s.trauma * s.trauma * ms;
    let shP = 0;
    let shY = 0;
    let shR = 0;
    let shX = 0;
    let shZ = 0;
    if (shake > 0) {
      const k = this.seeds;
      const tt = elapsed * 23;
      shP = noise1(tt + k[0]) * t.shakeAngles[0] * DEG * shake;
      shY = noise1(tt + k[1]) * t.shakeAngles[1] * DEG * shake;
      shR = noise1(tt + k[2]) * t.shakeAngles[2] * DEG * shake;
      shX = noise1(tt + k[3]) * t.shakeOffset * shake;
      shZ = noise1(tt + k[4]) * t.shakeOffset * shake;
    }
    const eyeY = input.y + s.eyeHeight;
    if (this.lookTarget && this.lookWeight > 0) {
      const dx = this.lookTarget.x - input.x;
      const dy = this.lookTarget.y - eyeY;
      const dz = this.lookTarget.z - input.z;
      const yawTo = Math.atan2(-dx, -dz);
      const pitchTo = Math.atan2(dy, Math.hypot(dx, dz));
      this.lookYaw = wrap(yawTo - input.yaw);
      this.lookPitch = pitchTo - input.pitch;
    }
    const lw = this.lookTarget ? this.lookWeight : 0;
    this.lookBlend += (lw - this.lookBlend) * (1 - Math.exp(-this.lookSpeed * step));
    if (this.lookBlend < 1e-4 && lw === 0) this.lookTarget = null;
    const cam = this.camera;
    const lateral = s.bobX + shX;
    const impulse = gait ? ms : 1;
    const down = this.punchPos.value * impulse;
    const depth = shZ - (gait?.forward ?? 0) * ms;
    cam.position.set(
      input.x + _right.x * lateral + depth * sy,
      eyeY + s.bobY + s.landOffset * impulse - down,
      input.z + _right.z * lateral + depth * cy
    );
    const pitchBob = gait ? gait.pitch * ms : Math.sin(2 * s.bobPhase + 0.6) * 25e-4 * s.bobWeight * ms;
    _euler.set(
      input.pitch + this.lookPitch * this.lookBlend + this.punchPitch.value * DEG * impulse + shP + pitchBob,
      input.yaw + this.lookYaw * this.lookBlend + this.punchYaw.value * DEG * impulse + shY + (gait?.yaw ?? 0) * ms,
      s.roll + this.punchRoll.value * DEG * impulse + shR,
      "YXZ"
    );
    cam.quaternion.setFromEuler(_euler);
    const fov = (input.fov ?? t.fov) + this.zoom.value + this.fovKick.value * impulse;
    s.fov = fov;
    if (Math.abs(fov - this.lastFov) > 1e-3 || Math.abs(cam.fov - fov) > 1e-3) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      this.lastFov = fov;
    }
    cam.updateMatrixWorld();
  }
};
function noise1(t) {
  return (Math.sin(t * 1) * 0.5 + Math.sin(t * 2.31 + 1.7) * 0.3 + Math.sin(t * 4.79 + 4.1) * 0.2) / 1;
}
function wrap(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

// src/motion/BodyCamera.ts
var BODY_CAMERA = Object.freeze({
  eye: 1.58,
  crouchEye: 1.01,
  radius: 0.255,
  walkSpeed: 1.48,
  sprintSpeed: 2.67,
  crouchSpeed: 0.78,
  fov: 74,
  sprintFov: 74,
  zoomFov: 49.5,
  zoomSpeed: 1.04,
  minPitch: -1.41,
  maxPitch: 1.41
});
function bodyCameraInput(width, height) {
  const side = Math.max(1, Math.min(width, height));
  return {
    mouse: 215e-5,
    drag: 34e-4,
    touch: 2.7 / Math.max(320, side),
    horizontal: 1.82,
    vertical: 1.34,
    stick: 2.02,
    radius: clamp(side * 0.14, 38, 78),
    deadzone: 0.085,
    fov: height > width ? 83 : BODY_CAMERA.fov
  };
}
var PI = Math.PI;
var finite = (n) => Number.isFinite(n) ? n : 0;
var smooth = (t) => t * t * (3 - 2 * t);
var duration = (s) => clamp(finite(s), 0, 0.1);
var BodyCamera = class {
  constructor(controller, rig, o = {}) {
    this.controller = controller;
    this.rig = rig;
    this.tune = {
      lookResponse: o.lookResponse ?? 65,
      startResponse: o.startResponse ?? 10.4,
      // Closed-form travel includes the fractional braking interval that
      // disappears with an end-of-frame velocity sample.
      brakeResponse: o.brakeResponse ?? 13.55,
      postureResponse: o.postureResponse ?? 10,
      sway: o.sway ?? 1,
      seed: o.seed ?? 37
    };
    this.reset();
  }
  controller;
  rig;
  tune;
  gait = {
    eyeHeight: 0,
    bobPhase: 0,
    bobWeight: 0,
    bobX: 0,
    bobY: 0,
    forward: 0,
    pitch: 0,
    yaw: 0,
    roll: 0
  };
  /** Actual sight rotation for first-person arms, in radians this frame. */
  look = { dx: 0, dy: 0 };
  /** Smoothed, not Boolean. Useful for mixing posture-specific audio. */
  posture = 0;
  exertion = 0;
  distance = 0;
  speed = 0;
  clock = 0;
  stride = 0;
  phase = 0;
  floor = 0;
  grade = 0;
  lean = 0;
  headSpeed = 0;
  yawDebt = 0;
  pitchDebt = 0;
  respiration = 0;
  air = 1;
  pulse = 0;
  heel = new Spring(0, 47, 0.41);
  tilt = new Spring(0, 17, 0.9);
  /** Forget pending input on focus loss. The pose stays frozen while the
   * overlay is open. Resuming never plays buffered mouse travel. */
  stop() {
    const s = this.controller.state;
    this.yawDebt = this.pitchDebt = this.look.dx = this.look.dy = 0;
    s.vx = s.vz = 0;
    s.moving = s.sprint = s.step = false;
  }
  reset() {
    const { state: s, tune } = this.controller;
    this.stop();
    this.rig.reset();
    this.clock = this.distance = this.stride = this.lean = this.grade = 0;
    this.headSpeed = this.speed = this.exertion = this.respiration = this.pulse = 0;
    this.floor = s.y;
    this.phase = 0.45;
    this.air = 1;
    this.posture = s.crouch ? 1 : 0;
    this.heel.reset(0);
    this.tilt.reset(0);
    s.eyeHeight = s.crouch ? tune.crouchEye : tune.eye;
    s.bob = 0;
    s.pace = this.phase * PI;
    this.rig.state.footsteps = 0;
    this.gait.eyeHeight = s.eyeHeight;
    this.sample();
  }
  update(dt, input, signals) {
    if (!(dt > 0 && Number.isFinite(dt))) return;
    this.advance(dt, input, signals);
    this.pose(dt);
  }
  advance(dt, input, signals) {
    const seconds = duration(dt);
    if (!seconds) return;
    const { state: s, tune: t } = this.controller;
    const a = this.tune;
    this.controller.world.resolveCircle(s, t.radius, s.y + 0.12, s.y + s.eyeHeight + 0.14, t.mask);
    const yaw = s.yaw, pitch = s.pitch;
    this.yawDebt += finite(input.lookDx);
    const limit = clamp(s.pitch - this.pitchDebt - finite(input.lookDy), t.minPitch, t.maxPitch);
    this.pitchDebt = s.pitch - limit;
    s.crouch = input.crouch;
    const length = Math.hypot(input.forward, input.right);
    const scale = 1 / Math.max(1, length);
    s.sprint = !!input.sprint && !s.crouch && !input.zoom && length > 0.05;
    const pace = input.zoom ? t.zoomSpeed : s.sprint ? t.sprintSpeed : t.walkSpeed;
    const response = Math.max(1e-3, length > 1e-3 ? a.startResponse : a.brakeResponse);
    s.step = false;
    const count = Math.ceil(seconds * 180 - 1e-9) || 1;
    const h = seconds / count;
    const kh = Math.max(1e-3, a.lookResponse) * h;
    const catchUp = -Math.expm1(-kh);
    const panBlend = 1 - 0.75 * catchUp / kh;
    const panX = finite(signals?.pan?.dx ?? 0) / count;
    const panY = finite(signals?.pan?.dy ?? 0) / count;
    const blend = -Math.expm1(-response * h);
    const stress = clamp(signals?.stress ?? 0);
    for (let n = 0; n < count; n++) {
      const pitchTarget = s.pitch - this.pitchDebt;
      const tilt = panY ? pitchTarget - clamp(pitchTarget - panY, t.minPitch, t.maxPitch) : 0;
      const dx = this.yawDebt * catchUp + panX * panBlend;
      const dy = this.pitchDebt * catchUp + tilt * panBlend;
      s.yaw -= dx;
      s.pitch -= dy;
      this.yawDebt += panX - dx;
      this.pitchDebt += tilt - dy;
      this.posture = damp(this.posture, s.crouch ? 1 : 0, a.postureResponse, h);
      const lower = smooth(this.posture);
      s.eyeHeight = t.eye + lower * (t.crouchEye - t.eye);
      const drive = (pace + this.posture * (t.crouchSpeed - pace)) * scale;
      const cos = Math.cos(s.yaw), sin = Math.sin(s.yaw);
      const wantX = drive * (input.right * cos - input.forward * sin);
      const wantZ = -drive * (input.forward * cos + input.right * sin);
      const x = s.x, z = s.z, y = s.y;
      const dvx = (wantX - s.vx) * blend, dvz = (wantZ - s.vz) * blend;
      const travelX = h * wantX - dvx / response;
      const travelZ = h * wantZ - dvz / response;
      this.controller.world.move(s, travelX, travelZ, t.radius, s.eyeHeight + 0.14, t.mask);
      const stepX = s.x - x, stepZ = s.z - z;
      const hitX = Math.abs(stepX - travelX) > 1e-8;
      const hitZ = Math.abs(stepZ - travelZ) > 1e-8;
      const length2 = stepX * stepX + stepZ * stepZ;
      const fraction = hitX || hitZ ? length2 > 1e-16 ? clamp((stepX * travelX + stepZ * travelZ) / length2) : 0 : 1;
      const vx = stepX * fraction / h, vz = stepZ * fraction / h;
      s.vx = hitX ? vx : s.vx + dvx;
      s.vz = hitZ ? vz : s.vz + dvz;
      this.integrate(
        h,
        -dx / h,
        -vx * sin - vz * cos,
        vx * cos - vz * sin,
        (s.y - y) / h,
        stress,
        !!signals?.holdBreath
      );
    }
    this.look.dx = yaw - s.yaw;
    this.look.dy = pitch - s.pitch;
    s.moving = Math.hypot(s.vx, s.vz) > 0.03;
    s.fov = damp(s.fov, input.zoom ? t.zoomFov : s.sprint && s.moving ? t.sprintFov : t.fov, 10, seconds);
    this.sample();
  }
  integrate(h, turn, longitudinal, across, rise, stress, hold) {
    const s = this.controller.state;
    this.clock += h;
    const v = Math.hypot(longitudinal, across);
    this.distance += v * h;
    this.speed = damp(this.speed, v, 14, h);
    this.floor = damp(this.floor, s.y, 24, h);
    this.grade = damp(this.grade, clamp(rise, -0.58, 0.58), 6.5, h);
    this.headSpeed = damp(this.headSpeed, longitudinal, 8.4, h);
    this.tilt.target = clamp((this.headSpeed - longitudinal) * 0.015, -0.026, 0.026);
    this.tilt.update(h);
    const bank = clamp(turn * 59e-4 - across * 874e-5, -0.028, 0.028);
    this.lean = damp(this.lean, bank, 9.5, h);
    const load = clamp(v * 0.264 + Math.max(0, this.grade) + stress * 0.57);
    this.exertion = damp(this.exertion, load, load > this.exertion ? 0.49 : 0.15, h);
    this.air = damp(this.air, hold ? 0.025 : 1, hold ? 9 : 4, h);
    this.pulse = damp(this.pulse, stress, 3, h);
    this.respiration += (1.36 + 1.12 * this.exertion + 1.58 * this.pulse) * h;
    const reach = 0.732 + clamp(v - 1.48, -1.48, 1.85) * 0.168;
    const irregularity = 1 + 0.055 * noise1(this.tune.seed + this.stride * 2.73);
    const step = reach * (1 - this.posture * 0.14) * irregularity;
    this.phase += v * h / step;
    if (this.phase >= 1) {
      this.phase -= 1;
      this.stride++;
      s.step = true;
      this.rig.state.footsteps++;
      this.heel.kick(-206e-5 * (1 + 0.18 * noise1(this.stride * 4.21)));
      this.rig.onFootstep?.(this.stride % 2 ? "left" : "right", v);
    }
    this.heel.update(h);
  }
  sample() {
    const g = this.gait, s = this.controller.state;
    const phase = PI * (this.stride + this.phase);
    const v = this.speed;
    const seconds = this.clock;
    const texture = 1 + 0.078 * noise1(0.54 * phase + this.tune.seed);
    const strength = Math.min(1, v / 0.626) * (0.5 + 0.337 * Math.min(4, v));
    const weight = strength * (1 - 0.46 * this.posture) * texture * this.tune.sway;
    const phaseAir = this.respiration + 0.143 * Math.sin(0.87 * seconds);
    const breath = this.air * (1 + 0.32 * this.exertion + this.pulse * 1.12) * (Math.sin(phaseAir) + 0.24 * Math.sin(2 * phaseAir - 0.32 * Math.sin(seconds * 0.53)));
    const swing = Math.sin(phase + 0.23);
    const load = Math.cos(phase * 2 - 0.48);
    const foot = this.heel.value;
    g.eyeHeight = s.eyeHeight + this.floor - s.y;
    g.bobPhase = s.pace = phase;
    g.bobWeight = s.bob = weight;
    g.bobX = weight * (0.02297 * swing + 215e-5 * Math.sin(3 * phase + 0.26));
    g.bobY = weight * (-0.021 * load + foot + 22e-4 * swing) + 507e-5 * breath;
    g.forward = 0.046 * this.posture;
    g.yaw = weight * (571e-5 * Math.sin(phase - 0.587) + 169e-5 * Math.sin(phase * 2)) + 256e-5 * noise1(seconds * 1.074) * Math.min(1, seconds * 3);
    g.pitch = this.tilt.value + 0.044 * this.grade + 158e-5 * breath + 31e-5 * Math.sin(seconds * 8.53) + weight * (429e-5 * Math.sin(2 * phase - 0.18) + foot + 15e-4 * swing);
    g.roll = this.lean + weight * (0.01177 * Math.sin(phase - 0.23) + 231e-5 * load) + 218e-5 * noise1(seconds * 0.928) * Math.min(1, seconds * 3);
  }
  /** Apply gameplay impulses and focus after computing the gait. Apply any
   * scripted sequence after this method and use the final camera for picks. */
  pose(dt, elapsed = this.clock) {
    const { state: s, world, tune } = this.controller;
    const camera = this.rig.camera;
    this.rig.update(duration(dt), s, elapsed, this.gait);
    if (world.resolveCircle(camera.position, tune.radius, s.y + 0.12, s.y + s.eyeHeight + 0.14, tune.mask)) {
      camera.updateMatrixWorld();
    }
  }
};

// src/motion/ViewModel.ts
import * as THREE2 from "three/webgpu";
var ViewModel = class {
  /** Attach to the camera: `camera.add(viewModel.root)`. */
  root = new THREE2.Group();
  /** Inner pivot that receives sway/bob/equip transforms; held models are parented here. */
  pivot = new THREE2.Group();
  offset;
  sway;
  maxSway;
  bob;
  bobPhaseOffset;
  motionScale;
  state = "holstered";
  model = null;
  swayYaw = new Spring(0, 10, 0.7);
  swayPitch = new Spring(0, 10, 0.7);
  swayRoll = new Spring(0, 8, 0.6);
  /** 1 = fully lowered (holstered), 0 = raised. */
  lower = new Spring(1, 9, 1);
  kickBack = new Spring(0, 18, 0.55);
  kickPitch = new Spring(0, 15, 0.5);
  ownPhase = 0;
  sprintBlend = 0;
  onHolstered = null;
  pendingModel = void 0;
  constructor(o = {}) {
    this.offset = new THREE2.Vector3(o.offset?.x ?? 0.24, o.offset?.y ?? -0.22, o.offset?.z ?? -0.42);
    this.sway = o.sway ?? 1;
    this.maxSway = o.maxSway ?? 0.09;
    this.bob = o.bob ?? 1;
    this.bobPhaseOffset = o.bobPhaseOffset ?? 0.65;
    this.motionScale = o.motionScale ?? 1;
    this.lower.frequency = o.equipFrequency ?? 9;
    this.lower.reset(1);
    this.root.name = "viewmodel";
    this.pivot.name = "viewmodel:pivot";
    this.root.add(this.pivot);
    this.root.visible = false;
  }
  /** Reset secondary motion on a teleport or a replay boundary. Keep the
   * mounted model, discard any pending swap and deferred holster callback. */
  reset(raised = false) {
    this.ownPhase = this.sprintBlend = 0;
    this.onHolstered = null;
    this.pendingModel = void 0;
    this.swayYaw.reset(0);
    this.swayPitch.reset(0);
    this.swayRoll.reset(0);
    this.kickBack.reset(0);
    this.kickPitch.reset(0);
    this.lower.reset(raised ? 0 : 1);
    this.state = raised ? "ready" : "holstered";
    this.root.visible = raised;
    this.update(0);
  }
  /** Set the held model without animation. */
  setModel(obj) {
    if (this.model) this.pivot.remove(this.model);
    this.model = obj;
    if (obj) this.pivot.add(obj);
  }
  /** Raise (optionally swapping to a new model; holsters the current one first if needed). */
  equip(obj) {
    if (obj !== void 0 && obj !== this.model && this.state !== "holstered") {
      this.pendingModel = obj;
      this.holster(() => {
        const m = this.pendingModel;
        this.pendingModel = void 0;
        if (m !== void 0) this.equip(m);
      });
      return;
    }
    if (obj !== void 0) this.setModel(obj);
    this.root.visible = true;
    this.state = "equipping";
    this.lower.target = 0;
    this.onHolstered = null;
  }
  holster(onDone) {
    if (this.state === "holstered") {
      onDone?.();
      return;
    }
    this.state = "holstering";
    this.lower.target = 1;
    this.onHolstered = onDone ?? null;
  }
  /** Short recoil/press animation (pressing a button, swiping a card, clicking the flashlight). */
  useImpulse(strength = 1) {
    this.kickBack.kick(0.035 * strength);
    this.kickPitch.kick(0.12 * strength);
  }
  get isReady() {
    return this.state === "ready";
  }
  update(dt, i = {}) {
    const ms = this.motionScale;
    const step = Math.max(0, Math.min(dt, 0.1));
    const lim = this.maxSway;
    const sx = clampAbs((i.lookDx ?? 0) * 2.2 * this.sway, lim);
    const sy = clampAbs((i.lookDy ?? 0) * 2.2 * this.sway, lim);
    this.swayYaw.target = sx * ms;
    this.swayPitch.target = sy * ms;
    this.swayRoll.target = sx * 0.8 * ms;
    this.swayYaw.update(step);
    this.swayPitch.update(step);
    this.swayRoll.update(step);
    this.lower.update(step);
    this.kickBack.update(step);
    this.kickPitch.update(step);
    const speed = i.speed ?? 0;
    let phase;
    if (i.bobPhase !== void 0) phase = i.bobPhase;
    else {
      this.ownPhase += speed * step / 0.78 * Math.PI;
      phase = this.ownPhase;
    }
    const w = (i.bobWeight ?? Math.min(1.4, speed / 2.3)) * this.bob * ms;
    const p = phase + this.bobPhaseOffset;
    const bx = Math.sin(p) * 0.012 * w;
    const by = (Math.cos(2 * p) - 1) * 0.5 * 0.014 * w;
    this.sprintBlend += ((i.sprint ? 1 : 0) - this.sprintBlend) * (1 - Math.exp(-8 * step));
    const low = this.lower.value;
    const pv = this.pivot;
    pv.position.set(
      this.offset.x + bx + this.swayYaw.value * 0.18 - this.sprintBlend * 0.05,
      this.offset.y + by - this.swayPitch.value * 0.12 - low * 0.38 - (i.crouch ? 0.01 : 0) - this.sprintBlend * 0.04,
      this.offset.z + this.kickBack.value + low * 0.08
    );
    pv.rotation.set(
      this.swayPitch.value + this.kickPitch.value - low * 0.7 - this.sprintBlend * 0.25,
      this.swayYaw.value + this.sprintBlend * 0.35,
      this.swayRoll.value + bx * 1.5,
      "YXZ"
    );
    if (this.state === "equipping" && low < 0.02) this.state = "ready";
    if (this.state === "holstering" && low > 0.96) {
      this.state = "holstered";
      this.root.visible = false;
      const cb = this.onHolstered;
      this.onHolstered = null;
      cb?.();
    }
  }
};
function clampAbs(v, m) {
  return v > m ? m : v < -m ? -m : v;
}

// src/motion/CameraTransition.ts
import { Quaternion, Vector3 as Vector33 } from "three/webgpu";
var CameraPose = class {
  position = new Vector33();
  quaternion = new Quaternion();
  fov = 60;
  constructor(source) {
    if (source) this.copy(source);
  }
  copy(source) {
    this.position.copy(source.position);
    this.quaternion.copy(source.quaternion);
    this.fov = source.fov;
    return this;
  }
  blend(from, to, weight) {
    this.position.lerpVectors(from.position, to.position, weight);
    this.quaternion.slerpQuaternions(from.quaternion, to.quaternion, weight);
    this.fov = from.fov + (to.fov - from.fov) * weight;
    return this;
  }
  /** Commit before doing screen-space picking, audio or viewmodel updates. */
  apply(camera) {
    camera.position.copy(this.position);
    camera.quaternion.copy(this.quaternion);
    camera.fov = this.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
};
var CameraTransition = class {
  constructor(camera) {
    this.camera = camera;
  }
  camera;
  source = new CameraPose();
  pose = new CameraPose();
  lastTurn = new Quaternion();
  halfway = new Quaternion();
  path;
  elapsed = 0;
  duration = 0;
  running = false;
  paused = false;
  fraction = 1;
  get active() {
    return this.running;
  }
  get progress() {
    return this.fraction;
  }
  get weight() {
    const t = this.fraction;
    return t * t * (3 - 2 * t);
  }
  /** Replaces any previous motion, including a paused one. */
  start({ duration: duration2 = 0.4, from = this.camera, path } = {}) {
    if (!Number.isFinite(duration2) || duration2 < 0) throw new RangeError("wfe: invalid camera transition duration");
    this.source.copy(from);
    this.pose.copy(from);
    this.lastTurn.copy(from.quaternion);
    this.elapsed = this.fraction = 0;
    this.duration = duration2;
    this.path = path;
    this.paused = false;
    this.running = true;
  }
  pause() {
    this.paused = true;
  }
  resume() {
    this.paused = false;
  }
  /** Release ownership without touching the current camera transform. */
  cancel() {
    this.running = this.paused = false;
    this.path = void 0;
  }
  /** Re-read the destination each frame. It may be the output camera itself
   * when a rig writes its unblended pose before each call. No frame allocations.
   * Returns true while another update is needed. */
  update(dt, to) {
    if (!this.running) return false;
    if (!this.paused) {
      if (Number.isFinite(dt) && dt > 0) this.elapsed += dt;
      this.fraction = this.elapsed + 1e-10 >= this.duration ? 1 : this.elapsed / this.duration;
      if (this.fraction === 1) {
        this.pose.copy(to);
        this.cancel();
      } else if (this.fraction > 0) {
        this.pose.blend(this.source, to, this.weight);
        const a = this.source.quaternion, b = to.quaternion;
        const q = this.lastTurn;
        if (q.dot(b) < 0) q.set(-b.x, -b.y, -b.z, -b.w);
        else q.copy(b);
        if (a.dot(q) < 0) {
          const mid = this.halfway.set(a.x + q.x, a.y + q.y, a.z + q.z, a.w + q.w);
          if (mid.lengthSq() > 1e-12) {
            mid.normalize();
            const t = this.weight * 2;
            if (t < 1) this.pose.quaternion.slerpQuaternions(a, mid, t);
            else this.pose.quaternion.slerpQuaternions(mid, q, t - 1);
          }
        }
        this.path?.(this.pose, this.weight, this.source, to, this.fraction);
      }
    }
    this.pose.apply(this.camera);
    return this.running;
  }
};

// src/motion/SequencePlayer.ts
import * as THREE3 from "three/webgpu";
var DEG2 = Math.PI / 180;
var _p = new THREE3.Vector3();
var _l = new THREE3.Vector3();
var _e = new THREE3.Vector3();
var _m = new THREE3.Matrix4();
var _q = new THREE3.Quaternion();
var _qr = new THREE3.Quaternion();
var _qPlayer = new THREE3.Quaternion();
var _pPlayer = new THREE3.Vector3();
var _up = new THREE3.Vector3(0, 1, 0);
var _z = new THREE3.Vector3(0, 0, 1);
var _euler2 = new THREE3.Euler(0, 0, 0, "YXZ");
function toV(v) {
  return Array.isArray(v) ? new THREE3.Vector3(v[0], v[1], v[2]) : new THREE3.Vector3(v.x, v.y, v.z);
}
function applyEase(name, t) {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  switch (name) {
    case "in":
      return x * x * x;
    case "out":
      return 1 - (1 - x) ** 3;
    case "inOut":
      return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
    case "smooth":
      return x * x * (3 - 2 * x);
    case "hold":
      return 0;
    default:
      return x;
  }
}
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function splineV(arr, i, u, catmull, out) {
  const n = arr.length;
  const a = arr[i];
  const b = arr[Math.min(n - 1, i + 1)] ?? a;
  if (!a || !b) return false;
  if (!catmull) {
    out.lerpVectors(a, b, u);
    return true;
  }
  const p0 = arr[Math.max(0, i - 1)] ?? a;
  const p3 = arr[Math.min(n - 1, i + 2)] ?? b;
  out.set(
    catmullRom(p0.x, a.x, b.x, p3.x, u),
    catmullRom(p0.y, a.y, b.y, p3.y, u),
    catmullRom(p0.z, a.z, b.z, p3.z, u)
  );
  return true;
}
var SequencePlayer = class {
  camera;
  bus;
  rig;
  onSfx;
  onCaption;
  onEvent;
  onComplete = null;
  /** Playhead (seconds into the track). */
  time = 0;
  /** Current blend weight of the sequence over the player camera (0..1). */
  weight = 0;
  phase = "idle";
  paused = false;
  seq = null;
  blendT = 0;
  outT = 0;
  nextEvent = 0;
  playerFov = 70;
  writtenFov = NaN;
  constructor(camera, o = {}) {
    this.camera = camera;
    this.bus = o.bus ?? null;
    this.rig = o.rig ?? null;
    this.onSfx = o.onSfx;
    this.onCaption = o.onCaption;
    this.onEvent = o.onEvent;
  }
  get isPlaying() {
    return this.phase !== "idle";
  }
  get isPaused() {
    return this.paused;
  }
  get duration() {
    return this.seq?.duration ?? 0;
  }
  get id() {
    return this.seq?.def.id;
  }
  play(def) {
    if (def.keys.length === 0) throw new Error("wfe: sequence needs at least one key");
    const keys = [...def.keys].sort((a, b) => a.time - b.time);
    const n = keys.length;
    const p = {
      def,
      times: Float64Array.from(keys.map((k) => k.time)),
      pos: keys.map((k) => toV(k.pos)),
      look: keys.map((k) => k.lookAt ? toV(k.lookAt) : null),
      euler: keys.map((k) => k.euler ? new THREE3.Vector3(k.euler[0], k.euler[1], k.euler[2]) : null),
      fov: new Float64Array(n),
      roll: Float64Array.from(keys.map((k) => k.roll ?? 0)),
      ease: keys.map((k) => k.ease ?? "linear"),
      events: [...def.events ?? []].sort((a, b) => a.time - b.time),
      duration: keys[n - 1].time
    };
    let lastFov = keys.find((k) => k.fov !== void 0)?.fov ?? this.camera.fov;
    for (let i = 0; i < n; i++) {
      if (keys[i].fov !== void 0) lastFov = keys[i].fov;
      p.fov[i] = lastFov;
    }
    fillGaps(p.look);
    fillGaps(p.euler);
    this.seq = p;
    this.time = 0;
    this.weight = 0;
    this.blendT = 0;
    this.outT = 0;
    this.nextEvent = 0;
    this.paused = false;
    this.phase = "playing";
    this.playerFov = this.camera.fov;
    this.writtenFov = NaN;
    this.fireEvents(0);
  }
  pause() {
    if (this.phase !== "idle") this.paused = true;
  }
  resume() {
    this.paused = false;
  }
  /** Immediate halt; camera control returns to the player on the next frame. Does not call onComplete. */
  stop() {
    this.phase = "idle";
    this.seq = null;
    this.weight = 0;
    this.paused = false;
  }
  /**
   * Skip to the end: remaining game-state events (`fire`, `output`, `call`) still run so logic stays consistent;
   * SFX/captions/punches are dropped. Keep the playhead on the visible frame
   * so the camera and all time-synchronised props blend out from that frame.
   */
  skip() {
    const s = this.seq;
    if (!s || this.phase !== "playing") return;
    for (let i = this.nextEvent; i < s.events.length; i++) {
      const e = s.events[i];
      if (e.type === "fire" || e.type === "output" || e.type === "call") this.dispatch(e);
      if (this.seq !== s) return;
    }
    this.nextEvent = s.events.length;
    this.paused = false;
    this.phase = "blendout";
    this.outT = 0;
  }
  /** Sample the track pose at `t` into `pos`/`quat`; returns FOV. Zero allocations. */
  sample(t, pos, quat) {
    const s = this.seq;
    if (!s) return this.camera.fov;
    const n = s.times.length;
    let i = 0;
    while (i < n - 2 && t >= s.times[i + 1]) i++;
    const t0 = s.times[i];
    const t1 = s.times[Math.min(n - 1, i + 1)];
    const span = t1 - t0;
    const u = n === 1 || span <= 1e-6 ? t >= t1 ? 1 : 0 : applyEase(s.ease[i], (t - t0) / span);
    const catmull = (s.def.interpolation ?? "catmull") === "catmull";
    splineV(s.pos, i, u, catmull, pos);
    if (splineV(s.look, i, u, catmull, _l)) {
      _m.lookAt(pos, _l, _up);
      quat.setFromRotationMatrix(_m);
      const roll = s.roll[i] + (s.roll[Math.min(n - 1, i + 1)] - s.roll[i]) * u;
      if (roll) quat.multiply(_qr.setFromAxisAngle(_z, roll * DEG2));
    } else if (splineV(s.euler, i, u, false, _e)) {
      _euler2.set(_e.x * DEG2, _e.y * DEG2, _e.z * DEG2, "YXZ");
      quat.setFromEuler(_euler2);
    } else {
      quat.copy(this.camera.quaternion);
    }
    return s.fov[i] + (s.fov[Math.min(n - 1, i + 1)] - s.fov[i]) * u;
  }
  /** Returns true while the sequence controls (or partially controls) the camera. */
  update(dt) {
    const s = this.seq;
    if (!s || this.phase === "idle") return false;
    const step = this.paused ? 0 : Math.max(0, dt) * (s.def.speed ?? 1);
    const blendIn = s.def.blendIn ?? 0.6;
    const blendOut = s.def.blendOut ?? 0.6;
    if (this.phase === "playing") {
      this.time += step;
      this.blendT += step;
      if (this.time >= s.duration) {
        this.fireEvents(s.duration);
        if (s.def.loop && s.duration > 0) {
          this.time %= s.duration;
          this.nextEvent = 0;
          this.fireEvents(this.time);
        } else {
          this.time = s.duration;
          this.phase = "blendout";
          this.outT = 0;
        }
      } else this.fireEvents(this.time);
    } else {
      this.outT += step;
    }
    const wIn = blendIn > 0 ? smooth2(this.blendT / blendIn) : 1;
    const wOut = this.phase === "blendout" ? blendOut > 0 ? 1 - smooth2(this.outT / blendOut) : 0 : 1;
    this.weight = wIn * wOut;
    const cam = this.camera;
    _pPlayer.copy(cam.position);
    _qPlayer.copy(cam.quaternion);
    if (!(Math.abs(cam.fov - this.writtenFov) <= 1e-3)) this.playerFov = cam.fov;
    const fov = this.sample(this.time, _p, _q);
    cam.position.lerpVectors(_pPlayer, _p, this.weight);
    cam.quaternion.slerpQuaternions(_qPlayer, _q, this.weight);
    const f = this.playerFov + (fov - this.playerFov) * this.weight;
    if (Math.abs(cam.fov - f) > 1e-3) {
      cam.fov = f;
      cam.updateProjectionMatrix();
    }
    this.writtenFov = cam.fov;
    cam.updateMatrixWorld();
    if (this.phase === "blendout" && this.outT >= blendOut) {
      const id = s.def.id;
      this.phase = "idle";
      this.seq = null;
      this.weight = 0;
      if (Math.abs(cam.fov - this.playerFov) > 1e-3) {
        cam.fov = this.playerFov;
        cam.updateProjectionMatrix();
      }
      this.onComplete?.(id);
      return false;
    }
    return true;
  }
  /** Dispatch every not-yet-fired event with time <= t, in order. */
  fireEvents(t) {
    const s = this.seq;
    if (!s) return;
    const ev = s.events;
    while (this.nextEvent < ev.length && ev[this.nextEvent].time <= t) {
      const e = ev[this.nextEvent++];
      this.dispatch(e);
      if (this.seq !== s) return;
    }
  }
  dispatch(e) {
    this.onEvent?.(e);
    switch (e.type) {
      case "fire":
        this.bus?.input(e.target, e.action, e.arg, this.seq?.def.id ?? "sequence");
        break;
      case "output":
        this.bus?.fire(e.source, e.output, e.arg);
        break;
      case "sfx":
        this.onSfx?.(e.sound, e.at ? toV(e.at) : void 0, e.gain ?? 1);
        break;
      case "caption":
        this.onCaption?.(e.text, e.duration ?? 3);
        break;
      case "punch":
        this.rig?.punch(e.pitch ?? 0, e.yaw ?? 0, e.roll ?? 0, e.fov ?? 0);
        if (e.trauma) this.rig?.addTrauma?.(e.trauma);
        break;
      case "call":
        e.fn();
        break;
    }
  }
};
function fillGaps(arr) {
  let last = null;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i]) last = arr[i];
    else if (last) arr[i] = last;
  }
  let next = null;
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i]) next = arr[i];
    else if (next) arr[i] = next;
  }
}
function smooth2(t) {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

export {
  Spring,
  CameraRig,
  noise1,
  BODY_CAMERA,
  bodyCameraInput,
  BodyCamera,
  ViewModel,
  CameraPose,
  CameraTransition,
  applyEase,
  catmullRom,
  SequencePlayer
};
