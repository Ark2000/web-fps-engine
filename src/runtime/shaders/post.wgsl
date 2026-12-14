@group(0) @binding(1) var hdr: texture_2d<f32>;
@group(0) @binding(2) var optical: texture_2d<f32>;
@group(0) @binding(3) var zBuffer: texture_depth_2d;
@group(0) @binding(4) var linearFilter: sampler;
@group(0) @binding(5) var bloom: texture_2d<f32>;
override REFLECTION_STEPS: u32 = 0u;
const MIN_REFLECTION = 0.02;

fn texel(uv:vec2f)->vec3f {return textureSampleLevel(hdr,linearFilter,uv,0.).rgb;}
fn luminance(v:vec3f)->f32 {return dot(v,vec3f(0.299,0.587,0.114));}
fn mapped(v:vec3f)->vec3f {
  let a=max(vec3f(0.),v);
  let color=saturate((a*(a*2.51+0.03))/(a*(a*2.43+0.59)+0.14));
  return pow(color,vec3f(1./2.2));
}
fn depthAt(coord:vec2i)->f32 {
  return linearZ(textureLoad(zBuffer,clamp(coord,vec2i(0),vec2i(view.screenLodCapacity.xy)-1),0));
}
@fragment fn extract(in: ScreenVertex) -> @location(0) vec4f {
  let dx=1./view.screenLodCapacity.xy;
  let c=0.25*(texel(in.uv+dx)+texel(in.uv-dx)+texel(in.uv+dx*vec2f(-1,1))+texel(in.uv+dx*vec2f(1,-1)));
  return vec4f(max(c-0.86,vec3f(0.)),1.);
}
fn filtered(uv:vec2f,dx:vec2f,center:vec3f)->vec3f {
  let n=texel(uv-vec2f(0.,dx.y));
  let e=texel(uv+vec2f(dx.x,0.));
  let s=texel(uv+vec2f(0.,dx.y));
  let w=texel(uv-vec2f(dx.x,0.));
  let l=vec4f(luminance(n),luminance(e),luminance(s),luminance(w));
  let low=min(min(l.x,l.y),min(l.z,l.w));
  let high=max(max(l.x,l.y),max(l.z,l.w));
  let contrast=high-low;
  if (contrast<max(0.021,0.105*high)) {return center;}
  let dir=vec2f(l.x-l.z,l.y-l.w);
  let offset=dir*(0.6/max(0.01,max(abs(dir.x),abs(dir.y))))*dx;
  let alt=(texel(uv+offset)+texel(uv-offset))*0.5;
  return mix(center,alt,0.66);
}
fn ssr(pixel:vec2i,eyeDir:vec3f,d:f32,inv:vec2f,initial:vec3f,strength:f32)->vec3f {
  // Reconstruct the quad normal from the same three pixels on every backend.
  // Implicit derivatives can lose neighbors when only part of a quad runs SSR.
  let base=pixel & vec2i(-2);
  let pitch=2.*vec2f(view.rightTan.w,-view.upTan.w)*inv;
  let v=vec3f(eyeDir.xy-pitch*vec2f(pixel-base),1.);
  let corner=v*depthAt(base);
  let dx=(v+vec3f(pitch.x,0.,0.))*depthAt(base+vec2i(1,0))-corner;
  let dy=(v+vec3f(0.,pitch.y,0.))*depthAt(base+vec2i(0,1))-corner;
  let normal=normalize(cross(dx,dy)+vec3f(0.,0.,-1e-10));
  let origin=eyeDir*d;
  let ray=reflect(normalize(origin),normal);
  if (ray.z<0.04) {return initial;}
  // Blend the probe and screen-space reflections by reflective material coverage.
  let weights=textureGather(3,hdr,linearFilter,(vec2f(base)+1.)*inv);
  let coverage=dot(select(vec4f(0.),vec4f(1.),weights>vec4f(MIN_REFLECTION)),vec4f(0.25));
  var previous=0.;
  for (var i=1u;i<=REFLECTION_STEPS;i++) {
    let f=f32(i)/f32(REFLECTION_STEPS);
    let dist=0.09+f*f*31.;
    let samplePos=origin+ray*dist+normal*0.09;
    let uv=projectUV(samplePos);
    if (any(uv>=vec2f(0.997)) || any(uv<vec2f(0.003))) {break;}
    let hit=samplePos.z-depthAt(vec2i(uv*view.screenLodCapacity.xy));
    if (hit>0. && hit<0.19+dist-previous) {
      let p=abs(uv*2.-1.);
      let confidence=(1.-smoothstep(0.75,1.,max(p.x,p.y)))*(1.-f*0.57);
      return mix(initial,texel(uv),confidence*strength*coverage);
    }
    previous=dist;
  }
  return initial;
}
fn occlusion(d:f32,p:vec2i)->f32 {
  let r=i32(clamp(view.screenLodCapacity.y*0.123/max(d,0.05),1.,14.));
  let a=vec2i(r,0);
  let b=vec2i(0,r);
  let dz=vec4f(d)-vec4f(depthAt(p+a),depthAt(p-a),depthAt(p+b),depthAt(p-b));
  let weight=smoothstep(vec4f(0.016),vec4f(0.16),dz)*(1.-smoothstep(vec4f(0.16),vec4f(1.4),dz));
  return 1.-dot(weight,vec4f(0.107));
}
fn shafts(world:vec3f,ray:vec3f)->vec3f {
  let eye=view.eyeTime.xyz;
  let len=length(world-eye);
  var scattering=vec3f(0.);
  // Integrate the active projector frustum along the camera ray to the opaque surface.
  if (view.lens.w>0.) {
    for(var i=0;i<12;i++) {
      let s=eye-view.lens.xyz+ray*(f32(i)+0.5)*min(len,view.lens.w*1.45)/12.;
      let t=dot(s.xz,view.axis.xz);
      let axis=vec2f(dot(s.xz,vec2f(-view.axis.z,view.axis.x)),s.y-view.axis.y*t);
      let extent=max(0.02,t)*view.screen.xy/view.lens.w;
      if (t>0. && t<view.lens.w) {
        let density=1.-smoothstep(0.75,1.,max(abs(axis.x/extent.x),abs(axis.y/extent.y)));
        scattering+=vec3f(0.27,0.32,0.45)*density/(0.6+0.17*t);
      }
    }
  }
  if (view.roofGrid.x>0. && eye.y>=view.roof.w && all(abs(eye.xz-view.roof.xz)<view.roofGrid.xy+vec2f(8.,15.))) {
    let t=clamp((mix(view.roof.w,view.roof.y,0.625)-eye.y)/select(0.001,ray.y,abs(ray.y)>0.001),0.,len);
    let p=eye+ray*t-vec3f(view.roof.x,view.roof.w,view.roof.z);
    let light=pow(0.5+0.5*sin(0.785*(p.x+0.26*p.y)),6.);
    scattering+=vec3f(0.088,0.092,0.09)*light*smoothstep(0.,21.,len)*saturate(view.roofGrid.y-2.-abs(p.z))*saturate(ray.y+0.33);
  }
  return scattering*view.power.y;
}
@fragment fn grade(in:ScreenVertex)->@location(0) vec4f {
  let p=vec2i(in.pos.xy);
  let raw=textureLoad(hdr,p,0);
  let inv=1./view.screenLodCapacity.xy;
  let d=depthAt(p);
  let xy=(in.uv*2.-1.)*vec2f(view.rightTan.w,-view.upTan.w);
  let eyeDir=vec3f(xy,1.);
  let world=view.eyeTime.xyz+(view.forwardNear.xyz+xy.x*view.rightTan.xyz+xy.y*view.upTan.xyz)*d;
  var color=filtered(in.uv,inv,raw.rgb);
  if (REFLECTION_STEPS>0u && raw.a>MIN_REFLECTION && d<58.) { color=ssr(p,eyeDir,d,inv,color,raw.a); }
  color*=occlusion(d,p);
  let glass=textureLoad(optical,p,0);
  color=mix(color,glass.rgb/max(0.0001,glass.a),1.-exp(-glass.a));
  let away=normalize(world-view.eyeTime.xyz);
  let density=view.fog.w*(1.+0.45*saturate(-world.y*0.25));
  let fog=1.-exp(-density*d);
  color=mix(color,view.fog.rgb,fog)+shafts(world,away);
  let offset=inv*6.5;
  let halo=textureSampleLevel(bloom,linearFilter,in.uv,0.).rgb*2.+
    textureSampleLevel(bloom,linearFilter,in.uv+offset,0.).rgb+textureSampleLevel(bloom,linearFilter,in.uv-offset,0.).rgb+
    textureSampleLevel(bloom,linearFilter,in.uv+offset*vec2f(-1,1),0.).rgb+textureSampleLevel(bloom,linearFilter,in.uv+offset*vec2f(1,-1),0.).rgb;
  color+=halo*0.023;
  let edge=in.uv-0.5;
  let vignette=1.-0.49*dot(edge,edge);
  return vec4f(mapped(color*vignette*1.07),1.);
}
