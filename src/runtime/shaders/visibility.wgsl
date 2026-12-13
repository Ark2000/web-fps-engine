struct Indirect {
  indices: u32,
  count: atomic<u32>,
  firstIndex: u32,
  baseVertex: i32,
  firstInstance: u32,
}
@group(0) @binding(1) var<storage,read> objects: array<ObjectData>;
@group(0) @binding(2) var<storage,read> meshes: array<vec2u>;
@group(0) @binding(3) var<storage,read> pages: array<vec2u>;
@group(0) @binding(4) var<storage,read_write> draws: array<Indirect>;
@group(0) @binding(5) var<storage,read_write> visible: array<u32>;
@group(0) @binding(6) var pyramid: texture_2d<f32>;

// Max depth makes a block with even one uncovered pixel non-occluding.
// Project a view-space bounding cube, using both the near and far edges.
fn hidden(c: vec3f, radius: f32) -> bool {
  if (c.z - radius < 1. || view.depthPyramid.z < 1.) { return false; }
  let center = vec2f(c.x, -c.y);
  let inv = 0.5 / vec2f(view.rightTan.w, view.upTan.w);
  let d = c.z-radius;
  let lo = (min((center-radius)/d,(center-radius)/(c.z+radius))*inv+0.5)*view.depthPyramid.xy;
  let hi = (max((center+radius)/d,(center+radius)/(c.z+radius))*inv+0.5)*view.depthPyramid.xy;
  let extent = max(hi.x-lo.x,hi.y-lo.y)+2.;
  let mip = i32(ceil(log2(max(1.,extent))));
  if (mip>=i32(view.depthPyramid.z)) { return false; }
  let scale = exp2(-f32(mip));
  let maxCoord = vec2i(textureDimensions(pyramid, mip))-1;
  let a=clamp(vec2i((lo-1.)*scale),vec2i(0),maxCoord);
  let b=clamp(vec2i((hi+1.)*scale),vec2i(0),maxCoord);
  let farthest=max(max(textureLoad(pyramid,a,mip).r, textureLoad(pyramid,b,mip).r),
    max(textureLoad(pyramid,vec2i(a.x,b.y),mip).r, textureLoad(pyramid,vec2i(b.x,a.y),mip).r));
  return (1.-NEAR/(d-0.36))*ZSCALE > farthest+0.000012;
}
fn emit(slot: u32, id: u32) {
  let i=atomicAdd(&draws[slot].count,1u);
  visible[slot*u32(view.screenLodCapacity.w)+i] = id;
}
fn caster(pos: vec3f, r: f32, torch: bool) -> bool {
  let c=lightSpace(pos,torch);
  if (!torch && (c.z-r>6. || distance(pos,view.localLamp.xyz)>view.forwardNear.w+r)) { return false; }
  return c.z+r>LIGHT_NEAR && c.z-r<LIGHT_FAR && max(abs(c.x),abs(c.y))<c.z+r*2.1;
}
@compute @workgroup_size(64)
fn compact(@builtin(workgroup_id) group: vec3u, @builtin(local_invocation_index) lane: u32) {
  let page=pages[group.x];
  if (lane>=page.y) { return; }
  let id=page.x+lane;
  let obj=objects[id];
  let p=obj.sphere.xyz;
  let r=obj.sphere.w;
  let dist2=dot(p-view.eyeTime.xyz,p-view.eyeTime.xyz);
  if (obj.finish.w>0. && dist2>obj.finish.w*obj.finish.w) { return; }
  let c=cameraSpace(p);
  let mesh=meshes[u32(obj.sizeMesh.w)].x;
  let diameter=r*view.screenLodCapacity.y/max(0.01,c.z*view.upTan.w);
  var shape = mesh;
  var handle=id;
  if (mesh==2u && diameter<view.screenLodCapacity.z) { shape=5u; }
  // Pack an 8-bit blend in the draw list only during the transition. At the
  // switch every fine vertex has reached an existing coarse vertex.
  if (shape==2u && diameter<view.screenLodCapacity.z*1.45) {
    let weight=1.-smoothstep(view.screenLodCapacity.z,view.screenLodCapacity.z*1.45,diameter);
    handle=id | (u32(255.*weight+0.5)<<24u);
  }
  if (mesh!=1u && mesh!=4u) {
    if (view.depthPyramid.w>0. && caster(p,r,false)) {
      let shadowLod=select(mesh,5u,mesh==2u && distance(p,view.localLamp.xyz)>r*24.);
      emit(shadowLod+12u,id);
    }
  }
  if (c.z+r<=NEAR || c.z-r>=FAR || diameter<0.75) { return; }
  let slope = vec2f(view.rightTan.w,view.upTan.w);
  if (any(abs(c.xy)>c.z*slope+r*sqrt(1.+slope*slope))) { return; }
  if (!hidden(c,r)) {
    emit(shape,handle);
    // The flashlight and view share an origin. A fully occluded caster cannot be the nearest hit.
    if (view.power.w>0. && mesh!=1u && mesh!=4u && caster(p,r,true)) { emit(shape+6u,handle); }
  }
}
