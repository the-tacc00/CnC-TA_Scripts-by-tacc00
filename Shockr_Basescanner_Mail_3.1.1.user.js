// ==UserScript==
// @name            Shockr Tools Basescanner Mailversion - reMod 2.0
// @author          EHz
// @description     Tools to work with Tiberium alliances - mod by EHz - remod by Netquik - reMod 2.0 (safe scan, split mails, settings)
// @contributor     Netquik (https://github.com/netquik) reMod 1.4
// @contributor     tacc00 reMod 2.0
// @include         http*://*.alliances.commandandconquer.com/*/index.aspx*
// @version         3.1.1
// @grant           none
// ==/UserScript==

/*
reMod 2.1.1
----------------
- Pause only when you open an object on the map (base, camp, outpost, POI,
  player...). Clicking or dragging empty map no longer pauses the scan.

reMod 2.1
----------------
- Pause is manual: a click in the game pauses the scan, it only continues
  when you click "paused"
- Layouts window (button next to settings): shows the layout of every reported
  base from the last scan, saved in the browser, so camps/outposts that
  disappeared can still be checked. Numbers = Tib (green) / Cry (blue) spot
  size, P = 8-touch power plant spot. Click a layout to center the map on it.

reMod 2.0.8
----------------
- Clearer filter line, e.g. "Tib 2x4 or better / OR Cry 1x6 or better / OR Power 2x8 or better"

reMod 2.0.7
----------------
- Mail shows only pow(8) (7-touch shown only if the Power rule is set to 7)

reMod 2.0.6
----------------
- Tiberium / Crystal rule: one spot bigger than the chosen size also passes
  (e.g. "2 x 4" also accepts a single 5, 6 or 7 spot)

reMod 2.0.5
----------------
- Realistic power count: pow(7|8) is now the number of power plants you can
  actually build at the same time (no two plants touching each other), each
  with 7 or 8 empty fields around it for accumulators. Best mix found exactly
  (as many 8s as possible, then 7s).

reMod 2.0.4
----------------
- New pause logic: the scan pauses when you click anywhere in the game (map,
  bases, menus) and continues by itself after 5 seconds without clicks.
  Clicking "paused" continues right away. (Selection-based detection was
  unreliable: the game keeps a selection after the menu closes.)

reMod 2.0.3
----------------
- FIX: map menu stayed broken after "resume" (the menu was hidden by the script
  and the game never showed it again). Resume no longer hides the menu, and the
  menu repairs itself if it was hidden.

reMod 2.0.2
----------------
- Clicking the button while it shows "paused" resumes the scan
  (closes the open map menu); clicking it while scanning still stops it

reMod 2.0.1
----------------
- Scan pauses while you have a base/camp/player selected or its menu open,
  and continues by itself when you close it (no more frozen map)
- Report lines without level/type

reMod 2.0
----------------
- Scan no longer breaks when you click bases/camps/your own bases during a scan
  (null-safe, try/catch on every step, retries, watchdog that resumes a stalled scan)
- Abort always works, even if a scan was stuck
- Results longer than one mail are split into several mails (Part 1/N)
- Settings window (button next to Scan): Tiberium / Crystal / Power rules,
  base types, minimum level, mail size limit
- Classic (reMod 1.4) filter still available as an option
- Removed per-base localStorage caching (was never read, only filled storage)
- After the scan, your original city is selected again

codes by NetquiK (reMod 1.4)
----------------
- New Layout Filtering reMod 1.4
- FIX WorldSector RE by NetquiK + patch if not already by other scanners
- NOEVIL
- New WorldCity Wrappers
- FIX for 25.1
----------------
*/
(function () {
    /* globals qx, ClientLib */
    var setupShockrTools = function () {
        var ST = window.ST || {};
        ST.util = {
            waitForLoad: function (callback) {
                var waitFunc = function () {
                    ST.util.waitForLoad(callback);
                };
                try {
                    if (typeof qx === 'undefined') {
                        return window.setTimeout(waitFunc, 1000);
                    }
                    var a = qx.core.Init.getApplication();
                    if (a === null || a === undefined) {
                        return window.setTimeout(waitFunc, 1000);
                    }
                    var mb = a.getMenuBar();
                    if (mb === null || mb === undefined) {
                        return window.setTimeout(waitFunc, 1000);
                    }
                    var md = ClientLib.Data.MainData.GetInstance();
                    if (md === null || md === undefined) {
                        return window.setTimeout(waitFunc, 1000);
                    }
                    var player = md.get_Player();
                    if (player === null || player === undefined || player.get_Name() === '') {
                        return window.setTimeout(waitFunc, 1000);
                    }
                } catch (e) {
                    return window.setTimeout(waitFunc, 1000);
                }
                return callback();
            }
        };
        window.ST = ST;
    };
    var ST_MODULES = window.ST_MODULES = [];
    ST_MODULES.push(setupShockrTools);

    /* Begin: client/modules/basescanner.js */
    /* globals qx, ClientLib, phe */
    var baseScanner = function () {
        var MAX_FAILS = 30;      // retries per base (x RETRY_MS) before it is skipped
        var RETRY_MS = 200;      // wait between retries while a base loads
        var STALL_MS = 15000;    // watchdog: no activity for this long -> resume with next base
        var MAIL_DELAY_MS = 2000; // pause between split mails
        var ST = window.ST || {};

        /* ---------------- Settings ---------------- */
        var Settings = ST.BaseScannerSettings = {
            KEY: 'ST_BaseScanner_Settings_v2',
            DEFAULTS: {
                mode: 'classic',          // 'classic' | 'custom'
                match: 'any',             // 'any' | 'all'
                tib: { on: true, size: 5, count: 1 },
                cry: { on: false, size: 5, count: 1 },
                pow: { on: false, size: 8, count: 1 },
                bases: true,
                camps: true,
                outposts: true,
                minLevel: 1,
                mailLimit: 3000
            },
            clone: function (o) {
                return JSON.parse(JSON.stringify(o));
            },
            get: function () {
                var s = Settings.clone(Settings.DEFAULTS);
                try {
                    var raw = window.localStorage.getItem(Settings.KEY);
                    if (raw) {
                        var saved = JSON.parse(raw);
                        for (var k in saved) {
                            if (!saved.hasOwnProperty(k) || !s.hasOwnProperty(k)) continue;
                            if (s[k] !== null && typeof s[k] === 'object') {
                                for (var j in saved[k]) {
                                    if (saved[k].hasOwnProperty(j)) s[k][j] = saved[k][j];
                                }
                            } else {
                                s[k] = saved[k];
                            }
                        }
                    }
                } catch (e) {
                    console.warn('BaseScanner: settings could not be read, using defaults', e);
                }
                return s;
            },
            save: function (s) {
                try {
                    window.localStorage.setItem(Settings.KEY, JSON.stringify(s));
                } catch (e) {
                    console.warn('BaseScanner: settings could not be saved', e);
                }
            },
            describe: function (s) {
                if (s.mode !== 'custom') return 'Filter: classic';
                var parts = [];
                var rule = function (name, c) {
                    return name + ' ' + c.count + 'x' + c.size + (parseInt(c.size, 10) < 8 || c.count > 1 ? ' or better' : '');
                };
                if (s.tib.on) parts.push(rule('Tib', s.tib));
                if (s.cry.on) parts.push(rule('Cry', s.cry));
                if (s.pow.on) parts.push(rule('Power', s.pow));
                if (!parts.length) return 'Filter: none selected (nothing reported)';
                return 'Filter: ' + parts.join(s.match === 'all' ? ' / AND ' : ' / OR ');
            }
        };

        var MD = function () {
            return ClientLib.Data.MainData.GetInstance();
        };

        var BaseScanner;
        ST.BaseScanner = BaseScanner = {
            _patched: false,
            _scanning: false,
            _abort: false,
            _token: 0,
            _toScan: [],
            _found: {},
            _own: [],
            _watchdog: null,
            _lastTick: 0,

            setLabel: function (text) {
                try {
                    if (BaseScanner._button) BaseScanner._button.setLabel(text);
                } catch (e) { /* ignore */ }
            },

            /* ---------- layout analysis (pure, no game calls except getType) ---------- */
            analyze: function (getType) {
                var r = {
                    tib: [0, 0, 0, 0, 0, 0, 0, 0, 0], // index = number of tib fields around an empty field
                    cry: [0, 0, 0, 0, 0, 0, 0, 0, 0],
                    mix: [0, 0, 0, 0, 0, 0, 0, 0, 0],
                    pow7: 0,
                    pow8: 0,
                    totT: 0,
                    totC: 0
                };
                var nb = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
                var power = [];
                for (var py = 0; py < 8; py++) power.push([0, 0, 0, 0, 0, 0, 0, 0, 0]);
                for (var y = 0; y < 8; y++) {
                    for (var x = 0; x < 9; x++) {
                        var t = getType(x, y);
                        if (t === 1) {
                            r.totC++;
                        } else if (t === 2) {
                            r.totT++;
                        } else if (t === 0) {
                            if (!(y > 0 && y < 7 && x > 0 && x < 8)) continue;
                            var cT = 0, cC = 0, cP = 0;
                            for (var n = 0; n < 8; n++) {
                                var nx = x + nb[n][0], ny = y + nb[n][1];
                                var nt = getType(nx, ny);
                                if (nt === 2) cT++;
                                else if (nt === 1) cC++;
                                else if (nt === 0) cP++;
                            }
                            var cM = cT + cC;
                            if (cT >= 4) { r.tib[cT]++; r.mix[cT]--; }
                            if (cC >= 4) { r.cry[cC]++; r.mix[cC]--; }
                            if (cM >= 4) r.mix[cM]++;
                            if (cP >= 7) power[y][x] = cP;
                        }
                    }
                }
                var best = BaseScanner.bestPower(power);
                r.pow7 = best[0];
                r.pow8 = best[1];
                r.powCells = best[2];
                return r;
            },

            // Max set of power plant spots that don't touch each other (row by row DP over the
            // 7 inner columns). Score: an 8-spot is worth 100, a 7-spot 1 -> most 8s, then most 7s.
            // Returns [count7, count8].
            bestPower: function (power) {
                var W = 7, FULL = 1 << W;
                var prev = {}; // mask -> {score, n7, n8}
                prev[0] = { score: 0, n7: 0, n8: 0, cells: [] };
                for (var y = 1; y <= 6; y++) {
                    var cand = 0;
                    for (var c = 0; c < W; c++) if (power[y][c + 1] >= 7) cand |= (1 << c);
                    var cur = {};
                    for (var m = 0; m < FULL; m++) {
                        if ((m & cand) !== m || (m & (m << 1))) continue;
                        var add7 = 0, add8 = 0, cells = [];
                        for (var b = 0; b < W; b++) {
                            if (m & (1 << b)) {
                                if (power[y][b + 1] === 8) add8++;
                                else add7++;
                                cells.push([b + 1, y, power[y][b + 1]]);
                            }
                        }
                        for (var pm in prev) {
                            var p = +pm;
                            if (m & (p | (p << 1) | (p >> 1))) continue;
                            var st = prev[pm];
                            var sc = st.score + add8 * 100 + add7;
                            if (!cur[m] || cur[m].score < sc) cur[m] = { score: sc, n7: st.n7 + add7, n8: st.n8 + add8, cells: st.cells.concat(cells) };
                        }
                    }
                    prev = cur;
                }
                var bestSt = { score: -1, n7: 0, n8: 0, cells: [] };
                for (var k in prev) if (prev[k].score > bestSt.score) bestSt = prev[k];
                return [bestSt.n7, bestSt.n8, bestSt.cells];
            },

            atLeast: function (arr, min) {
                var s = 0;
                for (var i = min; i < arr.length; i++) s += arr[i];
                return s;
            },

            matches: function (r, s) {
                if (s.mode !== 'custom') {
                    // reMod 1.4 classic filter
                    var tib4 = r.tib[4];
                    var tibup = (r.tib[5] + r.tib[6] + r.tib[7] + r.tib[8]) > 0;
                    var cryup = (r.cry[5] + r.cry[6] + r.cry[7] + r.cry[8]) > 0;
                    var crydw = r.cry[4] > 0 || cryup;
                    var mixup = (r.mix[5] + r.mix[6] + r.mix[7] + r.mix[8]) > 0;
                    return !!(tibup || (tib4 > 0 && cryup) || (tib4 > 1 && (crydw || mixup)) ||
                        (r.pow7 > 0 && tib4 > 1) || (r.pow8 > 1 && tib4 > 0 && crydw));
                }
                var results = [];
                // N spots of the chosen size or bigger, or a single spot bigger than the chosen size
                var spotRule = function (arr, cfg) {
                    var size = parseInt(cfg.size, 10), count = parseInt(cfg.count, 10);
                    return BaseScanner.atLeast(arr, size) >= count || BaseScanner.atLeast(arr, size + 1) >= 1;
                };
                if (s.tib.on) results.push(spotRule(r.tib, s.tib));
                if (s.cry.on) results.push(spotRule(r.cry, s.cry));
                if (s.pow.on) {
                    var p = r.pow8 + (s.pow.size <= 7 ? r.pow7 : 0);
                    results.push(p >= s.pow.count);
                }
                if (!results.length) return false;
                if (s.match === 'all') return results.every(function (v) { return v; });
                return results.some(function (v) { return v; });
            },

            formatRes: function (value) {
                return value > 0 ? '[b]' + value + '[/b]' : '' + value;
            },

            formatLine: function (base, r, s) {
                var f = BaseScanner.formatRes;
                var row = function (arr) {
                    // 4 | 5 | 6 | 7+  (7+ includes the rare 8)
                    return f(arr[4]) + '|' + f(arr[5]) + '|' + f(arr[6]) + '|' + f(arr[7] + arr[8]);
                };
                var out = '[coords]' + base.x + ':' + base.y + '[/coords]' +
                    ' [' + f(r.totT) + 'Tib|' + f(r.totC) + 'Cry] ->';
                var custom = s.mode === 'custom';
                if (!custom || s.tib.on) out += ' tib(4-7): ' + row(r.tib);
                if (!custom || s.cry.on) out += ' cry(4-7): ' + row(r.cry);
                if (!custom) out += ' mix(4-8): ' + f(r.mix[4]) + '|' + f(r.mix[5]) + '|' + f(r.mix[6]) + '|' + f(r.mix[7]) + '|' + f(r.mix[8]);
                if (!custom || s.pow.on) {
                    if (custom && parseInt(s.pow.size, 10) === 7) out += ' pow(7|8): ' + f(r.pow7) + '|' + f(r.pow8);
                    else out += ' pow(8): ' + f(r.pow8);
                }
                return out;
            },

            /* ---------- target collection ---------- */
            kindOf: function (object) {
                if (object.Type === 2) return 'Base';
                var ct = null;
                try {
                    if (typeof object.get_CampType === 'function') ct = object.get_CampType();
                } catch (e) { /* ignore */ }
                if (ct === 3) return 'Outpost';
                return 'Camp';
            },

            getNearByBases: function (base, s) {
                var x = base.get_PosX();
                var y = base.get_PosY();
                var maxAttack = MD().get_Server().get_MaxAttackDistance();
                var world = MD().get_World();
                var own = { id: base.get_Id(), name: base.get_Name(), x: x, y: y, toScanCount: 0 };
                var range = Math.ceil(maxAttack) + 1;
                for (var scanY = y - range; scanY <= y + range; scanY++) {
                    for (var scanX = x - range; scanX <= x + range; scanX++) {
                        var dx = x - scanX, dy = y - scanY;
                        var distance = Math.sqrt(dx * dx + dy * dy);
                        if (distance >= maxAttack) continue;
                        if (BaseScanner._toScanMap[scanX + ':' + scanY] !== undefined) continue;
                        var object;
                        try {
                            object = world.GetObjectFromPosition(scanX, scanY);
                        } catch (e) {
                            continue;
                        }
                        if (!object || [2, 3].indexOf(object.Type) === -1) continue;
                        try {
                            if (typeof object.get_CampType === 'function' &&
                                object.get_CampType() === ClientLib.Data.Reports.ENPCCampType.Destroyed) continue;
                            if (typeof object.getID !== 'function' || typeof object.get_BaseLevel !== 'function') continue;
                            var kind = BaseScanner.kindOf(object);
                            if (kind === 'Base' && !s.bases) continue;
                            if (kind === 'Camp' && !s.camps) continue;
                            if (kind === 'Outpost' && !s.outposts) continue;
                            var level = object.get_BaseLevel();
                            if (parseInt(level, 10) < (parseInt(s.minLevel, 10) || 1)) continue;
                            var scanBase = {
                                x: scanX,
                                y: scanY,
                                level: level,
                                kind: kind,
                                id: object.getID(),
                                selectedBaseID: own.id,
                                failCount: 0
                            };
                            BaseScanner._toScan.push(scanBase);
                            BaseScanner._toScanMap[scanX + ':' + scanY] = scanBase;
                            own.toScanCount++;
                        } catch (e) {
                            console.warn('BaseScanner: skipped object at ' + scanX + ':' + scanY, e);
                        }
                    }
                }
                BaseScanner._own.push(own);
                BaseScanner._found[own.id] = [];
                console.log('BaseScanner: ' + own.toScanCount + ' targets around ' + own.name);
            },

            /* ---------- scan loop ---------- */
            scan: function () {
                if (BaseScanner._patched === false) PatchClientLib.patch();
                if (BaseScanner._scanning) return;
                var s = BaseScanner._settings = Settings.get();
                BaseScanner._scanning = true;
                BaseScanner._abort = false;
                BaseScanner._paused = false;
                BaseScanner._userPaused = false;
                BaseScanner._layouts = [];
                BaseScanner.listen();
                BaseScanner._toScan = [];
                BaseScanner._toScanMap = {};
                BaseScanner._found = {};
                BaseScanner._own = [];
                BaseScanner._lastBaseID = null;
                BaseScanner.index = -1;
                var token = ++BaseScanner._token;
                try {
                    BaseScanner._origCityId = MD().get_Cities().get_CurrentOwnCityId();
                } catch (e) {
                    BaseScanner._origCityId = null;
                }
                try {
                    var allCities = MD().get_Cities().get_AllCities().d;
                    for (var id in allCities) {
                        if (!allCities.hasOwnProperty(id) || !allCities[id]) continue;
                        try {
                            BaseScanner.getNearByBases(allCities[id], s);
                        } catch (e) {
                            console.warn('BaseScanner: could not read surroundings of base ' + id, e);
                        }
                    }
                } catch (e) {
                    console.error('BaseScanner: scan could not start', e);
                    return BaseScanner.stop('error');
                }
                BaseScanner._lastTick = Date.now();
                BaseScanner.startWatchdog();
                BaseScanner.next(token);
            },

            schedule: function (fn, delay, token) {
                window.setTimeout(function () {
                    if (token !== BaseScanner._token) return; // stale chain, ignore
                    try {
                        fn();
                    } catch (e) {
                        console.error('BaseScanner: unexpected error, continuing', e);
                        BaseScanner.next(token);
                    }
                }, delay);
            },

            startWatchdog: function () {
                BaseScanner.stopWatchdog();
                BaseScanner._watchdog = window.setInterval(function () {
                    if (!BaseScanner._scanning) return BaseScanner.stopWatchdog();
                    if (Date.now() - BaseScanner._lastTick > STALL_MS) {
                        console.warn('BaseScanner: scan stalled, resuming with next base');
                        var token = ++BaseScanner._token;
                        BaseScanner._lastTick = Date.now();
                        BaseScanner.next(token);
                    }
                }, 3000);
            },

            stopWatchdog: function () {
                if (BaseScanner._watchdog) window.clearInterval(BaseScanner._watchdog);
                BaseScanner._watchdog = null;
            },

            next: function (token) {
                if (token !== BaseScanner._token) return;
                BaseScanner.index++;
                var base = BaseScanner._toScan[BaseScanner.index];
                if (base === undefined) return BaseScanner.finish();
                BaseScanner.setLabel((BaseScanner.index + 1) + '/' + BaseScanner._toScan.length);
                BaseScanner.schedule(function () {
                    BaseScanner.load(base, token);
                }, 0, token);
            },

            retry: function (base, token, why) {
                base.failCount++;
                if (base.failCount >= MAX_FAILS) {
                    console.warn('BaseScanner: skipped ' + base.x + ':' + base.y + ' (' + why + ')');
                    return BaseScanner.next(token);
                }
                BaseScanner.schedule(function () {
                    BaseScanner.load(base, token);
                }, RETRY_MS, token);
            },

            // true while the player has something selected on the map or its menu open
            // true after the player clicked in the game, until "paused" is pressed
            userBusy: function () {
                return BaseScanner._userPaused === true;
            },

            // called by the map-menu hook when the player opens any object on the map
            pauseByUser: function () {
                if (BaseScanner._scanning) BaseScanner._userPaused = true;
            },

            listen: function () { /* pausing is driven by the map menu hook (BaseCounter) */ },

            // "paused" button pressed: continue right away
            resume: function () {
                BaseScanner._userPaused = false;
                BaseScanner._paused = false;
                BaseScanner.setLabel('resuming...');
            },

            load: function (base, token) {
                BaseScanner._lastTick = Date.now();
                if (BaseScanner._abort) return BaseScanner.stop('aborted');
                if (BaseScanner.userBusy()) {
                    // don't fight the game: wait until the player closes the menu or presses resume
                    BaseScanner._paused = true;
                    BaseScanner.setLabel('paused');
                    return BaseScanner.schedule(function () {
                        BaseScanner.load(base, token);
                    }, 500, token);
                }
                BaseScanner._paused = false;
                BaseScanner.setLabel((BaseScanner.index + 1) + '/' + BaseScanner._toScan.length);
                var city;
                try {
                    if (BaseScanner._lastBaseID !== base.selectedBaseID) BaseScanner.setCurrentBase(base.selectedBaseID);
                    var cities = MD().get_Cities();
                    // re-select every attempt: a click on the map changes the current city
                    cities.set_CurrentCityId(base.id);
                    try {
                        ClientLib.Net.CommunicationManager.GetInstance().UserAction();
                    } catch (e) { /* ignore */ }
                    city = cities.GetCity(base.id);
                } catch (e) {
                    return BaseScanner.retry(base, token, 'select error');
                }
                if (city === null || city === undefined) return BaseScanner.retry(base, token, 'not loaded');
                try {
                    if (typeof city.get_Id === 'function' && city.get_Id() !== base.id) return BaseScanner.retry(base, token, 'wrong city');
                    if (typeof city.get_Version === 'function' && city.get_Version() <= 0) return BaseScanner.retry(base, token, 'no data yet');
                    if (city.get_IsGhostMode()) return BaseScanner.next(token); // destroyed
                    if (city.GetBuildingsConditionInPercent() === 0) return BaseScanner.retry(base, token, 'no buildings yet');
                    if (city.IsNPC() !== true) return BaseScanner.next(token);
                    var r = BaseScanner.analyze(function (x, y) {
                        return city.GetResourceType(x, y);
                    });
                    if (BaseScanner.matches(r, BaseScanner._settings)) {
                        var line = BaseScanner.formatLine(base, r, BaseScanner._settings);
                        console.log(line);
                        if (!BaseScanner._found[base.selectedBaseID]) BaseScanner._found[base.selectedBaseID] = [];
                        BaseScanner._found[base.selectedBaseID].push(line);
                        var g = '';
                        for (var gy = 0; gy < 8; gy++) {
                            for (var gx = 0; gx < 9; gx++) {
                                var gt = city.GetResourceType(gx, gy);
                                g += (gt === 1 || gt === 2) ? gt : 0;
                            }
                        }
                        var ownB = null;
                        BaseScanner._own.forEach(function (o) { if (o.id === base.selectedBaseID) ownB = o; });
                        BaseScanner._layouts.push({ x: base.x, y: base.y, g: g, own: ownB ? ownB.name : '' });
                    }
                } catch (e) {
                    return BaseScanner.retry(base, token, 'read error');
                }
                BaseScanner.next(token);
            },

            abort: function () {
                BaseScanner._abort = true;
                BaseScanner.setLabel('aborting...');
                // chain dead or slow -> stop right away
                if (Date.now() - BaseScanner._lastTick > 1000) BaseScanner.stop('aborted');
            },

            restoreCity: function () {
                if (BaseScanner.userBusy()) return; // player just clicked something, leave it
                try {
                    if (BaseScanner._origCityId !== null && BaseScanner._origCityId !== undefined) {
                        MD().get_Cities().set_CurrentCityId(BaseScanner._origCityId);
                    }
                } catch (e) { /* ignore */ }
            },

            stop: function (label) {
                BaseScanner._token++;
                BaseScanner._scanning = false;
                BaseScanner._abort = false;
                BaseScanner.stopWatchdog();
                BaseScanner.restoreCity();
                console.log('BaseScanner: ' + label);
                BaseScanner.setLabel(label);
                window.setTimeout(function () {
                    if (!BaseScanner._scanning) BaseScanner.setLabel('Scan');
                }, 4000);
            },

            isScanning: function () {
                return BaseScanner._scanning === true;
            },

            finish: function () {
                BaseScanner._token++;
                BaseScanner._scanning = false;
                BaseScanner.stopWatchdog();
                BaseScanner.restoreCity();
                Layouts.save(BaseScanner._layouts, BaseScanner._settings);
                try {
                    var lines = BaseScanner.buildLines();
                    BaseScanner.sendMails(lines);
                } catch (e) {
                    console.error('BaseScanner: could not send results', e);
                    BaseScanner.setLabel('mail error');
                }
            },

            /* ---------- mail ---------- */
            buildLines: function () {
                var s = BaseScanner._settings;
                var lines = [{ text: '[b]' + Settings.describe(s) + '[/b]', block: null }];
                var total = 0;
                BaseScanner._own.forEach(function (own) {
                    var found = BaseScanner._found[own.id] || [];
                    if (!found.length) return;
                    total += found.length;
                    var header = '[b]' + own.name + '[/b] [coords]' + own.x + ':' + own.y + '[/coords] - found ' + found.length + ' of ' + own.toScanCount;
                    lines.push({ text: '_______________________________________', block: null, head: true });
                    lines.push({ text: header, block: own.name, head: true });
                    found.forEach(function (l) {
                        lines.push({ text: l, block: own.name });
                    });
                    lines.push({ text: ' ', block: own.name });
                });
                if (total === 0) lines.push({ text: '[b]No Interesting Layouts Around![/b]', block: null });
                return lines;
            },

            wrap: function (player, ts, text) {
                return '<cnc><cncs>' + player + '</cncs><cncd>' + ts + '</cncd><cnct>' + text + '</cnct></cnc>';
            },

            // Splits lines into mail bodies no longer than limit characters (whole body incl. wrapper)
            splitMails: function (lines, limit, player, ts) {
                var overhead = BaseScanner.wrap(player, ts, '').length + 40; // room for "Part x/y" + "(cont.)"
                var max = Math.max(300, (parseInt(limit, 10) || 3000) - overhead);
                var chunks = [];
                var cur = [];
                var len = 0;
                lines.forEach(function (ln) {
                    var text = ln.text.length > max ? ln.text.substring(0, max) : ln.text;
                    if (cur.length && len + text.length + 1 > max) {
                        chunks.push(cur);
                        cur = [];
                        len = 0;
                        if (ln.block && !ln.head) {
                            var cont = '[b]' + ln.block + '[/b] (cont.)';
                            cur.push(cont);
                            len += cont.length + 1;
                        }
                    }
                    cur.push(text);
                    len += text.length + 1;
                });
                if (cur.length) chunks.push(cur);
                var n = chunks.length;
                return chunks.map(function (c, i) {
                    var body = (n > 1 ? '[b]Part ' + (i + 1) + '/' + n + '[/b]\n' : '') + c.join('\n');
                    return BaseScanner.wrap(player, ts, body);
                });
            },

            sendMails: function (lines) {
                var s = BaseScanner._settings;
                var player = MD().get_Player().get_Name();
                var dt = new Date();
                var ts = Math.floor(dt.getTime() / 1000);
                var bodies = BaseScanner.splitMails(lines, s.mailLimit, player, ts);
                var mail = ClientLib.Data.Mail.prototype;
                var n = bodies.length;
                var i = 0;
                var sendOne = function () {
                    if (i >= n) {
                        BaseScanner.setLabel('done...');
                        return window.setTimeout(function () {
                            if (!BaseScanner._scanning) BaseScanner.setLabel('Scan');
                        }, 5000);
                    }
                    var subject = 'Mail BaseScanner Scan Results' + (n > 1 ? ' (' + (i + 1) + '/' + n + ')' : '');
                    try {
                        BaseScanner.setLabel('mail ' + (i + 1) + '/' + n);
                        console.log('BaseScanner: sending ' + subject + ' (' + bodies[i].length + ' chars)');
                        mail.SendMail(player, '', subject, bodies[i]);
                    } catch (e) {
                        console.error('BaseScanner: mail ' + (i + 1) + ' failed', e);
                    }
                    i++;
                    window.setTimeout(sendOne, i < n ? MAIL_DELAY_MS : 0);
                };
                sendOne();
            },

            setCurrentBase: function (baseID) {
                try {
                    var selectedBase = MD().get_Cities().get_AllCities().d[baseID];
                    if (selectedBase) {
                        var vis = ClientLib.Vis.VisMain.GetInstance();
                        vis.CenterGridPosition(selectedBase.get_PosX(), selectedBase.get_PosY());
                        vis.Update();
                        vis.ViewUpdate();
                    }
                } catch (e) { /* ignore */ }
                BaseScanner._lastBaseID = baseID;
            }
        };

        var PatchClientLib = {
            patch: function () {
                if (BaseScanner._patched) return;
                // MOD FIX WorldSector WRAPPER by NetquiK + patch if not already by other scanners
                try {
                    var RE = /return this\.[A-Z]{6}\.([A-Z]{6})/;
                    var objs = ['City', 'NPCBase', 'NPCCamp'];
                    objs.forEach(function (obj) {
                        var o = ClientLib.Data.WorldSector['WorldObject' + obj].prototype;
                        var g = ClientLib.Vis.Region['Region' + obj].prototype;
                        var b = (typeof o.get_BaseLevel != 'function') ? g.get_BaseLevel.toString().match(RE)[1] : null;
                        var d = (typeof o.getID != 'function') ? g.get_Id.toString().match(RE)[1] : null;
                        var t = null;
                        if (obj == 'NPCCamp') {
                            t = (typeof o.get_CampType != 'function') ? g.get_CampType.toString().match(RE)[1] : null;
                        }
                        if (b) {
                            o.get_BaseLevel = function () { return this[b]; };
                            console.log('WorldObject' + obj + ' get_BaseLevel = ' + b);
                        }
                        if (d) {
                            o.getID = function () { return this[d]; };
                            console.log('WorldObject' + obj + ' getID = ' + d);
                        }
                        if (t) {
                            o.get_CampType = function () { return this[t]; };
                            console.log('WorldObject' + obj + ' get_CampType = ' + t);
                        }
                    });
                } catch (e) {
                    console.debug('Shockr_Tools_Basescanner_Mailversion WRAPPERS error: ', e);
                }
                BaseScanner._patched = true;
            }
        };

        /* ---------------- Layouts (last scan) ---------------- */
        var Layouts = ST.BaseScannerLayouts = {
            KEY: 'ST_BaseScanner_LastLayouts',
            win: null,
            save: function (list, s) {
                try {
                    var data = { time: Date.now(), filter: Settings.describe(s), list: list || [] };
                    window.localStorage.setItem(Layouts.KEY + '_' + Layouts.server(), JSON.stringify(data));
                } catch (e) {
                    console.warn('BaseScanner: layouts could not be saved', e);
                }
            },
            server: function () {
                try {
                    return MD().get_Server().get_Name();
                } catch (e) {
                    return 'x';
                }
            },
            load: function () {
                // during a scan show what is found so far
                if (BaseScanner._scanning) {
                    return { time: Date.now(), filter: Settings.describe(BaseScanner._settings) + ' (scan running)', list: BaseScanner._layouts || [] };
                }
                try {
                    var raw = window.localStorage.getItem(Layouts.KEY + '_' + Layouts.server());
                    if (raw) return JSON.parse(raw);
                } catch (e) { /* ignore */ }
                return { time: 0, filter: '', list: [] };
            },
            grid: function (g) {
                return function (x, y) {
                    if (x < 0 || y < 0 || x > 8 || y > 7) return -1;
                    return parseInt(g.charAt(y * 9 + x), 10) || 0;
                };
            },
            html: function (item) {
                var get = Layouts.grid(item.g);
                var r = BaseScanner.analyze(get);
                var pw = {};
                (r.powCells || []).forEach(function (c) {
                    if (c[2] === 8) pw[c[0] + ',' + c[1]] = 1;
                });
                var nb = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
                var cell = 'width:16px;height:16px;text-align:center;font-size:10px;font-weight:bold;padding:0;';
                var h = '<table cellspacing="1" cellpadding="0" style="background:#555;">';
                h += '<tr><td colspan="9" style="background:#202020;color:#fff;text-align:center;font-size:11px;padding:2px;">' +
                    item.x + ':' + item.y + '</td></tr>';
                for (var y = 0; y < 8; y++) {
                    h += '<tr>';
                    for (var x = 0; x < 9; x++) {
                        var t = get(x, y);
                        if (t === 2) {
                            h += '<td style="' + cell + 'background:#2e9d3a;"></td>';
                        } else if (t === 1) {
                            h += '<td style="' + cell + 'background:#2f6fd6;"></td>';
                        } else {
                            var txt = '', col = '#fff';
                            if (pw[x + ',' + y]) {
                                txt = 'P'; col = '#ffd21f';
                            } else if (y > 0 && y < 7 && x > 0 && x < 8) {
                                var cT = 0, cC = 0;
                                nb.forEach(function (d) {
                                    var n = get(x + d[0], y + d[1]);
                                    if (n === 2) cT++;
                                    else if (n === 1) cC++;
                                });
                                if (cT >= 4 && cT >= cC) { txt = cT; col = '#5fe06b'; }
                                else if (cC >= 4) { txt = cC; col = '#6fb0ff'; }
                            }
                            h += '<td style="' + cell + 'background:#303030;color:' + col + ';">' + txt + '</td>';
                        }
                    }
                    h += '</tr>';
                }
                var f = function (a) { return a[4] + '|' + a[5] + '|' + a[6] + '|' + (a[7] + a[8]); };
                h += '<tr><td colspan="9" style="background:#202020;color:#ccc;font-size:10px;padding:2px;">' +
                    'T ' + f(r.tib) + ' C ' + f(r.cry) + ' P8 ' + r.pow8 + '</td></tr>';
                return h + '</table>';
            },
            open: function () {
                try {
                    if (Layouts.win) {
                        try { Layouts.win.destroy(); } catch (e) { /* ignore */ }
                        Layouts.win = null;
                    }
                    var data = Layouts.load();
                    var when = data.time ? new Date(data.time).toLocaleString() : '-';
                    var win = Layouts.win = new qx.ui.window.Window('BaseScanner layouts - ' + data.list.length + ' bases - ' + when);
                    win.set({
                        layout: new qx.ui.layout.VBox(6),
                        contentPadding: 8,
                        width: 1000,
                        height: 600,
                        showMinimize: false,
                        resizable: true
                    });
                    win.add(new qx.ui.basic.Label((data.filter || '') + '   |   green/blue number = Tib/Cry spot size, P = 8-touch power spot, click = center map').set({ textColor: 'white' }));
                    var scroll = new qx.ui.container.Scroll();
                    var flow = new qx.ui.container.Composite(new qx.ui.layout.Flow(6, 6));
                    scroll.add(flow);
                    win.add(scroll, { flex: 1 });
                    if (!data.list.length) {
                        flow.add(new qx.ui.basic.Label('No layouts yet - run a scan first.').set({ textColor: 'white' }));
                    }
                    data.list.forEach(function (item) {
                        var l = new qx.ui.basic.Label().set({ value: Layouts.html(item), rich: true, cursor: 'pointer', toolTipText: item.own ? 'around ' + item.own : '' });
                        l.addListener('click', function () {
                            try {
                                ClientLib.Vis.VisMain.GetInstance().CenterGridPosition(item.x, item.y);
                            } catch (e) { /* ignore */ }
                        });
                        flow.add(l);
                    });
                    if (!win.getLayoutParent()) {
                        qx.core.Init.getApplication().getRoot().add(win, { left: 100, top: 80 });
                    }
                    win.open();
                    win.center();
                } catch (e) {
                    console.error('BaseScanner: layouts window error', e);
                }
            }
        };

        /* ---------------- Settings window ---------------- */
        var SettingsWindow = {
            win: null,
            w: {},
            white: function (widget) {
                widget.setTextColor('white');
                return widget;
            },
            sizeBox: function (from, to, value) {
                var box = new qx.ui.form.SelectBox();
                box.setWidth(60);
                for (var i = from; i <= to; i++) {
                    var item = new qx.ui.form.ListItem(String(i), null, i);
                    box.add(item);
                    if (i === value) box.setSelection([item]);
                }
                return box;
            },
            pick: function (box) {
                var sel = box.getSelection();
                return sel && sel.length ? sel[0].getModel() : null;
            },
            choiceBox: function (pairs, value, width) {
                var box = new qx.ui.form.SelectBox();
                box.setWidth(width || 160);
                pairs.forEach(function (p) {
                    var item = new qx.ui.form.ListItem(p[1], null, p[0]);
                    box.add(item);
                    if (p[0] === value) box.setSelection([item]);
                });
                return box;
            },
            build: function () {
                var S = SettingsWindow, w = S.w, s = Settings.get();
                var win = S.win = new qx.ui.window.Window('BaseScanner settings');
                win.set({
                    layout: new qx.ui.layout.VBox(8),
                    contentPadding: 10,
                    showMinimize: false,
                    showMaximize: false,
                    allowMaximize: false,
                    resizable: false
                });

                // filter mode
                var top = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
                top.add(S.white(new qx.ui.basic.Label('Filter').set({ alignY: 'middle' })));
                w.mode = S.choiceBox([['classic', 'Classic (reMod 1.4)'], ['custom', 'My rules']], s.mode, 170);
                top.add(w.mode);
                win.add(top);

                // rules
                var rules = new qx.ui.groupbox.GroupBox('Report a base when it has');
                var grid = new qx.ui.layout.Grid(8, 6);
                rules.setLayout(grid);
                var rows = [
                    ['tib', 'Tiberium', 4, 8],
                    ['cry', 'Crystal', 4, 8],
                    ['pow', 'Power', 7, 8]
                ];
                rows.forEach(function (row, i) {
                    var key = row[0], cfg = s[key];
                    w[key + 'On'] = S.white(new qx.ui.form.CheckBox(row[1]));
                    w[key + 'On'].setValue(!!cfg.on);
                    w[key + 'Size'] = S.sizeBox(row[2], row[3], cfg.size);
                    w[key + 'Count'] = new qx.ui.form.Spinner(1, cfg.count, 20).set({ width: 55 });
                    rules.add(w[key + 'On'], { row: i, column: 0 });
                    rules.add(S.white(new qx.ui.basic.Label(key === 'pow' ? 'spot of' : 'spot size at least').set({ alignY: 'middle' })), { row: i, column: 1 });
                    rules.add(w[key + 'Size'], { row: i, column: 2 });
                    rules.add(S.white(new qx.ui.basic.Label('how many at least').set({ alignY: 'middle' })), { row: i, column: 3 });
                    rules.add(w[key + 'Count'], { row: i, column: 4 });
                });
                rules.add(S.white(new qx.ui.basic.Label('Match').set({ alignY: 'middle' })), { row: 3, column: 0 });
                w.match = S.choiceBox([['any', 'any ticked rule'], ['all', 'all ticked rules']], s.match, 140);
                rules.add(w.match, { row: 3, column: 1, colSpan: 2 });
                win.add(rules);
                w.rules = rules;

                // targets
                var targets = new qx.ui.groupbox.GroupBox('Scan');
                targets.setLayout(new qx.ui.layout.HBox(10));
                w.bases = S.white(new qx.ui.form.CheckBox('Bases')); w.bases.setValue(!!s.bases);
                w.camps = S.white(new qx.ui.form.CheckBox('Camps')); w.camps.setValue(!!s.camps);
                w.outposts = S.white(new qx.ui.form.CheckBox('Outposts')); w.outposts.setValue(!!s.outposts);
                w.minLevel = new qx.ui.form.Spinner(1, parseInt(s.minLevel, 10) || 1, 100).set({ width: 60 });
                targets.add(w.bases);
                targets.add(w.camps);
                targets.add(w.outposts);
                targets.add(S.white(new qx.ui.basic.Label('min level').set({ alignY: 'middle' })));
                targets.add(w.minLevel);
                win.add(targets);

                // mail
                var mailBox = new qx.ui.groupbox.GroupBox('Mail');
                mailBox.setLayout(new qx.ui.layout.HBox(6));
                w.mailLimit = new qx.ui.form.Spinner(500, parseInt(s.mailLimit, 10) || 3000, 50000).set({ width: 80, singleStep: 250 });
                mailBox.add(S.white(new qx.ui.basic.Label('max characters per mail').set({ alignY: 'middle' })));
                mailBox.add(w.mailLimit);
                win.add(mailBox);

                // buttons
                var btns = new qx.ui.container.Composite(new qx.ui.layout.HBox(6, 'right'));
                var reset = new qx.ui.form.Button('Defaults');
                var cancel = new qx.ui.form.Button('Cancel');
                var save = new qx.ui.form.Button('Save');
                btns.add(reset);
                btns.add(cancel);
                btns.add(save);
                win.add(btns);

                var syncEnabled = function () {
                    rules.setEnabled(S.pick(w.mode) === 'custom');
                };
                w.mode.addListener('changeSelection', syncEnabled);
                syncEnabled();

                save.addListener('execute', function () {
                    Settings.save(S.read());
                    win.close();
                });
                cancel.addListener('execute', function () {
                    win.close();
                });
                reset.addListener('execute', function () {
                    Settings.save(Settings.clone(Settings.DEFAULTS));
                    win.close();
                    window.setTimeout(S.open, 0); // reopen with default values
                });
            },
            read: function () {
                var S = SettingsWindow, w = S.w;
                var s = Settings.get();
                s.mode = S.pick(w.mode) || 'classic';
                s.match = S.pick(w.match) || 'any';
                ['tib', 'cry', 'pow'].forEach(function (k) {
                    s[k].on = w[k + 'On'].getValue();
                    s[k].size = S.pick(w[k + 'Size']);
                    s[k].count = w[k + 'Count'].getValue();
                });
                s.bases = w.bases.getValue();
                s.camps = w.camps.getValue();
                s.outposts = w.outposts.getValue();
                s.minLevel = w.minLevel.getValue();
                s.mailLimit = w.mailLimit.getValue();
                return s;
            },
            destroy: function () {
                try {
                    if (SettingsWindow.win) SettingsWindow.win.destroy();
                } catch (e) { /* ignore */ }
                SettingsWindow.win = null;
                SettingsWindow.w = {};
            },
            open: function () {
                try {
                    // rebuild every time so it always shows the saved values
                    SettingsWindow.destroy();
                    SettingsWindow.build();
                    var win = SettingsWindow.win;
                    if (!win.getLayoutParent()) {
                        qx.core.Init.getApplication().getRoot().add(win, { left: 200, top: 120 });
                    }
                    win.open();
                    win.center();
                } catch (e) {
                    console.error('BaseScanner: settings window error', e);
                }
            }
        };
        ST.BaseScannerSettingsWindow = SettingsWindow;

        var makeButton = function () {
            qx.Class.define('ST.BaseScanner.main', {
                type: 'singleton',
                extend: qx.core.Object,
                members: {
                    buttonScan: null,
                    buttonSettings: null,
                    buttonLayouts: null,
                    initialize: function () {
                        this.buttonScan = new qx.ui.form.Button('Scan');
                        this.buttonScan.set({
                            width: 80,
                            appearance: 'button-bar-center',
                            toolTipText: 'Scan around all your bases (click to stop). Opening an object on the map pauses it - click "paused" to continue'
                        });
                        this.buttonSettings = new qx.ui.form.Button('⚙');
                        this.buttonSettings.set({
                            width: 30,
                            appearance: 'button-bar-center',
                            toolTipText: 'BaseScanner settings'
                        });
                        this.buttonLayouts = new qx.ui.form.Button('\u25A6');
                        this.buttonLayouts.set({
                            width: 30,
                            appearance: 'button-bar-right',
                            toolTipText: 'Layouts of the last scan'
                        });
                        BaseScanner._layoutsButton = this.buttonLayouts;
                        this.buttonLayouts.addListener('click', function () {
                            Layouts.open();
                        }, this);
                        BaseScanner._button = this.buttonScan;
                        BaseScanner._settingsButton = this.buttonSettings;
                        this.buttonScan.addListener('click', this.scan, this);
                        this.buttonSettings.addListener('click', function () {
                            SettingsWindow.open();
                        }, this);
                        var mainBar = qx.core.Init.getApplication().getUIItem(ClientLib.Data.Missions.PATH.BAR_MENU);
                        // Fix for 25.1
                        var menu_children = (mainBar.getChildren().length > 1) ? mainBar.getChildren()[1] : mainBar.getChildren()[0];
                        var childs = menu_children.getChildren();
                        var Barsize = 0;
                        for (var z = childs.length - 1; z >= 0; z--) {
                            if (typeof childs[z].setAppearance === 'function' && childs[z].getAppearance() == 'button-bar-right') {
                                childs[z].setAppearance('button-bar-center');
                            }
                        }
                        menu_children.add(this.buttonScan);
                        menu_children.add(this.buttonSettings);
                        menu_children.add(this.buttonLayouts);
                        childs = menu_children.getChildren();
                        for (var i = 0; i < childs.length; i++) {
                            if (typeof childs[i].setAppearance === 'function' && childs[i].isVisible()) {
                                Barsize += childs[i].getWidth() || 0;
                            }
                        }
                        if (mainBar.getChildren().length > 1) {
                            menu_children.setMarginLeft(4);
                            mainBar.getChildren()[0].setScale(true);
                            mainBar.getChildren()[0].setWidth(Barsize + 10);
                        }
                        mainBar.setMarginLeft(-50);
                        console.log('Scan Button added');
                    },
                    scan: function () {
                        if (BaseScanner.isScanning()) {
                            if (BaseScanner._paused) return BaseScanner.resume();
                            return BaseScanner.abort();
                        }
                        BaseScanner.scan();
                    }
                }
            });
            window.ST.BaseScanner.main.getInstance().initialize();
        };
        ST.util.waitForLoad(function () {
            console.log('ST: Starting module [BaseScanner] reMod 2.0');
            PatchClientLib.patch();
            try {
                makeButton();
            } catch (e) {
                console.error('BaseScanner: could not add buttons', e);
            }
        });
    };

    var ST_MODULES = window.ST_MODULES || [];
    ST_MODULES.push(baseScanner); /* End: client/modules/basescanner.js */

    /* Begin: client/modules/basescount.js */
    /* globals ClientLib, qx, webfrontend */
    var baseCounter = function () {
        var ST = window.ST || {};
        var BaseCounter;
        ST.BaseCounter = BaseCounter = {
            name: 'BaseCounter',
            pasteOutput: function (x, y, baseCount, baseData) {
                var input = qx.core.Init.getApplication().getChat().getChatWidget().getEditable();
                var dom = input.getContentElement().getDomElement();
                var output = [];
                output.push(dom.value.substring(0, dom.selectionStart));
                output.push('[[coords]' + x + ':' + y + '[/coords]] Found ' + baseCount + ' Bases - ' + baseData);
                output.push(dom.value.substring(dom.selectionEnd, dom.value.length));
                input.setValue(output.join(' '));
            },
            countBases: function (x, y, paste) {
                var levelCount = [];
                var count = 0;
                var maxAttack = ClientLib.Data.MainData.GetInstance().get_Server().get_MaxAttackDistance();
                var world = ClientLib.Data.MainData.GetInstance().get_World();
                for (var scanY = y - 10; scanY <= y + 10; scanY++) {
                    for (var scanX = x - 10; scanX <= x + 10; scanX++) {
                        var distX = Math.abs(x - scanX);
                        var distY = Math.abs(y - scanY);
                        var distance = Math.sqrt((distX * distX) + (distY * distY));
                        if (distance >= maxAttack) continue;
                        var object = world.GetObjectFromPosition(scanX, scanY);
                        if (object === null) continue;
                        if ([2, 3].indexOf(object.Type) === -1) continue;
                        if (typeof object.get_CampType === 'function' && object.get_CampType() === ClientLib.Data.Reports.ENPCCampType.Destroyed) continue;
                        if (typeof object.get_BaseLevel !== 'function') continue;
                        var level = object.get_BaseLevel();
                        levelCount[level] = (levelCount[level] || 0) + 1;
                        count++;
                    }
                }
                var output = [];
                for (var i = 0; i < levelCount.length; i++) {
                    if (levelCount[i] !== undefined) output.push(levelCount[i] + ' x ' + i);
                }
                if (paste === undefined || paste === true) {
                    BaseCounter.pasteOutput(x, y, count, output.join(', '));
                }
                return {
                    total: count,
                    levels: levelCount,
                    complete: output.join(', ')
                };
            },
            count: function (paste) {
                if (BaseCounter.selectedBase === null || BaseCounter.selectedBase === undefined) return;
                return BaseCounter.countBases(BaseCounter.selectedBase.get_RawX(), BaseCounter.selectedBase.get_RawY(), paste);
            },
            startup: function () {
                BaseCounter.registerButton();
            },
            destroy: function () {
                var proto = webfrontend.gui.region.RegionCityMenu.prototype;
                if (proto.__baseCounterButton_showMenu) {
                    proto.showMenu = proto.__baseCounterButton_showMenu;
                    proto.__baseCounterButton_initialized = false;
                    proto.__baseCounterButton_showMenu = undefined;
                }
            },
            registerButton: function () {
                var proto = webfrontend.gui.region.RegionCityMenu.prototype;
                if (proto.__baseCounterButton_showMenu) return;
                proto.__baseCounterButton_showMenu = proto.showMenu;
                proto.showMenu = function (selectedVisObject) {
                    // the original game menu must always open, whatever happens in the counter
                    try {
                        window.ST.lastRegionMenu = this;
                        // an object was opened on the map -> pause a running scan
                        if (window.ST.BaseScanner && typeof window.ST.BaseScanner.pauseByUser === 'function') {
                            window.ST.BaseScanner.pauseByUser();
                        }
                        BaseCounter.selectedBase = selectedVisObject;
                        if (this.__baseCounterButton_initialized !== true) {
                            this.__baseCounterButton_initialized = true;
                            this.__baseCountButton = new qx.ui.form.Button('Paste BaseCount');
                            this.__baseCountButton.addListener('execute', function () {
                                try {
                                    BaseCounter.count();
                                } catch (e) {
                                    console.warn('BaseCounter paste error', e);
                                }
                            });
                        }
                        if (BaseCounter.lastBase !== BaseCounter.selectedBase) {
                            var count = BaseCounter.count(false);
                            if (count) {
                                this.__baseCountButton.set({ toolTipText: count.complete });
                                this.__baseCountButton.setLabel('Bases: ' + count.total);
                            }
                            BaseCounter.lastBase = BaseCounter.selectedBase;
                        }
                    } catch (e) {
                        console.warn('BaseCounter error', e);
                    }
                    this.__baseCounterButton_showMenu(selectedVisObject);
                    try {
                        // repair: make sure the game menu is visible when the game asks to show it
                        if (typeof this.isVisible === 'function' && !this.isVisible() && typeof this.show === 'function') this.show();
                    } catch (e) { /* ignore */ }
                    try {
                        switch (selectedVisObject.get_VisObjectType()) {
                            case ClientLib.Vis.VisObject.EObjectType.RegionNPCCamp:
                            case ClientLib.Vis.VisObject.EObjectType.RegionNPCBase:
                            case ClientLib.Vis.VisObject.EObjectType.RegionPointOfInterest:
                            case ClientLib.Vis.VisObject.EObjectType.RegionRuin:
                            case ClientLib.Vis.VisObject.EObjectType.RegionHubControl:
                            case ClientLib.Vis.VisObject.EObjectType.RegionHubServer:
                            case ClientLib.Vis.VisObject.EObjectType.RegionCityType:
                                if (this.__baseCountButton) this.add(this.__baseCountButton);
                                break;
                        }
                    } catch (e) {
                        console.warn('BaseCounter menu error', e);
                    }
                };
            }
        };
        ST.util.waitForLoad(function () {
            console.log('ST: Starting module [BaseCounter]');
            try {
                BaseCounter.startup();
            } catch (e) {
                console.error('BaseCounter: could not start', e);
            }
        });
    };

    var ST_MODULES = window.ST_MODULES || [];
    //ST_MODULES.push(baseCounter); /* End: client/modules/basescount.js */

    function innerHTML(functions) {
        var output = '';
        for (var i = 0; i < functions.length; i++) {
            output += '(' + functions[i].toString() + ')();\n';
        }
        return output;
    }
    if (window.location.pathname !== ('/login/auth')) {
        var script = document.createElement('script');
        script.textContent = innerHTML(ST_MODULES);
        script.type = 'text/javascript';
        document.getElementsByTagName('head')[0].appendChild(script);
    }
})();