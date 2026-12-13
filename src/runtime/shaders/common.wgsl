struct View {
  eyeTime: vec4f,
  forwardNear: vec4f, // xyz forward, w selected lamp range
  rightTan: vec4f,
  upTan: vec4f,
  screenLodCapacity: vec4f,
  // Global indirect scale, fixture scale, emergency circuit, flashlight.
  power: vec4f,
  localLamp: vec4f,
  gridOrigin: vec4f,
  gridCell: vec4f,
  gridExtent: vec4f,
  depthPyramid: vec4f,
  fog: vec4f,
  roof: vec4f, // xyz skylight centre, w minimum floor
  roofGrid: vec4f, // xy half extents, zw mullion pitch
  sunSlope: vec4f,
  lens: vec4f, // xyz projector lens, w throw
  axis: vec4f,
  screen: vec4f,
}
struct ObjectData {
  sphere: vec4f,
  sizeMesh: vec4f,
  rotation: vec4f,
  finish: vec4f,
}
struct Vertex {
  x: vec4f,
  y: vec4f,
}
@group(0) @binding(0) var<uniform> view: View;
const NEAR = 0.06;
const FAR = 255.;
const ZSCALE = FAR / (FAR - NEAR);
const LIGHT_NEAR = 0.14;
const LIGHT_FAR = 38.;
const LIGHT_TAN = 1.78;

fn rotate(q: vec4f, v: vec3f) -> vec3f {
  return v + 2. * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
fn cameraSpace(pos: vec3f) -> vec3f {
  let to = pos - view.eyeTime.xyz;
  return vec3f(dot(to, view.rightTan.xyz), dot(to, view.upTan.xyz), dot(to, view.forwardNear.xyz));
}
fn project(c: vec3f) -> vec4f {
  return vec4f(c.x/view.rightTan.w, c.y/view.upTan.w, (c.z - NEAR)*ZSCALE, c.z);
}
fn projectUV(c: vec3f) -> vec2f {
  return vec2f(c.x/view.rightTan.w, -c.y/view.upTan.w) * (0.5/max(0.001,c.z)) + 0.5;
}
fn linearZ(z: f32) -> f32 {
  return NEAR * ZSCALE / max(0.00001,ZSCALE-z);
}
fn lightSpace(pos: vec3f, torch: bool) -> vec3f {
  if (torch) {
    let v = cameraSpace(pos);
    return vec3f(v.xy/0.69, v.z);
  }
  let to = pos - view.localLamp.xyz;
  return vec3f(to.x/LIGHT_TAN,-to.z/LIGHT_TAN,-to.y);
}
fn lightClip(p: vec3f, torch: bool) -> vec4f {
  let c = lightSpace(p,torch);
  return vec4f(c.xy, (c.z-LIGHT_NEAR)*(LIGHT_FAR/(LIGHT_FAR-LIGHT_NEAR)), c.z);
}
struct ScreenVertex {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> ScreenVertex {
  let uv=vec2f(f32((i<<1u) & 2u), f32(i & 2u));
  return ScreenVertex(vec4f(2.*uv.x-1.,1.-2.*uv.y,0.,1.),uv);
}
