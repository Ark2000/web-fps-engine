@group(0) @binding(0) var inputDepth: texture_depth_2d;
@group(0) @binding(1) var previous: texture_2d<f32>;
@vertex fn fullscreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return vec4f(f32((i<<1u) & 2u)*2.-1.,1.-f32(i & 2u)*2.,0.,1.);
}
@fragment fn initial(@builtin(position) pixel: vec4f) -> @location(0) f32 {
  let p=vec2i(pixel.xy)*2;
  return max(max(textureLoad(inputDepth,p,0),textureLoad(inputDepth,p+vec2i(1,0),0)),
    max(textureLoad(inputDepth,p+vec2i(0,1),0),textureLoad(inputDepth,p+vec2i(1,1),0)));
}
@fragment fn reduce(@builtin(position) pixel: vec4f) -> @location(0) f32 {
  let p=vec2i(pixel.xy)*2;
  return max(max(textureLoad(previous,p,0).r,textureLoad(previous,p+vec2i(1,0),0).r),
    max(textureLoad(previous,p+vec2i(0,1),0).r,textureLoad(previous,p+vec2i(1,1),0).r));
}
