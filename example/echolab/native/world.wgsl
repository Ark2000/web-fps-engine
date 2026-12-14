// All coordinates are in metres. Lights, mirrors and regular cameras use
// the same object table. Shadow views are addressed by light and cube face.
struct ObjectData {
  world: mat4x4f,
  color: vec4f,
  glow: vec4f,       // linear radiance, roughness
  material: vec4f,   // metalness, bump height, alpha cutoff, flags
  uv: vec4f,
}
struct Frame {
  viewProj: mat4x4f,
  eye: vec4f,        // xyz, linear fog density
  right: vec4f,
  up: vec4f,
  forward: vec4f,
  sky: vec4f,        // hemisphere sky, indirect gain
  ground: vec4f,     // hemisphere ground, mirror gain
  view: vec4f,       // inverse dimensions, inventory, sliding door edge
  torch: vec4f,      // position, intensity
  axis: vec4f,       // direction, tangent of half-angle
  horizontal: vec4f,
  vertical: vec4f,
  bounce: vec4f,
  wick: vec4f,
  bounceColor: vec4f,
  wickColor: vec4f,
  opening: vec4f,    // jamb half width, height, front, back
}
struct Light {
  position:vec4f,     // xyz, radius
  energy:vec4f,       // intensity in rgb, decay
}
struct Cluster {
  lamps:array<Light,14>,
  cells:array<u32,2880>,
}
struct ShadowView {
  origin:vec4f,   // position + near
  right:vec4f,
  up:vec4f,
  axis:vec4f,     // direction, far / (far - near)
}

@group(0) @binding(0) var<storage,read> objects: array<ObjectData>;
@group(0) @binding(1) var<uniform> view: Frame;
@group(0) @binding(2) var<storage,read> grid: Cluster;
@group(0) @binding(3) var shadowMap: texture_depth_cube_array;
@group(0) @binding(4) var lampSampler: sampler_comparison;
@group(0) @binding(5) var lens: texture_2d<f32>;
@group(0) @binding(6) var linearClamp: sampler;
@group(0) @binding(7) var reflection: texture_2d<f32>;
@group(0) @binding(8) var torchDepth: texture_depth_2d;
@group(1) @binding(0) var image: texture_2d<f32>;
@group(1) @binding(1) var imageSampler: sampler;
@group(0) @binding(9) var<uniform> shadow: ShadowView;
@group(0) @binding(11) var permanent:texture_2d<f32>;
@group(0) @binding(12) var switched:texture_2d<f32>;
struct Chart { rect:vec4f, origin:vec4f, u:vec4f, v:vec4f, normal:vec4f }
@group(0) @binding(13) var<storage,read> charts:array<Chart>;
@group(0) @binding(14) var portal:texture_2d<f32>;
@group(0) @binding(15) var<uniform> fixtures:array<Light,14>;
@group(0) @binding(16) var keyLight:texture_2d<f32>;

const UNLIT=1u;
const GLASS=2u;
const MODEL=4u;
const FLOOR=8u;
const POCKET=16u;
const SPRITE=32u;
const ROUGH_MAP=64u;

