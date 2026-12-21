// ==UserScript==
// @name         CENTER DRIVEN Base Info (Basic)
// @namespace    https://github.com/netquik/CnCTA-SoO-SCRIPT-PACK
// @match        https://*.alliances.commandandconquer.com/*/index.aspx*
// @description  Provides basic offense and defense information regarding the player bases around you. It also displays your own bases repair time.
// @version      3.24
// @author       XDaast
// @contributor  NetquiK (https://github.com/netquik)
// @grant        none
// @run-at       document-end
// ==/UserScript==

/*
3.24 (tacc00 review)
- One injected script and one load loop instead of three
- Guard against double patching (script installed/loaded twice)
- Errors inside the hooks no longer break the game's own panel update
- Null-safe city lookup
- Own widget fields prefixed (cdInfo) to avoid clashing with game fields
- Removed redundant raw repair-time write and dead code
- Removed updateURL/downloadURL so the original pack does not overwrite this version
*/

(function () {
	var main = function () {
		'use strict';

		window.SoO_CD_BaseInfo_Patched = window.SoO_CD_BaseInfo_Patched || { Enemy: false, Alliance: false, Own: false };

		function formatTimespan(value) {
			var t = ClientLib.Vis.VisMain.FormatTimespan(value);
			var colons = (t.match(/:/g) || []).length;
			var r = '';
			for (var i = 0; i < t.length; i++) {
				var c = t.charAt(i);
				if (c === ':') {
					r += colons > 2 ? 'd ' : ':';
					colons--;
				} else {
					r += c;
				}
			}
			return r;
		}

		function buildPanel(widget, title, color, rows) {
			var box = new qx.ui.container.Composite(new qx.ui.layout.Grid(5, 0));
			box.setTextColor(color);
			box.setThemedFont('bold');
			box.add(new qx.ui.basic.Label(title), { row: 0, column: 0 });
			var labels = {};
			for (var i = 0; i < rows.length; i++) {
				box.add(new qx.ui.basic.Label(rows[i][1]), { row: i + 1, column: 0 });
				labels[rows[i][0]] = new qx.ui.basic.Label('');
				box.add(labels[rows[i][0]], { row: i + 1, column: 1 });
			}
			widget.add(box);
			widget.cdInfo = labels;
			return labels;
		}

		function patch(key, cls, title, color, rows, fill) {
			var proto = cls.prototype;
			if (proto.__cdBaseInfoPatched) return; // already patched
			var original = proto.onCitiesChange;
			proto.onCitiesChange = function () {
				try {
					var city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentCity();
					if (city) {
						var labels = this.cdInfo || buildPanel(this, title, color, rows);
						fill(labels, city);
					}
				} catch (e) {
					console.log('CENTER DRIVEN Base Info (' + key + '): ' + e);
				}
				return original.apply(this, arguments);
			};
			proto.__cdBaseInfoPatched = true;
			window.SoO_CD_BaseInfo_Patched[key] = true;
			console.log('CENTER DRIVEN Base Info: ' + key + ' patch applied.');
		}

		var levelRows = [['off', 'Offense Level:'], ['def', 'Defense Level:']];
		function fillLevels(l, city) {
			l.off.setValue(city.get_LvlOffense().toFixed(2));
			l.def.setValue(city.get_LvlDefense().toFixed(2));
		}

		function init() {
			var R = webfrontend.gui.region;
			var RT = ClientLib.Base.EResourceType;

			patch('Enemy', R.RegionCityStatusInfoEnemy, '-Basic Base Info-', 'orange', levelRows, fillLevels);
			patch('Alliance', R.RegionCityStatusInfoAlliance, '-Basic Alliance Base Info-', '#00e92d', levelRows, fillLevels);
			patch('Own', R.RegionCityStatusInfoOwn, '-My Base Info-', '#01fff4',
				levelRows.concat([['base', 'Base Level:'], ['rt', 'Repair Time:']]),
				function (l, city) {
					fillLevels(l, city);
					l.base.setValue(city.get_LvlBase().toFixed(2));
					var rt = Math.min(
						city.GetResourceCount(RT.RepairChargeInf),
						city.GetResourceCount(RT.RepairChargeVeh),
						city.GetResourceCount(RT.RepairChargeAir)
					);
					l.rt.setValue(formatTimespan(rt));
				});
		}

		var tries = 0;
		(function waitForGame() {
			try {
				if (typeof qx !== 'undefined' && typeof webfrontend !== 'undefined' && typeof ClientLib !== 'undefined' &&
					qx.core.Init.getApplication() && qx.core.Init.getApplication().getMenuBar()) {
					init();
					return;
				}
			} catch (e) {
				console.log('CENTER DRIVEN Base Info: ' + e);
			}
			if (++tries < 300) setTimeout(waitForGame, 1000); // give up after ~5 min
		})();
	};

	var s = document.createElement('script');
	s.textContent = '(' + main.toString() + ')();';
	(document.head || document.documentElement).appendChild(s);
})();