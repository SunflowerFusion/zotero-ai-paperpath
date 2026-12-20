(function(){
  const $=id=>window.document.getElementById("r86z-"+id);
  const refresh=()=>{
    const s=Zotero.R86Assistant.status();
    if($("enabled").checked!==s.enabled) $("enabled").checked=s.enabled;
    $("status").textContent=!s.connected?"当前未连接到 Connector 保存接口":s.enabled?(s.progress||"已开启 · 等待浏览器保存新的未分类文献"):"已关闭";
    $(s.mode).checked=true;
    $("rule").textContent=s.mode==="relaxed"?"细类门槛 0.75（领先 0.15），大类 0.54（领先 0.15）。只有一个候选时采用细类门槛。":"细类 0.85（领先 0.20），大类 0.73（领先 0.20）。只有一个候选时采用细类门槛。";
    $("recent").textContent=s.recent.slice().reverse().join("\n")||"暂无记录";
  };
  const timer=window.setInterval(()=>{
    if(!$("enabled")) return;
    window.clearInterval(timer);
    // XUL checkbox dispatches command after toggling, unlike an HTML input.
    const toggle=$("enabled");
    toggle.addEventListener("command",()=>{
      try {
        Zotero.Prefs.set("extensions.r87ai.enabled",Boolean(toggle.checked),true);
        refresh();
      } catch(e) {
        Zotero.logError(e);
        $("status").textContent="保存设置失败，请重新打开设置页";
      }
    });
    for(const id of ["strict","relaxed"]) $(id).addEventListener("change",()=>{
      if(!$(id).checked) return;
      try { Zotero.Prefs.set("extensions.r87ai.mode",id,true); refresh(); }
      catch(e){Zotero.logError(e);refresh();$("status").textContent="保存档位失败";}
    });
    refresh();
    const poll=window.setInterval(refresh,2000);
    window.addEventListener("unload",()=>window.clearInterval(poll));
  },100);
})();

