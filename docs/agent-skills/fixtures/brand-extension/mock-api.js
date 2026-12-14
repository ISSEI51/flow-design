// Local-only mock; preserve this contract when extending the UI.
const customers=[{id:'C-104',name:'山田商事',segment:'priority',owner:'佐藤'},{id:'C-105',name:'青空物流',segment:'standard',owner:'田中'},{id:'C-106',name:'北星製作所',segment:'priority',owner:'鈴木'}];
window.brandApi={async list({scenario='ok'}={}){await new Promise(r=>setTimeout(r,250));if(scenario==='error')throw Error('local mock unavailable');return scenario==='empty'?[]:customers.map(x=>({...x}));}};
