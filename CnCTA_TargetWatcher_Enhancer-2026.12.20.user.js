// ==UserScript==
// @name        CnCTA TargetWatcher Enhancer
// @description Enhances alliance target watcher labels in C&C:TA with auto-detected ID fields and watcher-priority sorting / Game version: 25.2.1 / Last EA maintenance on 24 March 2026
// @version     2026.12.20
// @author      bloofi (https://github.com/bloofi) / Fixed by tacc00
// @include     http*://prodgame*.alliances.commandandconquer.com/*/index.aspx*
// @include     http*://cncapp*.alliances.commandandconquer.com/*/index.aspx*
// ==/UserScript==

/*
 * Changes vs 2026.03.30
 * - Fixed ghost / duplicated markers: markers are keyed by base ID and never overwritten without being destroyed.
 * - Markers are reused and updated in place instead of rebuilt every 3 s (no widget churn, no decorator/font leak).
 * - Main loop can no longer die: errors are caught and the next cycle is always scheduled.
 * - Label hook retries until the game UI is ready (was a one-shot at startup).
 * - Player names are HTML-escaped before going into rich labels.
 * - Region is scanned once per cycle; ID-field detection is cached and only re-run periodically.
 * - Position cache expires (no stale positions for moved / respawned camps); live position always wins.
 * - Markers are hidden (not destroyed) when leaving the region view, and repositioned on zoom too.
 * - Label: if there are no other watchers and no timer, the game's original text is kept.
 */

