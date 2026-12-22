// ==UserScript==
// @name           C&C Tiberium Alliances PvP/PvE Ranking, POI Holding and split base kill score
// @author         ViolentVin, KRS_L, YiannisS (fixed version for tacc00)
// @description    Player window: PvP/PvE split score, alliance PvP/PvE ranking tab, and a tab with the POIs the player holds.
// @namespace      pvp_rank_mod
// @include        https://*.alliances.commandandconquer.com/*/index.aspx*
// @grant          none
// @version        2.0.1
// ==/UserScript==

(function () {
    'use strict';

    var PvpRankMod_main = function () {
        'use strict';

        if (window.__PvpRankModLoaded) return;
        window.__PvpRankModLoaded = true;

        // ---- Settings ----
        var CACHE_MS = 5 * 60 * 1000;   // how long player/alliance data is reused
        var MAX_PARALLEL = 4;           // member requests running at the same time
        var REQUEST_TIMEOUT_MS = 15000; // give up on a reply after this long
        var LOG = 'PvP/PvE Ranking: ';

        var win, nameLabel, rankTab, poiTab, rankLabel, poiLabel, rankModel, poiModel, pvpValue, pveValue;
        var current = null;       // public info of the player being shown
        var rankRun = 0;          // increases to cancel an outdated ranking load
        var rankRunning = null;   // alliance id currently loading
        var rankShown = null;     // { id, time } of the finished ranking on screen
        var cache = {};           // key -> { time, data, waiting }

        // ---- Helpers ----
        function guard(label, fn) {
            return function () {
                try { return fn.apply(null, arguments); }
                catch (e) { console.error(LOG + label, e); }
            };
        }

        function escapeHtml(s) {
            return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        }

        function plainText(s) {
            return String(s).replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        }

        function pruneCache() {
            var now = Date.now();
            Object.keys(cache).forEach(function (k) {
                if (!cache[k].waiting && now - cache[k].time > CACHE_MS) delete cache[k];
            });
        }

        // Cached game request. Identical requests in progress share one call.
        // The callback gets null on failure or timeout.
        function request(command, params, callback) {
            var key = command + '|' + JSON.stringify(params);
            var entry = cache[key];
            if (entry && entry.waiting) { entry.waiting.push(callback); return; }
            if (entry && Date.now() - entry.time < CACHE_MS) { callback(entry.data); return; }

            entry = cache[key] = { time: 0, data: null, waiting: [callback] };
            var finished = false;
            function finish(data) {
                if (finished) return;
                finished = true;
                clearTimeout(timer);
                var list = entry.waiting;
                entry.waiting = null;
                if (data) { entry.data = data; entry.time = Date.now(); }
                else delete cache[key];
                list.forEach(function (cb) { guard(command, cb)(data); });
            }
            var timer = setTimeout(function () { finish(null); }, REQUEST_TIMEOUT_MS);
            try {
                ClientLib.Net.CommunicationManager.GetInstance().SendSimpleCommand(command, params,
                    phe.cnc.Util.createEventDelegate(ClientLib.Net.CommandResult, window, function (context, data) {
                        finish(data && typeof data === 'object' ? data : null);
                    }), null);
            } catch (e) {
                console.error(LOG + command, e);
                finish(null);
            }
        }

        function getPlayer(name, cb) { request('GetPublicPlayerInfoByName', { name: name }, cb); }
        function getAlliance(id, cb) { request('GetPublicAllianceInfo', { id: id }, cb); }

        // bd = all bases destroyed, bde = Forgotten bases destroyed
        function pveOf(p) { return p.bde || 0; }
        function pvpOf(p) { return (p.bd || 0) - (p.bde || 0); }

        // Replace the rows but keep the sorting the user picked.
        function setRows(model, rows, defaultCol, defaultAsc) {
            var col = model.getSortColumnIndex();
            var asc = model.isSortAscending();
            model.setData(rows);
            if (!rows.length) return;
            if (col >= 0) model.sortByColumn(col, asc);
            else model.sortByColumn(defaultCol, defaultAsc);
        }

        // ---- Header score + current player ----
        function loadPlayer() {
            var name = nameLabel.getValue();
            if (!name) return;
            if (!current || current.n !== name) {
                current = null;
                pvpValue.setValue('...');
                pveValue.setValue('...');
                poiModel.setData([]);
                poiLabel.setValue('Loading...');
            }
            pruneCache();
            getPlayer(name, function (data) {
                if (nameLabel.getValue() !== name) return; // another player was opened meanwhile
                if (!data) {
                    current = null;
                    pvpValue.setValue('?');
                    pveValue.setValue('?');
                    poiLabel.setValue('Could not load player data');
                    return;
                }
                current = { n: name, a: data.a, an: data.an || '', c: data.c || [] };
                pvpValue.setValue(String(pvpOf(data)));
                pveValue.setValue(String(pveOf(data)));
                if (poiTab.isSeeable()) loadPois();
                if (rankTab.isSeeable()) loadRanking();
            });
        }

        // ---- POI tab ----
        function loadPois() {
            var player = current;
            if (!player) return;
            if (!player.a) {
                poiModel.setData([]);
                poiLabel.setValue('Player has no alliance');
                return;
            }
            getAlliance(player.a, function (data) {
                if (player !== current) return;
                if (!data) {
                    poiModel.setData([]);
                    poiLabel.setValue('Could not load POIs');
                    return;
                }
                var rows = [], pois = data.opois || [], k, j, poi, base, dx, dy;
                for (k in pois) {
                    poi = pois[k];
                    if (!poi || typeof poi !== 'object') continue;
                    for (j in player.c) {
                        base = player.c[j];
                        if (!base || typeof base !== 'object') continue;
                        dx = Math.abs(base.x - poi.x);
                        dy = Math.abs(base.y - poi.y);
                        if (dx > 2 || dy > 2 || (dx === 2 && dy === 2)) continue;
                        rows.push([
                            phe.cnc.gui.util.Text.getPoiInfosByType(poi.t).name,
                            poi.l,
                            ClientLib.Base.PointOfInterestTypes.GetScoreByLevel(poi.l),
                            phe.cnc.gui.util.Numbers.formatCoordinates(poi.x, poi.y),
                            base.n
                        ]);
                        break;
                    }
                }
                setRows(poiModel, rows, 0, true);
                poiLabel.setValue('Player sits on these POIs: ' + rows.length);
            });
        }

        // ---- Ranking tab ----
        function cancelRanking() {
            rankRun++;
            rankRunning = null;
        }

        function loadRanking() {
            if (!current) return;
            var id = current.a, title = 'PvP and PvE for alliance: ' + current.an;
            if (!id) {
                cancelRanking();
                rankShown = null;
                rankModel.setData([]);
                rankLabel.setValue('Player has no alliance');
                return;
            }
            if (rankRunning === id) return;
            if (rankShown && rankShown.id === id && Date.now() - rankShown.time < CACHE_MS) {
                cancelRanking();
                return;
            }

            cancelRanking();
            var run = rankRun;
            rankRunning = id;
            rankShown = null;
            rankModel.setData([]);
            rankLabel.setValue(title + ' (loading...)');

            getAlliance(id, function (data) {
                if (run !== rankRun) return;
                if (!data) {
                    rankRunning = null;
                    rankLabel.setValue(title + ' (could not load)');
                    return;
                }
                var names = [], members = data.m || [], i;
                for (i in members) if (members[i] && members[i].n) names.push(members[i].n);

                var rows = [], next = 0, active = 0, done = 0, failed = 0, pumping = false;

                function finished() {
                    rankRunning = null;
                    if (!failed) rankShown = { id: id, time: Date.now() };
                    setRows(rankModel, rows, 1, false);
                    rankLabel.setValue(title + (failed ? ' (' + failed + ' not loaded, reopen tab to retry)' : ''));
                }

                function pump() {
                    if (pumping) return; // cached replies come back immediately
                    pumping = true;
                    while (run === rankRun && active < MAX_PARALLEL && next < names.length) {
                        active++;
                        fetchMember(names[next++]);
                    }
                    pumping = false;
                }

                function fetchMember(name) {
                    getPlayer(name, function (p) {
                        active--;
                        if (run !== rankRun) return;
                        done++;
                        if (p) rows.push([escapeHtml(name), pvpOf(p), pveOf(p)]);
                        else failed++;
                        if (done === names.length) { finished(); return; }
                        if (done % 10 === 0) rankLabel.setValue(title + ' (loading ' + done + '/' + names.length + ')');
                        pump();
                    });
                }

                if (!names.length) finished();
                else pump();
            });
        }

        // ---- User interface ----
        function makePage(title, labelText) {
            var page = new qx.ui.tabview.Page(title);
            page.setLayout(new qx.ui.layout.Canvas());
            page.set({ paddingTop: 6, paddingLeft: 8, paddingRight: 10, paddingBottom: 8 });
            var label = new qx.ui.basic.Label(labelText).set({ textColor: 'text-value', font: 'font_size_13_bold' });
            page.add(label);
            return { page: page, label: label };
        }

        function makeTable(columns, ids, widths, linkCol) {
            var model = new webfrontend.data.SimpleColFormattingDataModel().set({ caseSensitiveSorting: false });
            model.setColumns(columns, ids);
            model.setColFormat(linkCol, '<div style="cursor:pointer;color:' + webfrontend.gui.util.BBCode.clrLink + '">', '</div>');
            var table = new webfrontend.gui.widgets.CustomTable(model);
            var cols = table.getTableColumnModel();
            widths.forEach(function (w, i) { cols.setColumnWidth(i, w); });
            cols.setDataCellRenderer(linkCol, new qx.ui.table.cellrenderer.Html());
            table.setStatusBarVisible(false);
            return { model: model, table: table };
        }

        function addScore(grid, text, row) {
            var value = new qx.ui.basic.Label('').set({ textColor: 'text-value', font: 'font_size_13_bold' });
            grid.add(new qx.ui.basic.Label(text), { row: row, column: 3 });
            grid.add(value, { row: row, column: 4 });
            return value;
        }

        function createMod() {
            var tr = qx.locale.Manager.tr;
            var newClient = PerforceChangelist >= 436669; // 15.3 patch
            var clickEvent = newClient ? 'cellTap' : 'cellClick';
            var area = { left: 0, top: 25, right: 0, bottom: 0 };

            win = webfrontend.gui.info.PlayerInfoWindow.getInstance();
            var tabView = win.getChildren()[0];
            var general = win;
            (newClient ? [0, 0, 0, 0, 0, 0, 1, 0] : [0, 0, 0, 0, 0, 1, 0]).forEach(function (i) {
                general = general.getChildren()[i];
            });
            nameLabel = general.getChildren()[1];

            // Ranking tab
            var page = makePage('Ranking', 'PvP and PvE for alliance:');
            rankTab = page.page;
            rankLabel = page.label;
            var t = makeTable(['Name', 'PvP', 'PvE'], ['name', 'pvp', 'pve'], [200, 80, 80], 0);
            rankModel = t.model;
            t.table.setColumnVisibilityButtonVisible(false);
            t.table.addListener(clickEvent, guard('open player', function (e) {
                if (e.getColumn() !== 0) return;
                var row = rankModel.getRowData(e.getRow());
                if (row) webfrontend.gui.util.BBCode.openPlayerProfile(plainText(row[0]));
            }));
            rankTab.add(t.table, area);

            // POI tab
            page = makePage('POI', 'Player sits on these POIs');
            poiTab = page.page;
            poiLabel = page.label;
            t = makeTable([tr('POI Type'), tr('Level'), tr('Score'), tr('Coordinates'), tr('Base Name')],
                ['t', 'l', 's', 'c', 'basen'], [190, 45, 80, 80, 200], 3);
            poiModel = t.model;
            t.table.getTableColumnModel().getDataCellRenderer(2).setUseAutoAlign(false);
            t.table.setColumnVisibilityButtonVisible(true);
            t.table.addListener(clickEvent, guard('center map', function (e) {
                if (e.getColumn() !== 3) return;
                var row = poiModel.getRowData(e.getRow());
                if (!row) return;
                var xy = plainText(row[3]).split(':');
                webfrontend.gui.UtilView.centerCoordinatesOnRegionViewWindow(Number(xy[0]), Number(xy[1]));
            }));
            poiTab.add(t.table, area);

            pvpValue = addScore(general, '- PvP:', 3);
            pveValue = addScore(general, '- PvE:', 4);
            tabView.add(rankTab);
            tabView.add(poiTab);

            // Alliance data is only requested when one of the tabs is actually visible.
            rankTab.addListener('appear', guard('ranking', loadRanking));
            poiTab.addListener('appear', guard('POI', loadPois));
            nameLabel.addListener('changeValue', guard('player change', loadPlayer));
            win.addListener('appear', guard('window open', loadPlayer));
            win.addListener('close', guard('window close', cancelRanking));

            console.log(LOG + 'loaded (2.0.1)');
        }

        // ---- Start ----
        var readySince = 0;
        function isReady() {
            if (typeof qx === 'undefined' || typeof ClientLib === 'undefined' || typeof phe === 'undefined' ||
                typeof webfrontend === 'undefined' || typeof PerforceChangelist === 'undefined') return false;
            if (!qx.locale.Manager || !webfrontend.gui.info.PlayerInfoWindow) return false;
            var main = ClientLib.Data.MainData.GetInstance();
            if (!main.get_Player().get_Name()) return false;
            var leaders = main.get_Alliance().get_FirstLeaders();
            if (leaders && leaders.l && leaders.l.length) return true;
            // Own account without an alliance: start after a short wait
            if (!readySince) readySince = Date.now();
            return Date.now() - readySince > 20000;
        }

        function start() {
            var ready = false;
            try { ready = isReady(); } catch (e) { /* game still loading, try again */ }
            if (!ready) { setTimeout(start, 1000); return; }
            guard('start', createMod)();
        }
        start();
    };

    var script = document.createElement('script');
    script.textContent = '(' + PvpRankMod_main.toString() + ')();';
    document.head.appendChild(script);
    script.remove();
})();