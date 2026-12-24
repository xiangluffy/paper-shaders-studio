import fs from 'node:fs';import {execFileSync} from 'node:child_process';
const page=process.argv[2];
function command(args){return JSON.parse(execFileSync('orca',args.concat('--json'),{encoding:'utf8',timeout:60000}));}
function evaluate(expression){const out=command(['eval','--page',page,'--expression',expression]);if(!out.ok)throw new Error(JSON.stringify(out));try{return JSON.parse(out.result.result)}catch{return out.result.result}}
const rows=[];
rows.push(...evaluate(`(async()=>{
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));const rows=[];
 const byText=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
 byText('Paper (96)').click();await sleep(100);document.querySelector('[aria-label="暂停"]')?.click();await sleep(100);
 const original=requestAnimationFrame, cancel=cancelAnimationFrame,pending=new Set();
 window.requestAnimationFrame=cb=>{let id=original(t=>{pending.delete(id);cb(t)});pending.add(id);return id;};window.cancelAnimationFrame=id=>{pending.delete(id);cancel(id)};
 try{
  const {createExportSource}=await import('/src/utils/render-source.tsx');const {ALL_PRESETS}=await import('/src/data/presets.ts');
  for(const index of [0,76,84,88,114]) {const preset=ALL_PRESETS[index];const source=await createExportSource({preset,colors:preset.colors,colorBack:preset.colorBack,hasColorOverride:false,speed:.8},480,270,true);await sleep(150);source.dispose();await sleep(index===114?2400:800);rows.push({name:'RAF cleanup '+preset.id,pass:pending.size===0,pending:pending.size});}
 }finally{window.requestAnimationFrame=original;window.cancelAnimationFrame=cancel;}
 byText('LUMEN (18)').click();await sleep(100);
 while (!document.querySelector('iframe')?.contentWindow?.LUMEN_STUDIO?.isReady()) await sleep(150);
 const frame=document.querySelector('iframe'),w=frame.contentWindow,api=w.LUMEN_STUDIO;
 const or=w.requestAnimationFrame,oc=w.cancelAnimationFrame,queue=new Set();
 w.requestAnimationFrame=cb=>{let id=or.call(w,t=>{queue.delete(id);cb(t)});queue.add(id);return id;};w.cancelAnimationFrame=id=>{queue.delete(id);oc.call(w,id)};
 api.setPlaying(true);await sleep(200);api.setPlaying(false);rows.push({name:'LUMEN pause cancels native RAF',pass:queue.size===0,pending:queue.size});
 for(let i=0;i<20;i++){api.setPlaying(true);api.setPlaying(false);}api.setPlaying(true);await sleep(200);rows.push({name:'LUMEN fast resume one RAF',pass:queue.size===1,pending:queue.size});api.setPlaying(false);
 w.requestAnimationFrame=or;w.cancelAnimationFrame=oc;
 byText('Paper (96)').click();await sleep(200);document.querySelector('[aria-label="播放"]')?.click();
 return rows;
})()`));
// Simulate a visibility event explicitly: Orca background views stay visible in this host build.
rows.push(evaluate(`(async()=>{const {sampleCanvas,pixelDifference}=await import('/src/utils/exporter.ts');Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'));await new Promise(r=>setTimeout(r,150));const a=sampleCanvas(document.querySelector('[data-wallpaper-stage] canvas'));await new Promise(r=>setTimeout(r,500));const b=sampleCanvas(document.querySelector('[data-wallpaper-stage] canvas'));const difference=pixelDifference(a,b);delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));return {name:'simulated background stops preview pixels',pass:difference===0,difference}})()`));
rows.push(evaluate(`(async()=>{
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));await sleep(100);
 const byText=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
 window.verifyTracks=[];window.verifyDownloads=0;
 const old=HTMLCanvasElement.prototype.captureStream,click=HTMLAnchorElement.prototype.click;
 window.restoreRecordingHooks=()=>{HTMLCanvasElement.prototype.captureStream=old;HTMLAnchorElement.prototype.click=click};
 HTMLCanvasElement.prototype.captureStream=function(...args){const s=old.apply(this,args);window.verifyTracks.push(...s.getTracks());return s;};HTMLAnchorElement.prototype.click=function(){window.verifyDownloads++;return click.call(this);};
 byText('导出循环壁纸').click();await sleep(50);byText('1080p1920×1080')?.click();
 [...document.querySelectorAll('button')].find(b=>b.textContent.includes('1920×1080')).click();byText('15s').click();byText('开始录制导出 (MP4 / WebM)').click();for(let i=0;i<100&&!window.verifyTracks.length;i++) await sleep(100);
 const preset=document.querySelector('[data-wallpaper-stage]').dataset.wallpaperStage;
 document.querySelector('[aria-label="下一套预设"]').click();document.querySelector('[aria-label="暂停"]')?.click();await sleep(100);
 const locked=document.querySelector('[data-wallpaper-stage]').dataset.wallpaperStage===preset;
 byText('取消录制').click();for(let i=0;i<100&&document.querySelectorAll('[data-wallpaper-stage]').length>1;i++)await sleep(100);
 return {name:'recording locks and cancel cleans all tracks',pass:locked&&window.verifyTracks.length>0&&window.verifyTracks.every(t=>t.readyState==='ended')&&window.verifyDownloads===0&&document.querySelectorAll('[data-wallpaper-stage]').length===1,locked,tracks:window.verifyTracks.map(t=>t.readyState),downloads:window.verifyDownloads};
})()`));
evaluate(`(()=>{[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='开始录制导出 (MP4 / WebM)').click();return true})()`);
// Wait for an actual capture track before issuing simulated background.
evaluate(`(async()=>{for(let i=0;i<100&&!window.verifyTracks.some(t=>t.readyState==='live');i++)await new Promise(r=>setTimeout(r,100));return window.verifyTracks.map(t=>t.readyState)})()`);
rows.push(evaluate(`(async()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});document.dispatchEvent(new Event('visibilitychange'));await new Promise(r=>setTimeout(r,500));const tracks=window.verifyTracks.map(t=>t.readyState);const out={name:'simulated background cancels recording without download',pass:tracks.every(t=>t==='ended')&&window.verifyDownloads===0&&!document.body.textContent.includes('取消录制'),tracks,downloads:window.verifyDownloads};delete document.hidden;delete document.visibilityState;document.dispatchEvent(new Event('visibilitychange'));return out})()`));
evaluate(`window.restoreRecordingHooks();true`);
const report={rows,pass:rows.every(r=>r.pass)};fs.writeFileSync('Evidence/validated/lifecycle-checks.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