struct Vertex {
  @location(0) p:vec3f,
  @location(1) n:vec3f,
  @location(2) uv:vec2f,
  @builtin(instance_index) id:u32,
}
struct Surface {
  @builtin(position) clip:vec4f,
  @location(0) world:vec3f,
  @location(1) normal:vec3f,
  @location(2) uv:vec2f,
  @location(3) @interpolate(flat) id:u32,
  @location(4) lm:vec2f,
}
struct Rigid {
  @location(0) p:vec3f,
  @location(1) n:vec4f,
  @location(2) uv:vec2f,
  @location(3) lm:vec2f,
  @builtin(instance_index) id:u32,
}
fn objectPosition(o:ObjectData, p:vec3f)->vec3f {
  return (o.world*vec4f(p,1)).xyz;
}
@vertex fn vsOccluder(@location(0) local:vec4f)->@builtin(position) vec4f {
  var p=local.xyz;
  if(local.w>=0.0){p=objectPosition(objects[u32(local.w)],local.xyz);}
  var clip=view.viewProj*vec4f(p,1);
  clip.z=(clip.z+clip.w)*.5;
  return clip;
}
@fragment fn fsDepth()->@location(0) vec4f { return vec4f(0); }
struct MovingDepth {
  @builtin(position) clip:vec4f,
  @location(0) clearance:f32,
}
@vertex fn vsShadow(v:Vertex)->MovingDepth {
  let o=objects[v.id];
  let p=objectPosition(o,v.p);
  return MovingDepth(shadowPosition(p),select(1.0,p.x+1.379,(u32(o.material.w)&POCKET)!=0u));
}
@fragment fn fsMovingDepth(s:MovingDepth) {
  if(s.clearance<0.0){discard;}
}
@vertex fn vsFixedShadow(@location(0) world:vec3f)->@builtin(position) vec4f {
  return shadowPosition(world);
}
fn shadowPosition(world:vec3f)->vec4f {
  let d=world-shadow.origin.xyz;
  let z=dot(d,shadow.axis.xyz);
  return vec4f(dot(d,shadow.right.xyz),dot(d,shadow.up.xyz), (z-shadow.origin.w)*shadow.axis.w,z);
}
@vertex fn vsWorld(v:Vertex)->Surface {
  let o=objects[v.id];
  let flags=u32(o.material.w);
  var p=objectPosition(o,v.p);
  let x=o.world[0].xyz;
  let y=o.world[1].xyz;
  let z=o.world[2].xyz;
  var n=normalize(x*v.n.x/max(dot(x,x),1e-12)+y*v.n.y/max(dot(y,y),1e-12)+z*v.n.z/max(dot(z,z),1e-12));
  if((flags & SPRITE)!=0u){
    p=o.world[3].xyz+view.right.xyz*v.p.x*length(x)+view.up.xyz*v.p.y*length(y);
    n=-view.forward.xyz;
  }
  var clip=view.viewProj*vec4f(p,1);
  clip.z=(clip.z+clip.w)*.5;
  return Surface(clip,p,n,v.uv*o.uv.xy+o.uv.zw,v.id,vec2f(0));
}
fn flatSurface(v:Rigid)->Surface {
  var clip=view.viewProj*vec4f(v.p,1);
  clip.z=(clip.z+clip.w)*.5;
  return Surface(clip,v.p,v.n.xyz,v.uv,v.id,v.lm);
}
@vertex fn vsRigid(v:Rigid)->Surface {return flatSurface(v);}
const PI=3.14159265;
fn square(v:f32)->f32{return v*v;}
fn fifth(v:f32)->f32{return square(square(v))*v;}
fn falloff2(d2:f32,r:f32)->f32 {
  return square(saturate(1.0-square(d2/(r*r))));
}
fn apertureThrough(p:vec3f,q:vec3f,plane:f32,halfWidth:f32,height:f32)->f32 {
  if(abs(p.z-plane)<.0001 || (p.z-plane)*(q.z-plane)>=0.0){return 1.0;}
  let hit=mix(p.xy,q.xy,vec2f((plane-p.z)/(q.z-p.z)));
  return smoothstep(0.0,.041,min(halfWidth-abs(hit.x),height-hit.y));
}
fn visibility(p:vec3f,q:vec3f)->f32 {
  // Exact aperture test also closes the half-texel gap from PCF and bias.
  var v=1.0;
  if(max(p.z,q.z)>view.opening.z && min(p.z,q.z)<view.opening.w){
    v=apertureThrough(p,q,view.opening.z,view.opening.x,view.opening.y)
      *apertureThrough(p,q,view.opening.w,view.opening.x,view.opening.y);
  }
  if((p.z+5.4)*(q.z+5.4)<0.0){
    let h=mix(p.xy,q.xy,vec2f((-5.4-p.z)/(q.z-p.z)));
    let gate=min(min(h.x-max(-1.303,view.view.w),1.7-h.x),2.595-h.y);
    let pane=min(1.5515-abs(h.x+4.884),.84-abs(h.y-1.904));
    v*=smoothstep(0.0,.025,max(gate,pane));
  }
  return v;
}
fn compareCube(delta:vec3f,id:u32,bias:f32)->f32 {
  let a=abs(delta);
  let h=max(a.x,max(a.y,a.z));
  let near=select(.05,.009,id==13u);
  let referenceDepth=(1.0-near/max(.001,h-bias))*(20.0/(20.0-near));
  return textureSampleCompareLevel(shadowMap,lampSampler,vec3f(delta.xy,-delta.z),i32(id),referenceDepth);
}
struct BakeSample {
  @builtin(position) clip:vec4f,
  @location(0) world:vec3f,
  @location(1) normal:vec3f,
}
struct BakeResult { @location(0) rgb:vec4f, @location(1) coefficient:vec4f, @location(2) gate:vec4f, @location(3) key:vec4f }
@vertex fn vsBake(@builtin(vertex_index) i:u32,@builtin(instance_index) index:u32)->BakeSample{
  let c=charts[index];
  let q=array<vec2f,6>(vec2f(0,0),vec2f(1,0),vec2f(0,1),vec2f(0,1),vec2f(1,0),vec2f(1,1))[i]*c.rect.zw;
  let uv=(c.rect.xy+q)*vec2f(c.u.w,c.v.w);
  return BakeSample(vec4f(uv*vec2f(2,-2)+vec2f(-1,1),0,1),
    c.origin.xyz+(q.x*c.u.xyz+q.y*c.v.xyz)*c.origin.w,c.normal.xyz);
}
@fragment fn fsBake(s:BakeSample)->BakeResult{
  let p=s.world;
  let n=s.normal;
  var value=vec3f(0);
  var weights=vec4f(0);
  // Interpolate a continuous irradiance-weighted direction across lamp boundaries.
  var moment=vec3f(0);
  var moving=false;
  var transfer=vec3f(0);
  for(var i=0u;i<13u;i++){
    let light=fixtures[i];
    let q=light.position.xyz;
    let r=light.position.w;
    let d=q-p;
    let d2=max(dot(d,d),.00001);
    if(d2>=r*r||dot(n,d)<=0.0){continue;}
    let cosine=saturate(dot(n,d)*inverseSqrt(d2));
    let bias=.0015+(.001+.004*(1.0-cosine))*sqrt(d2);
    var coverage=compareCube(-d+n*bias,i,bias);
    // Filter the desk lamp only during baking. Sample in the receiver plane
    // so the visibility reference follows the wall, even at grazing angles.
    if(i==9u && n.z < -.99 && abs(p.z-8.257)<.03){
      for(var j=0u;j<8u;j++){
        let angle=f32(j)*.78539816;
        let offset=vec3f(cos(angle),sin(angle),0)*.0055;
        coverage+=compareCube(-d+n*bias+offset,i,bias);
      }
      coverage/=9.0;
    }
    let visible=coverage*visibility(p,q);
    if(visible<=0.0){continue;}
    var crosses=false;
    if((p.z+5.4)*(q.z+5.4)<0.0){
      let h=mix(p.xy,q.xy,vec2f((-5.4-p.z)/(q.z-p.z)));
      crosses=h.x>=-1.34&&h.x<1.74&&h.y<2.63;
      moving=moving||crosses;
    }
    let factor=visible*falloff2(d2,r)/max(.01,pow(d2,light.energy.a*.5));
    let energy=light.energy.rgb*factor*cosine;
    // The hall and duty lamps have disjoint ranges; share one channel.
    if(i==9u||i==12u){weights.g=factor;continue;}
    if(i==7u){weights.r=factor*cosine;}
    else if(i==10u){weights.b=factor*cosine;}
    else if(i==11u){weights.a=factor*cosine;}
    else if(crosses&&(i==0u||i==1u||i==3u)){
      transfer[min(i,2u)]=factor*cosine;
    }else{value+=energy;}
    let score=max(energy.r,max(energy.g,energy.b));
    moment+=score*d*inverseSqrt(d2);
  }
  // Store a saturating square root so that the darkest coefficients
  // survive quantisation without clipping inverse-square highlights.
  let compressed=sqrt(weights/(weights+vec4f(.64)));
  return BakeResult(vec4f(value,1),compressed,vec4f(transfer,1),vec4f(.5+.5*normalize(moment+n*.00001),select(0.0,1.0,moving)));
}
fn brdf(n:vec3f,v:vec3f,l:vec3f,base:vec3f,f0:vec3f,rough:f32)->vec3f{
  let nl=saturate(dot(n,l));
  let nv=max(.002,dot(n,v));
  let h=normalize(l+v);
  let nh=saturate(dot(n,h));
  let f=f0+(1.0-f0)*fifth(1.0-saturate(dot(l,h)));
  let a=square(max(.073,rough));
  let a2=a*a;
  let d=a2/(PI*square(1.0+nh*nh*(a2-1.0)));
  let vis=.5/max(.0002,2.0*nl*nv*(1.0-a)+(nl+nv)*a);
  return (base/PI+f*d*vis)*nl;
}
fn torchAt(p:vec3f,n:vec3f,v:vec3f,base:vec3f,f0:vec3f,rough:f32)->vec3f{
  let ray=p-view.torch.xyz;
  let depth=dot(ray,view.axis.xyz);
  let d2=dot(ray,ray);
  let lightDir=-normalize(ray);
  if(depth<=.001 || d2>=256.0 || depth*depth<=square(view.horizontal.w)*d2 || dot(lightDir,n)<=0.0){return vec3f(0);}
  let uv=vec2f(dot(ray,view.horizontal.xyz),-dot(ray,view.vertical.xyz))*(.5/view.axis.w);
  let cookie=textureSampleLevel(lens,linearClamp,uv*inverseSqrt(depth*depth+.075625)+.5,0.0).rgb;
  let cone=smoothstep(view.horizontal.w,view.vertical.w,depth*inverseSqrt(d2));
  let wrap=1.0+(.56-.95*saturate(dot(n,lightDir)))*.075625/(.075725+d2);
  let bias=.0011+.0019*depth*(1.0-saturate(dot(n,lightDir)));
  let referenceDepth=(1.0-.008/max(.001,depth-bias))*(16.0/15.992);
  let shadowing=select(1.0,textureSampleCompareLevel(torchDepth,lampSampler,uv/depth+.5,referenceDepth),view.up.w>0.0);
  let power=shadowing*wrap*cone*view.torch.w*falloff2(d2,16.0)/(1.0+d2/26.8324);
  return cookie*vec3f(1,.896,.738)*power*brdf(n,v,lightDir,base,f0,rough);
}
fn flameAt(p:vec3f,n:vec3f,v:vec3f,base:vec3f,f0:vec3f,rough:f32)->vec3f{
  let lamp=fixtures[13];
  let d=lamp.position.xyz-p;
  let d2=max(.00001,dot(d,d));
  let cosine=dot(n,d)*inverseSqrt(d2);
  if(d2>=square(lamp.position.w)||cosine<=0.0){return vec3f(0);}
  let bias=.0015+(.001+.004*(1.0-cosine))*sqrt(d2);
  let vis=compareCube(-d+n*bias,13u,bias)*visibility(p,lamp.position.xyz);
  let wrap=1.0+2.7*(1.0-cosine)/(2.3*d2+1.0);
  let energy=vis*falloff2(d2,lamp.position.w)*wrap*pow(1.0+1.55*d2,-.43);
  return lamp.energy.rgb*energy*brdf(n,v,d*inverseSqrt(d2),base,f0,rough);
}
struct Incoming { energy:vec4f, direction:vec3f }
struct Curve {
  @builtin(position) clip:vec4f,
  @location(0) world:vec3f,
  @location(1) normal:vec3f,
  @location(2) uv:vec2f,
  @location(3) @interpolate(flat) id:u32,
  @location(4) energy:vec4f,
  @location(5) direction:vec3f,
}
fn lightingAt(p:vec3f,coords:vec2f,corner:bool)->Incoming {
  let uv=abs(coords);
  let at=vec2i(uv*vec2f(textureDimensions(keyLight)));
  var key:vec4f;
  var energy:vec3f;
  var k:vec4f;
  if(corner){
    key=textureLoad(keyLight,at,0);
    energy=textureLoad(permanent,at,0).rgb;
    k=textureLoad(switched,at,0);
  }else{
    key=textureSampleLevel(keyLight,linearClamp,uv,0.0);
    energy=textureSampleLevel(permanent,linearClamp,uv,0.0).rgb;
    k=textureSampleLevel(switched,linearClamp,uv,0.0);
  }
  var coeff=.64*k*k/max(vec4f(.001),1.0-k*k);
  var incident=energy*view.right.w+coeff.r*fixtures[7].energy.rgb;
  if(key.a>0.0){
    let crossLight=textureSampleLevel(portal,linearClamp,uv,0.0).rgb;
    incident+=fixtures[0].energy.rgb*crossLight.r*visibility(p,fixtures[0].position.xyz)
             +fixtures[1].energy.rgb*crossLight.g*visibility(p,fixtures[1].position.xyz)
             +fixtures[3].energy.rgb*crossLight.b*visibility(p,fixtures[3].position.xyz);
    coeff.b*=visibility(p,fixtures[10].position.xyz);
    coeff.a*=visibility(p,fixtures[11].position.xyz);
  }
  incident+=coeff.b*fixtures[10].energy.rgb+coeff.a*fixtures[11].energy.rgb;
  return Incoming(vec4f(incident,coeff.g),normalize(key.rgb*2.0-1.0));
}
@vertex fn vsCurve(v:Rigid)->Curve {
  let s=flatSurface(v);
  let light=lightingAt(s.world,s.lm,true);
  return Curve(s.clip,s.world,s.normal,s.uv,s.id,light.energy,light.direction);
}
fn roomLight(p:vec3f,n:vec3f,v:vec3f,albedo:vec3f,metal:f32,rough:f32,model:bool,normal:vec3f,baked:bool,incoming:Incoming)->vec3f {
  let f0=mix(vec3f(.04),albedo,metal);
  let diffuse=albedo*(1.0-metal);
  let hemi=mix(view.ground.rgb,view.sky.rgb,.5+.5*n.y);
  let fresnel=f0+(1.0-f0)*fifth(1.0-saturate(dot(n,v)));
  var lit=diffuse*(hemi/PI+view.sky.w*vec3f(.075,.095,.104))
    +fresnel*view.sky.w*vec3f(.084,.10,.109)*(1.0-.68*rough);
  if(baked){
    let l=incoming.direction;
    lit+=incoming.energy.rgb*brdf(n,v,l,diffuse,f0,rough)/max(.12,dot(normal,l));
    if(incoming.energy.a>0.0){
      let lamp=fixtures[select(12u,9u,p.z>-6.0)];
      let dir=normalize(lamp.position.xyz-p);
      lit+=lamp.energy.rgb*incoming.energy.a*visibility(p,lamp.position.xyz)*brdf(n,v,dir,diffuse,f0,rough);
    }
  }else{
    let coord=vec3u(clamp(floor(p)+vec3f(8,1,20),vec3f(0),vec3f(15,5,29)));
    var candidates=grid.cells[coord.x+coord.y*16u+coord.z*96u];
  while(candidates!=0u){
    let i=firstTrailingBit(candidates);
    candidates&=candidates-1u;
    let light=fixtures[i];
    let q=light.position.xyz;
    let r=light.position.w;
    let toLight=q-p;
    let d2=max(dot(toLight,toLight),.00001);
    if(d2>=r*r || dot(n,toLight)<=0.0){continue;}
    let l=toLight*inverseSqrt(d2);
    let cosine=saturate(dot(n,l));
    let bias=.0015+(.001+.004*(1.0-cosine))*sqrt(d2);
    let shadowing=select(1.0,compareCube(-toLight+n*bias,i,bias),view.up.w>0.0)*visibility(p,q);
    if(shadowing<=0.0){continue;}
    var energy=shadowing*falloff2(d2,r);
    if(light.energy.a==2.0){
      energy/=max(.01,d2);
    }else{
      energy/=max(.01,pow(d2,light.energy.a*.5));
    }
    lit+=light.energy.rgb*energy*brdf(n,v,l,diffuse,f0,rough);
  }
  }
  if(!model && fixtures[13].energy.r>0.0){lit+=flameAt(p,n,v,diffuse,f0,rough);}
  if(!model && view.torch.w>.0001){lit+=torchAt(p,n,v,diffuse,f0,rough);}
  if(model){
    let b=view.bounce.xyz-p;
    let w=view.wick.xyz-p;
    lit+=view.bounceColor.rgb*view.bounce.w*falloff2(dot(b,b),1.0)*brdf(n,v,normalize(b),diffuse,f0,rough);
    lit+=view.wickColor.rgb*view.wick.w*falloff2(dot(w,w),1.0)*brdf(n,v,normalize(w),diffuse,f0,rough);
  }
  return lit;
}
fn shade(s:Surface,front:bool,masked:bool,baked:bool,wet:bool,incoming:Incoming)->vec4f {
  let o=objects[s.id];
  let flags=u32(o.material.w);
  let texel=textureSample(image,imageSampler,s.uv);
  let alpha=o.color.a*texel.a;
  let base=o.color.rgb*texel.rgb;
  let p=s.world;
  let v=normalize(view.eye.xyz-p);
  let normal=select(-normalize(s.normal),normalize(s.normal),front);
  let dx=dpdx(p);let dy=dpdy(p);
  let du=dpdx(s.uv);let dv=dpdy(s.uv);
  let a=cross(dy,normal);let b=cross(normal,dx);
  let grad=a*dpdx(texel.r)+b*dpdy(texel.r);
  let denom=dot(dx,a);
  // The source maps include photographic grain. Band-limit the inferred
  // height slope so a single grain cannot redirect an entire specular lobe.
  let wood=(flags&ROUGH_MAP)!=0u;
  let bumpGain=select(.43,.18,wood||(flags&FLOOR)!=0u);
  let slope=grad*(o.material.y*view.forward.w*bumpGain*sign(denom)/max(abs(denom),1e-10));
  let n=normalize(normal-slope*inverseSqrt(1.0+dot(slope,slope)*42.0));
  if((flags&POCKET)!=0u && p.x < -1.379){discard;}
  if(masked && alpha<o.material.z){discard;}
  var result=base;
  if(baked||(flags&UNLIT)==0u){
    let rough=o.glow.a*select(1.0,.51+.49*texel.g,wood);
    let glow=o.glow.rgb*select(vec3f(1),texel.rgb,(flags&GLASS)!=0u);
    if(!baked&&view.view.z>.5){
      let l=normalize(vec3f(1,2,2));
      let rim=normalize(vec3f(-1,.3,-.65));
      let f0=mix(vec3f(.04),base,o.material.x);
      result=base*.48+brdf(n,v,l,base,f0,rough)*vec3f(3.9,3.1,2.45)+brdf(n,v,rim,base,f0,rough)*vec3f(1.0,2.0,2.7)+glow;
    }else{
      result=roomLight(p,n,v,base,o.material.x,rough,!baked&&(flags&MODEL)!=0u,normal,baked,incoming)+glow;
    }
    if(wet){
      let scale=vec2f(1.31,2.51);
      let micro=textureSampleGrad(image,imageSampler,s.uv*scale,du*scale,dv*scale).g;
      let f=smoothstep(.067,.187,textureSampleGrad(image,imageSampler,s.uv*.26,du*.26,dv*.26).r+texel.r*.26);
      let edge=1.0-saturate(v.y);
      let facing=edge*edge*sqrt(edge);
      let uv=s.clip.xy*view.view.xy+vec2f((texel.r-.138)*.074,(micro-.13)*.167);
      let mirror=textureSampleLevel(reflection,linearClamp,uv,0.0).rgb;
      result+=mirror*view.ground.w*(.78*facing+.172)*(.79*f+.12);
    }
  }
  let z=max(0.0,dot(p-view.eye.xyz,view.forward.xyz));
  let fog=1.0-exp(-square(view.eye.w*z));
  return vec4f(mix(result,vec3f(.01681,.0382,.03955),fog),alpha);
}
@fragment fn fsWorld(s:Surface,@builtin(front_facing) front:bool)->@location(0) vec4f{
  return shade(s,front,false,false,false,Incoming());
}
@fragment fn fsAtlas(s:Surface)->@location(0) vec4f{
  return shade(s,true,false,true,false,lightingAt(s.world,s.lm,false));
}
@fragment fn fsWet(s:Surface)->@location(0) vec4f{
  return shade(s,true,false,true,true,lightingAt(s.world,s.lm,false));
}
@fragment fn fsCurve(s:Curve)->@location(0) vec4f{
  return shade(Surface(s.clip,s.world,s.normal,s.uv,s.id,vec2f(0)),true,false,true,false,Incoming(s.energy,normalize(s.direction)));
}
@fragment fn fsCutout(s:Surface,@builtin(front_facing) front:bool)->@location(0) vec4f{
  return shade(s,front,true,false,false,Incoming());
}
