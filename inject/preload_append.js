
;/* ===== HD2VC add-on: expose checker/launcher/fixer/gamestate to renderer ===== */
try {
  const { contextBridge: _vcCB, ipcRenderer: _vcIR } = require('electron');
  _vcCB.exposeInMainWorld('hd2vc', {
    check: (mode) => _vcIR.invoke('hd2vc:check', mode || 'enabled'),
    launch: (tool) => _vcIR.invoke('hd2vc:launch', tool),
    fix: (modPath, type) => _vcIR.invoke('hd2vc:fix', modPath, type),
    gamestate: () => _vcIR.invoke('hd2vc:gamestate')
  });
} catch (e) {
  try { window.hd2vc = { check: () => Promise.reject(e), launch: () => Promise.reject(e), fix: () => Promise.reject(e), gamestate: () => Promise.reject(e) }; } catch (e2) {}
}
