import assert from 'node:assert/strict'
import {test} from 'node:test'
import {MirrorBudget} from '../mirror.mjs'
test('automatic reflections ignore isolated stalls, engage under load and recover',()=>{
  const budget=new MirrorBudget()
  for(let i=0;i<120;i++)assert.equal(budget.update(true,i%10===0?.023:.007),false)
  assert.equal(budget.update(true,.01),false)
  assert.equal(budget.update(true,.01),false)
  assert.equal(budget.update(true,.01),true)
  for(let i=0;i<35;i++)assert.equal(budget.update(true,.007),true)
  assert.equal(budget.update(true,.007),false)
  for(let i=0;i<12;i++)budget.update(true,.014)
  assert.equal(budget.pressure,true)
  assert.equal(budget.update(false,.018),false)
  for(let i=0;i<6;i++)assert.equal(budget.update(false,.019),false)
  for(let i=0;i<6;i++)budget.update(true,.015)
  assert.equal(budget.update(true,.1),false)
})
