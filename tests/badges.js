const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
let value="[]",tick,observer,open=false,selection=0;
const cells=[{},{}],dots=new Set();
for(const c of cells){
 c.querySelector=()=>null;
 c.insertBefore=d=>{dots.add(d);d.parentNode=c;d.remove=()=>dots.delete(d)};
}
const root={querySelectorAll:()=>[...dots]};
const win={document:{getElementById:()=>root,createElementNS:()=>({style:{},setAttribute(){}})},
 setTimeout:f=>{tick=f;return 1},clearTimeout(){},
 MutationObserver:class { constructor(f){observer=f} observe(){} disconnect(){} },
 ZoteroPane:{collectionsView:{
   getRow:()=>({id:selection?"C"+selection:"L1"}),selection:{focused:0},
   getRowIndexByID:id=>id==="C1"?0:open?1:false,
   tree:{getRowElement:i=>({querySelector:()=>cells[i]})}
 }}};
const Zotero={Prefs:{get:()=>value,set:(k,v)=>value=v},Collections:{get:id=>({id,parentID:id===2?1:null})},logError:e=>{throw e}};
function load(){
 vm.runInNewContext(fs.readFileSync(__dirname+"/../plugin/content/badges.js","utf8"),{Zotero});
 const b=Zotero.R87Badges;b.attach(win);tick();return b;
}
let b=load();
b.mark("2");b.mark("2");tick();
assert.equal(dots.size,1);
assert.equal([...dots][0].parentNode,cells[0]);
selection=1;observer();tick();assert.equal(value,"[2]");
open=true;observer();tick();assert.equal([...dots][0].parentNode,cells[1]);
b.shutdown();assert.equal(dots.size,0);
b=load();assert.equal(dots.size,1);
selection=2;observer();tick();assert.equal(dots.size,0);assert.equal(value,"[]");
b.shutdown();
console.log("PASS collapsed ancestor, expand, deduplication, persistence, clear on selection, cleanup");
