struct Material {
  albedo: vec4f,
  params: vec4f,
}
struct Light {
  position: vec4f,
  color: vec4f,
  circuit: vec4f,
}
@group(0) @binding(1) var<storage,read> objects: array<ObjectData>;
@group(0) @binding(2) var<storage,read> meshes: array<vec2u>;
@group(0) @binding(3) var<storage,read> vertices: array<Vertex>;
@group(0) @binding(4) var<storage,read> selection: array<u32>;
@group(0) @binding(5) var<storage,read> materials: array<Material>;
@group(0) @binding(6) var<storage,read> lamps: array<Light>;
@group(0) @binding(7) var<storage,read> clusters: array<u32>;
@group(0) @binding(8) var stock: texture_2d<f32>;
@group(0) @binding(9) var signs: texture_2d<f32>;
@group(0) @binding(10) var paper: sampler;
@group(0) @binding(11) var shadows: texture_depth_2d;
@group(0) @binding(12) var shadowFilter: sampler_comparison;
@group(0) @binding(13) var probes: texture_3d<f32>;
@group(0) @binding(14) var probeFilter: sampler;
@group(0) @binding(15) var grounding: texture_2d_array<f32>;

// Early depth and surface shading must generate the same clip coordinates.
override ALPHA_TEST: bool = true;
struct Raster {
  @invariant @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) paint: vec4f,
}
fn transform(obj: ObjectData, v: Vertex) -> vec3f {
  return rotate(obj.rotation,v.x.xyz*obj.sizeMesh.xyz)+obj.sphere.xyz;
}
// baseVertex encodes the list number. Fixed topology offsets keep the indirect
// buffer portable to WebGPU adapters without non-zero indirect firstInstance.
fn choose(vi: u32, ii: u32) -> ObjectData {
  let slot=vi/512u;
  let packed=selection[slot*u32(view.screenLodCapacity.w)+ii];
  var object=objects[packed & 0xffffffu];
  // The radius has served its purpose after visibility. Reuse this local field for LOD blending.
  object.sphere.w=f32(packed>>24u)/255.;
  return object;
}
fn point(obj: ObjectData, vi: u32) -> Vertex {
  let first=meshes[u32(obj.sizeMesh.w)].y;
  let index=vi%512u;
  let fine=vertices[first+index];
  if (obj.sphere.w==0.) {return fine;}
  let row=index/17u;
  let column=(index%17u)&0xfffffffeu;
  let coarseRow=select(select(0u,2u,row>0u),select(6u,8u,row==8u),row>=5u);
  let coarse=vertices[first+coarseRow*17u+column];
  return Vertex(mix(fine.x,coarse.x,obj.sphere.w),mix(fine.y,coarse.y,obj.sphere.w));
}
@vertex fn occluder(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f {
  return project(cameraSpace(transform(objects[selection[ii]],vertices[vi])));
}
@vertex fn shadow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> @builtin(position) vec4f {
  let obj=choose(vi,ii);
  return lightClip(transform(obj,point(obj,vi)),vi/512u<12u);
}
@vertex fn surface(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> Raster {
  let obj=choose(vi,ii);
  let v=point(obj,vi);
  let p=transform(obj,v);
  let n=normalize(rotate(obj.rotation,vec3f(v.x.w,v.y.xy)/obj.sizeMesh.xyz));
  return Raster(project(cameraSpace(p)),p,n,v.y.zw,obj.finish);
}

fn noise(p: vec2f) -> f32 {
  var p3=fract(vec3f(p.xyx)*vec3f(0.1031,0.1030,0.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.x+p3.y)*p3.z);
}
fn grain(p: vec2f) -> f32 {
  let v=floor(p);
  let s=smoothstep(vec2f(0.),vec2f(1.),fract(p));
  return mix(mix(noise(v),noise(v+vec2f(1,0)),s.x),mix(noise(v+vec2f(0,1)),noise(v+1.),s.x),s.y);
}
fn environment(p: vec3f, r: vec3f, roughness: f32) -> vec3f {
  let zenith=smoothstep(-0.4,0.65,r.y);
  let sky=mix(vec3f(0.1,0.071,0.052),vec3f(0.69,0.79,0.87),zenith);
  let pos=(p-view.gridOrigin.xyz)/(view.gridCell.xyz*view.gridExtent.xyz);
  let bounced=textureSampleLevel(probes,probeFilter,pos,0.).rgb;
  let beams=pow(max(0.,cos((p.x+r.x*9.+p.z+r.z*9.)*0.89)),22.);
  return (sky*0.45+bounced*0.7+vec3f(0.99,0.7,0.42)*beams*zenith*(1.-roughness))*view.power.x;
}

fn indirect(p: vec3f, n: vec3f) -> vec3f {
  let pos=(p-view.gridOrigin.xyz)/(view.gridCell.xyz*view.gridExtent.xyz);
  let probe=textureSampleLevel(probes, probeFilter,pos,0.).rgb;
  let hemi=mix(vec3f(0.044,0.036,0.031),vec3f(0.16,0.19,0.23),n.y*0.5+0.5);
  var sun=vec3f(0.);
  if (view.roofGrid.x>0. && p.y>=view.roof.w-1.) {
  let local=p.xz-view.roof.xz;
  let room=view.roofGrid.xy-abs(local);
  let skylight=smoothstep(0.,6.,min(room.x,room.y)+2.)*smoothstep(-1.,0.,p.y-view.roof.w);
  // Project the roof grid through the shaft. The penumbra widens toward the ground.
  let h=max(0.,view.roof.y-p.y);
  let hit=local+view.sunSlope.xy*h;
  let edge=view.roofGrid.xy-abs(hit);
  let aperture=smoothstep(0.,3.,min(edge.y-0.2,edge.x-0.1));
  let beam=abs(fract(hit/view.roofGrid.zw+0.5)-0.5);
  let blur=0.021+h*0.0019;
  let stripe=smoothstep(0.,blur,beam.x-0.021)*smoothstep(0.,blur,beam.y-0.028);
  let l=normalize(vec3f(view.sunSlope.x,1.,view.sunSlope.y));
  sun=vec3f(0.65,0.67,0.66)*skylight*aperture*(0.4+0.6*stripe)*max(dot(n,l),0.);
  }
  return (hemi+probe*1.16+sun)*view.power.x+vec3f(0.081,0.009,0.006)*view.power.z;
}
fn sampleShadow(world: vec3f, n: vec3f, torch: bool) -> f32 {
  let c=lightClip(world+n*0.018,torch);
  let proj=c.xyz/max(0.001,c.w);
  if (max(abs(proj.x),abs(proj.y))>=0.994 || proj.z<0. || proj.z>=1.) { return 1.; }
  let uv=proj.xy*vec2f(0.25,-0.5)+vec2f(select(0.75,0.25,torch),0.5);
  return textureSampleCompareLevel(shadows,shadowFilter,uv,proj.z-0.00028);
}
fn fresnel(f0: vec3f, cosTheta: f32) -> vec3f {
  return f0+(1.-f0)*pow(saturate(1.-cosTheta),5.);
}
// Cook-Torrance, GGX distribution, Schlick masking and energy-conserving diffuse.
fn brdf(n: vec3f, v: vec3f, l: vec3f, roughness: f32, f0: vec3f, diffuse: vec3f) -> vec3f {
  let h=normalize(l+v);
  let nl=saturate(dot(n,l));
  let nv=max(dot(n,v),0.002);
  let nh=saturate(dot(n,h));
  let a=roughness*roughness;
  let a2=a*a;
  let k=(roughness+1.)*(roughness+1.)*0.125;
  let t=nh*nh*(a2-1.)+1.;
  let D=a2/(3.14159265*t*t+0.000001);
  let G=0.25/((nv*(1.-k)+k)*(nl*(1.-k)+k));
  let F=fresnel(f0,dot(h,v));
  return ((1.-F)*diffuse*0.31831+min(12.,D*G)*F)*nl;
}

@fragment fn shade(in: Raster, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let p=in.world;
  let mat=materials[u32(in.paint.x)];
  let tile=u32(in.paint.y);
  let kind=u32(mat.params.z);
  let n=normalize(select(-in.normal,in.normal,front));
  let v=normalize(view.eyeTime.xyz-p);
  let uv=in.uv;
  let dx=dpdx(uv);
  let dy=dpdy(uv);
  let mapped=select(p.xz,vec2f(select(p.x,p.z,abs(n.x)>0.7),p.y),abs(n.y)<0.6);
  let footprint=fwidth(mapped);
  var base=mat.albedo.rgb;
  var rough=max(0.075,mat.albedo.w);
  var emission=mat.params.y;
  let metal=mat.params.x;
  if (tile>=128u) {
    let i=tile-128u;
    let scale=vec2f(58./2048.,58./3072.);
    let coord=(vec2f(f32(i%32u),f32(i/32u))*64.+3.)/vec2f(2048,3072)+uv*scale;
    base*=textureSampleGrad(stock,paper,coord,dx*scale,dy*scale).rgb;
  } else if (tile>0u) {
    let j=tile-1u;
    var offset=vec2f(f32(j%8u)*512.,f32(j/8u)*128.);
    var size=vec2f(512,128);
    if (tile>=65u) { offset=vec2f(f32(tile-65u)*256.,1024.); size=vec2f(256,512); }
    let scale=(size-4.)/vec2f(4096,2048);
    let coord=(offset+2.)/vec2f(4096,2048)+uv*scale;
    let ink=textureSampleGrad(signs,paper,coord,dx*scale,dy*scale);
    if (ALPHA_TEST && ((kind==11u && ink.a<0.44) || (kind==14u && ink.a<0.4))) { discard; }
    base*=ink.rgb;
  }
  if (kind==1u || kind==3u) {
    let marble=grain(mapped*0.91)+0.43*grain(mapped*5.);
    let vein=smoothstep(0.73,1.,cos(6.1*marble+mapped.x*2.5+mapped.y*1.7));
    base*=0.89+0.13*marble-0.11*vein;
    if (kind==3u) {
      let st=mapped/1.6;
      let edge=(0.5-abs(fract(st)-0.5))*1.6;
      let joint=smoothstep(vec2f(0.),footprint+0.003,vec2f(0.009)+footprint*0.34-edge);
      let fade=saturate(1.-max(footprint.x,footprint.y)*3.);
      base*=1.-0.61*max(joint.x,joint.y)*fade-0.038*noise(floor(st));
      rough+=0.055*vein;
    }
  }
  if (kind==2u) {
    let band=grain(vec2f(mapped.x*2.8,mapped.y*57.+2.7*sin(mapped.x*2.8)));
    base*=0.71+0.44*band;
  }
  if (kind==6u || kind==4u || kind==5u) {
    base*=0.84+0.12*grain(mapped*18.)+0.15*grain(mapped*75.);
    if (kind==5u) { base*=0.87+0.13*abs(sin(mapped.x*77.)*cos(mapped.y*58.)); }
  }
  if (kind==10u) {
    emission*=0.84+0.16*sin(view.eyeTime.w*4.+p.x*0.5)+0.38*smoothstep(0.91,1.,fract(uv.y+view.eyeTime.w*0.18));
    base*=0.86+0.14*sin(uv.y*420.);
  }
  let diffuse=base*(1.-metal);
  let f0=mix(vec3f(0.041),base,metal);
  var ao=in.paint.z;
  let floorBand=(p.y-view.gridOrigin.y+0.075)/view.gridCell.y;
  let localY=fract(floorBand)*view.gridCell.y-0.075;
  if (localY<0.9) {
    let groundUV=(p.xz-view.gridOrigin.xz)/(view.gridCell.xz*view.gridExtent.xz);
    let baked=textureSampleLevel(grounding,probeFilter,groundUV,i32(floor(floorBand)),0.).r;
    ao*=mix(baked,1.,smoothstep(0.,0.9,localY));
  }
  let refl=reflect(-v,n);
  var color=diffuse*indirect(p,n)*ao;
  let spec=fresnel(f0,max(0.,dot(n,v)));
  color+=environment(p,refl,rough)*spec*(1.-0.68*rough)*ao;
  let cell=vec3u(clamp(floor((p+n*0.1-view.gridOrigin.xyz)/view.gridCell.xyz),vec3f(0.),view.gridExtent.xyz-1.));
  let offset=((cell.z*u32(view.gridExtent.y)+cell.y)*u32(view.gridExtent.x)+cell.x)*2u;
  let start=clusters[offset];
  let end=start+clusters[offset+1u];
  for (var i=start;i<end;i++) {
    let id=clusters[i];
    let lamp=lamps[id];
    let toLight=lamp.position.xyz-p;
    let d2=dot(toLight,toLight);
    let atten=1.-d2/(lamp.position.w*lamp.position.w);
    if (atten<=0. || dot(toLight,n)<=0.) {continue;}
    let l=toLight*inverseSqrt(max(0.00001,d2));
    var intensity=lamp.color.w*atten*atten/(1.+d2);
    if (lamp.circuit.x>0.) {
      intensity*=smoothstep(lamp.circuit.x-0.26,lamp.circuit.x+0.1,l.y);
    }
    if (id==u32(view.localLamp.w)) { intensity*=sampleShadow(p,n,false); }
    var light=lamp.color.rgb*view.power.y;
    if (lamp.circuit.y==1.) { light*=0.45+0.55*sin(view.eyeTime.w*3.+lamp.position.z)*sin(view.eyeTime.w*3.+lamp.position.z); }
    if (lamp.circuit.y==2.) { light=lamp.color.rgb; }
    if ((id%3u)==0u) {
      light+=vec3f(2.5,0.09,0.03)*view.power.z*(0.72+0.28*sin(view.eyeTime.w*4.5+f32(id%7u)));
    }
    color+=brdf(n,v,l,rough,f0,diffuse)*light*intensity;
  }
  if (view.power.w>0.) {
    let radius=distance(view.eyeTime.xyz,p);
    let alignment=dot(-v,view.forwardNear.xyz);
    let cone=smoothstep(0.842,0.976,alignment)*(0.73+0.27*smoothstep(0.973,0.998,alignment));
    let intensity=130.*cone/(1.+radius*radius)*sampleShadow(p,n,true);
    color+=brdf(n,v,v,rough,f0,diffuse)*vec3f(0.94,0.98,1.)*intensity*view.power.w;
  }
  color*=0.43+0.57*ao;
  var emitPower=select(view.power.y,1.,kind==15u);
  if (kind==8u || kind==10u) {
    let retained=smoothstep(0.005,0.064,view.power.y);
    emitPower+=max(0.,0.32-view.power.y)*retained*step(0.43,fract(f32(tile)*0.618));
  }
  color+=base*emission*emitPower;
  let strength=select(0.,clamp((1.-rough)*0.39+metal*0.24,0.,0.85),kind==3u || kind==12u || kind==13u || metal>0.58);
  return vec4f(max(color,vec3f(0.)),strength);
}

// Accumulate radiance and optical depth. Order-independent transmission retains overlapping glass layers.
@fragment fn glass(in: Raster) -> @location(0) vec4f {
  let mat=materials[u32(in.paint.x)];
  let v=normalize(view.eyeTime.xyz-in.world);
  let n=normalize(in.normal);
  let edge=pow(1.-abs(dot(n,v)),4.);
  let env=environment(in.world,reflect(-v,n),0.08);
  let opacity=min(0.82,mat.params.w+0.54*edge);
  let optical=-log(1.-opacity);
  let tint=mat.albedo.rgb*(0.34*view.power.x+0.06)+env*(0.45+edge);
  return vec4f(tint*optical,optical);
}
