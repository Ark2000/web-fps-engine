struct ObjectData {mat4 world;vec4 color,glow,material,uv;};
layout(std430,set=0,binding=0) readonly buffer Frame {
 mat4 vp;
 vec4 eye,right,up,torch,axis,flame,effects,screen,material,post,optics,exposure;
 mat4 light;
 vec4 reserved[4];
 ObjectData objects[];
} f;
layout(push_constant) uniform Options {int pass;} pc;
vec4 project(vec4 clip){clip.y=-clip.y;clip.z=(clip.z+clip.w)*.5;return clip;}