(function () {
    "use strict";

    const script = () => {
        const scriptName = "CnCTA TargetWatcher Enhancer";

        const config = {
            refreshMs: 3000,          // marker refresh interval
            redetectEveryCycles: 10,  // re-run ID-field auto-detection every N cycles (~30 s)
            cacheTtlMs: 120000,       // how long an off-screen base position is trusted (2 min)
            showOfflineInLabel: true, // same as original behaviour
            showOfflineOnMap: false,  // same as original behaviour
        };

        const colors = {
            0: "#cccccc",
            1: "gold",
            2: "#cccccc",
            3: "#cccccc",
        };

        const markerColors = {
            0: "rgba(150, 150, 150, 0.5)",
            1: "rgba(21, 60, 200, 0.8)",
            2: "rgba(188, 143, 28, 0.85)",
            3: "rgba(200, 21, 21, 0.5)",
        };

        const watcherPriority = { 1: 0, 2: 1, 3: 2, 0: 99 };

        const getWatcherPriority = (state) => (
            Object.prototype.hasOwnProperty.call(watcherPriority, state) ? watcherPriority[state] : 99
        );

        const escapeHtml = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
        })[c]);

        const log = (...args) => {
            try { console.warn(scriptName, ...args); } catch (_e) { /* ignore */ }
        };

        const getMainData = () => ClientLib.Data.MainData.GetInstance();
        const getMyId = () => getMainData().get_Player().get_Id();

        const safeGetWatchers = () => {
            const store = getMainData().get_AllianceWatchListWatcher();
            if (!store || typeof store !== "object") return [];
            return Object.values(store).reduce((acc, value) => {
                if (value && typeof value === "object") return acc.concat(Object.values(value));
                return acc;
            }, []).filter(w => w && typeof w === "object" && "b" in w && "p" in w);
        };

        const safeGetMembersMap = () => {
            const map = new Map();
            const alliance = getMainData().get_Alliance();
            if (!alliance || !alliance.get_MemberDataAsArray) return map;
            (alliance.get_MemberDataAsArray() || []).forEach(m => {
                if (m && m.Id != null) map.set(m.Id, m);
            });
            return map;
        };

        const getRegionCollections = () => {
            const region = ClientLib.Vis.VisMain.GetInstance().get_Region();
            const collections = [];
            if (!region) return collections;

            const pushCollection = (name, getter) => {
                try {
                    if (typeof getter === "function") {
                        const result = getter.call(region);
                        const data = result && result.d ? Object.values(result.d) : [];
                        if (data.length) collections.push({ name, items: data });
                    }
                } catch (_e) { /* ignore */ }
            };

            pushCollection("camp", region.GetNPCCamps);
            pushCollection("base", region.GetNPCBases);
            pushCollection("outpost", region.GetNPCOutposts);
            return collections;
        };

        const detectIdFields = (watchedIds, collections) => {
            const detected = {};
            if (!watchedIds.size) return detected;
            collections.forEach(({ name, items }) => {
                const counts = {};
                items.forEach(item => {
                    if (!item || typeof item !== "object") return;
                    Object.keys(item).forEach(key => {
                        const value = item[key];
                        if (typeof value === "number" && watchedIds.has(value)) {
                            counts[key] = (counts[key] || 0) + 1;
                        }
                    });
                });
                const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
                if (best) detected[name] = best[0];
            });
            return detected;
        };

        const init = () => {
            const app = qx.core.Init.getApplication();
            const getViewMode = () => app.getPlayArea().getViewMode();

            /* ---------------- Watcher label (combat / base views) ---------------- */

            const hookLabel = () => {
                try {
                    const overlay = app.getUIItem(ClientLib.Data.Missions.PATH.OVL_PLAYAREA);
                    if (!overlay) return false;
                    const divParent = overlay.getChildren()[10];
                    if (!divParent) return false;

                    const divParentEl = divParent.getContentElement();
                    if (divParentEl && !divParentEl.realSetStyles) {
                        divParentEl.realSetStyles = divParentEl.setStyles;
                        divParentEl.setStyles = () => {
                            divParentEl.realSetStyles({
                                right: "30px",
                                left: "unset",
                                width: "35%",
                                height: "60px",
                                overflow: "visible",
                            });
                        };
                    }

                    const divLabel = divParent.getChildren()[0];
                    if (!divLabel) return false;

                    const divLabelEl = divLabel.getContentElement();
                    if (divLabelEl && !divLabelEl.realSetStyles) {
                        divLabelEl.realSetStyles = divLabelEl.setStyles;
                        divLabelEl.setStyles = () => {
                            divLabelEl.realSetStyles({ height: "100%", width: "100%" });
                        };
                    }

                    if (divLabel.realSetValue) return true;

                    divLabel.realSetValue = divLabel.setValue;
                    divLabel.setValue = (value) => {
                        try {
                            const mode = getViewMode();
                            if (mode !== 5 && mode !== 8 && mode !== 10) {
                                return divLabel.realSetValue(value);
                            }

                            const myId = getMyId();
                            const bid = getMainData().get_AllianceTargetWatcher().get_BaseId();
                            const members = safeGetMembersMap();

                            const res = safeGetWatchers()
                                .filter(w => w.b === bid && w.p !== myId)
                                .map(w => {
                                    const m = members.get(w.p);
                                    return m ? { n: m.Name, s: m.OnlineState } : null;
                                })
                                .filter(w => w && (config.showOfflineInLabel || w.s !== 0))
                                .sort((a, b) => getWatcherPriority(a.s) - getWatcherPriority(b.s));

                            const text = typeof value === "string" ? value : String(value == null ? "" : value);
                            const timer = /(?:<img.*)?\d{2}:\d{2}$/.exec(text);

                            // Nothing to add and nothing to keep: leave the game's text untouched.
                            if (!res.length && !timer) return divLabel.realSetValue(value);

                            const watchersLabel = res.length
                                ? `${res
                                    .map(w => `<span style="color:${colors[w.s] || colors[0]};">${escapeHtml(w.n)}</span>`)
                                    .join(", ")} ${res.length > 1 ? "are" : "is"} watching !`
                                : "";

                            return divLabel.realSetValue(watchersLabel + (timer ? `<br>${timer[0]}` : ""));
                        } catch (e) {
                            log("label error", e);
                            return divLabel.realSetValue(value);
                        }
                    };
                    return true;
                } catch (e) {
                    log("hookLabel error", e);
                    return false;
                }
            };

            /* ---------------- Region markers ---------------- */

            const desktop = app.getDesktop();
            const markers = new Map();     // baseId -> entry
            const posCache = new Map();    // baseId -> { x, y, t }
            let detectedIdFields = {};
            let gridWidth = 0;
            let gridHeight = 0;
            let cycle = 0;

            const updateGrid = () => {
                const region = ClientLib.Vis.VisMain.GetInstance().get_Region();
                gridWidth = region.get_GridWidth();
                gridHeight = region.get_GridHeight();
            };

            const screenPos = (entry) => {
                const vis = ClientLib.Vis.VisMain.GetInstance();
                return {
                    left: Math.round(vis.ScreenPosFromWorldPosX(entry.x * gridWidth)),
                    top: Math.round(vis.ScreenPosFromWorldPosY(entry.y * gridHeight)),
                };
            };

            // Fast path (pan): move the DOM directly. Sync path (refresh): also update layout
            // properties so a qooxdoo re-layout never snaps the marker back to an old place.
            const positionMarker = (entry, syncLayout) => {
                const { left, top } = screenPos(entry);
                let domOk = true;
                try {
                    entry.marker.setDomLeft(left);
                    entry.marker.setDomTop(top);
                } catch (_e) {
                    domOk = false; // DOM not rendered yet
                }
                if (syncLayout || !domOk) {
                    try { entry.marker.setLayoutProperties({ left, top }); } catch (_e) { /* ignore */ }
                }
            };

            const disposeSafe = (obj) => {
                try { if (obj && !obj.isDisposed()) obj.dispose(); } catch (_e) { /* ignore */ }
            };

            const destroyMarker = (id) => {
                const entry = markers.get(id);
                if (!entry) return;
                markers.delete(id);
                try { desktop.remove(entry.marker); } catch (_e) { /* ignore */ }
                disposeSafe(entry.label);
                disposeSafe(entry.marker);
                disposeSafe(entry.labelDecorator);
                disposeSafe(entry.markerDecorator);
                disposeSafe(entry.font);
            };

            const labelText = (names) => (
                names.length ? `${escapeHtml(names[0])}${names.length > 1 ? ", ..." : ""}` : ""
            );
            const tooltipText = (names) => (
                names.length > 1 ? `Other watchers : ${names.slice(1).join(", ")}` : ""
            );

            const createMarker = (id, x, y, names, state) => {
                destroyMarker(id); // never overwrite an entry without destroying it (ghost-marker fix)

                const fillColor = markerColors[state] || markerColors[0];

                const markerDecorator = new qx.ui.decoration.Decorator().set({
                    color: "rgba(200, 21, 21, 0.8)",
                    style: "solid",
                    width: 2,
                    radius: 5,
                });
                const labelDecorator = new qx.ui.decoration.Decorator().set({
                    color: fillColor,
                    style: "solid",
                    width: 1,
                    radius: 5,
                });
                const font = new qx.bom.Font(10, ["Arial"]);

                const marker = new qx.ui.container.Composite(new qx.ui.layout.Atom()).set({
                    decorator: markerDecorator,
                });

                const label = new qx.ui.basic.Label("").set({
                    decorator: labelDecorator,
                    value: labelText(names),
                    toolTipText: tooltipText(names),
                    textColor: "#ffffff",
                    textAlign: "center",
                    backgroundColor: fillColor,
                    font,
                    rich: true,
                    wrap: false,
                    padding: 3,
                    allowGrowX: true,
                    allowShrinkX: false,
                });

                marker.add(label, { edge: "north" });

                const entry = {
                    id, x, y, state,
                    namesKey: names.join("\u0001"),
                    marker, label, labelDecorator, markerDecorator, font,
                };

                const { left, top } = screenPos(entry);
                desktop.addAfter(marker, app.getBackgroundArea(), { left, top });
                markers.set(id, entry);
                return entry;
            };

            const upsertMarker = (id, x, y, names, state) => {
                const entry = markers.get(id);
                // Colour change -> rebuild (decorators are not safely mutable once in use).
                if (!entry || entry.state !== state) return createMarker(id, x, y, names, state);

                entry.x = x;
                entry.y = y;
                const namesKey = names.join("\u0001");
                if (namesKey !== entry.namesKey) {
                    entry.namesKey = namesKey;
                    entry.label.setValue(labelText(names));
                    entry.label.setToolTipText(tooltipText(names));
                }
                return entry;
            };

            const hideAllMarkers = () => {
                markers.forEach(entry => {
                    try { entry.marker.exclude(); } catch (_e) { /* ignore */ }
                });
            };

            const repositionMarkers = () => {
                try {
                    if (!markers.size) return;
                    updateGrid();
                    markers.forEach(entry => positionMarker(entry, false));
                } catch (e) {
                    log("reposition error", e);
                }
            };

            phe.cnc.Util.attachNetEvent(
                ClientLib.Vis.VisMain.GetInstance().get_Region(),
                "ZoomFactorChange",
                ClientLib.Vis.ZoomFactorChange,
                this,
                repositionMarkers
            );
            phe.cnc.Util.attachNetEvent(
                ClientLib.Vis.VisMain.GetInstance().get_Region(),
                "PositionChange",
                ClientLib.Vis.PositionChange,
                this,
                repositionMarkers
            );

            const refreshMarkers = () => {
                if (getViewMode() !== 0 || app.getCurrentMenuOverlay()) {
                    hideAllMarkers();
                    return;
                }

                updateGrid();
                const now = Date.now();
                const myId = getMyId();
                const members = safeGetMembersMap();
                const watchers = safeGetWatchers().filter(w => w.p !== myId);
                const watchedIds = new Set(watchers.map(w => w.b));

                // One region scan per cycle.
                const collections = getRegionCollections();

                const needDetect = collections.some(c => !detectedIdFields[c.name])
                    || cycle % config.redetectEveryCycles === 0;
                if (needDetect && watchedIds.size) {
                    detectedIdFields = Object.assign({}, detectedIdFields, detectIdFields(watchedIds, collections));
                }
                cycle++;

                // Live positions of watched bases (always preferred over cache).
                const livePos = new Map();
                collections.forEach(({ name, items }) => {
                    const idField = detectedIdFields[name];
                    if (!idField) return;
                    items.forEach(item => {
                        const id = item && item[idField];
                        if (typeof id === "number" && watchedIds.has(id)
                            && typeof item.posX === "number" && typeof item.posY === "number") {
                            livePos.set(id, { x: item.posX, y: item.posY });
                            posCache.set(id, { x: item.posX, y: item.posY, t: now });
                        }
                    });
                });

                // Group visible watchers per base.
                const groups = new Map();
                watchers.forEach(w => {
                    const member = members.get(w.p);
                    if (!member) return;
                    if (!config.showOfflineOnMap && member.OnlineState === 0) return;
                    if (!groups.has(w.b)) groups.set(w.b, []);
                    groups.get(w.b).push({ name: member.Name, state: member.OnlineState });
                });

                const active = new Set();
                groups.forEach((list, id) => {
                    let pos = livePos.get(id);
                    if (!pos) {
                        const cached = posCache.get(id);
                        if (cached && now - cached.t < config.cacheTtlMs) pos = cached;
                    }
                    if (!pos || !list.length) return;

                    list.sort((a, b) => getWatcherPriority(a.state) - getWatcherPriority(b.state));
                    const names = list.map(w => w.name);
                    const entry = upsertMarker(id, pos.x, pos.y, names, list[0].state);
                    try { entry.marker.show(); } catch (_e) { /* ignore */ }
                    positionMarker(entry, true);
                    active.add(id);
                });

                // Remove markers that are no longer needed.
                Array.from(markers.keys()).forEach(id => {
                    if (!active.has(id)) destroyMarker(id);
                });

                // Prune expired / unwatched cache entries.
                posCache.forEach((v, id) => {
                    if (!watchedIds.has(id) || now - v.t >= config.cacheTtlMs) posCache.delete(id);
                });
            };

            const tick = () => {
                try {
                    hookLabel(); // cheap no-op once hooked; re-hooks if the game recreated the widget
                    refreshMarkers();
                } catch (e) {
                    log("refresh error", e);
                } finally {
                    window.setTimeout(tick, config.refreshMs);
                }
            };

            tick();
        };

        const checkForInit = () => {
            try {
                if (
                    typeof qx !== "undefined" && qx && qx.core && qx.core.Init &&
                    qx.core.Init.getApplication && qx.core.Init.getApplication() &&
                    qx.core.Init.getApplication().initDone
                ) {
                    init();
                    return;
                }
            } catch (e) {
                console.log(scriptName, e);
            }
            window.setTimeout(checkForInit, 1000);
        };

        checkForInit();
    };

    if (/commandandconquer\.com/i.test(window.location.hostname)) {
        try {
            const scriptBlock = document.createElement("script");
            scriptBlock.textContent = `(${script.toString()})();`;
            scriptBlock.type = "text/javascript";
            (document.head || document.getElementsByTagName("head")[0]).appendChild(scriptBlock);
        } catch (e) {
            console.log("Failed to inject script", e);
        }
    }
})();