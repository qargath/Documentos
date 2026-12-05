import assert from 'node:assert/strict'
import {inferPageMargins,moveMargin,resizeTextBox,horizontalPdfAxis,POINTS_PER_CM,type GuideObject} from '../src/pdf/page-guides.ts'
const objects:GuideObject[]=[
  {type:1,rect:[.2,.10,.6,.02]},
  {type:1,rect:[.2,.14,.6,.02]},
  {type:1,rect:[.2,.40,.6,.02]},
  {type:1,rect:[.2,.8,.2,.02]},
  {type:3,rect:[0,0,1,1]}
]
const margins=inferPageMargins(objects,600,800)
assert.equal(margins.left,.2)
assert.equal(margins.right,.8)
assert.equal(margins.top,.1)
assert.ok(Math.abs(margins.bottom-.82)<1e-9)
assert.equal(moveMargin(margins,'left',.99).left,.75)
assert.equal(moveMargin(margins,'bottom',0).bottom,.15000000000000002)
assert.deepEqual(resizeTextBox({left:.3,right:.7},'right',.79,margins,.05,.02),{left:.3,right:.8})
assert.deepEqual(resizeTextBox({left:.3,right:.7},'left',.21,margins,.05,.02),{left:.2,right:.7})
assert.equal(resizeTextBox({left:.3,right:.7},'right',1.2,margins,.05,0).right,1)
assert.equal(resizeTextBox({left:.3,right:.7},'left',.9,margins,.05,0).left,.6499999999999999)
const axis=horizontalPdfAxis([1,0,0,-1,-20,800],600)!
assert.equal(axis.toPdf(.2),140)
assert.equal(axis.toFraction(140),.2)
assert.equal(horizontalPdfAxis([0,1,1,0,0,0],600),null)
assert.ok(Math.abs(POINTS_PER_CM*2.54-72)<1e-9)
console.log('reglas en centímetros, márgenes y límites de redimensionamiento ok')
