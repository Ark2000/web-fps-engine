struct ObjectData {
  world: mat4x4f, color: vec4f, glow: vec4f, material: vec4f, uv: vec4f,
}
struct Frame {
  vp: mat4x4f, eye: vec4f, right: vec4f, up: vec4f,
  torch: vec4f, axis: vec4f, flame: vec4f, effects: vec4f, screen: vec4f,
}
@group(0) @binding(0) var<storage,read> objects:array<ObjectData>;
@group(0) @binding(1) var<uniform> f:Frame;
@group(1) @binding(0) var image:texture_2d<f32>;
@group(1) @binding(1) var tap:sampler;
struct Surface {
  @builtin(position) clip:vec4f,
  @location(0) uv:vec2f,
  @location(1) p:vec3f,
  @location(2) n:vec3f,
  @location(3) @interpolate(flat) base:vec4f,
  @location(4) @interpolate(flat) glow:vec4f,
  @location(5) @interpolate(flat) flags:vec2f,
}
@vertex fn vs(@location(0) pos:vec3f,@location(1) n:vec3f,@location(2) uv:vec2f,
              @builtin(instance_index) id:u32)->Surface {
  let o=objects[id];
  let x=o.world[0].xyz; let y=o.world[1].xyz; let z=o.world[2].xyz;
  var p=(o.world*vec4f(pos,1)).xyz;
  var normal=normalize(x*n.x/max(dot(x,x),1e-10)+y*n.y/max(dot(y,y),1e-10)+z*n.z/max(dot(z,z),1e-10));
  let flags=u32(o.material.w);
  if((flags&32u)!=0u) {
    p=o.world[3].xyz+f.right.xyz*pos.x*length(x)+f.up.xyz*pos.y*length(y);
    normal=cross(f.right.xyz,f.up.xyz);
  }
  // Clip the sliding door into the wall pocket using the same edge as the desktop pass.
  if ((flags & 16u) != 0u) { p.x=max(p.x,-1.379); }
  var clip=f.vp*vec4f(p,1);
  if(f.eye.w>0.5){clip.z=(clip.z+clip.w)*0.5;}
  return Surface(clip,uv*o.uv.xy+o.uv.zw,p,normal,o.color,o.glow,o.material.zw);
}
fn lamp(delta:vec3f,n:vec3f)->f32 {
  let r=dot(delta,delta)+0.21;
  return max(dot(n,delta)*inverseSqrt(r),0.0)/r;
}
fn shade(s:Surface,t:vec4f)->vec4f {
  let flags=u32(s.flags.y);
  let albedo=t.rgb*s.base.rgb;
  var rgb=albedo;
  if((flags&1u)==0u) {
    let n=normalize(s.n);
    var light=vec3f(.24,.31,.35)*f.screen.w*(.76+.24*n.y);
    if(s.p.z>4.85) {
      light+=vec3f(2.1,1.06,.35)*lamp(vec3f(1.14,1.74,7.18)-s.p,n);
    } else if(s.p.z< -5.2) {
      light+=vec3f(.53,.035,.012)*lamp(vec3f(-2.08,1.9,-8.09)-s.p,n);
      light+=vec3f(.28,.75,1.02)*f.right.w*lamp(vec3f(-.65,2.42,-12.63)-s.p,n);
      light+=vec3f(.86,.27,.04)*lamp(vec3f(.21,2.08,-17.39)-s.p,n);
    } else {
      let key=vec3f(-2.14,2.88,-2.83)-s.p;
      let fill=vec3f(2.59,2.96,.88)-s.p;
      light+=f.right.w*(vec3f(1.59,3.26,3.88)*lamp(key,n)+vec3f(2.1,3.1,3.56)*lamp(fill,n)
        +vec3f(.98,.46,.12)*lamp(vec3f(-2.54,1.54,.4)-s.p,n)
        +vec3f(1.23,.65,.22)*lamp(vec3f(5.23,2.08,-1.82)-s.p,n));
      light+=mix(vec3f(1.21,.24,.02),vec3f(.12,.69,.31),f.effects.w)*lamp(vec3f(.21,2.97,-4.82)-s.p,n);
    }
    if(f.torch.w>0.001) {
      let d=s.p-f.torch.xyz;
      let ray=normalize(d);
      let cone=smoothstep(.59,.96,dot(ray,f.axis.xyz));
      light+=vec3f(1,.88,.67)*f.torch.w*cone*max(dot(-ray,n),0.0)/(.92+.12*dot(d,d));
    }
    if(f.flame.w>0.001) {
      light+=vec3f(.41,.19,.052)*f.flame.w*lamp(f.flame.xyz-s.p,n);
    }
    rgb=albedo*light+s.glow.rgb*select(vec3f(1),t.rgb,(flags&2u)!=0u);
  }
  let eye=s.p-f.eye.xyz;
  let fog=min(.72,.0021*dot(eye,eye));
  rgb=mix(rgb,vec3f(.022,.04,.045),fog)*f.up.w;
  let uv=s.clip.xy*f.screen.xy-.5;
  let vig=1.-dot(uv,uv)*(f.screen.z+.38*f.effects.y+.14*f.effects.z);
  let l=dot(rgb,vec3f(.24,.68,.08));
  rgb=mix(rgb,vec3f(1.11,.86,.56)*l+.033,f.effects.x);
  rgb=mix(rgb,vec3f(.4,1,.49)*sqrt(l)*1.38,f.axis.w);
  return vec4f(sqrt(rgb/(rgb+.69))*vig,s.base.a*t.a);
}
@fragment fn solid(s:Surface)->@location(0) vec4f {
  return shade(s,textureSample(image,tap,s.uv));
}
@fragment fn cutout(s:Surface)->@location(0) vec4f {
  let t=textureSample(image,tap,s.uv);
  if(t.a*s.base.a<s.flags.x){discard;}
  return shade(s,t);
}
@fragment fn glass(s:Surface)->@location(0) vec4f {
  return shade(s,textureSample(image,tap,s.uv));
}
