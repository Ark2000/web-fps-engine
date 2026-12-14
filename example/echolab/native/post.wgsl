struct Params {
  screen:vec4f,      // inverse dimensions, near, far
  grade:vec4f,       // exposure, grain, lens, film
  state:vec4f,       // stress, night, pulse, memory
  timing:vec4f,      // time, bloom gain, AO gain, stage
  beam:vec4f,        // camera-relative light origin, power
  axis:vec4f,        // camera-relative light direction
  extent:vec4f,      // unit-distance viewport dimensions, radial
  wave:vec4f,
  overlay:vec4f,     // HUD enabled, optional meter, clock, title
  shutter:vec4f,     // cover, shutter style, letterbox, hold fraction
  guide:vec4f,       // comparison, fixture, night mask, progress y
  bands:vec4u,       // one bit per nonempty band of the HUD, band height
}
@group(0) @binding(0) var linear:sampler;
@group(0) @binding(1) var source:texture_2d<f32>;
@group(0) @binding(2) var<uniform> p:Params;
@group(0) @binding(3) var depthMap:texture_depth_2d;
@group(0) @binding(4) var bloom:texture_2d<f32>;
@group(0) @binding(5) var ao:texture_2d<f32>;
@group(0) @binding(6) var hud:texture_2d<f32>;
@group(0) @binding(7) var stamp:texture_2d<f32>;
@group(0) @binding(8) var<storage,read_write> luminance:array<f32>;
@group(0) @binding(9) var background:texture_2d<f32>;

