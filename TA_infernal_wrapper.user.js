// ==UserScript==
// @name           infernal wrapper
// @description    Supplies some wrapper functions for public use + some global fixes for all scripts
// @match          https://*.alliances.commandandconquer.com/*/index.aspx*
// @version        1.52.1
// @grant          none
// @author         NetquiK (original code from infernal_me, KRS_L, krisan) - (https://github.com/netquik) (see first comment for changelog)
// ==/UserScript==

/*
DISABLED UPDATE LINES (moved out of the header so Tampermonkey ignores them).
To re-enable auto-update, move them back inside the header block above.
// @downloadURL    https://raw.githubusercontent.com/netquik/CnCTA-SoO-SCRIPT-PACK/master/TA_infernal_wrapper.user.js
// @updateURL      https://raw.githubusercontent.com/netquik/CnCTA-SoO-SCRIPT-PACK/master/TA_infernal_wrapper.user.js
*/

/*
codes by NetquiK
----------------
- Recoded all for NOEVIL and removed iterations
- 22.2 New Framework Update
- 22.3 FIX
- !! FIX GLOBAL PHE for 22.3 PATCH !!
- OPERA BROWSER FULL SUPPORTED (updated!)
- MISSING BLANK GIF FIX
----------------
1.52.1 (local improved version)
- Each fix / alias runs in its own try: one failure no longer stops the rest
- Regex results checked, with clear error messages after game patches
- No crash when GameVersion / PerforceChangelist are missing
- Load wait limited to 60 s (was endless)
- No accidental globals (b, iterations); intended globals made explicit
- Summary log + new "CCTAWrapperReady" event for other scripts
- Public names unchanged: _log, System, SharedLib, CCTAWrapper_IsInstalled, all aliases
----------------
*/

