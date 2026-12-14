#version 450
precision highp float;
#include "frame.glsl"
layout(set=1,binding=0) uniform sampler2D image;
layout(set=2,binding=0) uniform sampler2D reflection;
layout(set=3,binding=0) uniform sampler2D depthMap;
layout(location=0)in vec2 uv;
layout(location=1)in vec3 p;
layout(location=2)in vec3 normal;
layout(location=3)flat in vec4 base;
layout(location=4)flat in vec4 glow;
layout(location=5)flat in vec4 flags;
layout(location=0)out vec4 color;
float lamp(vec3 d,vec3 n){float r=dot(d,d)+.21;return max(dot(n,d)*inversesqrt(r),0.)/r;}
void main(){
 if(pc.pass==2){color=vec4(0);return;}
 vec4 t=texture(image,uv);
 float a=t.a*base.a;
 #ifndef OPAQUE
 if(a<flags.z)discard;
 #endif
 int bits=int(flags.w);
 vec3 n=normalize(normal);
 #ifndef FAST
 if(f.material.x>.5&&flags.y!=0.){
   vec3 v=cross(dFdy(p),n),w=cross(n,dFdx(p));
   float det=dot(dFdx(p),v);
   n=normalize(n-(v*dFdx(t.r)+w*dFdy(t.r))*flags.y*.35*sign(det)/max(abs(det),1e-8));
 }
 #endif
 vec3 rgb=t.rgb*base.rgb;
 if(f.eye.w>.5){rgb=rgb*(.6+max(dot(n,normalize(vec3(.2,.5,1.))),0.))+glow.rgb;color=vec4(sqrt(rgb/(rgb+.55)),a);return;}
 vec2 st=gl_FragCoord.xy/f.screen.xy;
 if((bits&1)==0){
   vec3 light=vec3(.24,.31,.35)*f.screen.w*(.76+.24*n.y);
   float shadow=1.;
   #ifndef FAST
   if(f.material.z>.5&&pc.pass==0){
     vec4 q=project(f.light*vec4(p,1));vec3 s=q.xyz/q.w;
     if(q.w>0.&&max(abs(s.x),abs(s.y))<1.&&texture(depthMap,s.xy*.5+.5).r<s.z-.001)shadow=.27;
   }
   #endif
   if(p.z>4.85)light+=vec3(2.1,1.06,.35)*lamp(vec3(1.14,1.74,7.18)-p,n);
   else if(p.z< -5.2){
     light+=vec3(.53,.035,.012)*lamp(vec3(-2.08,1.9,-8.09)-p,n);
     light+=vec3(.28,.75,1.02)*f.right.w*lamp(vec3(-.65,2.42,-12.63)-p,n);
     light+=vec3(.86,.27,.04)*lamp(vec3(.21,2.08,-17.39)-p,n);
   }else{
     light+=f.right.w*(vec3(1.59,3.26,3.88)*lamp(vec3(-2.14,2.88,-2.83)-p,n)
      +vec3(2.1,3.1,3.56)*lamp(vec3(2.59,2.96,.88)-p,n)
      +vec3(.98,.46,.12)*lamp(vec3(-2.54,1.54,.4)-p,n)
      +vec3(1.23,.65,.22)*lamp(vec3(5.23,2.08,-1.82)-p,n));
     light+=mix(vec3(1.21,.24,.02),vec3(.12,.69,.31),f.effects.w)*lamp(vec3(.21,2.97,-4.82)-p,n);
   }
   if(f.torch.w>.001){
     vec3 d=p-f.torch.xyz,ray=normalize(d);
     float cone=smoothstep(.59,.96,dot(ray,f.axis.xyz));
     light+=vec3(1,.88,.67)*f.torch.w*cone*max(dot(-ray,n),0.)*shadow/(.92+.12*dot(d,d));
   }else light*=shadow;
   if(f.flame.w>.001)light+=vec3(.41,.19,.052)*f.flame.w*lamp(f.flame.xyz-p,n);
   rgb=rgb*light+glow.rgb*((bits&2)!=0?t.rgb:vec3(1));
 }
 vec3 eye=p-f.eye.xyz;
 rgb=mix(rgb,vec3(.022,.04,.045),min(.72,.0021*dot(eye,eye)))*f.up.w*f.exposure.x;
 #ifndef FAST
 if(f.material.w>.5&&f.torch.w>.001){
   vec3 ray=normalize(eye);float air=0.;
   for(int i=1;i<=5;i++){
     vec3 d=f.eye.xyz+ray*min(12.,length(eye))*float(i)*.18-f.torch.xyz;
     air+=smoothstep(.73,.97,dot(normalize(d),f.axis.xyz))/(1.+dot(d,d));
   }
   rgb+=vec3(1,.86,.63)*air*.003*f.torch.w;
 }
 #endif
 float l=dot(rgb,vec3(.24,.68,.08));
 rgb=mix(rgb,vec3(1.11,.86,.56)*l+.033,f.effects.x);
 rgb=mix(rgb,vec3(.4,1,.49)*sqrt(l)*1.38,f.axis.w);
 rgb=sqrt(rgb/(rgb+.69));
 #ifdef FAST
 vec2 d=st-.5;
 rgb*=1.-dot(d,d)*(f.screen.z+.38*f.effects.y+.14*f.effects.z);
 #else
 if(pc.pass==0&&(bits&8)!=0&&f.material.y>.5)rgb=mix(rgb,texture(reflection,st+n.xz*.017).rgb,.37);
 #endif
 color=vec4(rgb,a);
}
