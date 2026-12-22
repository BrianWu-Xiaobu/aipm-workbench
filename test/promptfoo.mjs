process.env.PROMPTFOO_DISABLE_TELEMETRY='1'
process.env.PROMPTFOO_DISABLE_UPDATE='1'
const {default:pf}=await import("promptfoo")
const p={id:()=>'custom1',callApi:async (s,ctx)=>{console.log(s,ctx.vars,ctx.repeatIndex);return {output:"OK",metadata:{b:true}}}}
const res=await pf.evaluate({prompts:["{{input}}"],providers:[p],tests:[{vars:{input:"test",idx:1},assert:[{type:'contains',value:'OK'}]}]},{cache:false,repeat:2,maxConcurrency:3,showProgressBar:false})
const summary=await res.toEvaluateSummary(); console.log(summary.results.map(r=>[r.vars,r.response,r.success]))
