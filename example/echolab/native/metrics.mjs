export const profile1080=Object.freeze({width:1920,height:1080,target:100})
export const profile1600=Object.freeze({width:2560,height:1600,target:180})
export const meetsBudget=(p,target)=>p.fps>=target && p.worstSecond>=target && p.minSwapsInSecond>=target
const slots={shadow:0,mirror:2,main:4,contact:6,grade:8}
const round=n=>Number(n.toFixed(4))
export const yieldFrame=()=>new Promise(resolve=>setImmediate(resolve))

// Reuse one query set. Resolve each frame to its own 256-byte aligned slice.
// No mapping or waiting on a query until the whole timed segment is drained.
export class Trace {
  constructor(host,seconds,target=profile1080.target) {
    this.target=target
    this.device=host.device
    const n=this.limit=Math.ceil(2400*Math.max(1,seconds))
    this.shadowed=new Uint8Array(n)
    this.mirrors=new Uint8Array(n)
    this.mirrorBudget=new Uint8Array(n)
    this.times=new Float64Array(n)
    this.cpu=new Float64Array(n)
    this.logic=new Float64Array(n)
    this.wait=new Float64Array(n)
    this.presented=new Float64Array(n)
    this.hudBytes=new Uint32Array(n)
    this.draws=new Uint32Array(n)
    this.tris=new Uint32Array(n)
    this.count=0
    this.width=0
    if(host.timestamps){
      this.q=this.device.createQuerySet({type:'timestamp',count:10})
      this.data=this.device.createBuffer({size:n*256,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC})
      this.read=this.device.createBuffer({size:n*256,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST})
      const ranges={}
      for(const [name,index] of Object.entries(slots))ranges[name]={querySet:this.q,beginningOfPassWriteIndex:index,endOfPassWriteIndex:index+1}
      this.ts=name=>ranges[name]
      this.finish=enc=>enc.resolveQuerySet(this.q,0,10,this.data,this.count*256)
    }
  }
  frame(start,sim,render,swapped,stats,itemView=false) {
    const i=this.count++
    if(i>=this.limit)throw Error('Trace storage exceeded')
    this.times[i]=start
    this.cpu[i]=render-start
    this.logic[i]=sim-start
    this.hudBytes[i]=stats.hudBytes
    this.wait[i]=swapped-render
    this.presented[i]=swapped
    this.draws[i]=stats.draws+stats.mirrorDraws+stats.shadowDraws+stats.depthDraws
    this.tris[i]=stats.triangles+stats.mirrorTris+stats.shadowTris+stats.depthTris
    this.shadowed[i]=+(stats.shadowDraws>0)
    this.mirrors[i]=stats.reprojected?2:stats.mirrorTris>0?1:0
    this.mirrorBudget[i]=stats.mirrorBudget?1:0
    if(stats.triangles<=0||(!itemView&&stats.mirrorTris<=0))throw Error('Scene or reflection was not drawn')
  }
  async report(end){
    const n=this.count
    let marks
    if(this.q){
      const enc=this.device.createCommandEncoder()
      enc.copyBufferToBuffer(this.data,0,this.read,0,n*256)
      this.device.queue.submit([enc.finish()])
      await this.read.mapAsync(GPUMapMode.READ,0,n*256)
      marks=new BigUint64Array(this.read.getMappedRange(0,n*256))
    }
    const ms=end-this.times[0]
    const m={mirror:Array.from(this.mirrors.subarray(0,n)),mirrorBudget:Array.from(this.mirrorBudget.subarray(0,n)),hudBytes:Array.from(this.hudBytes.subarray(0,n)),frameMs:[],cpuMs:[],simulationMs:[],swapMs:[],draws:[],triangles:[]}
    if(marks)Object.assign(m,{gpuMs:[],gpuShadows:[],gpuMirror:[],gpuMain:[],gpuAO:[],gpuBloom:[],gpuGrade:[]})
    let worstSecond=Infinity,slowFrames=0,slowestBlock=0
    const blocks=[]
    for(let i=0,j=0;i<n;i++){
      const x=i+1<n?this.times[i+1]:end
      const dt=x-this.times[i]
      if(!Number.isFinite(dt)||dt<=0)throw Error('Invalid wall clock interval')
      m.frameMs.push(dt)
      m.cpuMs.push(this.cpu[i]);m.simulationMs.push(this.logic[i]);m.swapMs.push(this.wait[i])
      m.draws.push(this.draws[i]);m.triangles.push(this.tris[i])
      if(dt>1000/this.target)slowFrames++
      while(j<i && x-this.times[j+1]>=1000)j++
      if(x-this.times[j]>=1000){
        const rate=(i-j+1)*1000/(x-this.times[j])
        if(rate<worstSecond){worstSecond=rate;slowestBlock=this.times[j]-this.times[0]}
      }
      const bucket=Math.floor((this.times[i]-this.times[0])/1000)
      blocks[bucket]=(blocks[bucket]||0)+1
      if(marks){
        const k=i*32
        const span=(a,b)=>Number(marks[k+b]-marks[k+a])/1e6
        const t=span(this.shadowed[i]?0:2,9)
        if(!(t>0&&t<10000))throw Error('Invalid GPU timestamp at '+i+': '+t)
        m.gpuMs.push(t)
        m.gpuShadows.push(this.shadowed[i]?span(0,2):0)
        m.gpuMirror.push(span(2,3));m.gpuMain.push(span(4,5))
        m.gpuAO.push(span(6,7));m.gpuBloom.push(span(7,8));m.gpuGrade.push(span(8,9))
      }
    }
    if(marks)this.read.unmap()
    const summary={}
    for(const [name,col] of Object.entries(m)){
      const sorted=col.slice().sort((a,b)=>a-b)
      const rank=q=>round(sorted[Math.ceil(q*n)-1])
      summary[name]={mean:round(sorted.reduce((a,b)=>a+b,0)/n),p50:rank(.5),p95:rank(.95),p99:rank(.99),max:rank(1)}
    }
    const slowest=m.frameMs.slice().sort((a,b)=>b-a).slice(0,Math.ceil(n/100))
    const onePercentLow=1000*slowest.length/slowest.reduce((sum,v)=>sum+v,0)
    // Count swap returns in every possible contiguous 1.000 s interval.
    // Report the final queue drain in wall time as well as in the tail.
    let minSwaps=Infinity
    for(let i=-1,j=0;i<n;i++){
      const stop=(i<0?this.times[0]:this.presented[i])+1000
      if(stop>end)break
      while(j<n&&this.presented[j]<=stop)j++
      minSwaps=Math.min(minSwaps,j-i-1)
    }
    m.swapAtMs=Array.from(this.presented.subarray(0,n),x=>x-this.times[0])
    const fps=1000*n/ms
    const result={frames:n,mirrorGeometry:m.mirror.filter(x=>x===1).length,mirrorReprojected:m.mirror.filter(x=>x===2).length,
      mirrorBudget:m.mirrorBudget.reduce((sum,v)=>sum+v,0),ms:round(ms),fps:round(fps),p99ms:summary.frameMs.p99,slowFrames,over16ms:m.frameMs.filter(t=>t>16.667).length,
      worstSecond:Number.isFinite(worstSecond)?round(worstSecond):null,slowestAtMs:round(slowestBlock),
      minSwapsInSecond:isFinite(minSwaps)?minSwaps:null,onePercentLow:round(onePercentLow),
      target:this.target,metTarget:fps>=this.target,perSecond:blocks.slice(0,Math.floor(ms/1000)),summary}
    // Keep raw timing precision across rolling one-second boundaries.
    const trace=Object.fromEntries(Object.entries(m).map(([name,a])=>
      [name,name==='frameMs'||name==='swapAtMs'?a:a.map(round)]))
    return {result,trace}
  }
  dispose(){this.q?.destroy();this.data?.destroy();this.read?.destroy()}
}
