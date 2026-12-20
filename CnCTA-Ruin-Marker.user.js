"use strict";
// ==UserScript==
// @version     2026.12.20
// @name        CnCTA Ruin Marker
// @author      bloofi (https://github.com/bloofi) - modified locally
// @include     http*://prodgame*.alliances.commandandconquer.com/*/index.aspx*
// @include     http*://cncapp*.alliances.commandandconquer.com/*/index.aspx*
// @noframes
// ==/UserScript==
// Auto-update from the original repository has been removed on purpose.
(function () {
    const script = () => {
        const scriptName = 'CnCTA Ruin Marker';
        const RUIN_LIFETIME = 24 * 60 * 60; // seconds

        const init = () => {
            const icons = {
                skull: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAACXBIWXMAAA7EAAAOxAGVKw4bAAAE82lUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPD94cGFja2V0IGJlZ2luPSLvu78iIGlkPSJXNU0wTXBDZWhpSHpyZVN6TlRjemtjOWQiPz4gPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgNS42LWMxNDUgNzkuMTYzNDk5LCAyMDE4LzA4LzEzLTE2OjQwOjIyICAgICAgICAiPiA8cmRmOlJERiB4bWxuczpyZGY9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkvMDIvMjItcmRmLXN5bnRheC1ucyMiPiA8cmRmOkRlc2NyaXB0aW9uIHJkZjphYm91dD0iIiB4bWxuczp4bXA9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8iIHhtbG5zOmRjPSJodHRwOi8vcHVybC5vcmcvZGMvZWxlbWVudHMvMS4xLyIgeG1sbnM6cGhvdG9zaG9wPSJodHRwOi8vbnMuYWRvYmUuY29tL3Bob3Rvc2hvcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RFdnQ9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZUV2ZW50IyIgeG1wOkNyZWF0b3JUb29sPSJBZG9iZSBQaG90b3Nob3AgQ0MgMjAxOSAoV2luZG93cykiIHhtcDpDcmVhdGVEYXRlPSIyMDIwLTA0LTI3VDE0OjU1OjI0KzAyOjAwIiB4bXA6TW9kaWZ5RGF0ZT0iMjAyMC0wNS0wN1QwMjozMjo1OSswMjowMCIgeG1wOk1ldGFkYXRhRGF0ZT0iMjAyMC0wNS0wN1QwMjozMjo1OSswMjowMCIgZGM6Zm9ybWF0PSJpbWFnZS9wbmciIHBob3Rvc2hvcDpDb2xvck1vZGU9IjMiIHhtcE1NOkluc3RhbmNlSUQ9InhtcC5paWQ6ZTYyNTc3ZjYtOTlhNS1hMTRiLWE1YjEtNzhlMWE2MDE2ZjFhIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOmU2MjU3N2Y2LTk5YTUtYTE0Yi1hNWIxLTc4ZTFhNjAxNmYxYSIgeG1wTU06T3JpZ2luYWxEb2N1bWVudElEPSJ4bXAuZGlkOmU2MjU3N2Y2LTk5YTUtYTE0Yi1hNWIxLTc4ZTFhNjAxNmYxYSI+IDx4bXBNTTpIaXN0b3J5PiA8cmRmOlNlcT4gPHJkZjpsaSBzdEV2dDphY3Rpb249ImNyZWF0ZWQiIHN0RXZ0Omluc3RhbmNlSUQ9InhtcC5paWQ6ZTYyNTc3ZjYtOTlhNS1hMTRiLWE1YjEtNzhlMWE2MDE2ZjFhIiBzdEV2dDp3aGVuPSIyMDIwLTA0LTI3VDE0OjU1OjI0KzAyOjAwIiBzdEV2dDpzb2Z0d2FyZUFnZW50PSJBZG9iZSBQaG90b3Nob3AgQ0MgMjAxOSAoV2luZG93cykiLz4gPC9yZGY6U2VxPiA8L3htcE1NOkhpc3Rvcnk+IDwvcmRmOkRlc2NyaXB0aW9uPiA8L3JkZjpSREY+IDwveDp4bXBtZXRhPiA8P3hwYWNrZXQgZW5kPSJyIj8+iqRGsAAAAWpJREFUOMuN08srhGEUx/FpNmNhxYaEDcmOEREz/BNS5NJkQbkulcaKWLIk467BykYu0SxIuUUuiwmxVyhZKb6nfm+N18xk8annPc95znN9PV+PYY9LMRZwhhOx9jyK3PnuwYN4xzQCyJOAYm/KSVpgAJ+oS7Iqh/V9oN9doErVK9IMdpThBZVOgVKsY+0fgx0byi+xj2EcIajONoSRnzDA2iPqs+8GHGLIPlZwgUyM4Q4HOIcPGWrvq29UuTZm2QrMYBONOEWWZplDnw4soli2rrUJO5i14CS20Kz7LlByFF3oVttihcppwTamLLiEay3XZoxrlljCGcQUiyvHpzGL1tmhPY4nHJAt24tO8SpWr5wJraTdmcGPK9yjR7EafEutYr14wKXew5+nbP/Artq5KlKNHMX2lJPyXwjZvlCOVi05qPv367xC6QrYwBu8YlVXGdFbsdits/RUBZy927Ud4xlPake1nV/5PzzsrjYOnc9FAAAAAElFTkSuQmCC',
            };

            const vis = () => ClientLib.Vis.VisMain.GetInstance();
            const region = () => vis().get_Region();
            const desktop = () => qx.core.Init.getApplication().getDesktop();
            const key = (x, y) => `${x}:${y}`;

            let gridWidth = 0;
            let gridHeight = 0;
            let tickTimer = null;
            const markers = {}; // key -> { x, y, expiresAt, timeLeft, marker, label }

            ////////////////////////////////////////////////////////////////
            // Persistence (localStorage, one list per world)
            ////////////////////////////////////////////////////////////////
            const storageKey = 'CnCTA_RuinMarker_' + location.pathname.replace(/[^0-9a-z]/gi, '_');
            const saveMarkers = () => {
                try {
                    const list = Object.values(markers).map((m) => ({ x: m.x, y: m.y, expiresAt: m.expiresAt }));
                    if (list.length) localStorage.setItem(storageKey, JSON.stringify(list));
                    else localStorage.removeItem(storageKey);
                } catch (e) {
                    console.log(scriptName, 'save failed', e);
                }
            };
            const loadMarkers = () => {
                try {
                    const list = JSON.parse(localStorage.getItem(storageKey) || '[]');
                    return Array.isArray(list) ? list : [];
                } catch (e) {
                    return [];
                }
            };

            ////////////////////////////////////////////////////////////////
            // Markers
            ////////////////////////////////////////////////////////////////
            const updateGrid = () => {
                gridWidth = region().get_GridWidth();
                gridHeight = region().get_GridHeight();
            };

            const formatTime = (s) =>
                ClientLib.Data.MainData.GetInstance().get_Time().GetTimespanString(s, 0);

            const placeMarker = (m) => {
                m.marker.setDomLeft(vis().ScreenPosFromWorldPosX(m.x * gridWidth));
                m.marker.setDomTop(vis().ScreenPosFromWorldPosY(m.y * gridHeight));
            };

            const repositionMarkers = () => {
                try {
                    updateGrid();
                    Object.values(markers).forEach(placeMarker);
                } catch (e) {
                    console.log(scriptName, e);
                }
            };

            const stopTimerIfIdle = () => {
                if (tickTimer && !Object.keys(markers).length) {
                    clearInterval(tickTimer);
                    tickTimer = null;
                }
            };

            const removeMarker = (x, y, skipSave) => {
                const k = key(x, y);
                const m = markers[k];
                if (!m) return;
                delete markers[k];
                if (!skipSave) saveMarkers();
                try {
                    desktop().remove(m.marker);
                    m.marker.dispose();
                } catch (e) {
                    console.log(scriptName, e);
                }
                stopTimerIfIdle();
            };

            const removeMarkers = () => {
                Object.values(markers).forEach((m) => removeMarker(m.x, m.y, true));
                saveMarkers();
            };

            // One shared timer for all markers; time is computed from the
            // stored expiry, so it stays correct after refresh and never drifts
            const tick = () => {
                const now = Date.now();
                Object.values(markers).forEach((m) => {
                    m.timeLeft = Math.round((m.expiresAt - now) / 1000);
                    if (m.timeLeft > 0) {
                        m.label.setValue(formatTime(m.timeLeft));
                    } else {
                        removeMarker(m.x, m.y);
                    }
                });
            };

            const addMarker = (x, y, timeLeft, expiresAt) => {
                if (expiresAt) timeLeft = Math.round((expiresAt - Date.now()) / 1000);
                if (timeLeft <= 0 || markers[key(x, y)]) return;
                expiresAt = expiresAt || Date.now() + timeLeft * 1000;
                updateGrid();
                const marker = new qx.ui.container.Composite(new qx.ui.layout.Atom());
                const label = new qx.ui.basic.Label(formatTime(timeLeft)).set({
                    decorator: new qx.ui.decoration.Decorator().set({
                        color: 'rgba(0,0,0,0)',
                        style: 'solid',
                        width: 1,
                        radius: 4,
                    }),
                    textColor: '#ffffff',
                    textAlign: 'center',
                    backgroundColor: 'rgba(200,21,21,0.8)',
                    font: new qx.bom.Font(10, ['Arial']),
                    rich: false,
                    wrap: false,
                    padding: 3,
                    allowGrowX: true,
                    allowShrinkX: false,
                });
                marker.add(label, { edge: 'north' });
                desktop().addAfter(marker, qx.core.Init.getApplication().getBackgroundArea(), {
                    left: vis().ScreenPosFromWorldPosX(x * gridWidth),
                    top: vis().ScreenPosFromWorldPosY(y * gridHeight),
                });
                markers[key(x, y)] = { x, y, expiresAt, timeLeft, marker, label };
                if (!tickTimer) tickTimer = setInterval(tick, 1000);
                saveMarkers();
            };

            // Zoom also changes screen positions, so both events reposition
            phe.cnc.Util.attachNetEvent(region(), 'ZoomFactorChange', ClientLib.Vis.ZoomFactorChange, this, repositionMarkers);
            phe.cnc.Util.attachNetEvent(region(), 'PositionChange', ClientLib.Vis.PositionChange, this, repositionMarkers);
            updateGrid();

            // Restore saved markers (expired ones are dropped automatically)
            loadMarkers().forEach((m) => {
                if (Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.expiresAt)) {
                    try {
                        addMarker(m.x, m.y, 0, m.expiresAt);
                    } catch (e) {
                        console.log(scriptName, 'restore failed', e);
                    }
                }
            });
            saveMarkers();

            ////////////////////////////////////////////////////////////////
            // City Menu Integration
            ////////////////////////////////////////////////////////////////
            const proto = webfrontend.gui.region.RegionCityMenu.prototype;
            if (!proto.__ruinMarker_real_showMenu) {
                proto.__ruinMarker_real_showMenu = proto.showMenu;
            }

            const isRuin = (obj) =>
                !!obj && obj.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionRuin;

            proto.showMenu = function (obj) {
                try {
                    const self = this;
                    self.__ruinMarkerObj = obj;

                    if (!this.__ruinMarker_initialized) {
                        // Same approach as the original: add to every Composite of the menu
                        // (the game's real button container is not always the first one)
                        const containers = [];
                        for (const i in this) {
                            try {
                                if (this[i] && this[i].basename === 'Composite' && containers.indexOf(this[i]) === -1) {
                                    containers.push(this[i]);
                                }
                            } catch (e) { /* ignore inaccessible props */ }
                        }
                        const makeButtons = (text, onClick) => containers.map((c) => {
                            const b = new qx.ui.form.Button(text, icons.skull).set({ enabled: false });
                            b.addListener('execute', () => {
                                qx.core.Init.getApplication().getBackgroundArea().closeCityInfo();
                                const o = self.__ruinMarkerObj;
                                if (isRuin(o)) onClick(o);
                            });
                            c.add(b);
                            return b;
                        });
                        this.__ruinMarkerButtons = {
                            mark: makeButtons('Mark Ruin', (o) => {
                                const serverStep = ClientLib.Data.MainData.GetInstance().get_Time().GetServerStep();
                                addMarker(o.get_RawX(), o.get_RawY(), RUIN_LIFETIME - (serverStep - o.get_CreateStep()));
                            }),
                            remove: makeButtons('Remove Marker', (o) => {
                                removeMarker(o.get_RawX(), o.get_RawY());
                            }),
                            clear: makeButtons('Clear all Markers', () => {
                                removeMarkers();
                            }),
                        };
                        this.__ruinMarker_initialized = true;
                    }

                    const btns = this.__ruinMarkerButtons;
                    if (btns) {
                        const ruin = isRuin(obj);
                        const exists = ruin && !!markers[key(obj.get_RawX(), obj.get_RawY())];
                        const any = Object.keys(markers).length > 0;
                        const set = (list, show) => list.forEach((b) => {
                            b.setEnabled(show);
                            b.setVisibility(show ? 'visible' : 'excluded');
                        });
                        set(btns.mark, ruin && !exists);
                        set(btns.remove, ruin && exists);
                        set(btns.clear, ruin && any);
                    }
                } catch (e) {
                    console.log(scriptName, e);
                }
                return this.__ruinMarker_real_showMenu(obj);
            };
        };

        ////////////////////////////////////////////////////////////////
        // Game load state checking
        ////////////////////////////////////////////////////////////////
        let attempts = 0;
        const checkForInit = () => {
            try {
                const app = typeof qx !== 'undefined' && qx.core && qx.core.Init && qx.core.Init.getApplication && qx.core.Init.getApplication();
                if (app && app.initDone && typeof ClientLib !== 'undefined' && typeof webfrontend !== 'undefined') {
                    init();
                    return;
                }
            } catch (e) {
                console.log(scriptName, e);
            }
            if (++attempts < 300) window.setTimeout(checkForInit, 1000); // give up after ~5 min
        };
        checkForInit();
    };

    ////////////////////////////////////////////////////////////////
    // Script injection
    ////////////////////////////////////////////////////////////////
    if (/commandandconquer\.com$/i.test(location.hostname)) {
        try {
            const block = document.createElement('script');
            block.type = 'text/javascript';
            block.textContent = `(${script.toString()})();`;
            (document.head || document.documentElement).appendChild(block);
        } catch (e) {
            console.log('Failed to inject script', e);
        }
    }
})();
