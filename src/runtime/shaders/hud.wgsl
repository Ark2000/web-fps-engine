struct Quad {
  rect: vec4f,
  region: vec4f,
  tint: vec4f,
}
struct Output {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f,
  @location(2) flatColor: f32,
}
@group(0) @binding(0) var<storage,read> quads: array<Quad>;
@group(0) @binding(1) var glyphs: texture_2d<f32>;
@group(0) @binding(2) var linearFilter: sampler;
@vertex fn glyph(@builtin(vertex_index) vi:u32,@builtin(instance_index) ii:u32)->Output {
  let corner=array<vec2f,6>(vec2f(0,0),vec2f(1,0),vec2f(1,1),vec2f(0,0),vec2f(1,1),vec2f(0,1));
  let q=quads[ii];
  let xy=corner[vi];
  let screen=(q.rect.xy+q.rect.zw*xy)/vec2f(1280.,720.);
  return Output(vec4f(screen*vec2f(2.,-2.)+vec2f(-1.,1.),0,1),
    (q.region.xy+q.region.zw*xy)/vec2f(4096.,2048.),q.tint,select(0.,1.,q.region.z==0.));
}
@fragment fn print(in:Output)->@location(0) vec4f {
  let ink=textureSampleLevel(glyphs,linearFilter,in.uv,0.).a;
  return in.color*vec4f(1.,1.,1.,max(in.flatColor,ink));
}
