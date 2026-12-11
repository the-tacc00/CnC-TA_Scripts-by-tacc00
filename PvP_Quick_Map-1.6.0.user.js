// ==UserScript==
// @name        CENTER DRIVEN TA PvP Quick Map: Plus All POIs - Plus POI Filter - Plus POI Export - Stable
// @description Creates a detailed map of bases and POIs of the alliance and enemies, plus cached valid world POIs with icons and filters / game version: 25.2.1 / Last maintenance 11 December 2026
// @namespace   https://cncapp*.alliances.commandandconquer.com/*/index.aspx*
// @include     https://cncapp*.alliances.commandandconquer.com/*/index.aspx*
// @version     1.6.0
// @grant       none
// @author      Fixed by NetquiK | UPDATED by XDAAST | EXTENDED by tacc00 | Originally by zdoom and Bluepix
// ==/UserScript==

/* global qx, ClientLib, webfrontend, phe */

/*
 * Release notes (1.6.0)
 * ---------------------
 * Map view
 * - The radar is now one fixed 500x500 canvas; zoom and pan are a view transform.
 *   (Before, zooming grew the canvas up to 5500x5500 px, three times over: map, hit map and layout cache.)
 * - POI icons keep their original shapes and colors, but are drawn at a fixed on-screen size,
 *   with a larger level number: readable from x2 zoom.
 * - Zoom levels x1, 2, 3, 4, 6, 8, 12, 16, 24; mouse wheel zooms around the cursor.
 * - Overview inset (bottom-left) with the visible area when zoomed in; click it to jump.
 * - "Me" button centers on your current base. Hover shows a tooltip next to the marker.
 * - Click vs drag is decided by mouse movement, not by click duration.
 *
 * Fixes
 * - Loading no longer finishes early or hangs when player replies arrive out of order; 30 s safety timeout.
 * - POI updates no longer reset the selected alliance in the list, and no longer cut the loading animation.
 * - CSV export guards against spreadsheet formula injection in alliance names.
 * - Corrupt saved settings no longer stop the script from starting.
 */

