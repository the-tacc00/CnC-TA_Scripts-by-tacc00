// ==UserScript==
// @name        CnCTA Layout Preview
// @version     2026.12.19
// @description Shows the resource layout of the selected base/camp/outpost
// @match       https://*.alliances.commandandconquer.com/*/index.aspx*
// @author      bloofi (original), modified
// @grant       none
// ==/UserScript==
(function () {
    'use strict';
    const script = () => {
        const scriptName = 'CnCTA Layout Preview';
        const ROWS = 8;
        const COLS = 9;
        const COLORS = { t: 'green', c: 'blue' };
        const DEFAULT_COLOR = 'silver';

        const init = () => {
            ['RegionNPCCampStatusInfo', 'RegionNPCBaseStatusInfo', 'RegionCityStatusInfoAlliance', 'RegionCityStatusInfoOwn'].forEach(region => {
                const proto = webfrontend.gui.region[region].prototype;
                if (proto.__real_onCitiesChange) {
                    return;
                }
                proto.__real_onCitiesChange = proto.onCitiesChange;

                let checkCount = 0;
                let checkTimeout = null;

                // Build widgets once and reuse them on every click
                const container = new qx.ui.container.Composite(new qx.ui.layout.Atom());
                const label = new qx.ui.basic.Label('').set({ wrap: true, textColor: 'white', textAlign: 'left' });
                const grid = new qx.ui.container.Composite(new qx.ui.layout.Grid(1, 1));
                grid.set({ width: 90, height: 80, backgroundColor: 'transparent' });
                const cells = [];
                for (let y = 0; y < ROWS; y++) {
                    cells[y] = [];
                    for (let x = 0; x < COLS; x++) {
                        const cell = new qx.ui.core.Widget().set({ width: 9, height: 8, backgroundColor: DEFAULT_COLOR });
                        grid.add(cell, { row: y, column: x });
                        cells[y][x] = cell;
                    }
                }
                webfrontend.gui.region[region].getInstance().add(container);

                // Swap the reused widgets in and out (removeAll does not dispose them)
                const showOnly = widget => {
                    container.removeAll();
                    if (widget) {
                        container.add(widget, { edge: 'west' });
                    }
                };
                const showLabel = text => {
                    label.setValue(text);
                    showOnly(label);
                };
                const hideAll = () => showOnly(null);
                const stopPolling = () => {
                    if (checkTimeout) {
                        clearTimeout(checkTimeout);
                        checkTimeout = null;
                    }
                };

                const checkCityIsLoaded = () => {
                    checkTimeout = null;
                    try {
                        const city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentCity();
                        if (city && city.get_OwnerId()) {
                            for (let y = 0; y < ROWS; y++) {
                                for (let x = 0; x < COLS; x++) {
                                    const type = getResourceCode(city.GetResourceType(x, y));
                                    cells[y][x].setBackgroundColor(COLORS[type] || DEFAULT_COLOR);
                                }
                            }
                            showOnly(grid);
                        } else if (checkCount-- > 0) {
                            checkTimeout = setTimeout(checkCityIsLoaded, 200);
                        } else {
                            showLabel("Can't preview this layout");
                        }
                    } catch (e) {
                        console.log(scriptName, e);
                    }
                };

                proto.onCitiesChange = function () {
                    try {
                        stopPolling();
                        const visObject = ClientLib.Vis.VisMain.GetInstance().get_SelectedObject();
                        let handled = false;
                        if (visObject != null) {
                            const T = ClientLib.Vis.VisObject.EObjectType;
                            switch (visObject.get_VisObjectType()) {
                                case T.RegionCityType: {
                                    const C = ClientLib.Vis.Region.RegionCity.ERegionCityType;
                                    const t = visObject.get_Type();
                                    handled = t === C.Own || t === C.Alliance || t === C.Enemy;
                                    break;
                                }
                                case T.RegionNPCBase:
                                case T.RegionNPCCamp:
                                    handled = true;
                                    break;
                            }
                        }
                        if (handled) {
                            checkCount = 10;
                            showLabel('Loading preview...');
                            checkCityIsLoaded();
                        } else {
                            hideAll();
                        }
                    } catch (e) {
                        console.log(scriptName, e);
                    }
                    return this.__real_onCitiesChange.apply(this, arguments);
                };
                console.log(scriptName, ' > component loaded :', region);
            });
        };

        function getResourceCode(type) {
            switch (type) {
                case 1: return 'c'; // Crystal
                case 2: return 't'; // Tiberium
                default: return '.';
            }
        }

        function checkForInit() {
            try {
                const app = typeof qx !== 'undefined' && qx.core && qx.core.Init && qx.core.Init.getApplication && qx.core.Init.getApplication();
                if (app && app.initDone) {
                    init();
                } else {
                    window.setTimeout(checkForInit, 1000);
                }
            } catch (e) {
                console.log(scriptName, e);
            }
        }
        checkForInit();
    };

    if (/commandandconquer\.com$/i.test(location.hostname)) {
        try {
            const scriptBlock = document.createElement('script');
            scriptBlock.textContent = `(${script.toString()})();`;
            scriptBlock.type = 'text/javascript';
            document.head.appendChild(scriptBlock);
        } catch (e) {
            console.log('Failed to inject script', e);
        }
    }
})();