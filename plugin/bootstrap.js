"use strict";

// R8.6 Zotero 7-10 bootstrapped extension entry point.
function onBootstrapError(e) {
  try { Zotero.logError(e); } catch (_) {}
}

async function startup({ id, version, rootURI }, reason) {
  try {
    Services.scriptloader.loadSubScript(rootURI + "content/bundle.js");
    Services.scriptloader.loadSubScript(rootURI + "content/badges.js");
    Services.scriptloader.loadSubScript(rootURI + "content/assistant.js");
    await Zotero.R86Assistant.startup({ id, version, rootURI }, reason);
  } catch (e) { onBootstrapError(e); }
}

function shutdown(data, reason) {
  try { if (Zotero.R86Assistant) Zotero.R86Assistant.shutdown(reason); } catch (e) { onBootstrapError(e); }
}

function install(data, reason) {}
function uninstall(data, reason) {}

function onMainWindowLoad({ window }) {
  try { if (Zotero.R86Assistant) Zotero.R86Assistant.onMainWindowLoad(window); } catch (e) { onBootstrapError(e); }
}

function onMainWindowUnload({ window }) {
  try { if (Zotero.R86Assistant) Zotero.R86Assistant.onMainWindowUnload(window); } catch (e) { onBootstrapError(e); }
}
