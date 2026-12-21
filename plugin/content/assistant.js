var R86Assistant = (function () {
  "use strict";

  var PREF_ENABLED = "extensions.r87ai.enabled";
  var PREF_MODE = "extensions.r87ai.mode";
  var PANE_ID = "r86zotero-pane";
  var state = {
    started: false, service: null, servicePromise: null,
    rootURI: null,
    pluginID: "r86zotero@local.research",
    prefsSymbol: null,
    hookTimer: null,
    saveHookClass: null,
    originalSaveItems: null,
    wrappedSaveItems: null,
    queue: [],
    busy: false,
    events: [],
    paneID: null
  };


  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function truncate(s, n) { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function isEnabled() { return Boolean(Zotero.Prefs.get(PREF_ENABLED, true)); }
  function mode() { return Zotero.Prefs.get(PREF_MODE,true)==="relaxed"?"relaxed":"strict"; }
  function userLibraryID() {
    try { return Zotero.Libraries.userLibraryID || Zotero.Libraries.userLibrary.libraryID; } catch (e) { return 1; }
  }


  function conf() { return Zotero.R87Bundle.config; }
  async function readRuntime() {
    try {
      var text = await Zotero.File.getContentsAsync(conf().runtimePath, "utf-8");
      if (!text) return null;
      return JSON.parse(text);
    } catch (e) { return null; }
  }

  async function getHealth(rt) {
    if (!rt || !rt.port) return false;
    try {
      var resp = await Zotero.HTTP.request("GET", "http://127.0.0.1:" + rt.port + "/health", { timeout: 1500 });
      if (resp.status !== 200) return false;
      var j = JSON.parse(resp.responseText || "{}");
      return Boolean(j && j.pid === rt.pid && j.ok === true && j.service === "r86-zotero-classifier");
    } catch (e) { return false; }
  }

  async function postClassify(rt, snapshot, ids) {
    var resp = await Zotero.HTTP.request("POST", "http://127.0.0.1:" + rt.port + "/classify_batch", {
      headers: { "Content-Type": "application/json", "X-R86-Token": rt.token },
      body: JSON.stringify({ snapshot: snapshot, query_ids: ids.map(String) }),
      timeout: 1800000
    });
    var out = JSON.parse(resp.responseText || "{}");
    if (resp.status !== 200 || !out.ok || !Array.isArray(out.results) ||
        out.results.length !== ids.length || out.results.some(function (r, i) {
          return !r || !r.ok || r.query_id !== String(ids[i]);
        })) throw new Error("Invalid batch response");
    return out.results;
  }

  async function stopService(reason) {
    if (!conf()) return;
    if (state.servicePromise) { try { await state.servicePromise; } catch (e) {} }
    try {
      await Zotero.Utilities.Internal.exec(conf().pythonPath, [conf().launcherPath, "stop"]);
      state.service = null;
      await appendEvent({ event: "service_stopped", reason: reason || "manual" });
    } catch (e) {
      await appendEvent({ event: "error", where: "stopService", message: String(e) });
    }
  }

  async function ensureService(explicit=false) {
    if (state.servicePromise) return state.servicePromise;
    if (!state.started || (!explicit && !isEnabled())) throw new Error("自动分类未开启");
    var p = (async function () {
      await Zotero.R87Bundle.ensure(state.rootURI);
      if(!state.started || (!explicit && !isEnabled())) throw new Error('已关闭');
      var rt = await readRuntime();
      if (rt && await getHealth(rt)) { state.service = rt; return rt; }
      await appendEvent({ event: "service_starting" });
      await Zotero.Utilities.Internal.exec(conf().pythonPath, [conf().launcherPath, "start", "--wait", "120", "--archive", conf().archive]);
      rt = await readRuntime();
      if (!rt || !(await getHealth(rt))) throw new Error("本地模型服务未通过健康检查");
      state.service = rt;
      await appendEvent({ event: "service_ready", port: rt.port, pid: rt.pid, engine_ready_seconds: rt.engine_ready_seconds });
      if (!state.started || (!explicit && !isEnabled())) throw new Error("启动时自动分类已被关闭");
      return rt;
    })();
    state.servicePromise = p;
    try { return await p; }
    catch (e) { await appendEvent({ event: "error", where: "ensureService", message: String(e) }); throw e; }
    finally { state.servicePromise = null; }
  }

  let epoch=0;
  const sessions=new WeakMap();
  function appendEvent(e) {
    state.events.push(e);
    if(state.events.length>40) state.events.shift();
  }
  function onEnabledChange(value) {
    epoch++;
    state.queue.length=0;
    if(value) Zotero.R87Bundle.ensure(state.rootURI).catch(()=>{});
    if(!value) { stopService("disabled"); }
  }
  function installSaveHook() {
    var CS = Zotero.Server && Zotero.Server.Connector && Zotero.Server.Connector.SaveSession;
    if (!CS || !CS.prototype) return false;
    if (state.saveHookClass === CS) return true;
    var orig = CS.prototype.saveItems;
    if (orig && orig.__r86wrapped) {
      state.saveHookClass = CS;
      state.originalSaveItems = orig.__r86original;
      state.wrappedSaveItems = orig;
      return true;
    }
    if (typeof orig !== "function") return false;
    var wrapped = async function (target) {
      const generation=epoch;
      const enabled=state.started && isEnabled();
      var items = await orig.apply(this, arguments);
      if(!enabled || generation!==epoch) return items;
      try {
        const t=Zotero.Server.Connector.resolveTarget(target);
        if(t.library.libraryID===userLibraryID()) {
          const entry={epoch,items:Array.from(items||[]),revision:0,done:new Set()};
          sessions.set(this,entry);
          schedule(this,entry,this._currentTargetID || target);
        }
      } catch (e) { try { Zotero.logError(e); } catch (_) {} }
      return items;
    };
    wrapped.__r86wrapped = true;
    wrapped.__r86original = orig;
    CS.prototype.saveItems = wrapped;
    // Connector may initially use the desktop selection and change it later.
    const update=CS.prototype.update;
    if(typeof update==="function") {
      state.originalUpdate=update;
      state.wrappedUpdate=CS.prototype.update=async function(target) {
        const entry=sessions.get(this);
        const changed=entry && entry.epoch===epoch && target!==this._currentTargetID;
        const revision=changed && ++entry.revision;
        const result=await update.apply(this,arguments);
        if(changed && revision===entry.revision && this._currentTargetID===target) {
          schedule(this,entry,target);
        }
        return result;
      };
    }
    state.saveHookClass = CS;
    state.originalSaveItems = orig;
    state.wrappedSaveItems = wrapped;
    appendEvent({ event: "save_hook_installed" });
    return true;
  }

  function eligibleProblem(item) {
    try {
      if (!item) return "missing";
      if (item.deleted) return "deleted";
      if (item.inPublications) return "my_publications";
      if (item.libraryID !== userLibraryID()) return "not_user_library";
      if (typeof item.isRegularItem === "function" && !item.isRegularItem()) return "not_regular";
      if (typeof item.isTopLevelItem === "function" && !item.isTopLevelItem()) return "not_top_level";
      var cs = item.getCollections() || [];
      if (cs.length > 0) return "already_classified";
      return null;
    } catch (e) { return "inspect_error:" + String(e); }
  }


  function isPersonalLibraryTarget(target) {
    try {
      const t=Zotero.Server.Connector.resolveTarget(target);
      return !!t && !t.collection && t.library.libraryID===userLibraryID();
    } catch (_) { return false; }
  }
  function schedule(session,entry,target) {
    const revision=entry.revision;
    setTimeout(()=>{
      if(entry.epoch!==epoch || revision!==entry.revision || sessions.get(session)!==entry) return;
      try { onSaved(target,entry,session); }
      catch(e) { appendEvent({event:"error",where:"onSaved",message:String(e)}); }
    },0);
  }
  function onSaved(target,entry,session) {
    if(!state.started || !isEnabled() || !isPersonalLibraryTarget(target)) return;
    for(const item of entry.items) {
      if(eligibleProblem(item) || entry.done.has(item.id)) continue;
      state.queue.push({id:item.id,session,entry,revision:entry.revision,epoch,ready:Date.now()+3000});
    }
    if(!state.busy && state.queue.length) pumpQueue();
  }
  function eligible(job) {
    return state.started && epoch===job.epoch && isEnabled() &&
      job.entry.revision===job.revision && !job.entry.done.has(job.id) &&
      (!job.session._currentTargetID || isPersonalLibraryTarget(job.session._currentTargetID)) &&
      !eligibleProblem(Zotero.Items.get(job.id));
  }
  async function pumpQueue() {
    state.busy=true;
    try {
      while(state.queue.length) {
        const wait=state.queue[0].ready-Date.now();
        if(wait>0) { await sleep(wait); continue; }
        const jobs=[];
        while(jobs.length<16 && state.queue.length && state.queue[0].ready<=Date.now()+50) jobs.push(state.queue.shift());
        const pending=jobs.filter(eligible);
        if(!pending.length) continue;
        try {
          const snapshot=await buildSnapshot(pending.map(job=>job.id));
          if(!snapshot.collections.length || !snapshot.docs.length) {
            appendEvent({message:"尚无包含文献的收藏夹，保持未分类"});
            continue;
          }
          const active=pending.filter(eligible);
          if(!active.length) continue;
          const ids=active.map(j=>j.id);
          for(const job of active) snapshot.docs.push(docFromItem(Zotero.Items.get(job.id),[]));
          appendEvent({message:"本机 AI 正在处理 "+ids.length+" 篇，正在匹配已有收藏夹"});
          let rt=await ensureService();
          if(!state.started || epoch!==active[0].epoch) continue;
          let results;
          try { results=await postClassify(rt,snapshot,ids); }
          catch(e) {
            if(!state.started || epoch!==active[0].epoch || await getHealth(rt)) throw e;
            state.service=null;
            rt=await ensureService();
            results=await postClassify(rt,snapshot,ids);
          }
          for(const [i,job] of active.entries()) {
            try {
              if(!eligible(job)) continue;
              const item=Zotero.Items.get(job.id);
              const r=results[i], col=r.top_collection;
              const title=String(item.getField("title")||"无标题").slice(0,55);
              if(snapshot.mode!==mode()){ appendEvent({message:title+" · 档位已变更，保持未分类"}); continue; }
              const evidence=d=>d?"，名称相似度 "+d.name.toFixed(2)+"，内容相似度 "+d.content.toFixed(2):"";
              const details=(r.assigned && r.diagnostics?.length ? "" : evidence(r.evidence))+(r.diagnostics||[]).map(d=>"\n  大类 "+collectionPath(snapshot.collections,d.id)+" 得分 "+d.score.toFixed(3)+" / "+d.limit.toFixed(3)+"，领先 "+d.gap.toFixed(3)+"，"+d.reason+evidence(d.evidence)).join("");
              if(!r.auto_allowed || r.action!=="assign" || !r.assigned || !col || !(r.s_gate>=r.tau)) {
                job.entry.done.add(job.id);
                const hint=col && Number.isFinite(r.s_gate) && Number.isFinite(r.tau) && r.s_gate<r.tau
                  ? "候选 "+collectionPath(snapshot.collections,col.id)+" · 门控分 "+r.s_gate.toFixed(4)+" 低于阈值 "+r.tau.toFixed(4)
                  : r.s_gate>=r.tau ? "领先不足" : "没有可靠匹配";
                appendEvent({message:title+"\n  保持未分类 · "+hint+details}); continue;
              }
              let destination=snapshot.collections.find(c=>String(c.id)===String(col.id));
              if(!destination) continue;
              const path=collectionPath(snapshot.collections,destination.id);
              if(!eligible(job)) continue;
              await Zotero.DB.executeTransaction(async function () {
                if(!eligible(job) || snapshot.mode!==mode()) throw new Error("Item or destination changed");
                await assignItem(item,destination.id);
              });
              try { recordAuto(item,destination.id); } catch(e) { Zotero.logError(e); appendEvent({message:"本地归类来源记录失败"}); }
              try { Zotero.R87Badges?.mark(destination.id); } catch(e) { Zotero.logError(e); }
              job.entry.done.add(job.id);
              appendEvent({message:title+(r.broad?" · 已归入大类 ":" · 已归入 ")+path+details});
            } catch(e) { appendEvent({message:"归类未完成，请检查收藏夹"}); Zotero.logError(e); }
          }
        } catch(e) { appendEvent({message:"本批未归类，请检查插件状态或本地服务日志"}); Zotero.logError(e); }
      }
    } finally { state.busy=false; }
  }

  function getVenue(item) {
    var fields = ["publicationTitle", "proceedingsTitle", "bookTitle", "websiteTitle", "blogTitle", "publisher", "repository", "archive"];
    for (var i = 0; i < fields.length; i++) {
      try { var v = item.getField(fields[i]); if (v) return String(v); } catch (e) {}
    }
    return "";
  }

  function getAuthors(item) {
    var out = [];
    try {
      var creators = item.getCreators() || [];
      for (var i = 0; i < creators.length; i++) {
        var c = creators[i];
        var s = c.name || [c.firstName || "", c.lastName || ""].join(" ").replace(/\s+/g, " ").trim();
        if (s) out.push(String(s));
      }
    } catch (e) {}
    return out;
  }

  function getYear(item) {
    try {
      var s = String(item.getField("date") || "");
      var m = /(?:19|20)\d{2}/.exec(s);
      return m ? parseInt(m[0], 10) : null;
    } catch (e) { return null; }
  }

  function getLang(item, title) {
    var raw = "";
    try { raw = String(item.getField("language") || "").toLowerCase(); } catch (e) {}
    if (raw.indexOf("zh") === 0 || raw === "chi" || raw === "chinese" || raw.indexOf("中文") >= 0) return "zh";
    if (/[\u4e00-\u9fff]/.test(title || "")) return "zh";
    return "en";
  }

  function docFromItem(item, cids) {
    var title = "";
    var abstractText = "";
    try { title = String(item.getField("title") || ""); } catch (e) {}
    try { abstractText = String(item.getField("abstractNote") || ""); } catch (e) {}
    var tags = [];
    try { tags = (item.getTags() || []).map(function (t) { return String(t.tag || ""); }).filter(Boolean); } catch (e) {}
    return {
      id: String(item.id), title: title, abstract: abstractText, year: getYear(item),
      venue: getVenue(item), authors: getAuthors(item), keywords: tags,
      lang: getLang(item, title), collections: cids || []
    };
  }

  // Only retain local membership IDs and item keys, never paper text.
  const provenancePref="extensions.r87ai.autoMembership93";
  function history93() {
    const raw=Zotero.Prefs.get(provenancePref,true);
    return new Map(raw ? JSON.parse(raw) : []);
  }
  function recordAuto(item,col) {
    const h=history93(), id=String(item.id);
    h.delete(id);
    h.set(id,[String(col),item.key||""]);
    while(h.size>4096) h.delete(h.keys().next().value);
    Zotero.Prefs.set(provenancePref,JSON.stringify([...h]),true);
  }

  async function buildSnapshot(queryIDs) {
    var libID = userLibraryID();

    var rawCols = Zotero.Collections.getByLibrary(libID, true, false) || [];
    var cols = [];
    var allowed = {};
    for (var i = 0; i < rawCols.length; i++) {
      var c = rawCols[i];
      if (!c || c.deleted) continue;
      var idstr = String(c.id);
      allowed[idstr] = true;
      cols.push({ id: idstr, name: String(c.name || ""), parent: c.parentID ? String(c.parentID) : null });
    }
    var rows = await Zotero.DB.queryAsync(
      "SELECT ci.collectionID AS collectionID, ci.itemID AS itemID FROM collectionItems ci JOIN collections c ON c.collectionID=ci.collectionID WHERE c.libraryID=?",
      [libID]);
    var mem = {};
    function addMember(itemID, collID) {
      var k = String(itemID), s = String(collID);
      if (!allowed[s]) return;
      if (!mem[k]) mem[k] = [];
      if (mem[k].indexOf(s) < 0) mem[k].push(s);
    }
    for (var r = 0; r < (rows || []).length; r++) addMember(rows[r].itemID, rows[r].collectionID);
    for(const id of queryIDs) delete mem[id];
    const history=history93(), corrections=new Set();
    for(const [id,[auto,key]] of history) {
      if(!mem[id]) continue;
      const item=Zotero.Items.get(Number(id));
      if(!item || (item.key||"")!==key) continue;
      const moved=!mem[id].includes(auto);
      mem[id]=mem[id].filter(c=>c!==auto);
      if(moved && mem[id].length===1) corrections.add(id);
    }
    // Sample before reading metadata. A recent membership change takes priority.
    const byFolder=new Map();
    for(const [id,folders] of Object.entries(mem)) for(const c of folders) {
      if(!byFolder.has(c)) byFolder.set(c,[]);
      byFolder.get(c).push(Number(id));
    }
    const selected=new Set();
    for(const [c,all] of byFolder) {
      if(all.length>48){
        all.sort((a,b)=>Number(corrections.has(String(a)))-Number(corrections.has(String(b)))||(recentMoves.get(c+"-"+a)||0)-(recentMoves.get(c+"-"+b)||0)||a-b);
        for(let i=0;i<32;i++) selected.add(all[Math.floor(i*(all.length-17)/31)]);
        for(const id of all.slice(-16)) selected.add(id);
      } else for(const id of all) selected.add(id);
    }
    var ids=Array.from(selected);

    var items = [];
    for(let i=0;i<ids.length;i+=300) {
      items.push(...await Zotero.Items.getAsync(ids.slice(i,i+300)));
      await sleep(0);
    }
    var docs = [];
    var seen = {};
    for (var j = 0; j < items.length; j++) {
      if(j && j%300===0) await sleep(0);
      var it = items[j];
      if (!it || seen[String(it.id)]) continue;
      if (it.deleted) continue;
      if (typeof it.isRegularItem === "function" && !it.isRegularItem()) continue;
      if (typeof it.isTopLevelItem === "function" && !it.isTopLevelItem()) continue;
      seen[String(it.id)] = true;
      docs.push({...docFromItem(it,mem[String(it.id)]||[]),corrected:corrections.has(String(it.id))});
    }
    return { collections: cols, docs: docs, mode: mode() };
  }

  function collectionPath(cols, id) {
    var by = {}; cols.forEach(function (c) { by[String(c.id)] = c; });
    var cur = by[String(id)]; var out = []; var guard = 0;
    while (cur && guard < 30) { out.unshift(cur.name || ("#" + cur.id)); cur = cur.parent ? by[String(cur.parent)] : null; guard++; }
    return out.join(" / ");
  }

  async function assignItem(item, collectionID) {
    var c = Zotero.Collections.get(Number(collectionID));
    if (!c || c.deleted || c.libraryID!==userLibraryID()) throw new Error("候选收藏夹不存在或已删除");
    if (item.deleted) throw new Error("条目已删除");
    if ((item.getCollections() || []).length > 0) throw new Error("条目已属于其他收藏夹");
    item.addToCollection(c.id);
    await item.save({skipDateModifiedUpdate:true});
  }

  const manualWindows=new Map();
  let manual=null;
  function unfiledView(win) {
    const view=win.ZoteroPane?.itemsView;
    const rows=view?.collectionTreeRows || (view?.collectionTreeRow?[view.collectionTreeRow]:[]);
    if(rows.length===1 && rows[0].isUnfiled?.() && rows[0].ref?.libraryID===userLibraryID()) return view;
  }
  async function matchVisible(win,button) {
    if(manual){manual.cancelled=true;return;}
    const view=unfiledView(win);
    if(!view || !state.started)return;
    const run=manual={epoch,win,mode:mode(),cancelled:false,progress:"准备中"};
    const valid=()=>state.started && run.epoch===epoch && !run.cancelled && run.mode===mode() && !!unfiledView(win);
    let total=0,added=0,processed=0,problem="";
    try {
      const ids=Array.from(new Set(view.getSortedItems(false).filter(i=>!eligibleProblem(i)).map(i=>i.id)));
      total=ids.length;
      if(!total){problem="没有可匹配的文献";return;}
      const base=await buildSnapshot(ids);
      if(!base.docs.length){problem="请先在收藏夹中放入参考文献";return;}
      if(!valid())return;
      const rt=await ensureService(true);
      for(let j=0;j<total && valid();j+=16){
        const batch=ids.slice(j,j+16).filter(id=>!eligibleProblem(Zotero.Items.get(id)));
        run.progress=processed+"/"+total;
        if(!batch.length)continue;
        const docs=base.docs.concat(batch.map(id=>docFromItem(Zotero.Items.get(id),[])));
        const results=await postClassify(rt,{...base,docs},batch);
        for(const [i,r] of results.entries()){
          if(!valid())break;
          processed++;
          const item=Zotero.Items.get(batch[i]);
          const dest=base.collections.find(c=>c.id===String(r.top_collection?.id));
          if(!dest || !r.assigned || !r.auto_allowed || r.action!=="assign" || !(r.s_gate>=r.tau) || eligibleProblem(item))continue;
          const saved=await Zotero.DB.executeTransaction(async()=>{
            if(!valid() || eligibleProblem(item))return false;
            await assignItem(item,dest.id);
            return true;
          });
          if(saved){
            added++;
            recordAuto(item,dest.id);
            Zotero.R87Badges?.mark(dest.id);
            appendEvent({message:truncate(item.getField("title"),55)+" · 手动匹配 → "+collectionPath(base.collections,dest.id)});
          }
        }
        await sleep(0);
      }
    } catch(e){Zotero.logError(e);problem="匹配中断";}
    finally {
      const summary=(problem || (valid()?"匹配完成":"已停止"))+" · 已归入 "+added+"/"+total;
      appendEvent({message:summary});
      button.textContent=summary;
      button.resetAt=Date.now()+6000;
      manual=null;
    }
  }
  function attachManual(win){
    if(manualWindows.has(win))return;
    const doc=win.document;
    let button;
    function refresh(){
      const bar=doc.getElementById("zotero-items-toolbar");
      if(!bar)return;
      if(!button || !button.isConnected){
        button=doc.createElementNS("http://www.w3.org/1999/xhtml","button");
        button.id="paperpath-match";
        button.type="button";
        button.title="按当前档位直接归入已有收藏夹，仅处理当前列表。再次点击停止，已归入的文献保留。";
        button.style.cssText="flex:none;white-space:nowrap;height:26px;border:1px solid #7085a766;border-radius:6px;padding:0 8px 0 29px;color:inherit;background:transparent url("+state.rootURI+"content/logo.png) 6px center/18px 18px no-repeat;cursor:pointer;margin-inline:3px;";
        button.addEventListener("click",()=>matchVisible(win,button));
        bar.prepend(button);
      }
      button.hidden=!unfiledView(win);
      if(button.hidden)return;
      if(manual)button.textContent="停止匹配 "+manual.progress;
      else if(button.textContent!=="匹配收藏夹" && (!button.resetAt || button.resetAt<Date.now()))button.textContent="匹配收藏夹";
    }
    const timer=win.setInterval(refresh,400);
    manualWindows.set(win,()=>{win.clearInterval(timer);button?.remove();if(manual?.win===win)manual.cancelled=true;});
    refresh();
  }

  function onMainWindowLoad(win) {
    try {
      var doc = win.document;
      if (!doc || !doc.getElementById) return;
      Zotero.R87Badges?.attach(win);
      attachManual(win);
      if (!doc.getElementById("r86z-menu-open")) {
        var popup = doc.getElementById("menu_ToolsPopup");
        if (popup) {
          var sep = doc.createXULElement ? doc.createXULElement("menuseparator") : doc.createElement("menuseparator");
          sep.id = "r86z-menu-separator";
          var mi = doc.createXULElement ? doc.createXULElement("menuitem") : doc.createElement("menuitem");
          mi.id = "r86z-menu-open";
          mi.setAttribute("label", "AI PaperPath 设置…");
          mi.addEventListener("command", function () {
            try {
              var ret = Zotero.Utilities.Internal.openPreferences(PANE_ID);
              if (ret && ret.catch) ret.catch(function (e) { Zotero.logError(e); });
            } catch (e) { try { Zotero.logError(e); } catch (_) {} }
          });
          popup.appendChild(sep);
          popup.appendChild(mi);
        }
      }
    } catch (e) { try { Zotero.logError(e); } catch (_) {} }
  }

  function onMainWindowUnload(win) {
    manualWindows.get(win)?.(); manualWindows.delete(win);
    try {
      var doc = win.document;
      if (!doc) return;
      Zotero.R87Badges?.detach(win);
      ["r86z-menu-open", "r86z-menu-separator"].forEach(function (id) {
        var el = doc.getElementById(id); if (el && el.parentNode) el.parentNode.removeChild(el);
      });
    } catch (e) {}
  }

  function installMenusInOpenWindows() {
    try {
      var wm = Services.wm.getEnumerator("navigator:browser");
      while (wm.hasMoreElements()) {
        var w = wm.getNext();
        try { onMainWindowLoad(w); } catch (e) {}
      }
    } catch (e) {}
  }

  const recentMoves=new Map();
  let moveObserver;
  async function startup(params, reason) {
    if (state.started) return;
    state.started = true;
    state.rootURI = params.rootURI;
    if (params && params.id) state.pluginID = params.id;
    if (typeof Zotero.Prefs.get(PREF_ENABLED, true) === "undefined") Zotero.Prefs.set(PREF_ENABLED, false, true);
    state.prefsSymbol = Zotero.Prefs.registerObserver(PREF_ENABLED, onEnabledChange, true);
    if(isEnabled()) Zotero.R87Bundle.ensure(state.rootURI).catch(()=>{});
    if(Zotero.Notifier) try {
      moveObserver=Zotero.Notifier.registerObserver({notify(event,type,ids){
        if(!isEnabled() || type!=="collection-item" || event!=="add") return;
        for(const id of ids) {
          recentMoves.delete(String(id));
          recentMoves.set(String(id),Date.now());
          if(recentMoves.size>512) recentMoves.delete(recentMoves.keys().next().value);
        }
      }},["collection-item"],"r90Membership");
    } catch(e){ Zotero.logError(e); }
    installMenusInOpenWindows();
    installSaveHook();
    state.hookTimer = setInterval(function () { try { if (installSaveHook()) { clearInterval(state.hookTimer); state.hookTimer = null; } } catch (e) {} }, 1000);
    try {
      state.paneID = await Zotero.PreferencePanes.register({
        pluginID: state.pluginID,
        src: state.rootURI + "content/preferences.xhtml",
        id: PANE_ID,
        label: "AI PaperPath 1.0",
        scripts: [state.rootURI + "content/preferences.js"],
        stylesheets: [state.rootURI + "content/preferences.css"]
      });
    } catch (e) { await appendEvent({ event: "error", where: "registerPrefsPane", message: String(e) }); }
    await appendEvent({ event: "plugin_started", version: params.version, reason: reason || "", mode: mode(), enabled: isEnabled() });
  }

  function shutdown(reason) {
    try { if (state.prefsSymbol) Zotero.Prefs.unregisterObserver(state.prefsSymbol); } catch (e) {}
    if(moveObserver!=null) Zotero.Notifier.unregisterObserver(moveObserver);
    moveObserver=null;
    for(const detach of manualWindows.values())detach();
    manualWindows.clear();
    recentMoves.clear();
    state.prefsSymbol = null;
    if (state.hookTimer) { clearInterval(state.hookTimer); state.hookTimer = null; }
    epoch++; state.queue.length=0;
    try {
      var CS = state.saveHookClass;
      if(CS && state.wrappedUpdate && CS.prototype.update===state.wrappedUpdate) {
        CS.prototype.update=state.originalUpdate;
      }
      state.originalUpdate=state.wrappedUpdate=null;
      if (CS && state.wrappedSaveItems && CS.prototype.saveItems === state.wrappedSaveItems) {
        CS.prototype.saveItems = state.originalSaveItems;
      }
    } catch (e) {}
    state.saveHookClass = null; state.originalSaveItems = null; state.wrappedSaveItems = null;
    try {
      var wm = Services.wm.getEnumerator("navigator:browser");
      while (wm.hasMoreElements()) onMainWindowUnload(wm.getNext());
    } catch (e) {}

    Zotero.R87Badges?.shutdown();
    const rt=state.service;
    if(rt) {
      try { Zotero.HTTP.request("POST","http://127.0.0.1:"+rt.port+"/shutdown",{
        headers:{"Content-Type":"application/json","X-R86-Token":rt.token},body:"{}",timeout:2000
      }).catch(function(){}); } catch (_) {}
    }
    state.started=false;
  }
  function status() {
    return {progress:Zotero.R87Bundle.progress,enabled:isEnabled(),mode:mode(),connected:!!state.saveHookClass,
      recent:state.events.filter(e=>e.message).map(e=>e.message)};
  }
  return {startup,shutdown,onMainWindowLoad,onMainWindowUnload,status};
})();
Zotero.R86Assistant=R86Assistant;
