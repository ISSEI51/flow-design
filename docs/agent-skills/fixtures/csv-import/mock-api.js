// Synthetic, deterministic local contract. No network or persistent storage.
const importJobs=new Map();
window.fixtureApi={
  async submit({jobId,rows,scenario}){await new Promise(r=>setTimeout(r,500));if(importJobs.has(jobId))throw Error('duplicate jobId');if(scenario==='reject')throw Error('mock request interrupted');const result={created:scenario==='partial'?Math.max(0,rows.length-1):rows.length,updated:0,skipped:0,failed:scenario==='partial'?1:0,total:rows.length};importJobs.set(jobId,result);if(scenario==='unknown')throw Error('mock response lost after commit');return result;},
  async status(jobId){await new Promise(r=>setTimeout(r,150));return importJobs.get(jobId)||null;}
};