struct Vary { @builtin(position) xy:vec4f,@location(0) uv:vec2f }
@vertex fn vs(@builtin(vertex_index) i:u32)->Vary {
  let s=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Vary(vec4f(s*vec2f(2,-2)+vec2f(-1,1),0,1),s);
}
fn sampleImage(uv:vec2f)->vec3f {return textureSampleLevel(source,linear,uv,0.0).rgb;}
fn depthAt(uv:vec2f)->f32 {
  let size=vec2i(textureDimensions(depthMap));
  let v=textureLoad(depthMap,clamp(vec2i(uv*vec2f(size)),vec2i(0),size-1),0);
  let n=p.screen.z;
  let f=p.screen.w;
  return n*f/(f-v*(f-n));
}
fn meterAt(uv:vec2f)->f32{
  let d=uv-.5;
  let st=d*(d*d*.88+.78)+.5;
  if(st.y>=.5 && depthAt(st)<.82){return 0.0;}
  return dot(sampleImage(st),vec3f(.2126,.7152,.0722));
}
// Two 32x18 interleaved exposures feed WFE AutoExposure asynchronously.
@compute @workgroup_size(8,6) fn meter(@builtin(global_invocation_id) id:vec3u){
  let k=(id.y*32u+id.x)*2u;
  let d=vec2f(32.0,18.0);
  luminance[k]=meterAt((vec2f(id.xy)+.25)/d);
  luminance[k+1]=meterAt((vec2f(id.xy)+.75)/d);
}
fn threshold(uv:vec2f)->vec3f {
  let c=sampleImage(uv);
  let y=dot(c,vec3f(.2126,.7152,.0722))*p.grade.x;
  return c*smoothstep(.72,1.12,y);
}
@fragment fn prefilter(v:Vary)->@location(0) vec4f {
  let d=p.screen.xy;
  let a=threshold(v.uv-d)+threshold(v.uv+d);
  let b=threshold(v.uv+vec2f(d.x,-d.y))+threshold(v.uv+vec2f(-d.x,d.y));
  return vec4f((a+b)*.25,1);
}
@fragment fn down(v:Vary)->@location(0) vec4f {
  let d=1.0/vec2f(textureDimensions(source));
  let b=vec2f(d.x,-d.y);
  let a=sampleImage(v.uv-d)+sampleImage(v.uv+d)+sampleImage(v.uv-b)+sampleImage(v.uv+b);
  return vec4f(sampleImage(v.uv)*.5+a*.125,1);
}
@fragment fn up(v:Vary)->@location(0) vec4f {
  let d=.72/vec2f(textureDimensions(source));
  let b=vec2f(d.x,-d.y);
  let a=sampleImage(v.uv-d)+sampleImage(v.uv+d)+sampleImage(v.uv-b)+sampleImage(v.uv+b);
  let base=textureSampleLevel(bloom,linear,v.uv,0.0).rgb;
  return vec4f(mix(base,a*.25,.60),1);
}
fn point(uv:vec2f)->vec3f {return vec3f((uv-.5)*p.extent.xy,1.0)*depthAt(uv);}
fn nearest(a:vec3f,b:vec3f)->vec3f{return select(b,a,abs(a.z)<abs(b.z));}
@fragment fn ambient(v:Vary)->@location(0) vec2f {
  let uv=v.uv;
  let c=point(uv);
  let dx=vec2f(p.screen.x*2,0);
  let dy=vec2f(0,p.screen.y*2);
  let x=nearest(point(uv+dx)-c,c-point(uv-dx));
  let y=nearest(point(uv+dy)-c,c-point(uv-dy));
  let n=normalize(cross(y,x));
  let radius=clamp(.46/c.z,.006,.42);
  var sum=0.0;
  var ray=vec2f(.78,.626);
  for(var i=0;i<10;i++){
    let t=(f32(i)+.625)*.1;
    let d=point(uv+ray*(radius*t*t)/p.extent.xy)-c;
    let d2=dot(d,d);
    sum+=saturate((dot(d,n)-.002)*inverseSqrt(d2+.00001)-.061)*saturate(1.0-d2*4.1);
    ray=vec2f(-.73737*ray.x-.67549*ray.y,.67549*ray.x-.73737*ray.y);
  }
  var air=0.0;
  if(p.beam.w>.001){air=scatter(uv-.5,c.z);}
  return vec2f(clamp(1.0-sum*.19,.35,1.0),air*10.0);
}
fn scatter(center:vec2f,depth:f32)->f32 {
  let limit=clamp(depth-.18,0.0,12.0);
  let ray=vec3f(center*vec2f(1,-1)*p.extent.xy,-1);
  let rate=dot(p.wave.xyz,ray);
  let ends=array<f32,5>(.064,.184,.38,.65,1.0);
  var sum=0.0;var last=0.0;
  for(var i=0;i<5;i++){
    let z=limit*.5*(last+ends[i])+.18;
    let d=ray*z-p.beam.xyz;
    let a=dot(d,p.axis.xyz);
    let radial=max(0.0,dot(d,d)-a*a)/(a*a+.076);
    let core=1.0/(1.0+32.0*radial);
    let profile=.61*core*core+.39/(1.0+8.2*radial);
    let cone=smoothstep(.06,.57,a)*(1.0-smoothstep(.26,1.55,radial));
    let haze=1.0+.097*sin(p.wave.w+rate*z);
    sum+=profile*cone*haze*(ends[i]-last)/(1.0+.173*a*a);
    last=ends[i];
  }
  return sum*p.beam.w*limit*.0088;
}
fn aces(c:vec3f)->vec3f {return saturate(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14));}
fn srgb(c:vec3f)->vec3f {
  return select(c*12.92,1.055*pow(max(c,vec3f(0)),vec3f(1.0/2.4))-.055,c>vec3f(.0031308));
}
fn noise(pix:vec2u,t:u32)->f32 {
  var k=pix.x*1664525u+pix.y*1013904223u+t*747796405u;
  k=(k^(k>>16u))*2246822519u;
  k=(k^(k>>13u))*3266489917u;
  return f32(k^(k>>16u))*(1.0/4294967296.0)-.5;
}
fn worldColor(v:Vary)->vec3f{
  let sensor=v.uv-.5;
  let r=sensor*p.extent.zw;
  let center=sensor*(1.0-(1.0-dot(r,r))*p.grade.z*.048);
  let uv=center+.5;
  let edge=smoothstep(.25,.7,length(sensor));
  let shift=center*edge*(p.state.x*.0038+p.grade.w*.00112);
  var rgb=sampleImage(uv);
  if(p.bands.z!=0u && any(abs(shift)>.24*p.screen.xy)){
    rgb.r=sampleImage(uv+shift).r;
    rgb.b=sampleImage(uv-shift).b;
  }
  let contact=textureSampleLevel(ao,linear,uv,0.0).rg;
  var lit=rgb*mix(1.0,contact.r,p.timing.z);
  lit+=textureSampleLevel(bloom,linear,uv,0.0).rgb*p.timing.y;
  lit+=vec3f(.1,.0856,.063)*contact.g;
  lit*=p.grade.x;
  let mapped=aces(lit);
  let luma=dot(mapped,vec3f(.2126,.7152,.0722));
  let c=mapped*mix(vec3f(.95,.99,1.05),vec3f(1.0125,1.0025,.985),smoothstep(.14,.78,luma));
  let cool=saturate(mix(c,c*c*(3.0-2.0*c),.104));
  let warm=vec3f(1.11,.862,.557)*dot(cool,vec3f(.24,.68,.08))+.033;
  var out=mix(cool,warm,p.state.w);
  if(p.state.y>.0001){
    let y=pow(max(.0001,dot(lit,vec3f(.226,.692,.082))),.465)*1.38;
    out=mix(out,vec3f(.397,1,.493)*y+vec3f(.002,.021,.004),p.state.y);
  }
  let vig=1.0-edge*(bitcast<f32>(p.bands.w)+p.state.x*.39+p.state.z*.14);
  let grain=noise(vec2u(v.xy.xy),u32(p.timing.x*240.0))*(p.grade.y+p.state.y*.096+p.state.x*.061);
  let bands=sin(v.uv.y*1734.0+p.timing.x*7.0)*(.005*p.grade.w+.011*p.state.y);
  return saturate(srgb(out*vig)+vec3f(grain+bands));
}
fn cameraMask(input:vec3f,uv:vec2f)->vec3f{
  var c=input;
  if(p.guide.y>.5){
    let alpha=max(saturate(1.0-uv.y/.26)*.78039,saturate(1.0-(1.0-uv.y)/.23)*.83922);
    c=mix(c,vec3f(3,7,11)/255.0,alpha);
  }else if(p.shutter.z>0.0 && min(uv.y,1.0-uv.y)<p.shutter.z){
    c=vec3f(2,5,7)/255.0;
  }else if(p.guide.z>.001){
    let r=length((uv-.5)/vec2f(.52,.58));
    c=mix(c,vec3f(2,7,4)/255.0,saturate((r-.68)/.38)*p.guide.z*.94118);
  }
  return c;
}
fn indicators(input:vec3f,xy:vec2f,size:vec2f)->vec3f{
  var c=input;
  let d=xy-size*.5;
  if(p.shutter.w>0.0 && max(abs(d.x),abs(d.y))<12.0){
    let phi=fract(atan2(d.x,-d.y)*.15915494+1.0);
    let edge=saturate(1.5-abs(length(d)-10.0));
    if(phi<=p.shutter.w){c=mix(c,vec3f(246,207,139)/255.0,edge);}
  }
  if(p.guide.x>=0.0 && abs(xy.y-p.guide.w-1.0)<1.0){
    let u=(xy.x-max(14.0,size.x*.033))/(size.x*.24);
    if(u>=0.0 && u<=1.0){
      c=select(mix(c,vec3f(238,228,209)/255.0,.31373),vec3f(246,207,139)/255.0,u<=p.guide.x);
    }
  }
  if(p.shutter.x>0.0){
    var alpha=p.shutter.x;
    if(p.shutter.y>.5 && p.shutter.y<1.5){
      alpha=select(0.0,1.0,min(xy.y,size.y-xy.y)<ceil(size.y*.5*p.shutter.x));
    }else if(p.shutter.y>=1.5){
      alpha=saturate(length(d)-.5*length(size)*(1.0-p.shutter.x)+.5);
    }
    c=mix(c,vec3f(5,10,13)/255.0,alpha);
  }
  return c;
}
@fragment fn present(v:Vary)->@location(0) vec4f {
  var c=vec3f(.012,.021,.026);
  if(p.timing.w>.5){
    let item=textureLoad(source,vec2i(v.uv*vec2f(textureDimensions(source))),0);
    let bg=textureSampleLevel(background,linear,v.uv,0.0).rgb;
    c=srgb(item.rgb+bg*(1.0-item.a));
  }else if(p.overlay.w<.5){c=worldColor(v);}
  if(p.overlay.x>.5){
    c=cameraMask(c,v.uv);
    if((p.bands.x&(1u<<(u32(v.xy.y)/max(1u,p.bands.y))))!=0u){
      let a=textureLoad(hud,vec2i(v.xy.xy),0);
      c=c*(1.0-a.a)+a.rgb;
    }
    let x=i32(v.xy.x)+512-i32(textureDimensions(hud).x);
    let y=i32(v.xy.y)-i32(p.axis.w);
    if(p.axis.w>0.0 && v.xy.x<1024.0 && y>=0 && y<64){
      let b=textureLoad(stamp,vec2i(i32(v.xy.x),128+y),0);
      c=c*(1.0-b.a)+b.rgb;
    }
    if(x>=0 && v.xy.y<128.0 && (p.overlay.y>.5 || p.overlay.z>.5)){
      let b=textureLoad(stamp,vec2i(x,i32(v.xy.y)),0);
      c=c*(1.0-b.a)+b.rgb;
    }
    c=indicators(c,v.xy.xy,vec2f(textureDimensions(hud)));
  }
  return vec4f(c,1);
}
