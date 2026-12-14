// WFE's input system distinguishes capture, target and bubble listeners.
// Deliver each SDL event to just one chain so a menu key cannot reach play.
export class Endpoint {
  listeners=new Map()
  addEventListener(type,fn,opts) {
    if(!this.listeners.has(type))this.listeners.set(type,[])
    this.listeners.get(type).push({fn,capture:opts===true||!!opts?.capture})
  }
  removeEventListener(type,fn) {
    const a=this.listeners.get(type)
    if(a)this.listeners.set(type,a.filter(l=>l.fn!==fn))
  }
  fire(e,capture) {
    e.currentTarget=this
    for (const l of this.listeners.get(e.type)||[]) {
      if (capture===l.capture) l.fn(e)
      if(e.immediate)break
    }
  }
}
export function route(chain,type,args) {
  const e={type,...args,target:chain.at(-1),timeStamp:performance.now(),
    preventDefault(){this.defaultPrevented=true},
    stopPropagation(){this.stopped=true},
    stopImmediatePropagation(){this.immediate=this.stopped=true},
  }
  for(const node of chain){node.fire(e,true);if(e.stopped)return e}
  for(let i=chain.length-1;i>=0;i--){chain[i].fire(e,false);if(e.stopped)break}
  return e
}
