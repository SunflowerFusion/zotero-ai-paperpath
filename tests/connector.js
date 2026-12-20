const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const prefs=new Map(),items=new Map(),errors=[],writes=[],prompts=[];
let observer,reads=0;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
class Session {
 async saveItems(target,list){this._currentTargetID=target;this.list=list;return list;}
 async update(target){
   this._currentTargetID=target;
   await delay(5);
   for(const item of this.list) item.getCollections().splice(0,Infinity,...(target==="folder"?[1]:[]));
   return target;
 }
}
function doc(id,title,groups=[],libraryID=1){
 const it={id,libraryID,getField:k=>k==="title"?title:"",getCollections:()=>groups,
    addToCollection:c=>groups.push(c),save:async()=>writes.push([id,...groups])};
 items.set(id,it);return it;
}
const titles=["磁共振成像脑肿瘤分割","太阳能电池储能研究"];
doc(1,titles[0],[1]);doc(2,titles[1],[2]);
const cols=titles.map((name,i)=>({name,id:i+1,libraryID:1}));
cols[0].parentID=2;
const Z={Libraries:{userLibraryID:1},Items:{get:id=>items.get(id),getAsync:async ids=>ids.map(id=>items.get(id))},
 Server:{Connector:{SaveSession:Session,resolveTarget:t=>({library:{libraryID:t==="group"?2:1},collection:t==="folder"?cols[0]:null})}},
 Prefs:{get:k=>prefs.get(k),set:(k,v)=>{prefs.set(k,v);if(k.endsWith("enabled")&&observer)observer(v)},registerObserver:(k,f)=>{observer=f;return 1},unregisterObserver:()=>{}},
 DB:{queryAsync:async()=>{reads++;return [{itemID:1,collectionID:1},{itemID:2,collectionID:2},...(reads===2?[{itemID:9,collectionID:1},{itemID:10,collectionID:1}]:[])]},executeTransaction:f=>f()},
 Collections:{getByLibrary:()=>cols,get:id=>cols[id-1]},getMainWindow:()=>({}),
 PreferencePanes:{register:async()=>1},logError:e=>errors.push(e)};
const marked=[];Z.R87Badges={mark:id=>marked.push(id),shutdown(){}};
Z.R87Bundle={ensure:async()=>{},config:{archive:'test.xpi'}};
Z.Utilities={Internal:{exec:async()=>{}}};
Z.File={getContentsAsync:async()=>JSON.stringify({port:9876,pid:25})};
Z.HTTP={request:async(method,url,params)=>{
 if(url.endsWith('/shutdown'))return;
 if(method==='GET')return {status:200,responseText:JSON.stringify({ok:true,pid:25,service:"r86-zotero-classifier"})};
 const {snapshot,query_ids}=JSON.parse(params.body);
 assert.equal(snapshot.mode,reads===1?"strict":"relaxed");assert.deepEqual(query_ids,reads===1?["9","10","11"]:["15"]);
 assert.equal(snapshot.docs.length,2+query_ids.length+(reads===2?1:0));
 if(reads===2){
  assert(!snapshot.docs.some(d=>d.id==="9"));
  assert(snapshot.docs.find(d=>d.id==="10").corrected);
 }
 return {status:200,responseText:JSON.stringify({ok:true,results:query_ids.map((q,i)=>({ok:true,query_id:q,assigned:true,auto_allowed:true,broad:q==="15",action:"assign",s_gate:i===2?.2:.95,tau:.8655,top_collection:cols[q==="15"?1:i%2]}))})};
}};
const ctx=vm.createContext({Zotero:Z,setInterval:()=>0,clearInterval,setTimeout:(f,t)=>setTimeout(f,Math.min(t,10)),
 Services:{prompt:{confirmEx:(win,n,msg,flags,a,b,c,check,box)=>{prompts.push(msg);box.value=true;return msg.includes("先归入大类")?2:0}}}});
for(const f of ['assistant']) vm.runInContext(fs.readFileSync(__dirname+'/../plugin/content/'+f+'.js','utf8'),ctx);
(async()=>{
 const orig=Session.prototype.saveItems;
 const originalUpdate=Session.prototype.update;
 const a=Z.R86Assistant;
 await a.startup({rootURI:''},1);
 const session=new Session();
 const save=(target,...args)=>session.saveItems(target,args);
 await save('root',doc(3,titles[0]));
 Z.Prefs.set('extensions.r87ai.enabled',true);
 await save('folder',doc(4,titles[0]));
 await save('group',doc(5,titles[0],[],2));
 await save('root',Object.assign(doc(14,titles[0]),{inPublications:true}));
 await save('root',doc(6,titles[0],[2]),{...doc(7,titles[0]),isRegularItem:()=>false});
 const moved=new Session();
 await moved.saveItems('root',[doc(8,titles[1])]);
 await delay(40);
 moved._currentTargetID="folder";
 await delay(3100);
 assert.equal(reads,0);
 await save('root',doc(9,titles[0]),doc(10,titles[1]),doc(11,"无关内容"),doc(12,titles[0]));
 await delay(100);items.get(12).addToCollection(2);
 await delay(3150);
 assert.deepEqual(errors,[]);
 assert.deepEqual(writes,[[9,1],[10,2]]);
 assert.equal(prompts.length,0);
 assert.equal(reads,1);
 assert(a.status().recent.some(m=>m.includes("无关内容") && m.includes("0.2000") && m.includes("0.8655")));
 Z.Prefs.set("extensions.r87ai.mode","relaxed");
 items.get(10).getCollections().splice(0,1,1);
 const changed=new Session(),back=new Session();
 await changed.saveItems("folder",[doc(15,titles[0],[1])]);
 await back.saveItems("folder",[doc(16,titles[0],[1])]);
 await delay(30);
 assert.equal(await changed.update("root"),"root");
 await changed.update("root");
 await back.update("root");
 await back.update("folder");
 await delay(3200);
 assert.deepEqual(errors,[]);
 assert.equal(reads,2);
 assert.equal(prompts.length,0);
 assert.deepEqual(writes,[[9,1],[10,2],[15,2]]);
 assert.deepEqual(marked,["1","2","2"]);
 assert.deepEqual(items.get(16).getCollections(),[1]);
 await save('root',doc(13,titles[0]));
 await delay(50);
 Z.Prefs.set('extensions.r87ai.enabled',false);
 assert.equal(a.status().mode,"relaxed");
 a.shutdown();
 assert.equal(Session.prototype.saveItems,orig);
 assert.equal(Session.prototype.update,originalUpdate);
 console.log("PASS new unfiled only / skip My Publications / direct folder / group / attachments / retarget / manual filing / Chinese / silent strict / relaxed / no match / disable / cleanup");
})();


