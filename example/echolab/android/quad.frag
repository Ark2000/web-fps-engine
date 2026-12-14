#version 450
#include "frame.glsl"
layout(location=0)in vec2 uv;
layout(location=0)out vec4 color;
layout(set=1,binding=0)uniform sampler2D hud;
layout(set=2,binding=0)uniform sampler2D scene;
layout(set=3,binding=0)uniform sampler2D depthMap;
void main(){
 #ifdef FAST
 color=texture(hud,uv);
 #else
 vec2 d=uv-.5;
 vec2 q=uv+d*(dot(d,d)-.5)*.096*f.post.w;
 vec3 rgb=texture(scene,q).rgb;
 if(f.eye.w<.5){
   if(f.optics.x>.5){
     vec2 shift=d*dot(d,d)*.003;
     rgb.r=texture(scene,q+shift).r;rgb.b=texture(scene,q-shift).b;
   }
   if(f.post.x>.5||f.post.y>.5){
     float z=texture(depthMap,q).r,ao=0.;
     vec3 bloom=vec3(0);
     int count=f.optics.w>.5?12:6;
     for(int i=0;i<count;i++){
       float angle=float(i)*2.4;
       vec2 coord=q+vec2(cos(angle),sin(angle))*(2.+float(i))/f.screen.xy;
       float diff=z-texture(depthMap,coord).r;
       ao+=smoothstep(.0002,.001,diff)*(1.-smoothstep(.008,.03,diff));
       bloom+=max(texture(scene,coord).rgb-.61,vec3(0));
     }
     rgb*=1.-f.post.x*.44*ao/float(count);
     rgb+=bloom*.5*f.post.y/float(count);
   }
   rgb*=1.-dot(d,d)*(f.screen.z+.38*f.effects.y+.14*f.effects.z);
   if(f.post.z>0.)rgb+=f.post.z*.062*(fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))+f.optics.y))-.5);
 }
 vec4 ui=texture(hud,uv);
 color=vec4(rgb*(1.-ui.a)+ui.rgb,1);
 #endif
 vec3 pad=f.reserved[0].xyz;
 vec2 offset=uv*f.exposure.zw-pad.xy;
 if(pad.z>0.&&all(lessThan(abs(offset),vec2(1.5*pad.z)))){
   float ring=length(offset)-pad.z;
   float knob=length(offset-f.reserved[1].xy*pad.z)-pad.z*.42;
   float alpha=(ring<0.?.2:0.)+(knob<0.?.16:0.);
   vec3 rgb=knob<0.?vec3(.15):vec3(0.);
   if(abs(ring)<.6||abs(knob)<.6){alpha=.52;rgb=vec3(.49);}
   color=vec4(rgb,alpha)+(1.-alpha)*color;
 }
}
