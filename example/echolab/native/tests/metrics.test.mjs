import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Trace,profile1080,profile1600,meetsBudget} from '../metrics.mjs'
import {optionsFor} from '../run.mjs'
import {scan} from '../platform.mjs'

function interval(dt,count,gapAt,gap=0) {
  const trace=new Trace({timestamps:false},4)
  const drawn={draws:7,mirrorDraws:4,shadowDraws:8,depthDraws:2,
    triangles:5000,mirrorTris:3021,depthTris:25,shadowTris:3700,hudBytes:0}
  let now=9000
  for(let i=0;i<count;i++){
    const end=now+dt+(i===gapAt?gap:0)
    trace.frame(now,now+.15,now+.55,end,drawn)
    now=end
  }
  return trace.report(now)
}
test('counts actual swaps over every rolling second and includes the GPU drain',async()=>{
  const {result:r}=await interval(4,500)
  assert.equal(r.frames,500)
  assert.equal(r.ms,2000)
  assert.equal(r.fps,250)
  assert.equal(r.worstSecond,250)
  assert.equal(r.minSwapsInSecond,250)
  assert.equal(r.summary.triangles.mean,11746)
  assert.equal(r.summary.draws.mean,21)
})
test('a high mean cannot mask an internal hitch spanning two reporting buckets',async()=>{
  const {result:r}=await interval(4,750,218,334)
  assert.ok(r.fps>200)
  assert.ok(r.minSwapsInSecond<180)
  assert.ok(r.worstSecond<180)
  assert.equal(r.over16ms,1)
  assert.equal(r.slowFrames,1)
  assert.ok(r.onePercentLow<40)
})
test('1080p accepts 100 every second and rejects 99 even with a fast average',async()=>{
  assert.deepEqual(profile1080,{width:1920,height:1080,target:100})
  assert.deepEqual(profile1600,{width:2560,height:1600,target:180})
  const {result:edge}=await interval(10,300)
  assert.equal(edge.minSwapsInSecond,100)
  assert.equal(edge.worstSecond,100)
  assert.equal(edge.slowFrames,0)
  assert.equal(meetsBudget(edge,profile1080.target),true)
  assert.equal(meetsBudget(edge,profile1600.target),false)
  const {result:hitch}=await interval(5,650,250,505)
  assert.ok(hitch.fps>150)
  assert.equal(hitch.minSwapsInSecond,99)
  assert.equal(meetsBudget(hitch,profile1080.target),false)
  assert.equal(meetsBudget({...edge,minSwapsInSecond:99},profile1080.target),false)
  assert.equal(meetsBudget({...edge,worstSecond:99.99},profile1080.target),false)
})
test('a subsecond run never produces an eligible rolling second',async()=>{
  const {result:r}=await interval(3,320)
  assert.equal(r.minSwapsInSecond,null)
  assert.equal(r.worstSecond,null)
})
test('native game and test use immediate fullscreen by default, offscreen mode stays diagnostic',()=>{
  const game=optionsFor([])
  assert.equal(game.fullscreen,true)
  assert.equal(game.isolated,false)
  assert.equal(game.benchmark,false)
  const official=optionsFor(['--benchmark'])
  assert.deepEqual([official.width,official.height],[1920,1080])
  assert.equal(official.fullscreen,true)
  assert.equal(official.isolated,true)
  for(const flag of ['--throughput','--window','--hidden'])assert.equal(optionsFor(['--benchmark',flag]).fullscreen,false)
})
test('SDL physical keys include number row, function keys and both modifiers',()=>{
  assert.deepEqual([26,4,22,7,30,33,39,41,60,68,224,229].map(scan),
    ['KeyW','KeyA','KeyS','KeyD','Digit1','Digit4','Digit0','Escape','F3','F11','ControlLeft','ShiftRight'])
})
