"use strict";
Zotero.R87Badges = (() => {
  const pref="extensions.r87ai.unreadCollections";
  const windows=new Map();
  let unread=new Set();
  try {
    const ids=JSON.parse(Zotero.Prefs.get(pref,true)||"[]");
    if(Array.isArray(ids)) unread=new Set(ids.filter(Number.isSafeInteger));
  } catch(_) {}
  function persist(){
    try { Zotero.Prefs.set(pref,JSON.stringify([...unread]),true); }
    catch(e){ Zotero.logError(e); }
    for(const state of windows.values()) state.refresh();
  }
  function mark(id){
    unread.add(Number(id));
    persist();
  }
  function attach(win){
    if(windows.has(win)) return;
    const doc=win.document;
    let timer,observer,root,retries=0;
    function refresh(){
      if(timer!=null) return;
      timer=win.setTimeout(()=>{
        timer=null;
        try { paint(); } catch(e){ Zotero.logError(e); }
      },80);
    }
    function paint(){
      const view=win.ZoteroPane?.collectionsView;
      const tree=doc.getElementById("collection-tree");
      if(!view?.tree || !tree){
        if(unread.size && retries++<120) timer=win.setTimeout(()=>{timer=null;refresh();},500);
        return;
      }
      retries=0;
      if(root!==tree){
        observer?.disconnect();
        root=tree;
        observer=new win.MutationObserver(refresh);
        observer.observe(tree,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
      }
      const selected=view.selection.focused>=0 ? view.getRow(view.selection.focused)?.id : null;
      if(selected?.startsWith("C") && unread.delete(Number(selected.slice(1)))) persist();
      const targets=new Set();
      for(const id of unread){
        let col=Zotero.Collections.get(id);
        // If a branch is collapsed, hint at the nearest visible ancestor.
        const visited=new Set();
        while(col && !col.deleted && !visited.has(col.id)){
          visited.add(col.id);
          const index=view.getRowIndexByID("C"+col.id);
          if(Number.isInteger(index) && index>=0){
            const cell=view.tree.getRowElement(index)?.querySelector(".cell.label");
            if(cell) targets.add(cell);
            break;
          }
          col=col.parentID && Zotero.Collections.get(col.parentID);
        }
      }
      for(const dot of root.querySelectorAll(".r87-new-paper")){
        if(!targets.delete(dot.parentNode)) dot.remove();
      }
      if(!unread.size){
        observer.disconnect();
        root=null;
        return;
      }
      for(const cell of targets){
        const dot=doc.createElementNS("http://www.w3.org/1999/xhtml","span");
        dot.className="r87-new-paper";
        dot.title="AI 已归入新文献，打开目标收藏夹后清除提示";
        dot.setAttribute("aria-label",dot.title);
        dot.style.cssText="flex:0 0 8px;width:8px;height:8px;border-radius:50%;background:#e32f48;box-shadow:0 0 0 1px #fff;align-self:center;margin-inline:5px;";
        cell.insertBefore(dot,cell.querySelector(".cell-text"));
      }
    }
    windows.set(win,{refresh,close(){
      observer?.disconnect();
      if(timer!=null) win.clearTimeout(timer);
      root?.querySelectorAll(".r87-new-paper").forEach(dot=>dot.remove());
    }});
    refresh();
  }
  function detach(win){windows.get(win)?.close();windows.delete(win);}
  function shutdown(){for(const win of windows.keys()) detach(win);}
  return {mark,attach,detach,shutdown};
})();
