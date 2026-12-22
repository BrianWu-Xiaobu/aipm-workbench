import {createServer} from 'node:http'
import {strict as assert} from 'node:assert'
const {evaluate}=await import(process.cwd()+'/eval.mjs')
const {samples}=await import(process.cwd()+'/public/sample.js')
let count=0
const srv=createServer(async(req,res)=>{
 let s='';for await(const c of req)s+=c
 const data=JSON.parse(s)
 if(data.messages){assert.ok(!s.includes("已经到账"));count++;res.end(JSON.stringify({choices:[{message:{content:"已发起，请在订单详情查看退款进度"}}]}))}
 else res.end(JSON.stringify({reply:"已发起，请在订单详情查看退款进度"}))
}).listen(19988,'127.0.0.1')
try{
const url='http://127.0.0.1:19988'
const job={stop:new AbortController()}
const models=[1,2,3].map(i=>({url,model:'local'+i}))
const d={live:true,kind:2,prompt:'实测',models,cases:samples().slice(0,1),repeat:3}
let r=await evaluate(d,job)
assert.equal(count,9);assert.equal(r.rows.length,9)
r=await evaluate({...d,kind:3,target:'http',agentUrl:url,cases:samples(true).slice(0,1)},job)
assert.ok(r.rows.every(x=>x.status==='待核'));console.log('local API x 9 + agent missing evidence x 3 OK')
}finally{srv.close()}