(function () {
    'use strict';

    var CCTAWrapper_main = function () {
        var TAG = '[CCTAWrapper]';
        var INTERVAL_MS = 50;
        var MAX_WAIT_MS = 60000;
        var startTime = Date.now();
        var iterations = 1;

        // Kept global on purpose: other scripts may call _log
        window._log = function () {
            console.log.apply(console, arguments);
        };

        // Runs one part safely and reports the result
        function safeRun(name, fn) {
            try {
                fn();
                return true;
            } catch (e) {
                console.warn(TAG + ' ' + name + ' FAILED:', e);
                return false;
            }
        }

        function gameVersionText() {
            return (typeof GameVersion !== 'undefined') ? GameVersion : 'unknown';
        }

        // ---------- Global fixes ----------

        function phefix() {
            // MOD FIX GLOBAL PHE for 22.3 PATCH
            if (typeof webfrontend.phe !== 'undefined') {
                window.phe = webfrontend.phe;
                console.log('FIX: PHE GLOBALIZED for Game Version ' + gameVersionText());
            } else if (typeof window.phe !== 'undefined') {
                console.log('FIX: PHE ALREADY GLOBAL for Game Version ' + gameVersionText());
            } else {
                console.log('FIX FAIL: EXPECT ERRORS -> PHE NOT DEFINED');
            }
        }

        function operafix() {
            // MOD OPERA BROWSER SUPPORT + FIX
            var env = qx.core.Environment;
            if (env.get('browser.name') !== 'opera' || parseFloat(env.get('browser.version')) <= 15) return;
            if (!env.__d) throw new Error('qx Environment internals changed, Opera fix skipped');

            env.__d['browser.name'] = 'chrome';
            var app = qx.core.Init.getApplication();
            var nags = app.getRoot().getChildren();
            for (var i = 0; i < nags.length; i++) {
                if (nags[i] instanceof webfrontend.gui.BadBrowserWindow && nags[i].isVisible()) {
                    nags[i].close();
                    app.checkWarningScreen();
                    break;
                }
            }
            console.log('FIX: OPERA BROWSER NOW SUPPORTED');
        }

        function blankfix() {
            // MOD BLANK GIF FIX
            qx.html.Image.prototype.resetSource = function () {
                if (qx.core.Environment.get('engine.name') === 'webkit') {
                    this._setProperty('source', 'webfrontend/ui/common/blank.gif');
                } else {
                    this._removeProperty('source', true);
                }
                return this;
            };
            console.log('FIX: MISSING BLANK GIF');
        }

        // ---------- Wrapper aliases ----------

        function setGlobals() {
            // Intended globals, used by other scripts
            window.System = $I;
            window.SharedLib = $I;
        }

        function aliasSimulation() {
            // SharedLib.Combat.CbtSimulation.prototype.DoStep + Battleground.get_Simulation
            var src = ClientLib.Vis.Battleground.Battleground.prototype.StartBattle.toString();
            var subM = src.match(/this\.([a-zA-Z]+)=\(new \$I\.([a-zA-Z]+)\)\..+{this\.\1\.([a-zA-Z]+)\((false|!1\))/);
            if (!subM) throw new Error('StartBattle pattern not found (game patch?)');
            if (!$I[subM[2]]) throw new Error('$I.' + subM[2] + ' not found');

            $I[subM[2]].prototype.DoStep = $I[subM[2]].prototype[subM[3]];
            console.log('SharedLib.Combat.CbtSimulation.prototype.DoStep = $I.' + subM[2] + '.prototype.' + subM[3]);

            var simField = subM[1];
            ClientLib.Vis.Battleground.Battleground.prototype.get_Simulation = function () {
                return this[simField];
            };
            console.log('ClientLib.Vis.Battleground.Battleground.prototype.get_Simulation = function(){return this.' + simField + ';}');
        }

        function aliasUnits() {
            // ClientLib.Data.CityUnits get_OffenseUnits / get_DefenseUnits (edited by Netquik)
            var src = ClientLib.Data.CityUnits.prototype.HasUnitMdbId.toString();
            var m = src.match(/for ?\(.+[a-z]:this.([A-Z]{6}).+[a-z]:this.([A-Z]{6})/);
            if (!m) throw new Error('HasUnitMdbId pattern not found (game patch?)');

            var offField = m[1];
            var defField = m[2];

            ClientLib.Data.CityUnits.prototype.get_OffenseUnits = function () {
                return this[offField];
            };
            console.log('ClientLib.Data.CityUnits.prototype.get_OffenseUnits = function(){return this.' + offField + ';}');

            ClientLib.Data.CityUnits.prototype.get_DefenseUnits = function () {
                return this[defField];
            };
            console.log('ClientLib.Data.CityUnits.prototype.get_DefenseUnits = function(){return this.' + defField + ';}');
        }

        function aliasNerfBoost() {
            var bg = ClientLib.Vis.Battleground.Battleground.prototype;
            if (typeof bg.GetNerfAndBoostModifier === 'undefined') {
                if (typeof ClientLib.Base.Util.GetNerfAndBoostModifier !== 'function') {
                    throw new Error('ClientLib.Base.Util.GetNerfAndBoostModifier not found');
                }
                bg.GetNerfAndBoostModifier = ClientLib.Base.Util.GetNerfAndBoostModifier;
            }
        }

        // ---------- Startup ----------

        function runAll() {
            console.log('CCTAWrapper loaded after ' + iterations + ' iterations');
            var changelist = (typeof PerforceChangelist !== 'undefined') ? PerforceChangelist : 'unknown';
            _log('wrapper loading ' + changelist);

            // Fixes (independent)
            safeRun('PHE fix', phefix);
            safeRun('Opera fix', operafix);
            safeRun('Blank GIF fix', blankfix);

            // Wrapper parts (independent)
            var parts = [
                ['Globals', setGlobals],
                ['Simulation alias', aliasSimulation],
                ['Units alias', aliasUnits],
                ['NerfBoost alias', aliasNerfBoost]
            ];
            var ok = 0;
            for (var i = 0; i < parts.length; i++) {
                if (safeRun(parts[i][0], parts[i][1])) ok++;
            }

            if (ok < parts.length) window.CCTAWrapper_IsInstalled = false;
            console.log(TAG + ' Wrapper: ' + ok + '/' + parts.length + ' parts OK');
            _log('wrapper loaded');

            // New: other scripts can listen for this
            window.CCTAWrapper_Ready = (ok === parts.length);
            try {
                window.dispatchEvent(new CustomEvent('CCTAWrapperReady', { detail: { ok: ok, total: parts.length } }));
            } catch (e) { /* very old browsers */ }
        }

        function CCTAWrapper_checkIfLoaded() {
            try {
                if (typeof webfrontend !== 'undefined' && typeof qx !== 'undefined' &&
                    typeof ClientLib !== 'undefined' && typeof $I !== 'undefined') {
                    runAll();
                } else if (Date.now() - startTime > MAX_WAIT_MS) {
                    window.CCTAWrapper_IsInstalled = false;
                    console.warn(TAG + ' Game not loaded after ' + (MAX_WAIT_MS / 1000) + ' s, wrapper stopped');
                } else {
                    iterations++;
                    window.setTimeout(CCTAWrapper_checkIfLoaded, INTERVAL_MS);
                }
            } catch (e) {
                window.CCTAWrapper_IsInstalled = false;
                console.log('CCTAWrapper_checkIfLoaded: ', e);
            }
        }

        window.setTimeout(CCTAWrapper_checkIfLoaded, INTERVAL_MS);
    };

    try {
        if (/commandandconquer\.com$/i.test(location.hostname)) {
            var CCTAWrapper = document.createElement('script');
            CCTAWrapper.type = 'text/javascript';
            // Flag set at injection, same as the original (other scripts may check it early)
            CCTAWrapper.textContent = 'var CCTAWrapper_IsInstalled = true; (' + CCTAWrapper_main.toString() + ')();';
            (document.head || document.documentElement).appendChild(CCTAWrapper);
            CCTAWrapper.remove(); // code already ran; keeps the page clean
        }
    } catch (e) {
        console.log('CCTAWrapper: init error: ', e);
    }
})();