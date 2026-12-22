import {createServer} from 'node:http'
const {harness}=await import(process.cwd()+'/runtime/harness.mjs')
let n=0;const srv=createServer(async(req,res)=>{
 let s=''; for await (const c of req)s+=c
 const body=JSON.parse(s||'{}')
 console.log(req.url,Object.keys(body),body.tools?.map(t=>t.name))
 const events=[
 {type:'message_start',message:{id:'msg_123',type:'message',role:'assistant',content:[],model:'deepseek-v4-flash',stop_reason:null,stop_sequence:null,usage:{input_tokens:12,output_tokens:1}}},
 {type:'content_block_start',index:0,content_block:{type:'text',text:''}},
 {type:'content_block_delta',index:0,delta:{type:'text_delta',text:'TEST_SUCCESS'}},
 {type:'content_block_stop',index:0},{type:'message_delta',delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:8}},{type:'message_stop'}]
 if(n++===0){
 events[1].content_block={type:'tool_use',name:'run_code',id:'ptc-1',input:{}}
 events[2].delta={type:'input_json_delta',partial_json:JSON.stringify({description:"检查题目数量",code:'inspect(new Set([1,1,3,3,5]).size)'})}
 events[4].delta.stop_reason='tool_use'
 console.log(body.tools[0].input_schema)
 }else console.log(JSON.stringify(body.messages.at(-1)).slice(-550))
 res.writeHead(200,{'Content-Type':'text/event-stream'})
 res.end(events.map(o=>'event: '+o.type+'\ndata: '+JSON.stringify(o)+'\n\n').join(''))
}).listen(19990,'127.0.0.1')
try{console.log(await harness({key:'local-only',url:'http://127.0.0.1:19990',model:'deepseek-v4-flash'},'这是测试','报告测试结果'))}finally{srv.close()}
