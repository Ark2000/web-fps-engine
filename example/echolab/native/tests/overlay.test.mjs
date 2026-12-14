import {test} from 'node:test'
import assert from 'node:assert/strict'
import {HudUpload} from '../hud.mjs'
import {readPad} from '../pad.mjs'
import {matchesDesktop,awaitForeground} from '../window.mjs'

test('HUD transfers update and remove text exactly, including the partial last row group',()=>{
  const w=321,h=183
  const source=Buffer.alloc(w*h*4),display=Buffer.alloc(source.length)
  const cache=new HudUpload(w,h)
  const queue={writeTexture({origin:[x,y]=[0,0]},buffer,layout,[width,height]){
    assert.ok(x+width<=w&&y+height<=h)
    for(let i=0;i<height;i++)
      buffer.copy(display,((y+i)*w+x)*4,i*layout.bytesPerRow,i*layout.bytesPerRow+width*4)
  }}
  const send=()=>{
    const n=cache.send(queue,{},source)
    assert.deepEqual(display,source)
    for(let band=0;band<32;band++){
      const start=band*cache.band*w*4
      const pixels=source.subarray(start,start+cache.band*w*4)
      assert.equal(Boolean(cache.mask&(1<<band)),pixels.some(Boolean))
    }
    return n
  }
  assert.equal(send(),w*h*4)
  assert.equal(send(),0)
  const patch={x:10,y:171,w:79,h:12}
  const changed=Buffer.alloc(patch.w*patch.h*4,137)
  assert.equal(cache.region(queue,{},patch,changed),changed.length)
  assert.equal(cache.region(queue,{},patch,changed),0)
  changed[4*(patch.w*6+29)+1]=0
  assert.equal(cache.region(queue,{},patch,changed),4)
  assert.equal(display[4*(w*(patch.y+6)+patch.x+29)+1],0)
  changed.fill(137)
  assert.equal(cache.region(queue,{},patch,changed),4)
  assert.equal(cache.mask>>>0,0x70000000)
  assert.equal(display[4*(171*w+10)],137)
  assert.equal(display[4*(182*w+88)],137)
  assert.equal(display[4*(171*w+9)],0)
  assert.deepEqual(display,cache.previous)
  assert.ok(send()>0)
  assert.equal(cache.mask,0)
  assert.equal(send(),0)
  assert.throws(()=>cache.region(queue,{}, {...patch,y:172},changed),/subregion/)
  source.writeUInt32LE(0x80ce0730,4*(127*w+151))
  assert.ok(send()<=16*4)
  source.fill(0)
  assert.ok(send()<=16*4)
  let value=11033
  for(let n=0;n<75;n++){
    for(let k=0;k<1+n%11;k++){
      value=(Math.imul(value,1664525)+1013904223)>>>0
      source.writeUInt32LE(value,4*(value%(w*h)))
    }
    assert.ok(send()>0)
    assert.equal(send(),0)
  }
  source.fill(0xff);send()
  source.fill(0);send()
})
test('controller binder supplies standard axes and trigger thresholds',()=>{
  const state={buttons:Array.from({length:17},()=>({})),axes:[]}
  const p=readPad(state,{leftStickX:-.43,rightStickY:.3,leftTrigger:.55,rightTrigger:.31},{a:true,start:true,dpadLeft:true})
  assert.deepEqual(p.axes,[-.43,0,0,.3])
  assert.deepEqual(p.buttons.flatMap((b,i)=>b.pressed?[i]:[]),[0,6,9,14])
  assert.equal(p.buttons[7].value,.31)
  readPad(state,{},{});assert.ok(!p.buttons.some(b=>b.pressed))
})
test('desktop, HWND and SDL dimensions must agree before a fullscreen run is accepted',()=>{
  const d={x:-2560,y:0,width:2560,height:1600}
  const r={...d,visible:true,fullscreen:true,pixels:[2560,1600]}
  assert.ok(matchesDesktop(r,d))
  for(const change of [{visible:false},{fullscreen:false},{x:0},{width:1440},{height:900},{pixels:[1440,900]}])
    assert.equal(matchesDesktop({...r,...change},d),false)
})
test('an optimistic SDL focus flag cannot start a run before Windows activation',async()=>{
  let calls=0,flashing=false
  const session={
    window:{focused:true,flash(){flashing=true},stopFlashing(){flashing=false}},
    measure:{foreground(){return ++calls>2}},
    alive:()=>true,
  }
  assert.ok(await awaitForeground(session,1000)>0)
  assert.equal(flashing,false)
  assert.equal(await awaitForeground(session),0)
  session.measure.foreground=()=>false
  await assert.rejects(awaitForeground(session,-1),/foreground/)
  assert.equal(flashing,false)
  session.alive=()=>false
  await assert.rejects(awaitForeground(session),/interrupted/)
})
