#version 450
#include "frame.glsl"
layout(location=0)in vec3 position;
layout(location=1)in vec3 normal;
layout(location=2)in vec2 tex;
layout(location=0)out vec2 uv;
layout(location=1)out vec3 p;
layout(location=2)out vec3 n;
layout(location=3)flat out vec4 base;
layout(location=4)flat out vec4 glow;
layout(location=5)flat out vec4 flags;
void main(){
 ObjectData o=f.objects[gl_InstanceIndex];
 p=(o.world*vec4(position,1)).xyz;
 vec3 x=o.world[0].xyz,y=o.world[1].xyz,z=o.world[2].xyz;
 n=normalize(x*normal.x/max(dot(x,x),1e-10)+y*normal.y/max(dot(y,y),1e-10)+z*normal.z/max(dot(z,z),1e-10));
 if((int(o.material.w)&32)!=0){
   p=o.world[3].xyz+f.right.xyz*position.x*length(x)+f.up.xyz*position.y*length(y);
   n=cross(f.right.xyz,f.up.xyz);
 }
 if((int(o.material.w)&16)!=0)p.x=max(p.x,-1.379);
 uv=tex*o.uv.xy+o.uv.zw;base=o.color;glow=o.glow;flags=o.material;
 vec4 point=vec4(p,1);
 if(pc.pass==1)point.y=-point.y;
 gl_Position=project((pc.pass==2?f.light:f.vp)*point);
}
