const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
let mode="strict";let enabled=false, saved=0;
function openPane(){
 const nodes={},timers={};
 for(const id of ["enabled","status","rule","recent","strict","relaxed"]){
   nodes["r86z-"+id]={checked:false,addEventListener(type,fn){this[type]=fn;}};
 }
 const window={document:{getElementById:id=>nodes[id]},setInterval:(fn,ms)=>timers[ms]=fn,clearInterval(){},addEventListener(){}};
 const Zotero={R86Assistant:{status:()=>({enabled,connected:true,mode,recent:[]})},
 Prefs:{set:(key,val,global)=>{if(key==="extensions.r87ai.mode"){mode=val;return;}assert.equal(key,"extensions.r87ai.enabled");assert(global);enabled=val;saved++}}};
 vm.runInNewContext(fs.readFileSync(__dirname+"/../plugin/content/preferences.js","utf8"),{window,Zotero});
 timers[100]();
 return {nodes,toggle:nodes["r86z-enabled"],tick:timers[2000]};
}
for(const target of [true,false,true]){
 const pane=openPane();
 assert.equal(pane.toggle.checked,!target);
 pane.toggle.checked=target;
 pane.toggle.command();
 for(let i=0;i<5;i++)pane.tick();
 assert.equal(pane.toggle.checked,target);
 assert.equal(openPane().toggle.checked,target);
}
assert.equal(saved,3);
console.log("PASS XUL enable/disable, 5 refreshes and reopen");

for(const value of ["relaxed","strict"]){
 const pane=openPane(), input=pane.nodes["r86z-"+value];
 input.checked=true;input.change();pane.tick();
 assert.equal(mode,value);
 assert(openPane().nodes["r86z-"+value].checked);
}
console.log("PASS mode persistence");
