const enc=new TextEncoder().encode("hello\n".repeat(50));
for (const [n,mk] of [["bytes",()=>enc],["blob",()=>new Blob([enc])]] as const){
  let slow=0,max=0; const t0=performance.now();
  for(let i=0;i<1500;i++){const t=performance.now(); const c=Bun.spawn(["git","hash-object","--stdin"],{stdin:mk(),stdout:"pipe",stderr:"pipe"});
   await Promise.all([new Response(c.stdout).bytes(),new Response(c.stderr).text(),c.exited]); const d=performance.now()-t; max=Math.max(max,d); if(d>500)slow++;}
  console.log(n,"avg",((performance.now()-t0)/1500).toFixed(1),"max",max.toFixed(0),"slow",slow);
}