(function () {
    /*
     * Main script factory.
     * Define all Qooxdoo classes used by the Quick Map and boot the singleton.
     */
    function create_cdccta_map_class() {
        qx.Class.define("cdccta_map", {
            type: "singleton",
            extend: qx.core.Object,

            /*
             * Entry point for the singleton.
             * Wait until world/endgame data is available, then initialize the script UI.
             */
            construct: function () {
                try {
                    var root = this;

                    var mapButton = new qx.ui.form.Button("PvP Quick Map").set({
                        enabled: false
                    });

                    var app = qx.core.Init.getApplication();
                    var optionsBar = app.getOptionsBar().getLayoutParent();
                    this.__mapButton = mapButton;

                    optionsBar.getChildren()[0].getChildren()[2].addAt(mapButton, 1);

                    var onReady = function () {
                        try {
                            var main = ClientLib.Data.MainData.GetInstance();
                            var world = main.get_World();
                            var endGame = main.get_EndGame().get_Hubs().d;

                            if (!world || !endGame) return;

                            var worldWidth = world.get_WorldWidth();
                            if (!worldWidth) return;

                            var factor = 500 / worldWidth;
                            var hubs = [];
                            var fortress = [];

                            for (var index in endGame) {
                                var currentHub = endGame[index];
                                if (currentHub.get_Type() === 1) {
                                    hubs.push([(currentHub.get_X() + 2) * factor, (currentHub.get_Y() + 2) * factor]);
                                }
                                if (currentHub.get_Type() === 3) {
                                    fortress = [(currentHub.get_X() + 2) * factor, (currentHub.get_Y() + 2) * factor];
                                }
                            }

                            if (hubs.length > 0) {
                                timer.stop();
                                root.__factor = factor;
                                root.__endGame.hubs = hubs;
                                root.__endGame.fortress = fortress;
                                root.__init();
                            }
                        } catch (e) {
                            console.log("onReady error:", e);
                        }
                    };

                    var timer = new qx.event.Timer(1000);
                    timer.addListener("interval", onReady, this);
                    timer.start();
                } catch (e) {
                    console.log(e.toString());
                }
                console.log("cdccta_map initialization completed");
            },

            members: {
                __mapButton: null,
                __allianceExist: null,
                __allianceName: null,
                __allianceId: null,
                __allianceHasRelations: false,
                __defaultAlliances: null,
                __selectedAlliances: null,
                __originalAlliances: null,
                __data: null,
                __totalProcesses: null,
                __completedProcesses: 0,
                __endGame: {},
                __isLoading: false,
                __factor: null,

                __allMapPois: null,
                __allMapPoisLoaded: false,
                __allMapPoisIndex: null,
                __poiKeys: null,
                __poiWatchTimer: null,
                __poiCacheSaveTimer: null,
                __poiRedrawTimer: null,
                __poiCacheLoaded: false,
                __poiCacheDirty: false,
                __poiSyncCount: 0,
                __poiWorldId: null,
                __poiRescanPending: false,
                __poiRescanTimer: null,
                __initialMapPois: null,
                __initialMapPoisIndex: null,
                __poiRestrictAfterClear: false,
                __poiAcceptWindow: null,
                __poiAcceptRadius: 100,
                __allPoiMode: true,

                __poiTypes: {
                    2: { key: "tiberium", label: "Tiberium Control Network", short: "TCN", color: "#11bf16", text: "#ffffff" },
                    3: { key: "crystal", label: "Crystal Control Network Hub", short: "CCNH", color: "#29a5ff", text: "#ffffff" },
                    4: { key: "reactor", label: "Reactor", short: "RCT", color: "#1d27f0", text: "#ffffff" },
                    5: { key: "tungsten", label: "Tungsten Compound", short: "TUN", color: "#e85a0c", text: "#ffffff" },
                    6: { key: "uranium", label: "Uranium Compound", short: "URN", color: "#9230c8", text: "#ffffff" },
                    7: { key: "air", label: "Aircraft Guidance Network", short: "AGN", color: "#e7df00", text: "#3d3200" },
                    8: { key: "resonator", label: "Resonator Network", short: "RES", color: "#ec55b2", text: "#ffffff" }
                },
                __loadToken: 0,
                __loadTimeout: null,
                __poiFilters: null,

                /*
                 * Build top-level state, wire the main button, and prepare dialogs / map container.
                 */
                __init: function () {
                    try {
                        var root = this;
                        var data = ClientLib.Data.MainData.GetInstance();
                        var alliance_data = data.get_Alliance();
                        var alliance_exists = alliance_data.get_Exists();

                        if (alliance_exists) {
                            var alliance_name = alliance_data.get_Name();
                            var alliance_id = alliance_data.get_Id();
                            var alliance_relations = alliance_data.get_Relationships();

                            this.__allianceExist = true;
                            this.__allianceId = alliance_id;
                            this.__allianceName = alliance_name;

                            var selectedAlliancesList = [];
                            selectedAlliancesList[0] = [alliance_id, "alliance", alliance_name, 0];

                            if (alliance_relations != null) {
                                this.__allianceHasRelations = true;
                                for (var relIndex = 0; relIndex < alliance_relations.length; relIndex++) {
                                    var x = alliance_relations[relIndex];
                                    var type = x.Relationship,
                                        id = x.OtherAllianceId,
                                        name = x.OtherAllianceName;
                                    if ((type === 3) && (selectedAlliancesList.length < 9)) {
                                        selectedAlliancesList.push([id, "enemy", name, 0]);
                                    }
                                }
                            }
                            this.__defaultAlliances = selectedAlliancesList;
                        } else {
                            this.__allianceExist = false;
                            this.__defaultAlliances = [];
                        }

                        if (typeof Storage !== "undefined" && typeof localStorage.cdccta_map_settings !== "undefined") {
                            try {
                                var savedSel = JSON.parse(localStorage.cdccta_map_settings);
                                if (savedSel && savedSel.length) this.__selectedAlliances = savedSel;
                            } catch (eSel) {
                                console.log("Ignoring corrupt cdccta_map_settings:", eSel);
                            }
                        }

                        this.__loadPoiFilters();
                        this.__loadInitialPoiCache();
                        this.__captureInitialPoiBaselineFromClient();
                        this.__loadPoiCache();

                        this.__mapButton.setEnabled(true);
                        this.__mapButton.addListener("execute", function () {
                            root.getData();
                            cdccta_map.container.getInstance().open();
                        }, this);
                    } catch (e) {
                        console.log(e.toString());
                    }
                },

                __trimString: function (value) {
                    return value == null ? "" : String(value).replace(/^\s+|\s+$/g, "");
                },

                __loadPoiFilters: function () {
                    var defaults = {};
                    for (var t in this.__poiTypes) defaults[t] = true;
                    this.__poiFilters = defaults;

                    try {
                        if (typeof Storage !== "undefined" && typeof localStorage.cdccta_map_poi_filters !== "undefined") {
                            var saved = JSON.parse(localStorage.cdccta_map_poi_filters);
                            for (var k in defaults) {
                                if (typeof saved[k] !== "undefined") this.__poiFilters[k] = !!saved[k];
                            }
                        }
                    } catch (e) {
                        console.log(e.toString());
                    }
                },

                savePoiFilters: function () {
                    try {
                        if (typeof Storage !== "undefined") {
                            localStorage.cdccta_map_poi_filters = JSON.stringify(this.__poiFilters);
                        }
                    } catch (e) {
                        console.log(e.toString());
                    }
                },

                getPoiTypes: function () {
                    return this.__poiTypes;
                },

                getPoiTypeLabel: function (type) {
                    return this.__poiTypes[type] ? this.__poiTypes[type].label : ("POI " + type);
                },

                __topRankedAlliances: null,
                __topRankedAlliancesLoaded: false,

                getPoiOwnerAllianceOptions: function () {
                    this.__ensureAllMapPois();

                    var options = [];
                    var seen = {};
                    var pois = this.__allMapPois || [];

                    for (var i = 0; i < pois.length; i++) {
                        var ownerName = (pois[i].ownerAllianceName || "").replace(/^\s+|\s+$/g, "");
                        var label = ownerName || "Free";
                        var key = label.toLowerCase();
                        if (seen[key]) continue;
                        seen[key] = true;
                        options.push(label);
                    }

                    options.sort(function (a, b) {
                        if (a === "Free" && b !== "Free") return -1;
                        if (b === "Free" && a !== "Free") return 1;
                        return a.localeCompare(b);
                    });

                    return options;
                },

                getTopRankedAllianceOptions: function () {
                    var list = this.__topRankedAlliances || [];
                    return list.slice(0);
                },

                loadTopRankedAllianceOptions: function (callback) {
                    var root = this;
                    var done = function () {
                        if (callback) callback(root.getTopRankedAllianceOptions());
                    };

                    if (this.__topRankedAlliancesLoaded && this.__topRankedAlliances) {
                        done();
                        return;
                    }

                    var parseAllianceRow = function (row) {
                        if (!row) return null;

                        var id = null;
                        var name = "";

                        if (typeof row.ai !== "undefined" && typeof row.an !== "undefined") {
                            id = row.ai;
                            name = row.an;
                        } else if (typeof row.id !== "undefined" && typeof row.name !== "undefined") {
                            id = row.id;
                            name = row.name;
                        } else if (typeof row.i !== "undefined" && typeof row.n !== "undefined") {
                            id = row.i;
                            name = row.n;
                        } else if (typeof row.a !== "undefined" && typeof row.an !== "undefined") {
                            id = row.a;
                            name = row.an;
                        }

                        if (id == null || id === "" || !name) return null;

                        return {
                            id: parseInt(id, 10),
                            name: String(name)
                        };
                    };

                    ClientLib.Net.CommunicationManager.GetInstance().SendSimpleCommand("RankingGetData", {
                        firstIndex: 0,
                        lastIndex: 9,
                        ascending: true,
                        view: 1,
                        rankingType: 0,
                        sortColumn: 2
                    }, phe.cnc.Util.createEventDelegate(ClientLib.Net.CommandResult, this, function (context, data) {
                        var arr = [];

                        try {
                            if (data && data.a != null) {
                                for (var i = 0; i < data.a.length && arr.length < 10; i++) {
                                    var parsed = parseAllianceRow(data.a[i]);
                                    if (!parsed || isNaN(parsed.id)) continue;
                                    arr.push(parsed);
                                }
                            }
                        } catch (e) {
                            console.log("load top alliances error:", e);
                        }

                        root.__topRankedAlliances = arr;
                        root.__topRankedAlliancesLoaded = true;
                        done();
                    }), null);
                },

                exportPoisToCsv: function (settings) {
                    settings = settings || {};
                    this.__ensureAllMapPois();

                    var pois = this.__allMapPois || [];
                    var selectedTypes = settings.poiTypes || [];
                    var typeLookup = {};
                    for (var i = 0; i < selectedTypes.length; i++) {
                        typeLookup[String(selectedTypes[i])] = true;
                    }

                    var hasTypeFilter = selectedTypes.length > 0;

                    var minLevel = settings.minimumLevel;
                    var hasMinLevel = !(minLevel == null || minLevel === "" || isNaN(minLevel));
                    if (hasMinLevel) minLevel = parseInt(minLevel, 10);

                    var maxLevel = settings.maximumLevel;
                    var hasMaxLevel = !(maxLevel == null || maxLevel === "" || isNaN(maxLevel));
                    if (hasMaxLevel) maxLevel = parseInt(maxLevel, 10);

                    var allianceSelections = settings.alliances || [];
                    if ((!allianceSelections || !allianceSelections.length) && settings.allianceIds && settings.allianceIds.length) {
                        allianceSelections = [];
                        for (var as0 = 0; as0 < settings.allianceIds.length; as0++) {
                            allianceSelections.push({ id: settings.allianceIds[as0], name: "", label: "" });
                        }
                    }

                    var allianceFilter = this.__buildAllianceSelectionFilter(allianceSelections);
                    var hasAllianceFilter = !!allianceFilter.enabled;
                    var rows = [];

                    for (var p = 0; p < pois.length; p++) {
                        var poi = pois[p];
                        var ownerName = this.__trimString(poi.ownerAllianceName);
                        var ownerLabel = ownerName || "Free";

                        if (hasTypeFilter && !typeLookup[String(poi.t)]) continue;
                        if (hasMinLevel && poi.l < minLevel) continue;
                        if (hasMaxLevel && poi.l > maxLevel) continue;
                        if (hasAllianceFilter && !this.__poiMatchesAllianceSelection(poi, allianceFilter)) continue;

                        rows.push({
                            typeLabel: this.getPoiTypeLabel(poi.t),
                            level: parseInt(poi.l, 10) || 0,
                            coords: poi.wx + ":" + poi.wy,
                            ingameCoords: "[coords]" + poi.wx + ":" + poi.wy + "[/coords]",
                            owner: ownerLabel
                        });
                    }

                    rows.sort(function (a, b) {
                        var cmp = a.typeLabel.localeCompare(b.typeLabel);
                        if (cmp !== 0) return cmp;
                        if (a.level !== b.level) return a.level - b.level;
                        return a.coords.localeCompare(b.coords);
                    });

                    var lines = [["POI Type", "POI Level", "Coordinates", "In Game Coords", "Alliance owning it"]];
                    for (var r = 0; r < rows.length; r++) {
                        lines.push([rows[r].typeLabel, rows[r].level, rows[r].coords, rows[r].ingameCoords, rows[r].owner]);
                    }

                    var csv = [];
                    for (var l = 0; l < lines.length; l++) {
                        var line = [];
                        for (var c = 0; c < lines[l].length; c++) {
                            line.push(this.__escapeCsvValue(lines[l][c]));
                        }
                        csv.push(line.join(","));
                    }

                    var d = new Date();
                    var pad = function (n) {
                        return (n < 10 ? "0" : "") + n;
                    };
                    var fileName = "poi_export_" +
                        d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "_" +
                        pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + ".csv";

                    this.__downloadTextFile(fileName, csv.join("\r\n"), "text/csv;charset=utf-8;");

                    return {
                        count: rows.length,
                        fileName: fileName
                    };
                },

                __normalizeAllianceMatchKey: function (value) {
                    if (value == null) return "";
                    return this.__trimString(value)
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "");
                },
                __buildAllianceSelectionFilter: function (allianceSelections) {
                    var filter = {
                        enabled: false,
                        ownerIds: {},
                        ownerKeys: {}
                    };

                    if (!allianceSelections || !allianceSelections.length) return filter;

                    for (var i = 0; i < allianceSelections.length; i++) {
                        var sel = allianceSelections[i] || {};
                        var selId = sel.id;
                        var selName = sel.label || sel.name || "";
                        var selKey = this.__normalizeAllianceMatchKey(selName);

                        if (selId != null && selId !== "" && !isNaN(parseInt(selId, 10))) {
                            filter.ownerIds[String(parseInt(selId, 10))] = true;
                        }
                        if (selKey) {
                            filter.ownerKeys[selKey] = true;
                        }
                    }

                    filter.enabled = (Object.keys(filter.ownerIds).length > 0 || Object.keys(filter.ownerKeys).length > 0);
                    return filter;
                },

                __poiMatchesAllianceSelection: function (poi, filter) {
                    if (!filter || !filter.enabled) return true;

                    var ownerInfo = this.__getPoiAllianceFilterInfo(poi);
                    if (ownerInfo.id != null && filter.ownerIds[String(ownerInfo.id)]) return true;
                    if (ownerInfo.key && filter.ownerKeys[ownerInfo.key]) return true;
                    return false;
                },

                __getPoiAllianceFilterInfo: function (poi) {
                    var ownerName = this.__trimString(poi && poi.ownerAllianceName);
                    var ownerKey = this.__normalizeAllianceMatchKey(ownerName);
                    var ownerId = (poi && poi.ownerAllianceId != null && poi.ownerAllianceId !== "") ? parseInt(poi.ownerAllianceId, 10) : null;
                    if (ownerId != null && isNaN(ownerId)) ownerId = null;

                    return {
                        id: ownerId,
                        name: ownerName,
                        key: ownerKey
                    };
                },

                __escapeCsvValue: function (value) {
                    if (value == null) value = "";
                    value = String(value);
                    // Spreadsheet formula injection guard (names starting with = + - @)
                    if (/^[=+\-@\t\r]/.test(value)) value = "'" + value;
                    if (/[",\r\n]/.test(value)) {
                        return '"' + value.replace(/"/g, '""') + '"';
                    }
                    return value;
                },

                __downloadTextFile: function (fileName, text, mimeType) {
                    var blob = new Blob([text], { type: mimeType || "text/plain;charset=utf-8;" });
                    var url = window.URL.createObjectURL(blob);
                    var link = document.createElement("a");
                    link.style.display = "none";
                    link.href = url;
                    link.download = fileName;
                    document.body.appendChild(link);
                    link.click();

                    window.setTimeout(function () {
                        try {
                            document.body.removeChild(link);
                        } catch (e) {}
                        window.URL.revokeObjectURL(url);
                    }, 0);
                },

                isPoiTypeVisible: function (type) {
                    return !!this.__poiFilters[type];
                },

                setAllPoiMode: function (flag) {
                    this.__allPoiMode = !!flag;

                    if (this.__allPoiMode) {
                        this.__loadPoiCache();
                        this.__syncPoiCacheFromClient();
                        this.__startPoiWatcher();
                    } else {
                        this.__stopPoiWatcher();
                    }

                    try {
                        var win = cdccta_map.container.getInstance();
                        if (win) {
                            win.__updateAllPoiButton();
                            win.__updatePoiSummary();
                            win.drawCanvas();
                        }
                    } catch (e) {
                        console.log("setAllPoiMode error:", e);
                    }
                },

                toggleAllPoiMode: function () {
                    this.setAllPoiMode(!this.__allPoiMode);
                },

                isAllPoiMode: function () {
                    return !!this.__allPoiMode;
                },

                __detectPoiKeys: function () {
                    if (this.__poiKeys) return this.__poiKeys;

                    var ctorText = ClientLib.Data.WorldSector.WorldObjectPointOfInterest.prototype.$ctor.toString();

                    var match = ctorText.match(
                        /this\.([A-Z]{6})=-1[\s\S]+?this\.([A-Z]{6})=e&255,this\.([A-Z]{6})=e>>[\s\S]+?,this\.([A-Z]{6})=e>>11[\s\S]+?=4,this\.([A-Z]{6})[\s\S]+?,this\.([A-Z]{6})=o\.[A-Z]{6}/m
                    );

                    if (match) {
                        this.__poiKeys = {
                            allianceId: match[1],
                            level: match[2],
                            subtype: match[3],
                            extra: match[4],
                            allianceName: match[6]
                        };
                    } else {
                        this.__poiKeys = {
                            allianceId: "CEZLSJ",
                            level: "BTQLXV",
                            subtype: "SQIPYE",
                            allianceName: "EXGLIJ"
                        };
                    }

                    console.log("Detected POI keys:", this.__poiKeys);
                    return this.__poiKeys;
                },

                __getPoiStorageKey: function () {
                    try {
                        var main = ClientLib.Data.MainData.GetInstance();
                        var server = main.get_Server();
                        var worldId = (server && server.get_WorldId) ? server.get_WorldId() : "default";
                        this.__poiWorldId = worldId;
                        return "cdccta_map_poi_cache_" + worldId;
                    } catch (e) {
                        return "cdccta_map_poi_cache_default";
                    }
                },

                __getPoiInitialStorageKey: function () {
                    try {
                        var main = ClientLib.Data.MainData.GetInstance();
                        var server = main.get_Server();
                        var worldId = (server && server.get_WorldId) ? server.get_WorldId() : "default";
                        return "cdccta_map_poi_initial_cache_" + worldId;
                    } catch (e) {
                        return "cdccta_map_poi_initial_cache_default";
                    }
                },

                __rebuildPoiIndex: function () {
                    var idx = {};
                    var arr = this.__allMapPois || [];
                    for (var i = 0; i < arr.length; i++) {
                        idx[arr[i].i] = i;
                    }
                    this.__allMapPoisIndex = idx;
                },

                __rebuildInitialPoiIndex: function () {
                    var idx = {};
                    var arr = this.__initialMapPois || [];
                    for (var i = 0; i < arr.length; i++) {
                        idx[arr[i].i] = i;
                    }
                    this.__initialMapPoisIndex = idx;
                },

                __loadPoiCache: function () {
                    if (this.__poiCacheLoaded) return;

                    this.__allMapPois = [];
                    this.__allMapPoisIndex = {};

                    try {
                        if (typeof Storage !== "undefined") {
                            var key = this.__getPoiStorageKey();
                            var raw = localStorage.getItem(key);
                            if (raw) {
                                var parsed = JSON.parse(raw);
                                if (parsed && parsed.length) {
                                    this.__allMapPois = parsed;
                                }
                            }
                        }
                    } catch (e) {
                        console.log("load POI cache error:", e);
                        this.__allMapPois = [];
                    }

                    this.__rebuildPoiIndex();
                    this.__allMapPoisLoaded = !!(this.__allMapPois && this.__allMapPois.length);
                    this.__poiCacheLoaded = true;
                },

                __savePoiCache: function () {
                    try {
                        if (typeof Storage === "undefined") return;
                        if (!this.__poiCacheDirty) return;

                        var key = this.__getPoiStorageKey();
                        localStorage.setItem(key, JSON.stringify(this.__allMapPois || []));
                        this.__poiCacheDirty = false;
                    } catch (e) {
                        console.log("save POI cache error:", e);
                    }
                },

                __queuePoiCacheSave: function () {
                    var root = this;
                    if (this.__poiCacheSaveTimer) return;

                    this.__poiCacheSaveTimer = window.setTimeout(function () {
                        root.__poiCacheSaveTimer = null;
                        root.__savePoiCache();
                    }, 750);
                },

                __flushPoiCacheSave: function () {
                    if (this.__poiCacheSaveTimer) {
                        window.clearTimeout(this.__poiCacheSaveTimer);
                        this.__poiCacheSaveTimer = null;
                    }
                    this.__savePoiCache();
                },

                __loadInitialPoiCache: function () {
                    if (this.__initialMapPois != null) return;

                    this.__initialMapPois = [];
                    this.__initialMapPoisIndex = {};

                    try {
                        if (typeof Storage !== "undefined") {
                            var raw = localStorage.getItem(this.__getPoiInitialStorageKey());
                            if (raw) {
                                var parsed = JSON.parse(raw);
                                if (parsed && parsed.length) {
                                    this.__initialMapPois = parsed;
                                }
                            }
                        }
                    } catch (e) {
                        console.log("load initial POI cache error:", e);
                        this.__initialMapPois = [];
                    }

                    this.__rebuildInitialPoiIndex();
                },

                __saveInitialPoiCache: function () {
                    try {
                        if (typeof Storage === "undefined") return;
                        localStorage.setItem(this.__getPoiInitialStorageKey(), JSON.stringify(this.__initialMapPois || []));
                    } catch (e) {
                        console.log("save initial POI cache error:", e);
                    }
                },

                __captureInitialPoiBaselineFromClient: function () {
                    try {
                        this.__loadInitialPoiCache();
                        if (this.__initialMapPois && this.__initialMapPois.length) return;

                        var main = ClientLib.Data.MainData.GetInstance();
                        var world = main.get_World();
                        var factor = this.__factor;
                        var keys = this.__detectPoiKeys();
                        var fresh = [];
                        var seen = {};

                        if (!world || !world.GetPOIs) return;

                        var poiStore = world.GetPOIs();
                        var poiMap = poiStore && poiStore.d;
                        if (!poiMap) return;
                        for (var id in poiMap) {
                            var rec = this.__buildPoiRecord(poiMap[id], keys, factor);
                            if (!rec || seen[rec.i]) continue;

                            try {
                                var obj = world.GetObjectFromPosition(rec.wx, rec.wy);
                                if (obj && typeof obj.Type !== "undefined" && obj.Type !== 4) {
                                    continue;
                                }
                            } catch (e1) {}

                            seen[rec.i] = true;
                            fresh.push(rec);
                        }

                        if (fresh.length) {
                            this.__initialMapPois = fresh;
                            this.__rebuildInitialPoiIndex();
                            this.__saveInitialPoiCache();
                        }
                    } catch (e) {
                        console.log("capture initial POI baseline error:", e);
                    }
                },

                __clearLivePoiStore: function () {
                    try {
                        var main = ClientLib.Data.MainData.GetInstance();
                        var world = main.get_World();
                        var poiStore = world && world.GetPOIs ? world.GetPOIs() : null;
                        var poiMap = poiStore && poiStore.d ? poiStore.d : null;

                        if (!poiMap) return;

                        try {
                            for (var pid in poiMap) {
                                delete poiMap[pid];
                            }
                        } catch (e0) {}

                        try {
                            poiStore.d = {};
                        } catch (e1) {}
                    } catch (e) {
                        console.log("clear live POI store error:", e);
                    }
                },

                __hasClientPois: function () {
                    try {
                        var main = ClientLib.Data.MainData.GetInstance();
                        var world = main.get_World();
                        var poiStore = world && world.GetPOIs ? world.GetPOIs() : null;
                        var poiMap = poiStore && poiStore.d ? poiStore.d : null;

                        if (!poiMap) return false;

                        for (var id in poiMap) {
                            return true;
                        }
                    } catch (e) {
                        console.log("has client POIs error:", e);
                    }

                    return false;
                },

                __shouldAcceptPoiRecord: function (rec) {
                    if (!rec) return false;
                    if (!this.__poiRestrictAfterClear) return true;

                    if (this.__allMapPoisIndex && typeof this.__allMapPoisIndex[rec.i] !== "undefined") return true;

                    this.__loadInitialPoiCache();
                    if (this.__initialMapPoisIndex && typeof this.__initialMapPoisIndex[rec.i] !== "undefined") return true;

                    if (!this.__poiAcceptWindow) return false;

                    var dx = rec.wx - this.__poiAcceptWindow.x;
                    var dy = rec.wy - this.__poiAcceptWindow.y;
                    var radius = this.__poiAcceptWindow.r || this.__poiAcceptRadius;

                    return ((dx * dx) + (dy * dy)) <= (radius * radius);
                },

                __beginPoiRescanAfterMapClick: function () {
                    var root = this;

                    if (!this.__poiRestrictAfterClear && !this.__poiRescanPending) return;

                    var win = cdccta_map.container.getInstance();
                    var px = win ? win.__pointerX : null;
                    var py = win ? win.__pointerY : null;

                    if (px == null || py == null) return;

                    this.__poiAcceptWindow = {
                        x: px,
                        y: py,
                        r: this.__poiAcceptRadius
                    };

                    this.__stopPoiWatcher();
                    this.__clearLivePoiStore();

                    if (this.__poiRescanTimer) {
                        window.clearInterval(this.__poiRescanTimer);
                        this.__poiRescanTimer = null;
                    }

                    var attempts = 0;
                    this.__poiRescanTimer = window.setInterval(function () {
                        attempts++;

                        var changed = root.__syncPoiCacheFromClient();
                        var hasPois = root.__hasClientPois();

                        if (changed) {
                            root.__redrawPoiIfOpen();
                        }

                        if (hasPois || attempts >= 20) {
                            window.clearInterval(root.__poiRescanTimer);
                            root.__poiRescanTimer = null;
                            root.__poiRescanPending = false;
                            root.__poiAcceptWindow = null;

                            if (root.__allPoiMode) {
                                root.__startPoiWatcher();
                            }

                            root.__redrawPoiIfOpen();
                        }
                    }, 500);
                },

                clearPoiCache: function () {
                    try {
                        this.__stopPoiWatcher();

                        if (this.__poiRescanTimer) {
                            window.clearInterval(this.__poiRescanTimer);
                            this.__poiRescanTimer = null;
                        }

                        this.__loadInitialPoiCache();
                        this.__clearLivePoiStore();

                        this.__allMapPois = [];
                        this.__allMapPoisIndex = {};
                        this.__allMapPoisLoaded = false;
                        this.__poiCacheLoaded = true;
                        this.__poiCacheDirty = true;
                        this.__poiSyncCount = 0;
                        this.__poiRescanPending = false;
                        this.__poiRestrictAfterClear = true;
                        this.__poiAcceptWindow = null;

                        if (typeof Storage !== "undefined") {
                            localStorage.removeItem(this.__getPoiStorageKey());
                        }

                        this.__savePoiCache();
                        this.__redrawPoiIfOpen();
                    } catch (e) {
                        console.log("clear POI cache error:", e);
                    }
                },

                __buildPoiRecord: function (p, keys, factor) {
                    if (!p) return null;

                    var subtype = p[keys.subtype];
                    if (subtype == null) return null;

                    subtype = parseInt(subtype, 10);

                    if (!subtype || subtype < 1 || subtype > 7) return null;

                    var worldId = p.worldId;
                    if (worldId == null) return null;

                    var wx = (worldId >> 16) & 0xffff;
                    var wy = worldId & 0xffff;

                    return {
                        i: "poi_" + worldId,
                        worldId: worldId,
                        l: parseInt(p[keys.level], 10) || 0,
                        t: subtype + 1,
                        x: wx * factor,
                        y: wy * factor,
                        wx: wx,
                        wy: wy,
                        ownerAllianceId: (p[keys.allianceId] === -1 ? null : p[keys.allianceId]),
                        ownerAllianceName: p[keys.allianceName] || ""
                    };
                },

                __mergePoiRecord: function (rec) {
                    if (!rec) return false;

                    if (!this.__allMapPois) this.__allMapPois = [];
                    if (!this.__allMapPoisIndex) this.__allMapPoisIndex = {};

                    var idx = this.__allMapPoisIndex[rec.i];
                    if (idx == null) {
                        this.__allMapPoisIndex[rec.i] = this.__allMapPois.length;
                        this.__allMapPois.push(rec);
                        this.__poiCacheDirty = true;
                        return true;
                    }

                    var cur = this.__allMapPois[idx];
                    var changed =
                        cur.l !== rec.l ||
                        cur.t !== rec.t ||
                        cur.ownerAllianceId !== rec.ownerAllianceId ||
                        cur.ownerAllianceName !== rec.ownerAllianceName ||
                        cur.x !== rec.x ||
                        cur.y !== rec.y;

                    if (changed) {
                        this.__allMapPois[idx] = rec;
                        this.__poiCacheDirty = true;
                        return true;
                    }

                    return false;
                },

                __syncPoiCacheFromClient: function () {
                    try {
                        var main = ClientLib.Data.MainData.GetInstance();
                        var world = main.get_World();
                        var factor = this.__factor;
                        var keys = this.__detectPoiKeys();
                        var changed = false;

                        if (!world || !world.GetPOIs) {
                            return false;
                        }

                        var poiStore = world.GetPOIs();
                        var poiMap = poiStore && poiStore.d;
                        if (!poiMap) {
                            return false;
                        }

                        for (var id in poiMap) {
                            var p = poiMap[id];
                            var rec = this.__buildPoiRecord(p, keys, factor);
                            if (!rec) continue;
                            if (!this.__shouldAcceptPoiRecord(rec)) continue;

                            try {
                                var obj = world.GetObjectFromPosition(rec.wx, rec.wy);
                                if (obj && typeof obj.Type !== "undefined" && obj.Type !== 4) {
                                    continue;
                                }
                            } catch (e1) {}

                            if (this.__mergePoiRecord(rec)) changed = true;
                        }

                        if (changed) {
                            this.__allMapPoisLoaded = true;
                            this.__queuePoiCacheSave();
                        }

                        return changed;
                    } catch (e) {
                        console.log("sync POI cache error:", e);
                        return false;
                    }
                },

                __redrawPoiIfOpen: function () {
                    try {
                        if (this.__isLoading) return;
                        var win = cdccta_map.container.getInstance();
                        if (!win || !win.getLayoutParent() || !win.isVisible()) return;
                        win.__updatePoiSummary();
                        win.drawCanvas();
                    } catch (e) {
                        console.log("redraw open POI map error:", e);
                    }
                },

                __queuePoiRedraw: function () {
                    var root = this;
                    if (this.__poiRedrawTimer) return;

                    this.__poiRedrawTimer = window.setTimeout(function () {
                        root.__poiRedrawTimer = null;
                        root.__redrawPoiIfOpen();
                    }, 100);
                },

                /*
                 * Start the background watcher that keeps POI cache data in sync with the world state
                 * while the script window is open.
                 */
                __startPoiWatcher: function () {
                    var root = this;
                    if (this.__poiWatchTimer) return;

                    this.__poiWatchTimer = window.setInterval(function () {
                        var changed = root.__syncPoiCacheFromClient();
                        if (changed) {
                            root.__poiSyncCount++;
                            root.__queuePoiRedraw();
                        }
                    }, 1000);
                },

                __stopPoiWatcher: function () {
                    if (this.__poiWatchTimer) {
                        window.clearInterval(this.__poiWatchTimer);
                        this.__poiWatchTimer = null;
                    }
                    if (this.__poiRedrawTimer) {
                        window.clearTimeout(this.__poiRedrawTimer);
                        this.__poiRedrawTimer = null;
                    }
                    this.__flushPoiCacheSave();
                },

                /*
                 * Request alliance relationship data and refresh the map payload.
                 * This is the main public refresh entry used after option changes.
                 */
                getData: function () {
                    if (this.__isLoading === true) return;
                    this.__isLoading = true;
                    var root = this;
                    var token = ++this.__loadToken;

                    this.__loadPoiCache();
                    this.__syncPoiCacheFromClient();
                    this.__captureInitialPoiBaselineFromClient();

                    if (this.__allPoiMode) {
                        this.__startPoiWatcher();
                    } else {
                        this.__stopPoiWatcher();
                    }

                    var arr = (!this.__selectedAlliances || !this.__selectedAlliances.length) ? this.__defaultAlliances : this.__selectedAlliances;
                    this.__originalAlliances = arr;

                    if (arr != null && arr.length) {
                        this.__data = [];
                        this.__totalProcesses = arr.length;
                        this.__completedProcesses = 0;

                        if (this.__loadTimeout) window.clearTimeout(this.__loadTimeout);
                        this.__loadTimeout = window.setTimeout(function () {
                            if (root.__isLoading && token === root.__loadToken) {
                                console.log("PvP Quick Map: loading timed out, showing what arrived");
                                root.__loadToken++;
                                root.__onProcessComplete();
                            }
                        }, 30000);

                        for (var i = 0; i < arr.length; i++) {
                            this.__getAlliance(arr[i][0], arr[i][1], arr[i][3], token);
                        }
                    } else {
                        this.__onComplete();
                    }
                },

                __ensureAllMapPois: function () {
                    this.__loadPoiCache();
                    this.__syncPoiCacheFromClient();
                    this.__captureInitialPoiBaselineFromClient();

                    if (this.__allPoiMode) {
                        this.__startPoiWatcher();
                    } else {
                        this.__stopPoiWatcher();
                    }
                },

                /*
                 * Load one alliance: its member list, then every member's bases.
                 * The alliance counts as done when all member replies are in, in whatever order they arrive.
                 */
                __getAlliance: function (aid, type, color, token) {
                    try {
                        var root = this,
                            factor = this.__factor,
                            comm = ClientLib.Net.CommunicationManager.GetInstance();
                        var alliance = { id: aid, name: "", players: {} };

                        var finishAlliance = function () {
                            if (token !== root.__loadToken) return;
                            root.__completedProcesses++;
                            try {
                                cdccta_map.container.getInstance().loader.setValue("Loading: " + root.__completedProcesses + "/" + root.__totalProcesses);
                            } catch (e0) {}
                            if (root.__completedProcesses >= root.__totalProcesses) root.__onProcessComplete();
                        };

                        comm.SendSimpleCommand("GetPublicAllianceInfo", { id: aid },
                            phe.cnc.Util.createEventDelegate(ClientLib.Net.CommandResult, this, function (context, data) {
                                if (!data || data.i == null) {
                                    if (root.__selectedAlliances && root.__selectedAlliances.filter) {
                                        root.__selectedAlliances = root.__selectedAlliances.filter(function (v) { return v[0] !== aid; });
                                    }
                                    finishAlliance();
                                    return;
                                }

                                alliance.name = (data.n != null) ? data.n : "";
                                var members = data.m || [];
                                root.__data.push([alliance, type, color]);

                                if (!members.length) {
                                    finishAlliance();
                                    return;
                                }

                                var pending = members.length;
                                members.forEach(function (m) {
                                    comm.SendSimpleCommand("GetPublicPlayerInfo", { id: m.i },
                                        phe.cnc.Util.createEventDelegate(ClientLib.Net.CommandResult, root, function (ctx2, pdata) {
                                            var bases = [];
                                            if (pdata && pdata.c) {
                                                for (var b = 0; b < pdata.c.length; b++) {
                                                    var c = pdata.c[b];
                                                    bases.push([c.x * factor, c.y * factor, c.n, c.i]);
                                                }
                                            }
                                            alliance.players[m.n] = { id: m.i, name: m.n, bases: bases };
                                            pending--;
                                            if (pending === 0) finishAlliance();
                                        }), null);
                                });
                            }), null);
                    } catch (e) {
                        console.log(e.toString());
                    }
                },

                __clean: function () {
                    (this.__selectedAlliances && !this.__selectedAlliances.length) && (this.__selectedAlliances = this.__defaultAlliances);
                    this.getData();
                    if (this.__selectedAlliances && this.__selectedAlliances.length) {
                        localStorage.cdccta_map_settings = JSON.stringify(this.__selectedAlliances);
                    }
                },

                __onComplete: function () {
                    this.__isLoading = false;
                    var win = cdccta_map.container.getInstance();
                    win.receivedData = [];
                    win.__updateList();
                    win.drawCanvas();
                    win.loader.setValue("Completed");
                },

                __onProcessComplete: function () {
                    this.__isLoading = false;
                    if (this.__loadTimeout) {
                        window.clearTimeout(this.__loadTimeout);
                        this.__loadTimeout = null;
                    }
                    if (this.__selectedAlliances && this.__selectedAlliances !== this.__originalAlliances) {
                        this.__clean();
                        return;
                    }
                    var win = cdccta_map.container.getInstance();
                    win.receivedData = this.__data;
                    win.__updateList();
                    win.drawCanvas();
                    win.loader.setValue("Completed");
                    this.__totalProcesses = null;
                    this.__completedProcesses = 0;
                    setTimeout(function () {
                        win.loader.setValue("");
                    }, 3000);
                }
            }
        });

        qx.Class.define("cdccta_map.container", {
            type: "singleton",
            extend: qx.ui.container.Composite,

            /*
             * Main map window.
             * 1.6.0: the radar is a fixed 500x500 viewport canvas. Zoom and pan are a view transform,
             * and every marker is drawn at a fixed on-screen size, so icons and levels stay readable.
             */
            construct: function () {
                try {
                    this.base(arguments);
                    this.setLayout(new qx.ui.layout.Canvas);

                    var worldWidth = ClientLib.Data.MainData.GetInstance().get_World().get_WorldWidth();
                    this.__factor = 500 / worldWidth;
                    this.__baseEls = [];
                    this.__poiEls = [];

                    var zoomIn = new qx.ui.form.Button("+").set({ width: 30 });
                    var zoomOut = new qx.ui.form.Button("-").set({ width: 30, enabled: false });
                    var zoomReset = new qx.ui.form.Button("R").set({ width: 30, enabled: false });
                    var myBaseBtn = new qx.ui.form.Button("Me").set({ width: 40 });
                    var clearPoiCacheBtn = new qx.ui.form.Button("Clear POI Cache").set({ width: 120 });
                    var exportPoiCsvBtn = new qx.ui.form.Button("Export POI List CSV").set({ width: 120 });

                    var grid = new qx.ui.container.Composite(new qx.ui.layout.Grid(3, 1));
                    var info = new qx.ui.container.Composite(new qx.ui.layout.VBox()).set({
                        minHeight: 300,
                        width: 200,
                        minWidth: 200,
                        maxWidth: 200,
                        padding: 10
                    });
                    var canvasContainer = new qx.ui.container.Composite(new qx.ui.layout.VBox(1)).set({
                        width: 500,
                        height: 500
                    });

                    var rightBar = new qx.ui.container.Composite(new qx.ui.layout.VBox(10));
                    var leftBar = new qx.ui.container.Composite(new qx.ui.layout.VBox(10));
                    var widget = new qx.ui.core.Widget().set({
                        width: 900,
                        height: 800
                    });

                    var div = new qx.html.Element("div", null, { id: "canvasContainer" });

                    var displayMode = new qx.ui.form.SelectBox().set({ height: 28 });
                    displayMode.add(new qx.ui.form.ListItem("All", null, "all"));
                    displayMode.add(new qx.ui.form.ListItem("My Bases", null, "bases"));
                    displayMode.add(new qx.ui.form.ListItem("My Alliance", null, "alliance"));
                    displayMode.add(new qx.ui.form.ListItem("Selected", null, "selected"));

                    var zoomBar = new qx.ui.container.Composite(new qx.ui.layout.HBox(8));

                    var displayOptions = new qx.ui.form.RadioGroup().set({
                        allowEmptySelection: true
                    });
                    var displayOptionsC = new qx.ui.container.Composite(new qx.ui.layout.HBox(10));
                    displayOptionsC.setTextColor("#aaaaaa");
                    var bothOpt = new qx.ui.form.RadioButton("Both").set({ model: "both", group: displayOptions });
                    var basesOpt = new qx.ui.form.RadioButton("Base").set({ model: "bases", group: displayOptions });
                    var poisOpt = new qx.ui.form.RadioButton("Poi").set({ model: "pois", group: displayOptions });
                    displayOptionsC.add(bothOpt);
                    displayOptionsC.add(basesOpt);
                    displayOptionsC.add(poisOpt);
                    displayOptions.setSelection([bothOpt]);

                    var allianceList = new qx.ui.form.List().set({
                        font: "font_size_11",
                        height: 165
                    });
                    var editAlliance = new qx.ui.form.Button("Edit Alliances").set({
                        toolTipText: "Change the Alliances shown on Map",
                        width: 100,
                        alignY: "top"
                    });
                    var poiFiltersBtn = new qx.ui.form.Button("POI Filters").set({
                        toolTipText: "Choose POI types shown on Map",
                        width: 100,
                        alignY: "top"
                    });
                    var poiSummary = new qx.ui.basic.Label("").set({
                        rich: true,
                        wrap: true,
                        maxWidth: 190,
                        textColor: "#c7d7dc"
                    });

                    var label = new qx.ui.basic.Label("Transparency");
                    var slider = new qx.ui.form.Slider().set({
                        minimum: 30,
                        maximum: 100,
                        value: 100
                    });
                    var coordsField = new qx.ui.form.TextField().set({
                        maxWidth: 100,
                        textAlign: "center",
                        readOnly: true,
                        alignX: "center"
                    });
                    var loader = new qx.ui.basic.Label().set({
                        marginTop: 100
                    });

                    grid.set({
                        minWidth: 1500,
                        backgroundColor: "#0b2833",
                        minHeight: 524,
                        margin: 3,
                        paddingTop: 10
                    });
                    rightBar.set({
                        maxWidth: 220,
                        minWidth: 160,
                        paddingTop: 30,
                        paddingRight: 10
                    });
                    leftBar.set({
                        width: 220,
                        maxWidth: 220,
                        minWidth: 220,
                        paddingTop: 30,
                        paddingLeft: 10
                    });

                    var hints = [
                        [zoomIn, "Zoom in (or mouse wheel over the map)"],
                        [zoomOut, "Zoom out"],
                        [zoomReset, "Reset zoom"],
                        [myBaseBtn, "Center the map on your current base"],
                        [basesOpt, "Show bases only"],
                        [poisOpt, "Show POIs only"],
                        [bothOpt, "Show bases and POIs"]
                    ];
                    for (var i = 0; i < hints.length; i++) {
                        hints[i][0].setToolTip(new qx.ui.tooltip.ToolTip(hints[i][1]));
                    }

                    zoomBar.add(zoomIn);
                    zoomBar.add(zoomOut);
                    zoomBar.add(zoomReset);
                    zoomBar.add(myBaseBtn);

                    rightBar.add(zoomBar);
                    rightBar.add(displayMode);
                    rightBar.add(displayOptionsC);
                    rightBar.add(allianceList);
                    rightBar.add(editAlliance);
                    rightBar.add(poiFiltersBtn);
                    rightBar.add(clearPoiCacheBtn);
                    rightBar.add(exportPoiCsvBtn);
                    rightBar.add(poiSummary);
                    rightBar.add(label);
                    rightBar.add(slider);

                    leftBar.add(coordsField);
                    leftBar.add(info);
                    leftBar.add(loader);

                    canvasContainer.add(widget);
                    widget.getContentElement().add(div);
                    grid.add(leftBar, { row: 1, column: 1 });
                    grid.add(rightBar, { row: 1, column: 3 });
                    grid.add(canvasContainer, { row: 1, column: 2 });

                    this.info = info;
                    this.coordsField = coordsField;
                    this.allianceList = allianceList;
                    this.panel = [zoomOut, zoomReset, zoomIn, myBaseBtn, displayOptionsC, displayMode, allianceList, editAlliance, poiFiltersBtn, clearPoiCacheBtn, exportPoiCsvBtn];
                    this.loader = loader;
                    this.zoomIn = zoomIn;
                    this.zoomOut = zoomOut;
                    this.zoomReset = zoomReset;
                    this.poiSummary = poiSummary;

                    var root = this;
                    var cont = document.createElement("div");
                    var canvas = document.createElement("canvas");
                    cont.style.cssText = "width:500px;height:500px;position:absolute;overflow:hidden;background-color:#0b2833;";
                    canvas.style.cssText = "position:absolute;left:0;top:0;width:500px;height:500px;cursor:crosshair;";
                    this.__dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
                    canvas.width = Math.round(500 * this.__dpr);
                    canvas.height = Math.round(500 * this.__dpr);
                    cont.appendChild(canvas);

                    this.canvas = canvas;
                    this.ctx = canvas.getContext("2d");
                    this.__bindMouse(canvas);
                    this.resetMap();

                    slider.addListener("changeValue", function (e) {
                        if (e.getData()) {
                            var val = e.getData() / 100;
                            this.setOpacity(val);
                            slider.setToolTipText(" " + Math.round(val * 100) + "% ");
                        }
                    }, this);

                    allianceList.addListener("changeSelection", function (e) {
                        if ((root.__displayM === "bases") || (root.__displayM === "alliance") || !e.getData()[0]) return;
                        root.__selectedA = e.getData()[0].getModel();
                        root.drawCanvas();
                    }, this);

                    displayMode.addListener("changeSelection", function (e) {
                        var dm = e.getData()[0].getModel();
                        root.__displayM = dm;
                        root.__updateList();

                        if (dm === "bases") {
                            displayOptions.setSelection([basesOpt]);
                            poisOpt.setEnabled(false);
                            bothOpt.setEnabled(false);
                            root.__displayO = "bases";
                        } else {
                            if (!poisOpt.isEnabled()) poisOpt.setEnabled(true);
                            if (!bothOpt.isEnabled()) bothOpt.setEnabled(true);
                            displayOptions.setSelection([bothOpt]);
                            root.__displayO = "both";
                        }
                        root.drawCanvas();
                    }, this);

                    displayOptions.addListener("changeSelection", function (e) {
                        if (!e.getData()[0]) return;
                        root.__displayO = e.getData()[0].getModel();
                        root.drawCanvas();
                    }, this);

                    editAlliance.addListener("execute", function () {
                        cdccta_map.options.getInstance().open();
                    }, this);

                    poiFiltersBtn.addListener("execute", function () {
                        cdccta_map.poioptions.getInstance().open();
                    }, this);

                    clearPoiCacheBtn.addListener("execute", function () {
                        cdccta_map.getInstance().clearPoiCache();
                    }, this);

                    exportPoiCsvBtn.addListener("execute", function () {
                        cdccta_map.poiexport.getInstance().open();
                    }, this);

                    zoomIn.addListener("execute", function () { root.__setZoom(root.__zi + 1); }, this);
                    zoomOut.addListener("execute", function () { root.__setZoom(root.__zi - 1); }, this);
                    zoomReset.addListener("execute", function () { root.__resetView(); }, this);
                    myBaseBtn.addListener("execute", function () { root.__centerOnOwnBase(); }, this);

                    var desktop = qx.core.Init.getApplication().getDesktop();
                    desktop.addListener("resize", this._onResize, this);

                    this.add(grid);

                    this.wdgAnchor = new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_tl1.png").set({
                        width: 3,
                        height: 32
                    });
                    this.__imgTopRightCorner = new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_tr.png").set({
                        width: 34,
                        height: 35
                    });
                    this._add(this.__imgTopRightCorner, { right: 0, top: 0, bottom: 28 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_r.png").set({
                        width: 3,
                        height: 1,
                        allowGrowY: true,
                        scale: true
                    }), { right: 0, top: 35, bottom: 29 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_br.png").set({
                        width: 5,
                        height: 28,
                        allowGrowY: true,
                        scale: true
                    }), { right: 0, bottom: 0 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_b.png").set({
                        width: 1,
                        height: 3,
                        allowGrowX: true,
                        scale: true
                    }), { right: 5, bottom: 0, left: 5 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_bl.png").set({
                        width: 5,
                        height: 29
                    }), { left: 0, bottom: 0 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_l.png").set({
                        width: 3,
                        height: 1,
                        allowGrowY: true,
                        scale: true
                    }), { left: 0, bottom: 29, top: 32 });
                    this._add(this.wdgAnchor, { left: 0, top: 0 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_tl2.png").set({
                        width: 25,
                        height: 5
                    }), { left: 3, top: 0 });
                    this._add(new qx.ui.basic.Image("webfrontend/ui/common/frame_basewin/frame_basewindow_t.png").set({
                        width: 1,
                        height: 3,
                        allowGrowX: true,
                        scale: true
                    }), { left: 28, right: 34, top: 0 });

                    this.__btnClose = new webfrontend.ui.SoundButton(null, "FactionUI/icons/icon_close_button.png").set({
                        appearance: "button-close",
                        width: 23,
                        height: 23,
                        toolTipText: this.tr("tnf:close base view")
                    });
                    this.__btnClose.addListener("execute", this._onClose, this);
                    this._add(this.__btnClose, { top: 6, right: 5 });

                    var onLoaded = function () {
                        var counter = 0;
                        var check = function () {
                            if (counter > 60) return;
                            var htmlDiv = document.getElementById("canvasContainer");
                            (htmlDiv) ? htmlDiv.appendChild(cont) : setTimeout(check, 1000);
                            counter++;
                        };
                        check();
                    };
                    onLoaded();

                } catch (e) {
                    console.log(e.toString());
                }
                console.log("container creation completed");
            },

            members: {
                info: null,
                coordsField: null,
                panel: null,
                loader: null,
                canvas: null,
                ctx: null,
                receivedData: null,
                allianceList: null,
                poiSummary: null,
                allPoiBtn: null,
                zoomIn: null,
                zoomOut: null,
                zoomReset: null,
                circles: [53, 85, 113, 145, 242],
                zoomLevels: [1, 2, 3, 4, 6, 8, 12, 16, 24],
                scale: 1,
                inProgress: false,
                isRadarVisible: false,
                __interval: null,
                __pointerX: null,
                __pointerY: null,
                __selectedA: null,
                __displayM: "all",
                __displayO: "both",
                __factor: null,
                __dpr: 1,
                __zi: 0,
                __ox: 0,
                __oy: 0,
                __baseEls: null,
                __poiEls: null,
                __hover: null,
                __drag: null,
                __renderQueued: false,
                __lastWheel: 0,
                __OV: { x: 8, y: 382, s: 110 },

                __BASE_COLORS: {
                    "alliance": [["#86d3fb", "#75b7d9"]],
                    "owner": [["#ffc48b", "#d5a677"]],
                    "enemy": [["#ff8e8b", "#dc7a78"], ["#e25050", "#cc2d2d"], ["#93b7f8", "#527ef2"], ["#d389aa", "#b14e69"]],
                    "nap": [["#ffffff", "#cccccc"]],
                    "selected": [["#ffe50e", "#d7c109"]],
                    "ally": [["#6ce272", "#5fc664"], ["#d4e17e", "#b3ca47"], ["#92f8f2", "#52f2e8"], ["#1cba1c", "#108510"]]
                },

                /*
                 * Left-side info panel. Widths are fixed so long text never resizes the layout.
                 */
                __setInfo: function (base) {
                    try {
                        var info = this.info;
                        info.removeAll();
                        if (!base) return;
                        for (var i = 0; i < base.length; i++) {
                            info.add(new qx.ui.basic.Label(base[i][0]).set({
                                font: "font_size_13_bold",
                                textColor: "#FFFFFF",
                                width: 180,
                                minWidth: 180,
                                maxWidth: 180,
                                wrap: true
                            }));
                            info.add(new qx.ui.basic.Label(base[i][1]).set({
                                font: "font_size_11",
                                textColor: "#FFFFFF",
                                marginBottom: 5,
                                width: 180,
                                minWidth: 180,
                                maxWidth: 180,
                                wrap: true
                            }));
                        }
                    } catch (e) {
                        console.log(e.toString());
                    }
                },

                __updateInfo: function (el) {
                    if (!el) {
                        this.__setInfo(false);
                        return;
                    }
                    var coords = el.wx + ":" + el.wy;
                    if (el.type === "poi") {
                        this.__setInfo([
                            ["POI Type:", el.tn],
                            ["Level:", String(el.l)],
                            ["Owner:", el.an],
                            ["Coords:", coords]
                        ]);
                    } else {
                        this.__setInfo([
                            ["Player:", String(el.pn)],
                            ["Base:", String(el.bn)],
                            ["Alliance:", String(el.an)],
                            ["Coords:", coords]
                        ]);
                    }
                },

                __updatePoiSummary: function () {
                    var map = cdccta_map.getInstance();
                    var types = map.getPoiTypes();
                    var items = [];
                    for (var t in types) {
                        if (!map.isPoiTypeVisible(parseInt(t, 10))) continue;
                        items.push("<span style='display:inline-block;width:9px;height:9px;border-radius:5px;margin-right:3px;background:" +
                            types[t].color + "'></span>" + types[t].short);
                    }

                    var total = (map.__allMapPois && map.__allMapPois.length) ? map.__allMapPois.length : 0;
                    var mode = map.isAllPoiMode() ? " <span style='color:#8ce9ef'>(all)</span>" : "";

                    this.poiSummary.setValue(
                        "<b>POIs:</b> " + (items.length ? items.join("&nbsp; ") : "none") +
                        "<br/><b>Cached:</b> " + total + mode
                    );
                },

                __updateAllPoiButton: function () {
                    var map = cdccta_map.getInstance();
                    if (!this.allPoiBtn) return;
                    this.allPoiBtn.setLabel(map.isAllPoiMode() ? "All POI: On" : "All POI: Off");
                },

                /* ---------- view transform ---------- */

                /* Icon size in screen pixels (original shapes are about 2x this tall). */
                __poiIconSize: function () {
                    var z = this.scale;
                    return (z < 2) ? 3 : Math.min(13, 4 + z * 2);
                },

                __poiHitRadius: function () {
                    return this.__poiIconSize() * 1.2;
                },

                __baseRadius: function () {
                    var z = this.scale;
                    return (z < 2) ? 1.3 : (z < 3) ? 2 : Math.min(6.5, 1.6 + z * 0.7);
                },

                __clampView: function () {
                    var z = this.scale;
                    if (z <= 1) {
                        this.__ox = 0;
                        this.__oy = 0;
                        return;
                    }
                    var min = 500 - 500 * z, pad = 40;
                    this.__ox = Math.min(pad, Math.max(min - pad, this.__ox));
                    this.__oy = Math.min(pad, Math.max(min - pad, this.__oy));
                },

                __updateZoomButtons: function () {
                    if (this.inProgress || !this.zoomIn) return;
                    var n = this.zoomLevels.length;
                    this.zoomIn.setEnabled(this.__zi < n - 1);
                    this.zoomOut.setEnabled(this.__zi > 0);
                    this.zoomReset.setEnabled(this.__zi > 0);
                },

                /* Zoom to a level, keeping the screen point (sx, sy) fixed. */
                __setZoom: function (zi, sx, sy) {
                    var n = this.zoomLevels.length;
                    zi = Math.max(0, Math.min(n - 1, zi));
                    if (zi === this.__zi || this.inProgress) return;
                    if (sx == null) {
                        sx = 250;
                        sy = 250;
                    }
                    var z1 = this.scale, z2 = this.zoomLevels[zi];
                    this.__ox = sx - (sx - this.__ox) * (z2 / z1);
                    this.__oy = sy - (sy - this.__oy) * (z2 / z1);
                    this.scale = z2;
                    this.__zi = zi;
                    this.__clampView();
                    this.__updateZoomButtons();
                    this.__queueRender();
                },

                __resetView: function () {
                    this.__zi = 0;
                    this.scale = 1;
                    this.__ox = 0;
                    this.__oy = 0;
                    this.__updateZoomButtons();
                    this.__queueRender();
                },

                __centerOnWorld: function (wx, wy, minZi) {
                    if (minZi != null && this.__zi < minZi) {
                        this.__zi = minZi;
                        this.scale = this.zoomLevels[minZi];
                    }
                    var z = this.scale;
                    this.__ox = 250 - wx * this.__factor * z;
                    this.__oy = 250 - wy * this.__factor * z;
                    this.__clampView();
                    this.__updateZoomButtons();
                    this.__queueRender();
                },

                __centerOnOwnBase: function () {
                    try {
                        var city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentOwnCity();
                        if (!city) return;
                        this.__centerOnWorld(city.get_PosX(), city.get_PosY(), 3);
                    } catch (e) {
                        console.log("center on own base error:", e);
                    }
                },

                __eventPos: function (e) {
                    var r = this.canvas.getBoundingClientRect();
                    return [e.clientX - r.left, e.clientY - r.top];
                },

                __screenToWorld: function (sx, sy) {
                    var mx = (sx - this.__ox) / this.scale;
                    var my = (sy - this.__oy) / this.scale;
                    return [Math.round(mx / this.__factor), Math.round(my / this.__factor)];
                },

                __inOverview: function (sx, sy) {
                    var o = this.__OV;
                    return this.scale > 1 && sx >= o.x && sx <= o.x + o.s && sy >= o.y && sy <= o.y + o.s;
                },

                __overviewJump: function (sx, sy) {
                    var o = this.__OV, k = o.s / 500, z = this.scale;
                    this.__ox = 250 - ((sx - o.x) / k) * z;
                    this.__oy = 250 - ((sy - o.y) / k) * z;
                    this.__clampView();
                    this.__queueRender();
                },

                /* ---------- data -> drawable elements ---------- */

                __rebuildElements: function () {
                    var map = cdccta_map.getInstance();
                    var dmd = this.__displayM, dop = this.__displayO, b = this.receivedData;
                    var selected = (typeof this.__selectedA === "number") ? this.__selectedA : null;
                    var f = this.__factor;
                    var owner = "";
                    try {
                        owner = ClientLib.Data.MainData.GetInstance().get_Player().get_Name();
                    } catch (e0) {}

                    var relation = {};
                    if (map.__allianceId != null) relation[String(map.__allianceId)] = "alliance";
                    var i;
                    if (b) {
                        for (i = 0; i < b.length; i++) {
                            if (b[i][1] !== "alliance") relation[String(b[i][0].id)] = b[i][1];
                        }
                    }

                    var bases = [];
                    if (dop !== "pois" && b) {
                        for (i = 0; i < b.length; i++) {
                            var data = b[i][0], type = b[i][1], color = b[i][2], aid = data.id;
                            var include = false, drawType = type, drawColor = color;

                            if (dmd === "all") {
                                include = true;
                                if (selected !== null && aid === selected) {
                                    drawType = "selected";
                                    drawColor = 0;
                                }
                            } else if (dmd === "alliance" || dmd === "bases") {
                                include = (type === "alliance");
                            } else if (dmd === "selected") {
                                include = (selected !== null && aid === selected);
                            }
                            if (!include) continue;

                            for (var pn in data.players) {
                                var pl = data.players[pn];
                                var isOwner = (pn === owner);
                                if (dmd === "bases" && !isOwner) continue;
                                for (var k = 0; k < pl.bases.length; k++) {
                                    var bb = pl.bases[k];
                                    bases.push({
                                        type: "base",
                                        x: bb[0],
                                        y: bb[1],
                                        wx: Math.round(bb[0] / f),
                                        wy: Math.round(bb[1] / f),
                                        an: data.name,
                                        pn: pn,
                                        bn: bb[2],
                                        bi: bb[3],
                                        ai: aid,
                                        pi: pl.id,
                                        kind: isOwner ? "owner" : drawType,
                                        clr: isOwner ? 0 : drawColor
                                    });
                                }
                            }
                        }
                    }

                    var pois = [];
                    if (dop !== "bases") {
                        var all = map.__allMapPois || [];
                        for (i = 0; i < all.length; i++) {
                            var p = all[i];
                            if (!map.isPoiTypeVisible(p.t)) continue;
                            var oid = (p.ownerAllianceId != null && p.ownerAllianceId !== "") ? String(p.ownerAllianceId) : null;
                            pois.push({
                                type: "poi",
                                x: p.x,
                                y: p.y,
                                wx: p.wx,
                                wy: p.wy,
                                t: p.t,
                                l: parseInt(p.l, 10) || 0,
                                tn: map.getPoiTypeLabel(p.t),
                                an: map.__trimString(p.ownerAllianceName) || "Free",
                                rel: oid ? (relation[oid] || null) : null
                            });
                        }
                        pois.sort(function (a, c) { return a.l - c.l; });
                    }

                    this.__baseEls = bases;
                    this.__poiEls = pois;
                },

                /* ---------- drawing ---------- */

                __queueRender: function () {
                    if (this.__renderQueued) return;
                    this.__renderQueued = true;
                    var root = this;
                    var raf = window.requestAnimationFrame || function (cb) { return window.setTimeout(cb, 16); };
                    raf(function () {
                        root.__renderQueued = false;
                        root.__render();
                    });
                },

                __render: function () {
                    if (this.isRadarVisible || !this.ctx) return;
                    var ctx = this.ctx, dpr = this.__dpr;
                    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                    ctx.fillStyle = "#0b2833";
                    ctx.fillRect(0, 0, 500, 500);
                    this.__drawLayout(ctx);
                    this.__drawBases(ctx);
                    this.__drawPois(ctx);
                    if (this.scale > 1) this.__drawOverview(ctx);
                    this.__drawHover(ctx);
                },

                __drawLayout: function (ctx) {
                    var z = this.scale, ox = this.__ox, oy = this.__oy;
                    var cx = 250 * z + ox, cy = 250 * z + oy, circles = this.circles, i;

                    ctx.save();
                    ctx.strokeStyle = "#8ce9ef";
                    for (i = 0; i < circles.length; i++) {
                        ctx.globalAlpha = (i === 4) ? 0.9 : 0.4;
                        ctx.lineWidth = (i === 4) ? 1.5 : 1;
                        ctx.beginPath();
                        ctx.arc(cx, cy, circles[i] * z, 0, Math.PI * 2);
                        ctx.stroke();
                    }
                    ctx.globalAlpha = 0.3;
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    for (i = 0; i < 8; i++) {
                        var a = (Math.PI * i / 4) - Math.PI / 8;
                        ctx.moveTo(cx, cy);
                        ctx.lineTo(cx + circles[4] * z * Math.cos(a), cy + circles[4] * z * Math.sin(a));
                    }
                    ctx.stroke();
                    ctx.globalAlpha = 1;

                    var eg = cdccta_map.getInstance().__endGame || {};
                    var hubs = eg.hubs || [];
                    var hs = Math.max(4, Math.min(14, 2 + z * 1.4));
                    ctx.fillStyle = "rgba(170,214,118,0.55)";
                    ctx.strokeStyle = "#a5fe6a";
                    ctx.lineWidth = 1;
                    for (i = 0; i < hubs.length; i++) {
                        var hx = hubs[i][0] * z + ox, hy = hubs[i][1] * z + oy;
                        if (hx < -hs || hx > 500 + hs || hy < -hs || hy > 500 + hs) continue;
                        ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
                        ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
                    }
                    if (eg.fortress && eg.fortress.length === 2) {
                        ctx.beginPath();
                        ctx.arc(eg.fortress[0] * z + ox, eg.fortress[1] * z + oy, hs * 0.8, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.stroke();
                    }
                    ctx.restore();
                },

                __drawBases: function (ctx) {
                    var els = this.__baseEls || [], r = this.__baseRadius();
                    var z = this.scale, ox = this.__ox, oy = this.__oy, colors = this.__BASE_COLORS;

                    ctx.save();
                    ctx.lineWidth = 1;
                    ctx.strokeStyle = "rgba(0,0,0,0.75)";
                    for (var i = 0; i < els.length; i++) {
                        var e = els[i];
                        var sx = e.x * z + ox, sy = e.y * z + oy;
                        if (sx < -10 || sx > 510 || sy < -10 || sy > 510) continue;
                        var pal = colors[e.kind] || colors.enemy;
                        var c = pal[e.clr] || pal[0];
                        ctx.fillStyle = c[0];
                        ctx.beginPath();
                        ctx.arc(sx, sy, r, 0, Math.PI * 2);
                        ctx.fill();
                        if (r >= 3) ctx.stroke();
                    }
                    ctx.restore();
                },

                __drawCrystalCluster: function (ctx, size) {
                    var s = size;

                    ctx.beginPath();
                    ctx.moveTo(-s * 0.95, -s * 0.45);
                    ctx.lineTo(-s * 0.55, -s * 0.95);
                    ctx.lineTo(s * 0.55, -s * 0.95);
                    ctx.lineTo(s * 0.95, -s * 0.45);
                    ctx.lineTo(0, s * 1.00);
                    ctx.closePath();

                    ctx.fill();
                },

                __drawShield: function (ctx, size) {
                    ctx.beginPath();
                    ctx.moveTo(0, -size * 1.02);
                    ctx.lineTo(size * 0.84, -size * 0.54);
                    ctx.lineTo(size * 0.82, size * 0.06);
                    ctx.quadraticCurveTo(size * 0.82, size * 0.72, 0, size * 1.18);
                    ctx.quadraticCurveTo(-size * 0.82, size * 0.72, -size * 0.82, size * 0.06);
                    ctx.lineTo(-size * 0.84, -size * 0.54);
                    ctx.closePath();
                    ctx.fill();
                },

                __drawJet: function (ctx, size) {
                    ctx.beginPath();
                    ctx.moveTo(0, -size * 1.22);
                    ctx.lineTo(size * 0.12, -size * 0.82);
                    ctx.lineTo(size * 0.88, -size * 0.08);
                    ctx.lineTo(size * 0.88, size * 0.56);
                    ctx.lineTo(size * 0.24, size * 0.28);
                    ctx.lineTo(size * 0.2, size * 0.98);
                    ctx.lineTo(0, size * 0.76);
                    ctx.lineTo(-size * 0.2, size * 0.98);
                    ctx.lineTo(-size * 0.24, size * 0.28);
                    ctx.lineTo(-size * 0.88, size * 0.56);
                    ctx.lineTo(-size * 0.88, -size * 0.08);
                    ctx.lineTo(-size * 0.12, -size * 0.82);
                    ctx.closePath();
                    ctx.fill();

                    ctx.save();
                    ctx.globalCompositeOperation = "destination-out";
                    ctx.beginPath();
                    ctx.ellipse(0, -size * 0.54, size * 0.12, size * 0.2, 0, 0, Math.PI * 2, true);
                    ctx.fill();
                    ctx.restore();
                },

                __drawTank: function (ctx, size) {
                    var sy = size * 1.35;
                    ctx.beginPath();
                    ctx.moveTo(-size * 1.02, sy * 0.42);
                    ctx.lineTo(size * 0.84, sy * 0.42);
                    ctx.lineTo(size * 0.98, sy * 0.18);
                    ctx.lineTo(size * 0.96, -sy * 0.14);
                    ctx.lineTo(size * 0.86, -sy * 0.22);
                    ctx.lineTo(size * 0.24, -sy * 0.22);
                    ctx.lineTo(size * 0.18, -sy * 0.36);
                    ctx.lineTo(-size * 0.1, -sy * 0.52);
                    ctx.lineTo(-size * 0.42, -sy * 0.46);
                    ctx.lineTo(-size * 0.6, -sy * 0.34);
                    ctx.lineTo(-size * 0.86, -sy * 0.34);
                    ctx.lineTo(-size * 1.02, -sy * 0.18);
                    ctx.lineTo(-size * 1.02, -sy * 0.02);
                    ctx.lineTo(-size * 0.9, -sy * 0.02);
                    ctx.lineTo(-size * 0.9, sy * 0.12);
                    ctx.lineTo(-size * 1.12, sy * 0.12);
                    ctx.lineTo(-size * 1.12, sy * 0.24);
                    ctx.lineTo(-size * 1.02, sy * 0.24);
                    ctx.closePath();
                    ctx.fill();

                    ctx.beginPath();
                    ctx.rect(size * 0.12, -sy * 0.28, size * 1.16, sy * 0.12);
                    ctx.fill();
                },

                __drawInfantry: function (ctx, size) {
                    ctx.beginPath();
                    ctx.arc(0, -size * 0.9, size * 0.24, 0, Math.PI * 2, true);
                    ctx.fill();

                    ctx.beginPath();
                    ctx.moveTo(-size * 0.08, -size * 0.64);
                    ctx.lineTo(size * 0.18, -size * 0.64);
                    ctx.lineTo(size * 0.64, size * 0.08);
                    ctx.lineTo(size * 0.46, size * 0.2);
                    ctx.lineTo(size * 0.12, -size * 0.18);
                    ctx.lineTo(size * 0.1, size * 1.02);
                    ctx.lineTo(-size * 0.16, size * 1.02);
                    ctx.lineTo(-size * 0.22, size * 0.12);
                    ctx.lineTo(-size * 0.5, size * 1.12);
                    ctx.lineTo(-size * 0.74, size * 1.08);
                    ctx.lineTo(-size * 0.4, -size * 0.08);
                    ctx.lineTo(-size * 0.72, -size * 0.18);
                    ctx.lineTo(-size * 0.62, -size * 0.48);
                    ctx.closePath();
                    ctx.fill();

                    ctx.beginPath();
                    ctx.moveTo(-size * 0.62, -size * 0.32);
                    ctx.lineTo(size * 0.18, -size * 0.02);
                    ctx.lineTo(size * 0.88, size * 0.48);
                    ctx.lineTo(size * 0.82, size * 0.58);
                    ctx.lineTo(size * 0.08, size * 0.18);
                    ctx.lineTo(-size * 0.48, -size * 0.02);
                    ctx.closePath();
                    ctx.fill();
                },

                __drawLightning: function (ctx, size) {
                    ctx.beginPath();
                    ctx.moveTo(size * 0.02, -size * 1.16);
                    ctx.lineTo(-size * 0.26, -size * 0.3);
                    ctx.lineTo(size * 0.02, -size * 0.3);
                    ctx.lineTo(-size * 0.16, size * 1.1);
                    ctx.lineTo(size * 0.26, size * 0.1);
                    ctx.lineTo(0, size * 0.1);
                    ctx.lineTo(size * 0.24, -size * 1.16);
                    ctx.closePath();
                    ctx.fill();
                },

                __drawReactor: function (ctx, size) {
                    ctx.save();
                    ctx.lineWidth = Math.max(0.22, size * 0.18);
                    ctx.lineCap = "round";
                    ctx.beginPath();
                    ctx.arc(0, 0, size * 0.92, Math.PI * 0.22, Math.PI * 1.78, false);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.arc(0, 0, size * 0.92, -Math.PI * 0.78, Math.PI * 0.78, false);
                    ctx.stroke();
                    ctx.restore();

                    ctx.save();
                    ctx.scale(3.10, 1);   // widen bolt only
                    this.__drawLightning(ctx, size * 0.84);
                    ctx.restore();
                },

                /*
                 * Original POI icons (shapes, colors, level text), drawn at a fixed on-screen size.
                 */
                __drawPois: function (ctx) {
                    var els = this.__poiEls || [];
                    var z = this.scale, ox = this.__ox, oy = this.__oy;
                    var size = this.__poiIconSize(), lim = size * 1.6;
                    var showLvl = z >= 2;

                    var iconColors = { 2: "#11bf16", 3: "#29a5ff", 4: "#1d27f0", 5: "#e85a0c", 6: "#9230c8", 7: "#e7df00", 8: "#ec55b2" };
                    var textColors = { 2: "#ffffff", 3: "#ffffff", 4: "#ffffff", 5: "#ffffff", 6: "#ffffff", 7: "#3d3200", 8: "#ffffff" };
                    var textStrokeColors = {
                        2: "rgba(0,0,0,0.85)", 3: "rgba(0,0,0,0.85)", 4: "rgba(0,0,0,0.85)", 5: "rgba(0,0,0,0.85)",
                        6: "rgba(0,0,0,0.85)", 7: "rgba(255,255,255,0.95)", 8: "rgba(0,0,0,0.85)"
                    };
                    var textOffsets = { 2: 0.04, 3: 0.04, 4: 0, 5: 0.05, 6: 0.01, 7: 0.02, 8: 0.02 };
                    var fontPx = Math.max(9, Math.round(size * 0.95));

                    for (var i = 0; i < els.length; i++) {
                        var e = els[i], type = e.t;
                        var sx = e.x * z + ox, sy = e.y * z + oy;
                        if (sx < -lim || sx > 500 + lim || sy < -lim || sy > 500 + lim) continue;

                        ctx.save();
                        ctx.translate(sx, sy);
                        ctx.fillStyle = iconColors[type] || "#aaaaaa";
                        ctx.strokeStyle = iconColors[type] || "#aaaaaa";
                        ctx.lineJoin = "round";
                        ctx.lineCap = "round";

                        switch (type) {
                            case 2:
                            case 3:
                                this.__drawCrystalCluster(ctx, size * 0.82);
                                break;
                            case 4:
                                this.__drawReactor(ctx, size * 0.84);
                                break;
                            case 5:
                                this.__drawInfantry(ctx, size * 0.86);
                                break;
                            case 6:
                                this.__drawTank(ctx, size * 0.84);
                                break;
                            case 7:
                                this.__drawJet(ctx, size * 0.88);
                                break;
                            case 8:
                                this.__drawShield(ctx, size * 0.88);
                                break;
                            default:
                                ctx.beginPath();
                                ctx.arc(0, 0, size * 0.8, 0, Math.PI * 2, true);
                                ctx.fill();
                                break;
                        }

                        if (showLvl && e.l != null && e.l !== "") {
                            ctx.fillStyle = textColors[type] || "#ffffff";
                            ctx.strokeStyle = textStrokeColors[type] || "rgba(0,0,0,0.85)";
                            ctx.lineWidth = 2.5;
                            ctx.font = "bold " + fontPx + "px Arial";
                            ctx.textAlign = "center";
                            ctx.textBaseline = "middle";
                            var off = (textOffsets[type] || 0) * size;
                            ctx.strokeText(String(e.l), 0, off);
                            ctx.fillText(String(e.l), 0, off);
                        }
                        ctx.restore();
                    }
                },

                __drawOverview: function (ctx) {
                    var o = this.__OV, k = o.s / 500, z = this.scale;
                    var types = cdccta_map.getInstance().getPoiTypes();
                    var i, e;

                    ctx.save();
                    ctx.fillStyle = "rgba(4,16,22,0.9)";
                    ctx.fillRect(o.x, o.y, o.s, o.s);
                    ctx.beginPath();
                    ctx.rect(o.x, o.y, o.s, o.s);
                    ctx.clip();

                    ctx.strokeStyle = "rgba(140,233,239,0.6)";
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.arc(o.x + 250 * k, o.y + 250 * k, 242 * k, 0, Math.PI * 2);
                    ctx.stroke();

                    var pois = this.__poiEls || [];
                    for (i = 0; i < pois.length; i++) {
                        e = pois[i];
                        ctx.fillStyle = (types[e.t] && types[e.t].color) || "#aaaaaa";
                        ctx.fillRect(o.x + e.x * k - 0.75, o.y + e.y * k - 0.75, 1.5, 1.5);
                    }
                    var bases = this.__baseEls || [];
                    for (i = 0; i < bases.length; i++) {
                        e = bases[i];
                        ctx.fillStyle = (e.kind === "owner") ? "#ffc48b" : "rgba(220,235,240,0.7)";
                        ctx.fillRect(o.x + e.x * k - 0.75, o.y + e.y * k - 0.75, 1.5, 1.5);
                    }

                    ctx.strokeStyle = "#ffe50e";
                    ctx.lineWidth = 1.5;
                    ctx.strokeRect(o.x + (-this.__ox / z) * k, o.y + (-this.__oy / z) * k, (500 / z) * k, (500 / z) * k);

                    ctx.fillStyle = "#8ce9ef";
                    ctx.font = "bold 10px Arial";
                    ctx.textAlign = "right";
                    ctx.textBaseline = "top";
                    ctx.fillText("x" + z, o.x + o.s - 4, o.y + 3);
                    ctx.restore();

                    ctx.strokeStyle = "rgba(140,233,239,0.7)";
                    ctx.lineWidth = 1;
                    ctx.strokeRect(o.x + 0.5, o.y + 0.5, o.s - 1, o.s - 1);
                },

                __drawHover: function (ctx) {
                    var h = this.__hover;
                    if (!h) return;
                    var z = this.scale;
                    var sx = h.x * z + this.__ox, sy = h.y * z + this.__oy;
                    var rr = ((h.type === "poi") ? this.__poiHitRadius() : this.__baseRadius()) + 4;

                    var l1, l2;
                    if (h.type === "poi") {
                        l1 = h.tn + "  -  Level " + h.l;
                        l2 = h.an + "   " + h.wx + ":" + h.wy;
                    } else {
                        l1 = h.pn + "  -  " + h.bn;
                        l2 = h.an + "   " + h.wx + ":" + h.wy;
                    }

                    ctx.save();
                    ctx.strokeStyle = "#ffe50e";
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(sx, sy, rr, 0, Math.PI * 2);
                    ctx.stroke();

                    ctx.font = "bold 12px Arial";
                    var w1 = ctx.measureText(l1).width;
                    ctx.font = "11px Arial";
                    var w2 = ctx.measureText(l2).width;
                    var w = Math.ceil(Math.max(w1, w2)) + 14, hgt = 38;
                    var tx = sx + rr + 8, ty = sy - hgt / 2;
                    if (tx + w > 496) tx = sx - rr - 8 - w;
                    tx = Math.max(4, tx);
                    ty = Math.max(4, Math.min(500 - hgt - 4, ty));

                    ctx.fillStyle = "rgba(5,18,24,0.94)";
                    ctx.fillRect(tx, ty, w, hgt);
                    ctx.strokeStyle = "rgba(140,233,239,0.75)";
                    ctx.lineWidth = 1;
                    ctx.strokeRect(tx + 0.5, ty + 0.5, w - 1, hgt - 1);

                    ctx.textAlign = "left";
                    ctx.textBaseline = "top";
                    ctx.font = "bold 12px Arial";
                    ctx.fillStyle = "#ffffff";
                    ctx.fillText(l1, tx + 7, ty + 5);
                    ctx.font = "11px Arial";
                    ctx.fillStyle = "#c7d7dc";
                    ctx.fillText(l2, tx + 7, ty + 21);
                    ctx.restore();
                },

                /* ---------- mouse ---------- */

                /* Nearest marker under the cursor, in screen pixels. */
                __hitTest: function (sx, sy) {
                    var z = this.scale, ox = this.__ox, oy = this.__oy;
                    var best = null, bestD = Infinity, i, e, dx, dy, d2;

                    var pr = this.__poiHitRadius() + 2, pr2 = pr * pr;
                    var pois = this.__poiEls || [];
                    for (i = 0; i < pois.length; i++) {
                        e = pois[i];
                        dx = e.x * z + ox - sx;
                        dy = e.y * z + oy - sy;
                        d2 = dx * dx + dy * dy;
                        if (d2 <= pr2 && d2 <= bestD) {
                            best = e;
                            bestD = d2;
                        }
                    }

                    var br = this.__baseRadius() + 3, br2 = br * br;
                    var bases = this.__baseEls || [];
                    for (i = 0; i < bases.length; i++) {
                        e = bases[i];
                        dx = e.x * z + ox - sx;
                        dy = e.y * z + oy - sy;
                        d2 = dx * dx + dy * dy;
                        if (d2 <= br2 && d2 < bestD) {
                            best = e;
                            bestD = d2;
                        }
                    }
                    return best;
                },

                __setHover: function (el) {
                    if (el === this.__hover) return;
                    this.__hover = el;
                    this.__updateInfo(el);
                    this.__queueRender();
                },

                __onHover: function (e) {
                    var p = this.__eventPos(e);
                    var w = this.__screenToWorld(p[0], p[1]);
                    this.__pointerX = w[0];
                    this.__pointerY = w[1];
                    this.coordsField.setValue(w[0] + ":" + w[1]);
                    if (this.inProgress || this.__inOverview(p[0], p[1])) {
                        this.__setHover(null);
                        return;
                    }
                    this.__setHover(this.__hitTest(p[0], p[1]));
                },

                __onMapClick: function (sx, sy) {
                    if (this.inProgress) return;
                    var hit = this.__hitTest(sx, sy);
                    var w = this.__screenToWorld(sx, sy);
                    var tx = hit ? hit.wx : w[0];
                    var ty = hit ? hit.wy : w[1];
                    this.__pointerX = tx;
                    this.__pointerY = ty;
                    webfrontend.gui.UtilView.centerCoordinatesOnRegionViewWindow(tx, ty);
                    cdccta_map.getInstance().__beginPoiRescanAfterMapClick();
                },

                /*
                 * Drag pans the view, a click (under 5px of movement) centers the game view there,
                 * wheel zooms around the cursor, and a click on the overview jumps there.
                 */
                __bindMouse: function (canvas) {
                    var root = this;

                    canvas.addEventListener("mousedown", function (e) {
                        if (e.button !== 0 || root.inProgress) return;
                        e.preventDefault();
                        var p = root.__eventPos(e);
                        if (root.__inOverview(p[0], p[1])) {
                            root.__overviewJump(p[0], p[1]);
                            root.__drag = null;
                            return;
                        }
                        root.__drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, sx: p[0], sy: p[1], moved: false };
                    }, false);

                    window.addEventListener("mousemove", function (e) {
                        var d = root.__drag;
                        if (!d) return;
                        if (!d.moved && (Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0)) > 4) {
                            d.moved = true;
                            root.__setHover(null);
                        }
                        if (d.moved && root.scale > 1) {
                            root.__ox += e.clientX - d.x;
                            root.__oy += e.clientY - d.y;
                            root.__clampView();
                            root.__queueRender();
                        }
                        d.x = e.clientX;
                        d.y = e.clientY;
                    }, false);

                    window.addEventListener("mouseup", function () {
                        var d = root.__drag;
                        if (!d) return;
                        root.__drag = null;
                        if (!d.moved) root.__onMapClick(d.sx, d.sy);
                    }, false);

                    canvas.addEventListener("mousemove", function (e) {
                        if (root.__drag && root.__drag.moved) return;
                        root.__onHover(e);
                    }, false);

                    canvas.addEventListener("mouseleave", function () {
                        if (root.__drag) return;
                        root.__setHover(null);
                        root.coordsField.setValue("");
                    }, false);

                    canvas.addEventListener("wheel", function (e) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (root.inProgress || !e.deltaY) return;
                        var now = Date.now();
                        if (now - root.__lastWheel < 90) return;
                        root.__lastWheel = now;
                        var p = root.__eventPos(e);
                        root.__setZoom(root.__zi + (e.deltaY < 0 ? 1 : -1), p[0], p[1]);
                    }, { passive: false });
                },

                /* ---------- loading animation ---------- */

                __startRadarScan: function () {
                    this.isRadarVisible = true;
                    if (this.__interval) clearInterval(this.__interval);
                    var FRAMES = 20, RINGS = 6, root = this, frame = 0;
                    var ring = 400 / (2 * RINGS + 1);
                    var rmax = ring / 2 + ring + (RINGS - 1) * ring;

                    this.__interval = setInterval(function () {
                        var ctx = root.ctx;
                        ctx.setTransform(root.__dpr, 0, 0, root.__dpr, 0, 0);
                        ctx.fillStyle = "#0b2833";
                        ctx.fillRect(0, 0, 500, 500);
                        root.__drawLayout(ctx);
                        for (var n = 0; n < RINGS; n++) {
                            var radius = ring / 2 + (frame / FRAMES) * ring + n * ring;
                            var alpha = Math.max(0, (rmax - radius) / rmax) * 0.6;
                            ctx.beginPath();
                            ctx.fillStyle = "rgba(92,178,112," + alpha + ")";
                            ctx.arc(250, 250, radius, 0, Math.PI * 2);
                            ctx.fill();
                        }
                        ctx.beginPath();
                        ctx.fillStyle = "rgb(100,194,122)";
                        ctx.arc(250, 250, ring / 2, 0, Math.PI * 2);
                        ctx.fill();
                        frame = (frame + 1) % FRAMES;
                    }, 1000 / FRAMES);
                },

                __stopRadarScan: function () {
                    if (!this.isRadarVisible) return;
                    clearInterval(this.__interval);
                    this.__interval = null;
                    this.isRadarVisible = false;
                    this.__enablePanel();
                },

                __disablePanel: function () {
                    this.inProgress = true;
                    for (var i = 0; i < this.panel.length; i++) this.panel[i].setEnabled(false);
                },

                __enablePanel: function () {
                    this.inProgress = false;
                    for (var i = 0; i < this.panel.length; i++) this.panel[i].setEnabled(true);
                    this.__updateZoomButtons();
                },

                __createIcon: function (color, width, height) {
                    var canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;
                    var ctx = canvas.getContext("2d");
                    ctx.fillStyle = color;
                    ctx.fillRect(0, 0, width, height);
                    return canvas.toDataURL("image/png");
                },

                __updateList: function () {
                    var dm = this.__displayM;
                    this.__selectedA = null;
                    this.allianceList.removeAll();
                    var d = this.receivedData, root = this;
                    var colors = {
                        "enemy": ["#ff807d", "#a93939", "#739bf5", "#c26b89"],
                        "ally": ["#3bbe5d", "#c4d663", "#73f5ed", "#169f16"],
                        "nap": ["#ffffff"],
                        "selected": ["#ffe50e"],
                        "alliance": ["#75b7d9"],
                        "owner": ["#ffc48b"]
                    };
                    if (d) {
                        for (var i = 0; i < d.length; i++) {
                            var name = d[i][0].name, type = d[i][1], aid = d[i][0].id, clr = d[i][2];
                            if ((dm === "all") || (dm === "selected") || type === "alliance") {
                                var color = (colors[type] && colors[type][clr]) || "#aaaaaa";
                                var li = new qx.ui.form.ListItem(name, root.__createIcon(color, 10, 10), aid);
                                li.setToolTip(new qx.ui.tooltip.ToolTip(name + " - " + type, root.__createIcon(color, 15, 15)));
                                this.allianceList.add(li);
                                if (dm !== "all" && dm !== "selected") break;
                            }
                        }
                    }
                    this.__updatePoiSummary();
                    this.__updateAllPoiButton();
                },

                /*
                 * Full refresh: rebuild the drawable lists from data, then repaint.
                 * Pan / zoom / hover only repaint (__queueRender), they do not rebuild.
                 */
                drawCanvas: function () {
                    this.__stopRadarScan();
                    this.__rebuildElements();

                    var h = this.__hover;
                    if (h) {
                        var list = (h.type === "poi") ? this.__poiEls : this.__baseEls, found = null;
                        for (var i = 0; i < list.length; i++) {
                            if (list[i].wx === h.wx && list[i].wy === h.wy) {
                                found = list[i];
                                break;
                            }
                        }
                        this.__hover = found;
                        if (!found) this.__updateInfo(null);
                    }

                    this.__updateZoomButtons();
                    this.__render();
                },

                /* Back to x1 and show the loading animation. */
                resetMap: function () {
                    this.scale = 1;
                    this.__zi = 0;
                    this.__ox = 0;
                    this.__oy = 0;
                    this.__hover = null;
                    this.__disablePanel();
                    this.__startRadarScan();
                },

                open: function () {
                    var app = qx.core.Init.getApplication();
                    var mainOverlay = app.getMainOverlay();

                    this.setWidth(mainOverlay.getWidth());
                    this.setMaxWidth(mainOverlay.getMaxWidth());
                    this.setHeight(mainOverlay.getHeight());
                    this.setMaxHeight(mainOverlay.getMaxHeight());

                    this.__updateAllPoiButton();
                    this.__updatePoiSummary();

                    app.getDesktop().add(this, {
                        left: mainOverlay.getBounds().left,
                        top: mainOverlay.getBounds().top
                    });
                },

                _onClose: function () {
                    var opt = cdccta_map.options.getInstance();
                    var poiopt = cdccta_map.poioptions.getInstance();
                    var poiexport = cdccta_map.poiexport.getInstance();
                    var app = qx.core.Init.getApplication();
                    this.__drag = null;
                    this.__hover = null;
                    app.getDesktop().remove(this);
                    if (opt.isSeeable()) opt.close();
                    if (poiopt.isSeeable()) poiopt.close();
                    if (poiexport.isSeeable()) poiexport.close();
                    cdccta_map.getInstance().__stopPoiWatcher();
                },

                _onResize: function () {
                    var windowWidth = window.innerWidth - 10;
                    var width = this.getWidth();
                    var offsetLeft = (windowWidth - width) / 2;

                    this.setDomLeft(offsetLeft);

                    var opt = cdccta_map.options.getInstance();
                    if (opt.isSeeable()) opt.setDomLeft(offsetLeft + width + 5);

                    var poiopt = cdccta_map.poioptions.getInstance();
                    if (poiopt.isSeeable()) poiopt.positionNextToMainWindow();

                    var poiexport = cdccta_map.poiexport.getInstance();
                    if (poiexport.isSeeable()) poiexport.positionNextToMainWindow();
                }
            }
        });
        qx.Class.define("cdccta_map.options", {
            type: "singleton",
            extend: webfrontend.gui.CustomWindow,

            /*
             * Entry point for the singleton.
             * Wait until world/endgame data is available, then initialize the script UI.
             */
            construct: function () {
                try {
                    this.base(arguments);
                    this.setLayout(new qx.ui.layout.VBox(10));
                    this.set({
                        width: 200,
                        height: 500,
                        showMinimize: true,
                        showMaximize: true,
                        alwaysOnTop: true,
                        caption: "Alliances Shown on Map"
                    });

                    this.__getAlliances();

                    var root = this;

                    var searchBox = new qx.ui.form.TextField().set({
                        placeholder: "Search..."
                    });
                    var list = new qx.ui.form.List().set({
                        height: 80
                    });
                    var editList = new qx.ui.form.List().set({
                        height: 160,
                        selectionMode: "additive"
                    });

                    var radioButtons = [
                        ["Enemy", "enemy"],
                        ["Ally", "ally"],
                        ["NAP", "nap"]
                    ];
                    var radioGroup = new qx.ui.form.RadioGroup().set({
                        allowEmptySelection: true
                    });
                    var radioGroupC = new qx.ui.container.Composite(new qx.ui.layout.HBox(10));
                    radioGroupC.setTextColor("#aaaaaa");
                    for (var i = 0; i < radioButtons.length; i++) {
                        var radioButton = new qx.ui.form.RadioButton(radioButtons[i][0]);
                        radioButton.setModel(radioButtons[i][1]);
                        radioButton.setGroup(radioGroup);
                        radioGroupC.add(radioButton);
                    }

                    var colors = root.__colors;
                    var colorSelectBox = new qx.ui.form.SelectBox().set({
                        height: 28
                    });
                    var addColors = function (type) {
                        colorSelectBox.removeAll();
                        for (var j = 0; j < colors[type].length; j++) {
                            var src = root.__createIcon(colors[type][j], 60, 15);
                            var listItem = new qx.ui.form.ListItem(null, src, j);
                            colorSelectBox.add(listItem);
                        }
                    };
                    addColors("enemy");

                    var addButton = new qx.ui.form.Button("Add").set({
                        enabled: false,
                        width: 85,
                        toolTipText: "Maximum allowed number of alliances is 8."
                    });
                    var removeButton = new qx.ui.form.Button("Remove").set({
                        enabled: false,
                        width: 85
                    });
                    var applyButton = new qx.ui.form.Button("Apply").set({
                        enabled: false
                    });
                    var defaultsButton = new qx.ui.form.Button("Defaults").set({
                        enabled: false,
                        width: 85
                    });
                    var saveButton = new qx.ui.form.Button("Save").set({
                        enabled: false,
                        width: 85
                    });

                    var hbox1 = new qx.ui.container.Composite(new qx.ui.layout.HBox(10));
                    var hbox2 = new qx.ui.container.Composite(new qx.ui.layout.HBox(10));

                    hbox1.add(addButton);
                    hbox1.add(removeButton);

                    hbox2.add(saveButton);
                    hbox2.add(defaultsButton);

                    this.searchBox = searchBox;
                    this.list = list;
                    this.editList = editList;
                    this.radioGroup = radioGroup;
                    this.colorSelectBox = colorSelectBox;
                    this.addButton = addButton;
                    this.removeButton = removeButton;
                    this.saveButton = saveButton;
                    this.defaultsButton = defaultsButton;
                    this.applyButton = applyButton;

                    this.add(searchBox);
                    this.add(list);
                    this.add(editList);
                    this.add(radioGroupC);
                    this.add(colorSelectBox);
                    this.add(hbox1);
                    this.add(hbox2);
                    this.add(applyButton);

                    this.addListener("appear", function () {
                        var cont = cdccta_map.container.getInstance();
                        var bounds = cont.getBounds(),
                            left = bounds.left,
                            top = bounds.top,
                            width = bounds.width,
                            height = bounds.height;
                        searchBox.setValue("");
                        list.removeAll();
                        addButton.setEnabled(false);
                        removeButton.setEnabled(false);
                        applyButton.setEnabled(false);
                        radioGroup.setSelection([radioGroup.getSelectables()[0]]);
                        colorSelectBox.setSelection([colorSelectBox.getSelectables()[0]]);
                        this.__updateList();
                        this.__checkDefaults();
                        this.__checkSavedSettings();
                        this.setUserBounds(left + width + 5, top, 200, height);
                    }, this);

                    searchBox.addListener("keyup", this.__searchAlliances, this);

                    radioGroup.addListener("changeSelection", function (e) {
                        if (e.getData()[0]) addColors(e.getData()[0].getModel());
                    }, this);

                    list.addListener("changeSelection", function (e) {
                        if (!e.getData()[0]) return;
                        var items = this.__items,
                            aid = e.getData()[0].getModel();
                        if (!items) {
                            addButton.setEnabled(true);
                            return;
                        }
                        (((items != null) && (items.indexOf(aid) > -1)) || (items.length > 8)) ? addButton.setEnabled(false) : addButton.setEnabled(true);
                    }, this);

                    editList.addListener("changeSelection", function () {
                        var selection = (editList.isSelectionEmpty()) ? null : editList.getSelection();
                        var ownAlliance = cdccta_map.getInstance().__allianceName;
                        if (selection == null || (selection.length === 1 && selection[0].getModel().name === ownAlliance)) removeButton.setEnabled(false);
                        else removeButton.setEnabled(true);
                    }, this);

                    addButton.addListener("execute", function () {
                        var aid = list.getSelection()[0].getModel(),
                            name = list.getSelection()[0].getLabel(),
                            type = radioGroup.getSelection()[0].getModel(),
                            color = colorSelectBox.getSelection()[0].getModel();

                        var li = new qx.ui.form.ListItem(name + " - " + type, root.__createIcon(colors[type][color], 15, 15), {
                            "aid": aid,
                            "type": type,
                            "name": name,
                            "color": color
                        });
                        editList.add(li);
                        list.resetSelection();
                        addButton.setEnabled(false);
                        root.__updateItems();
                    }, this);

                    removeButton.addListener("execute", function () {
                        var selection = (editList.isSelectionEmpty()) ? null : editList.getSelection();
                        var ownAlliance = cdccta_map.getInstance().__allianceName;
                        if (selection != null) {
                            for (var i = selection.length - 1; i > -1; i--) {
                                if (selection[i].getModel().name !== ownAlliance) editList.remove(selection[i]);
                            }
                            root.__updateItems();
                            editList.resetSelection();
                        }
                    }, this);

                    applyButton.addListener("execute", this.__applyChanges, this);
                    defaultsButton.addListener("execute", this.__setDefaults, this);
                    saveButton.addListener("execute", this.__saveSettings, this);

                } catch (e) {
                    console.log(e.toString());
                }
                console.log("Options Panel creation completed");
            },

            members: {
                __data: null,
                searchBox: null,
                list: null,
                editList: null,
                radioGroup: null,
                colorSelectBox: null,
                addButton: null,
                removeButton: null,
                saveButton: null,
                applyButton: null,
                defaultsButton: null,
                __items: null,
                __colors: {
                    "enemy": ["#ff807d", "#a93939", "#739bf5", "#c26b89"],
                    "ally": ["#3bbe5d", "#c4d663", "#73f5ed", "#169f16"],
                    "nap": ["#ffffff"],
                    "selected": ["#ffe50e"],
                    "alliance": ["#75b7d9"],
                    "owner": ["#ffc48b"]
                },

                __getAlliances: function () {
                    var root = this;
                    ClientLib.Net.CommunicationManager.GetInstance().SendSimpleCommand("RankingGetData", {
                        firstIndex: 0,
                        lastIndex: 3000,
                        ascending: true,
                        view: 1,
                        rankingType: 0,
                        sortColumn: 2
                    },
                                                                                       phe.cnc.Util.createEventDelegate(ClientLib.Net.CommandResult, this, function (context, data) {
                        if (data.a != null) {
                            var arr = [];
                            for (var i = 0; i < data.a.length; i++) arr[i] = [data.a[i].an, data.a[i].a];
                            root.__data = arr;
                        }
                    }), null);
                },

                __createIcon: function (color, width, height) {
                    var canvas = document.createElement("canvas");
                    canvas.width = width;
                    canvas.height = height;

                    var ctx = canvas.getContext("2d");
                    ctx.beginPath();
                    ctx.rect(0, 0, width, height);
                    ctx.fillStyle = color;
                    ctx.fill();
                    ctx.closePath();

                    return canvas.toDataURL("image/png");
                },

                __updateList: function () {
                    var map = cdccta_map.getInstance();
                    var selectedItems = [],
                        list = this.editList,
                        root = this;
                    var alliancesList = (map.__selectedAlliances == null) ? map.__defaultAlliances : map.__selectedAlliances;
                    if (!alliancesList) return;
                    var colors = this.__colors;
                    list.removeAll();

                    alliancesList.map(function (a) {
                        var aid = a[0],
                            at = a[1],
                            an = a[2],
                            c = a[3];
                        var li = new qx.ui.form.ListItem(an + " - " + at, root.__createIcon(colors[at][c], 15, 15), {
                            "aid": aid,
                            "type": at,
                            "name": an,
                            "color": c
                        });
                        list.add(li);
                        selectedItems.push(aid);
                    });
                    this.__items = selectedItems;
                },

                __setDefaults: function () {
                    var map = cdccta_map.getInstance();
                    var selectedItems = [],
                        list = this.editList,
                        root = this,
                        colors = this.__colors;
                    var alliancesList = map.__defaultAlliances;
                    list.removeAll();

                    alliancesList.map(function (a) {
                        var aid = a[0],
                            at = a[1],
                            an = a[2],
                            c = a[3];
                        var li = new qx.ui.form.ListItem(an + " - " + at, root.__createIcon(colors[at][c], 15, 15), {
                            "aid": aid,
                            "type": at,
                            "name": an,
                            "color": c
                        });
                        list.add(li);
                        selectedItems.push(aid);
                    });
                    this.__items = selectedItems;
                    this.__currentListModified();
                    this.defaultsButton.setEnabled(false);
                },

                /*
                 * Filter the alliance picker by prefix text.
                 */
                __searchAlliances: function () {
                    var str = this.searchBox.getValue(),
                        data = this.__data,
                        list = this.list;
                    list.removeAll();
                    if (!data || (str === "")) return;

                    data.map(function (x) {
                        var patt = new RegExp("^" + str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ".+$", "i");
                        if (patt.test(x[0])) {
                            var listItem = new qx.ui.form.ListItem(x[0], null, x[1]);
                            list.add(listItem);
                        }
                    });
                },

                __updateItems: function () {
                    var items = [],
                        listItems = this.editList.getSelectables();
                    for (var i = 0; i < listItems.length; i++) items.push(listItems[i].getModel().aid);
                    this.__items = items;
                    this.__checkSavedSettings();
                    this.__currentListModified();
                },

                /*
                 * Commit the selected alliance list back to the main map and trigger a redraw.
                 */
                __applyChanges: function () {
                    var selectedAlliances = [],
                        listItems = this.editList.getSelectables();
                    for (var i = 0; i < listItems.length; i++) {
                        var model = listItems[i].getModel(),
                            aid = model.aid,
                            type = model.type,
                            name = model.name,
                            color = model.color;
                        selectedAlliances.push([aid, type, name, color]);
                    }
                    cdccta_map.getInstance().__selectedAlliances = selectedAlliances;
                    cdccta_map.container.getInstance().resetMap();
                    cdccta_map.getInstance().getData();
                    this.close();
                },

                /*
                 * Persist the current alliance selection into localStorage.
                 */
                __saveSettings: function () {
                    if (typeof Storage === "undefined") return;

                    var selectedAlliances = [],
                        listItems = this.editList.getSelectables();
                    for (var i = 0; i < listItems.length; i++) {
                        var model = listItems[i].getModel(),
                            aid = model.aid,
                            type = model.type,
                            name = model.name,
                            color = model.color;
                        selectedAlliances.push([aid, type, name, color]);
                    }

                    localStorage.cdccta_map_settings = JSON.stringify(selectedAlliances);
                    this.saveButton.setEnabled(false);
                },

                __checkSavedSettings: function () {
                    if (typeof Storage === "undefined") return;
                    var original = null;
                    try {
                        original = (localStorage.cdccta_map_settings) ? JSON.parse(localStorage.cdccta_map_settings) : null;
                    } catch (eParse) {
                        original = null;
                    }
                    var items = this.__items;
                    var changed = false;
                    if (!items) return;
                    if ((items != null) && (original != null) && (items.length !== original.length)) changed = true;
                    if ((items != null) && (original != null) && (items.length === original.length)) {
                        original.map(function (x) {
                            if (items.indexOf(x[0]) < 0) changed = true;
                        });
                    }
                    ((original === null) || changed) ? this.saveButton.setEnabled(true) : this.saveButton.setEnabled(false);
                },

                __checkDefaults: function () {
                    var defaults = cdccta_map.getInstance().__defaultAlliances,
                        items = this.__items,
                        changed = false;
                    if (!defaults) return;
                    if ((items != null) && (defaults != null) && (items.length !== defaults.length)) changed = true;
                    if ((items != null) && (defaults != null) && (items.length === defaults.length)) {
                        defaults.map(function (x) {
                            if (items.indexOf(x[0]) < 0) changed = true;
                        });
                    }
                    (changed) ? this.defaultsButton.setEnabled(true) : this.defaultsButton.setEnabled(false);
                },

                __currentListModified: function () {
                    var map = cdccta_map.getInstance(),
                        current = (map.__selectedAlliances == null) ? map.__defaultAlliances : map.__selectedAlliances;
                    var items = this.__items,
                        changed = false;
                    if (!current || !items) {
                        this.applyButton.setEnabled(true);
                        return;
                    }
                    current.map(function (x) {
                        if (items.indexOf(x[0]) < 0) changed = true;
                    });
                    (items.length !== current.length) || (changed === true) ? this.applyButton.setEnabled(true) : this.applyButton.setEnabled(false);
                }
            }
        });

        qx.Class.define("cdccta_map.poiexport", {
            type: "singleton",
            extend: webfrontend.gui.CustomWindow,

            construct: function () {
                try {
                    this.base(arguments);
                    this.setLayout(new qx.ui.layout.VBox(8));
                    this.set({
                        width: 320,
                        height: 720,
                        showMinimize: true,
                        showMaximize: true,
                        alwaysOnTop: true,
                        caption: "Export POI Information"
                    });

                    var contentScroll = new qx.ui.container.Scroll().set({
                        allowStretchX: true,
                        allowStretchY: true
                    });
                    var content = new qx.ui.container.Composite(new qx.ui.layout.VBox(8)).set({
                        padding: 4,
                        width: 290
                    });
                    contentScroll.add(content);
                    this.add(contentScroll, { flex: 1 });

                    var typesLabel = new qx.ui.basic.Label("POI Type");
                    typesLabel.setTextColor("#ffffff");
                    content.add(typesLabel);

                    var typeScroll = new qx.ui.container.Scroll().set({
                        width: 280,
                        height: 150
                    });
                    var typeBox = new qx.ui.container.Composite(new qx.ui.layout.VBox(4));
                    typeScroll.add(typeBox);
                    content.add(typeScroll);

                    var checks = {};
                    var map = cdccta_map.getInstance();
                    var types = map.getPoiTypes();
                    var typeIds = [];
                    for (var t in types) typeIds.push(parseInt(t, 10));
                    typeIds.sort(function (a, b) { return a - b; });

                    for (var i = 0; i < typeIds.length; i++) {
                        var typeId = typeIds[i];
                        var cb = new qx.ui.form.CheckBox(types[typeId].label);
                        cb.setTextColor("#ffffff");
                        try { cb.getChildControl("label").setTextColor("#ffffff"); } catch (e0) {}
                        cb.setModel(String(typeId));
                        checks[String(typeId)] = cb;
                        typeBox.add(cb);
                    }

                    var typeBtnRow = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
                    var btnAllTypes = new qx.ui.form.Button("All Types");
                    var btnNoTypes = new qx.ui.form.Button("Clear Types");
                    typeBtnRow.add(btnAllTypes);
                    typeBtnRow.add(btnNoTypes);
                    content.add(typeBtnRow);

                    var minLevelLabel = new qx.ui.basic.Label("Minimum Level");
                    minLevelLabel.setTextColor("#ffffff");
                    content.add(minLevelLabel);

                    var minLevelField = new qx.ui.form.TextField("12").set({
                        width: 120,
                        maxLength: 3,
                        filter: /[0-9]/
                    });
                    content.add(minLevelField);

                    var maxLevelLabel = new qx.ui.basic.Label("Maximum Level");
                    maxLevelLabel.setTextColor("#ffffff");
                    content.add(maxLevelLabel);

                    var maxLevelField = new qx.ui.form.TextField("").set({
                        width: 120,
                        maxLength: 3,
                        filter: /[0-9]/
                    });
                    content.add(maxLevelField);

                    var allianceLabel = new qx.ui.basic.Label("Alliance (Top 10 Ranked)");
                    allianceLabel.setTextColor("#ffffff");
                    content.add(allianceLabel);

                    var allianceScroll = new qx.ui.container.Scroll().set({
                        width: 280,
                        height: 120
                    });
                    var allianceBox = new qx.ui.container.Composite(new qx.ui.layout.VBox(4));
                    allianceScroll.add(allianceBox);
                    content.add(allianceScroll);

                    var allianceHint = new qx.ui.basic.Label("Leave all unchecked to include all alliances.").set({
                        rich: true,
                        wrap: true,
                        textColor: "#c7d7dc"
                    });
                    content.add(allianceHint);

                    var allianceBtnRow = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
                    var btnAllAlliances = new qx.ui.form.Button("Top 10");
                    var btnClearAlliances = new qx.ui.form.Button("Clear Alliances");
                    allianceBtnRow.add(btnAllAlliances);
                    allianceBtnRow.add(btnClearAlliances);
                    content.add(allianceBtnRow);

                    var statusLabel = new qx.ui.basic.Label("").set({
                        rich: true,
                        wrap: true,
                        textColor: "#c7d7dc"
                    });
                    content.add(statusLabel);

                    var exportBtn = new qx.ui.form.Button("Download CSV");
                    content.add(exportBtn);

                    var exportInfoLabel = new qx.ui.form.TextArea(
                        "Alliance filtering for export POI uses cached POI ownership data\n" +
                        "If selected alliances returns empty, scan/cache more POIs by clicking on empty spaces on PvP Map\n\n" +
                        "If you wish to hard reset the POI cache, open Chrome console (F12) and paste the following code, then press Enter:\n\n" +
                        'localStorage.removeItem("cdccta_map_poi_cache_" + ClientLib.Data.MainData.GetInstance().get_Server().get_WorldId());'
                    ).set({
                        readOnly: true,
                        wrap: true,
                        width: 280,
                        height: 135
                    });
                    content.add(exportInfoLabel);

                    this.__checks = checks;
                    this.__typeBox = typeBox;
                    this.__allianceBox = allianceBox;
                    this.__allianceChecks = {};
                    this.__minLevelField = minLevelField;
                    this.__maxLevelField = maxLevelField;
                    this.__statusLabel = statusLabel;
                    this.__allianceRefreshToken = 0;

                    btnAllTypes.addListener("execute", function () {
                        for (var key in checks) checks[key].setValue(true);
                    }, this);

                    btnNoTypes.addListener("execute", function () {
                        for (var key in checks) checks[key].setValue(false);
                    }, this);

                    btnAllAlliances.addListener("execute", function () {
                        var checks = this.__allianceChecks || {};
                        for (var allianceKey in checks) checks[allianceKey].setValue(true);
                    }, this);

                    btnClearAlliances.addListener("execute", function () {
                        var checks = this.__allianceChecks || {};
                        for (var allianceKey in checks) checks[allianceKey].setValue(false);
                    }, this);

                    exportBtn.addListener("execute", function () {
                        try {
                            var selectedTypes = [];
                            for (var key in checks) {
                                if (checks[key].getValue()) selectedTypes.push(parseInt(key, 10));
                            }

                            var rawMinLevel = minLevelField.getValue();
                            rawMinLevel = map.__trimString(rawMinLevel);
                            var minimumLevel = rawMinLevel === "" ? "" : parseInt(rawMinLevel, 10);

                            if (rawMinLevel !== "" && (isNaN(minimumLevel) || minimumLevel < 0)) {
                                statusLabel.setValue("<span style='color:#ff9b9b'>Minimum Level must be blank or a valid number.</span>");
                                return;
                            }

                            var rawMaxLevel = maxLevelField.getValue();
                            rawMaxLevel = map.__trimString(rawMaxLevel);
                            var maximumLevel = rawMaxLevel === "" ? "" : parseInt(rawMaxLevel, 10);

                            if (rawMaxLevel !== "" && (isNaN(maximumLevel) || maximumLevel < 0)) {
                                statusLabel.setValue("<span style='color:#ff9b9b'>Maximum Level must be blank or a valid number.</span>");
                                return;
                            }

                            if (rawMinLevel !== "" && rawMaxLevel !== "" && minimumLevel > maximumLevel) {
                                statusLabel.setValue("<span style='color:#ff9b9b'>Minimum Level cannot be greater than Maximum Level.</span>");
                                return;
                            }

                            var selectedAlliances = [];
                            var currentAllianceChecks = this.__allianceChecks || {};
                            for (var allianceKey in currentAllianceChecks) {
                                if (!currentAllianceChecks[allianceKey].getValue()) continue;
                                var meta = currentAllianceChecks[allianceKey].getUserData("allianceMeta");
                                if (!meta) continue;
                                selectedAlliances.push({
                                    id: meta.id,
                                    name: meta.name || "",
                                    label: currentAllianceChecks[allianceKey].getLabel ? (currentAllianceChecks[allianceKey].getLabel() || "") : ""
                                });
                            }

                            var result = map.exportPoisToCsv({
                                poiTypes: selectedTypes,
                                minimumLevel: minimumLevel,
                                maximumLevel: maximumLevel,
                                alliances: selectedAlliances
                            });

                            statusLabel.setValue("Exported <b>" + result.count + "</b> POIs to <b>" + result.fileName + "</b>.");
                        } catch (e1) {
                            console.log("POI export error:", e1);
                            statusLabel.setValue("<span style='color:#ff9b9b'>Export failed. Check console for details.</span>");
                        }
                    }, this);

                    this.addListener("appear", function () {
                        this.positionNextToMainWindow();
                    }, this);

                } catch (e) {
                    console.log("poiexport error:", e);
                }
            },

            members: {
                __checks: null,
                __typeBox: null,
                __allianceBox: null,
                __allianceChecks: null,
                __minLevelField: null,
                __maxLevelField: null,
                __statusLabel: null,
                __allianceRefreshToken: 0,

                open: function () {
                    this.base(arguments);
                    qx.event.Timer.once(function () {
                        this.__refreshAllianceOptions();
                        this.positionNextToMainWindow();
                    }, this, 1);
                },

                __refreshAllianceOptions: function () {
                    var box = this.__allianceBox;
                    if (!box) return;

                    var refreshToken = ++this.__allianceRefreshToken;
                    var selectedIds = {};
                    var currentChecks = this.__allianceChecks || {};
                    for (var key in currentChecks) {
                        if (!currentChecks[key].getValue()) continue;
                        var currentMeta = currentChecks[key].getUserData("allianceMeta");
                        if (currentMeta && currentMeta.id != null) selectedIds[String(currentMeta.id)] = true;
                    }

                    box.removeAll();
                    this.__allianceChecks = {};
                    this.__statusLabel.setValue("Loading top 10 alliances...");

                    cdccta_map.getInstance().loadTopRankedAllianceOptions(function (options) {
                        if (refreshToken !== this.__allianceRefreshToken) return;

                        var seen = {};
                        var uniqueOptions = [];
                        for (var i = 0; i < options.length; i++) {
                            var option = options[i];
                            var optionId = option && option.id != null ? String(option.id) : "";
                            if (!optionId || seen[optionId]) continue;
                            seen[optionId] = true;
                            uniqueOptions.push(option);
                        }

                        for (var j = 0; j < uniqueOptions.length; j++) {
                            var opt = uniqueOptions[j];
                            var optId = String(opt.id);
                            var cb = new qx.ui.form.CheckBox(opt.name);
                            cb.setValue(!!selectedIds[optId]);
                            cb.setTextColor("#ffffff");
                            try { cb.getChildControl("label").setTextColor("#ffffff"); } catch (e0) {}
                            cb.setUserData("allianceMeta", {
                                id: opt.id,
                                name: opt.name
                            });
                            this.__allianceChecks[optId] = cb;
                            box.add(cb);
                        }

                        if (uniqueOptions.length) {
                            this.__statusLabel.setValue("Leave all unchecked for all alliances, or check one or more from the current top 10.");
                        } else {
                            this.__statusLabel.setValue("<span style='color:#ff9b9b'>Could not load top 10 alliances.</span>");
                        }
                    }.bind(this));
                },

                positionNextToMainWindow: function () {
                    var cont = cdccta_map.container.getInstance();
                    var bounds = cont && cont.getBounds ? cont.getBounds() : null;
                    if (!bounds) return;
                    var h = Math.min(500, Math.max(360, window.innerHeight - 20));
                    var top = Math.max(5, Math.min(bounds.top, window.innerHeight - h - 10));
                    var left = Math.max(5, bounds.left - 325);
                    this.setUserBounds(left, top, 320, h);
                }
            }
        });

        qx.Class.define("cdccta_map.poioptions", {
            type: "singleton",
            extend: webfrontend.gui.CustomWindow,

            /*
             * Entry point for the singleton.
             * Wait until world/endgame data is available, then initialize the script UI.
             */
            construct: function () {
                try {
                    this.base(arguments);
                    this.setLayout(new qx.ui.layout.VBox(6));
                    this.set({
                        width: 235,
                        height: 320,
                        showMinimize: true,
                        showMaximize: true,
                        alwaysOnTop: true,
                        caption: "POI Types Shown on Map"
                    });

                    var map = cdccta_map.getInstance();
                    var checks = {};
                    var types = map.getPoiTypes();

                    for (var t in types) {
                        var cb = new qx.ui.form.CheckBox(types[t].label);
                        cb.setValue(!!map.__poiFilters[t]);
                        cb.setTextColor("#ffffff");
                        try {
                            cb.getChildControl("label").setTextColor("#ffffff");
                        } catch (e) {}
                        checks[t] = cb;
                        this.add(cb);
                    }

                    var row = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
                    var btnAll = new qx.ui.form.Button("All");
                    var btnNone = new qx.ui.form.Button("None");
                    row.add(btnAll);
                    row.add(btnNone);

                    var btnApply = new qx.ui.form.Button("Apply");

                    this.add(row);
                    this.add(btnApply);

                    this.__checks = checks;

                    btnAll.addListener("execute", function () {
                        for (var k in checks) checks[k].setValue(true);
                    }, this);

                    btnNone.addListener("execute", function () {
                        for (var k in checks) checks[k].setValue(false);
                    }, this);

                    btnApply.addListener("execute", function () {
                        var newFilters = {};
                        for (var k in checks) newFilters[k] = !!checks[k].getValue();

                        map.__poiFilters = newFilters;
                        map.savePoiFilters();

                        var cont = cdccta_map.container.getInstance();
                        cont.__updatePoiSummary();
                        cont.drawCanvas();

                        this.close();
                    }, this);

                    this.addListener("appear", function () {
                        this.positionNextToMainWindow();
                    }, this);

                } catch (e) {
                    console.log("poioptions error:", e);
                }
            },

            members: {
                __checks: null,

                /*
                 * Open the map window and refresh UI elements that depend on current POI cache state.
                 */
                open: function () {
                    this.base(arguments);
                    qx.event.Timer.once(function () {
                        this.positionNextToMainWindow();
                    }, this, 1);
                },

                positionNextToMainWindow: function () {
                    var cont = cdccta_map.container.getInstance();
                    var bounds = cont && cont.getBounds ? cont.getBounds() : null;
                    if (!bounds) return;
                    this.setUserBounds(bounds.left - 240, bounds.top, 235, 320);
                }
            }
        });
    }

    var cctaMapLoader = function () {
        var qxRef = window.qx;
        var ClientLibRef = window.ClientLib;
        var webfrontendRef = window.webfrontend;

        if ((typeof ClientLibRef === "undefined") || (typeof qxRef === "undefined") || (typeof webfrontendRef === "undefined") || (qx.core.Init.getApplication().initDone === false)) {
            setTimeout(cctaMapLoader, 1000);
            console.log("retrying....");
        } else {
            create_cdccta_map_class();
            cdccta_map.getInstance();
        }
    };

    window.setTimeout(cctaMapLoader, 10000);
})();