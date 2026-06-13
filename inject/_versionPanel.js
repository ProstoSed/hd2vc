/* HD2VC add-on: mod resource-version checker UI + tool launchers (bottom-bar, draggable window). */
(function () {
  function ready(fn) { if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn); }
  ready(function () {
    if (!window.hd2vc || document.getElementById('hd2vc-bar')) return;
    var hx = function (v) { return '0x' + Number(v).toString(16); };
    // defeat app-wide `* {user-select:none}` for our window subtree (id selector outranks `*`)
    var st = document.createElement('style');
    st.textContent = '#hd2vc-body, #hd2vc-body * { user-select: text !important; -webkit-user-select: text !important; cursor: auto !important; }';
    document.head.appendChild(st);
    var ND = '-webkit-app-region:no-drag;'; // keep frameless-window drag region from stealing clicks

    // --- bottom-center bar ---
    var bar = document.createElement('div');
    bar.id = 'hd2vc-bar';
    bar.style.cssText = 'position:fixed;left:50%;bottom:5px;transform:translateX(-50%);z-index:99999;display:flex;flex-wrap:nowrap;justify-content:center;gap:5px;font:600 11px sans-serif;' + ND;
    function mkBtn(txt, color, fn, title) {
      var b = document.createElement('button');
      b.textContent = txt; if (title) b.title = title;
      b.style.cssText = 'background:' + color + ';color:#10131a;border:0;padding:4px 9px;border-radius:6px;cursor:pointer;font:inherit;line-height:1.35;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.4);' + ND;
      b.onclick = fn; return b;
    }
    bar.appendChild(mkBtn('✓ Check', '#ffd23f', function () { run('enabled', 'enabled'); }, 'Check enabled (green) mods'));
    bar.appendChild(mkBtn('▦ All folders', '#9bd1ff', function () { run('library', 'all folders'); }, 'Check all mods in all folders'));
    bar.appendChild(mkBtn('🎙 Audio', '#c3a6ff', function () { launch('audio'); }, 'Audio modder'));
    bar.appendChild(mkBtn('✨ Particle', '#9bf6c0', function () { launch('particle'); }, 'Particle modder'));
    bar.appendChild(mkBtn('🔧 Repatch', '#ffb38a', function () { launch('repatcher'); }, 'Unit repatcher'));
    bar.appendChild(mkBtn('🧩 SDK', '#e0a0d0', function () { launch('blender'); }, 'Open Blender (HD2SDK)'));
    document.body.appendChild(bar);

    // on start: if the game's bundle_database.data changed since last run (= HD2 updated),
    // auto-run the check so the user sees broken mods BEFORE launching the game.
    setTimeout(function () {
      try {
        window.hd2vc.gamestate().then(function (g) {
          if (g && g.ok && g.gameUpdated) { toast('HD2 updated — checking mods for outdated formats…'); run('enabled', 'enabled (after game update)'); }
        });
      } catch (e) {}
    }, 2500);

    function autoDeploy() {
      try { var d = document.querySelector('#deploy-button'); if (d) { d.click(); toast('Deploying via Arsenal…'); return true; } } catch (e) {}
      return false;
    }

    function launch(tool) {
      window.hd2vc.launch(tool).then(function (r) {
        if (!r || !r.ok) toast('Launch failed: ' + (r && r.error || tool), true);
        else toast('Launched ' + tool + ' …');
      });
    }
    function toast(msg, err) {
      var t = document.createElement('div');
      t.textContent = msg;
      t.style.cssText = 'position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:100001;background:' + (err ? '#5a1e1e' : '#1a2030') + ';color:#fff;padding:6px 12px;border-radius:6px;font:12px sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.5);' + ND;
      document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3500);
    }

    // --- draggable / closable result window ---
    var win = document.createElement('div');
    win.id = 'hd2vc-win';
    var DEFAULT_POS = 'right:14px;bottom:54px;left:auto;top:auto;';
    win.style.cssText = 'position:fixed;' + DEFAULT_POS + 'z-index:100000;width:570px;max-width:92vw;background:#11151c;color:#e6edf7;border:1px solid #2a3550;border-radius:10px;font:12px/1.55 sans-serif;display:none;box-shadow:0 8px 30px rgba(0,0,0,.6);overflow:hidden;' + ND;
    var head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#1a2030;cursor:move;user-select:none;border-bottom:1px solid #2a3550;' + ND;
    var title = document.createElement('div'); title.style.cssText = 'font-weight:700;color:#fff'; title.textContent = 'Mod resource-version check';
    var btns = document.createElement('div'); btns.style.cssText = 'display:flex;gap:8px;align-items:center';
    var copy = document.createElement('div'); copy.textContent = '⧉ Copy'; copy.title = 'Copy report to clipboard'; copy.style.cssText = 'cursor:pointer;color:#9bd1ff;font-size:11px;font-weight:600;' + ND;
    var x = document.createElement('div'); x.textContent = '✕'; x.title = 'Close'; x.style.cssText = 'cursor:pointer;color:#cdd5e0;padding:0 2px;font-size:14px;' + ND;
    x.onclick = function () { win.style.display = 'none'; };
    btns.appendChild(copy); btns.appendChild(x);
    head.appendChild(title); head.appendChild(btns);
    var body = document.createElement('div');
    body.id = 'hd2vc-body';
    // NOTE: no -webkit-app-region here — that region steals selection; force text selection on.
    body.style.cssText = 'padding:12px 14px;max-height:62vh;overflow:auto;cursor:text;';
    body.style.setProperty('user-select', 'text', 'important');
    body.style.setProperty('-webkit-user-select', 'text', 'important');
    // some Electron apps block selection via a global selectstart/mousedown handler — stop it inside body
    body.addEventListener('selectstart', function (e) { e.stopPropagation(); }, true);
    body.addEventListener('mousedown', function (e) { e.stopPropagation(); }, true);
    copy.onclick = function () {
      var txt = body.innerText || body.textContent || '';
      function done() { copy.textContent = '✓ Copied'; setTimeout(function () { copy.textContent = '⧉ Copy'; }, 1500); }
      try { navigator.clipboard.writeText(txt).then(done, function () { fallbackCopy(txt); done(); }); }
      catch (e) { fallbackCopy(txt); done(); }
    };
    function fallbackCopy(t) { try { var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } catch (e) {} }
    win.appendChild(head); win.appendChild(body);
    document.body.appendChild(win);

    function resetPos() { win.style.cssText = win.style.cssText.replace(/(left|top|right|bottom):[^;]*;/g, ''); win.style.right = '14px'; win.style.bottom = '54px'; win.style.left = 'auto'; win.style.top = 'auto'; }

    var drag = null;
    head.addEventListener('mousedown', function (e) {
      var r = win.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      win.style.right = 'auto'; win.style.bottom = 'auto'; win.style.left = r.left + 'px'; win.style.top = r.top + 'px';
      e.preventDefault();
    });
    document.addEventListener('mousemove', function (e) {
      if (!drag) return;
      var maxX = window.innerWidth - 80, maxY = window.innerHeight - 30;
      win.style.left = Math.min(maxX, Math.max(0, e.clientX - drag.dx)) + 'px';
      win.style.top = Math.min(maxY, Math.max(0, e.clientY - drag.dy)) + 'px';
    });
    document.addEventListener('mouseup', function () { drag = null; });

    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

    async function run(mode, label) {
      resetPos();                       // re-click resets window position
      win.style.display = 'block';
      title.textContent = 'Mod version check — ' + label;
      body.innerHTML = 'Reading live data from HD2…';
      var r;
      try { r = await window.hd2vc.check(mode); } catch (e) { body.innerHTML = 'Error: ' + esc(e); return; }
      if (!r || r.error) { body.innerHTML = 'Error: ' + esc(r && r.error); return; }
      var h = '';
      h += '<div style="color:#cdd5e0;margin-bottom:6px">scope: <b style="color:#e6edf7">' + esc(r.scope) + '</b></div>';
      h += '<div style="color:#8aa0c8;margin-bottom:4px">live from HD2 — current: unit ' + hx(r.current.unit) + ', material ' + hx(r.current.material) + ', particle ' + hx(r.current['particle/fx']) + '</div>';
      if (r.priority) h += '<div style="color:#8aa0c8;margin-bottom:8px">deploy priority: ' + esc(r.priority) + '</div>';

      function canFix(type) { return type === 'unit' || type === 'particle/fx' || type === 'material'; }
      function rec(x) {
        var prof = (x.profiles && x.profiles.length) ? ' <span style="color:#7aa2d6">{' + x.profiles.map(esc).join(', ') + '}</span>' : '';
        var fld = x.folder ? ' <span style="color:#6f7d99">[' + esc(x.folder) + ']</span>' : '';
        var fix = (canFix(x.type) && x.modPath) ? ' <button class="hd2vc-fix" data-path="' + esc(x.modPath) + '" data-type="' + esc(x.type) + '" style="' + ND + 'background:#2a3550;color:#fff;border:0;border-radius:4px;padding:1px 7px;cursor:pointer;font:600 10px sans-serif">Fix ▸</button>'
          : ' <span style="color:#6f7d99">(needs SDK)</span>';
        return '<div style="margin:1px 0">• <b>' + esc(x.label) + '</b>' + fld + prof + ' — ' + x.type + ' @ ' + hx(x.modVer) +
          ' <span style="color:#9aa7bf">(need ' + hx(x.current) + ', ' + x.count + ' res)</span>' + fix + '</div>';
      }
      if (r.incompatible.load.length) { h += '<div style="color:#ff6b6b;margin-top:8px;font-weight:700">❌ WILL NOT LOAD (Fatal 0x44415441)</div>' + r.incompatible.load.map(rec).join(''); }
      if (r.incompatible.runtime.length) { h += '<div style="color:#ffa94d;margin-top:8px;font-weight:700">❌ CRASHES IN-MISSION (effect spawns)</div>' + r.incompatible.runtime.map(rec).join(''); }

      if (r.soundCollisions.length) {
        h += '<div style="color:#74c0fc;margin-top:8px;font-weight:700">🔇 SOUND OVERRIDE (same wwise id, last-wins)</div>';
        r.soundCollisions.forEach(function (c, i) {
          var info = c.modsInfo || c.mods.map(function (l) { return { label: l, deployed: true, enabled: true }; });
          var names = info.map(function (m) {
            var tag = !m.deployed ? ' <span style="color:#6f7d99">(not in deployed)</span>' : (!m.enabled ? ' <span style="color:#6f7d99">(off)</span>' : '');
            return esc(m.label) + tag;
          }).join(' ⟷ ');
          h += '<div style="margin-top:3px"><span class="hd2vc-snd" data-i="' + i + '" style="cursor:pointer;color:#cdd5e0"><span class="hd2vc-arr">▸</span> ' + names + '</span>';
          var det = '';
          det += '<div style="color:#9aa7bf">shares ' + c.banks + ' bank + ' + c.events + ' event (same wwise id).</div>';
          var dep = info.filter(function (m) { return m.deployed && m.enabled; });
          if (c.realConflict === false) {
            det += '<div style="color:#69db7c">✓ identical content — NOT a real conflict. Any deploy order is fine, nothing is lost.</div>';
          } else {
            det += '<div style="color:#ffd23f">⚠ different content — true last-wins: only the winner\'s version of this bank applies; the others\' edit to it is dropped. (Each mod\'s OTHER, non-shared banks still work regardless.)</div>';
          }
          if (c.winner) {
            det += '<div style="color:#69db7c">▶ plays: <b>' + esc(c.winner) + '</b> <span style="color:#6f7d99">(' + (c.firstWins ? 'first-mod' : 'last-mod') + ' = highest priority, profile "' + esc(c.deployedProfile || '') + '")</span></div>';
            var losers = dep.filter(function (m) { return m.label !== c.winner; }).map(function (m) { return esc(m.label); });
            if (losers.length && c.realConflict !== false) det += '<div style="color:#ff8c8c">🔇 dropped here: ' + losers.join(', ') + '</div>';
            if (losers.length && c.realConflict !== false) det += '<div style="color:#8aa0c8">order hint: to make another win this bank, give it higher priority (move it ' + (c.firstWins ? 'up' : 'down') + ' in the list).</div>';
          } else {
            det += '<div style="color:#6f7d99">none enabled in the deployed profile — no in-game override.</div>';
          }
          det += '<div style="color:#6f7d99;margin-top:2px">assets: ' + c.assets.map(function (a) { return a.kind + ' ' + a.fileID; }).join('<br>') + '</div>';
          det += '<div style="color:#8aa0c8">' + (c.realConflict === false ? 'no fix needed.' : 'fix: merge both into one bank via Audio modder, or accept one winner.') + '</div>';
          h += '<div id="hd2vc-snd-' + i + '" style="display:none;margin:2px 0 6px 14px">' + det + '</div></div>';
        });
      }
      if (!r.incompatible.load.length && !r.incompatible.runtime.length && !r.soundCollisions.length) h += '<div style="color:#69db7c;margin-top:8px">✅ No version/sound problems.</div>';
      body.innerHTML = h;

      var rows = body.querySelectorAll('.hd2vc-snd');
      for (var j = 0; j < rows.length; j++) rows[j].onclick = function () {
        var d = body.querySelector('#hd2vc-snd-' + this.getAttribute('data-i'));
        var open = d.style.display !== 'none'; d.style.display = open ? 'none' : 'block';
        var arr = this.querySelector('.hd2vc-arr'); if (arr) arr.textContent = open ? '▸' : '▾';
      };
      var fixes = body.querySelectorAll('.hd2vc-fix');
      for (var k = 0; k < fixes.length; k++) fixes[k].onclick = function () {
        var btn = this, p = btn.getAttribute('data-path'), t = btn.getAttribute('data-type');
        btn.textContent = 'Fixing…'; btn.disabled = true;
        window.hd2vc.fix(p, t).then(function (res) {
          if (res && res.ok) {
            var cust = res.customSkipped ? (' · ' + res.customSkipped + ' custom skipped (needs SDK)') : '';
            if (res.count > 0) { btn.textContent = '✓ Fixed'; btn.style.background = '#1e5a2e'; toast('Fixed ' + res.count + ' ' + t + ' resource(s)' + cust); var dep = autoDeploy(); if (!dep) toast('Now click Deploy active mods', true); }
            else { btn.textContent = (res.customSkipped ? 'custom → SDK' : 'nothing to fix'); btn.style.background = '#4a3a1e'; toast(res.customSkipped ? ('All ' + res.customSkipped + ' material(s) are custom — need SDK, not graftable') : 'Nothing to migrate (already current)', !!res.customSkipped); }
          }
          else { btn.textContent = 'Fix failed'; btn.style.background = '#5a1e1e'; toast('Fix failed: ' + (res && res.error || '?'), true); }
        });
      };
    }
  });
})();
