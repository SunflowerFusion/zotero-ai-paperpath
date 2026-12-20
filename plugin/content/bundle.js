"use strict";
// Only the interpreter and service are unpacked. Model tensors stay in the installed XPI.
Zotero.R87Bundle = (function () {
  let pending, ready, progress = "";
  function configure(rootURI) {
    if (!Zotero.isWin) throw new Error("此安装包需要 Windows x64");
    const ci=Components.interfaces;
    const file=Services.io.newURI(rootURI).QueryInterface(ci.nsIJARURI).JARFile.QueryInterface(ci.nsIFileURL).file;
    const profile=Services.dirsvc.get("ProfD",ci.nsIFile).path;
    const home=PathUtils.join(profile,"r87-ai","runtime-__BUILD__");
    const config={
      pythonPath:PathUtils.join(home,"python","pythonw.exe"),
      launcherPath:PathUtils.join(home,"backend","r86_launcher.py"),
      runtimePath:PathUtils.join(home,"cache","r86_service_runtime.json"),
      archive:file.path
    };
    return {home,file,config};
  }
  async function prepare(rootURI) {
    const {home,file,config}=configure(rootURI);
    if (await IOUtils.exists(home)) {
      for(const path of [config.pythonPath,config.launcherPath,PathUtils.join(home,"ready")]) {
        if(!(await IOUtils.exists(path))) throw new Error("运行库不完整，请按说明修复");
      }
      return config;
    }
    const stage=home+".tmp-"+Date.now();
    await IOUtils.makeDirectory(stage,{createAncestors:true,ignoreExisting:false});
    const zip=Components.classes["@mozilla.org/libjar/zip-reader;1"].createInstance(Components.interfaces.nsIZipReader);
    try {
      zip.open(file);
      const directories=new Set();
      const entries=__ENTRIES__;
      let i=0;
      for(const [name,size] of entries) {
        if(!/^(python|backend)\//.test(name) || /[:\\]/.test(name) ||
            name.split("/").some(p=>!p || p==="." || p==="..")) throw new Error("非法运行库路径");
        const target=PathUtils.join(stage,...name.split("/"));
        const parent=PathUtils.parent(target);
        if(!directories.has(parent)) {
          await IOUtils.makeDirectory(parent,{createAncestors:true});
          directories.add(parent);
        }
        const output=Zotero.File.pathToFile(target);
        zip.extract("runtime/"+name,output);
        if(output.fileSize!==size) throw new Error("运行库文件不完整");
        if(++i%25===0) {
          progress="正在准备本地运行库 "+Math.round(100*i/entries.length)+"%";
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
      await IOUtils.writeUTF8(PathUtils.join(stage,"ready"),"__BUILD__");
      await IOUtils.move(stage,home,{noOverwrite:true});
      return config;
    } catch(e) {
      try { await IOUtils.remove(stage,{recursive:true,ignoreAbsent:true}); } catch(_) {}
      throw e;
    } finally { zip.close(); }
  }
  return {
    get progress(){return progress;},
    ensure(rootURI){
      if(!pending) {
        progress="正在检查本地运行库";
        pending=prepare(rootURI).then(c=>{
          ready=Object.freeze(c); progress=""; return ready;
        }).catch(e=>{
          pending=null;
          progress="运行库准备失败 · "+String(e);
          Zotero.logError(e);
          throw e;
        });
      }
      return pending;
    },
    get config(){return ready;}
  };
})();
