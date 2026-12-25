// ==UserScript==
// @name        CnCTA Move Suite
// @namespace   tacc00.cncta.movesuite
// @version     1.0.4
// @description All base-move helpers in one script: Forgotten base count + waves, CP squares and attack-range shading, move cooldown date, Paste Count to chat, and The Movement planner.
// @match       https://*.alliances.commandandconquer.com/*/index.aspx*
// @grant       none
// @author      tacc00 (merged from BaseMove Highlighter - Bloofi; TA Attack Range - Napali, XDaast; CityMoveInfoExtend - Nogrod; Count Forgotten Bases - leo7044; Wavy + The Movement - petui; fixes by NetquiK)
// @license     GPL version 3 or any later version (includes GPL code from Wavy and The Movement)
// ==/UserScript==

/*
 Replaces these scripts - turn them OFF when using this one:
   BaseMove Highlighter, TA Attack Range, CityMoveInfoExtend,
   Count Forgotten Bases in Range, Wavy, The Movement

 Settings: top bar "Scripts" menu > Movement Suite, or in console: MoveSuite.openSettings()
*/

(function () {
	'use strict';

	var main = function () {
		'use strict';

		var TAG = '[MoveSuite]';
		// One range for everything: the server's attack distance (same as the map markers).
		function attackRange() {
			try {
				return ClientLib.Data.MainData.GetInstance().get_Server().get_MaxAttackDistance();
			} catch (e) {
				return 10;
			}
		}

		function distance(x1, y1, x2, y2) {
			try {
				if (ClientLib.Base.Util && typeof ClientLib.Base.Util.CalculateDistance === 'function') {
					return ClientLib.Base.Util.CalculateDistance(x1, y1, x2, y2);
				}
			} catch (e) {}
			return Math.sqrt((x1 - x2) * (x1 - x2) + (y1 - y2) * (y1 - y2));
		}

		function log() {
			try {
				console.log.apply(console, [TAG].concat(Array.prototype.slice.call(arguments)));
			} catch (e) {}
		}

		function safe(name, fn) {
			try {
				fn();
				log(name + ': ok');
				return true;
			} catch (e) {
				log(name + ': FAILED - ' + (e && e.message ? e.message : e));
				return false;
			}
		}

		/* ================= SETTINGS ================= */
		var Settings = {
			key: 'MoveSuite.settings',
			defaults: {
				cpMarkers: true,
				shadeMarkers: true,
				autoReadForgottenReports: false
			},
			data: {},
			load: function () {
				var stored = {};
				try {
					stored = JSON.parse(localStorage.getItem(this.key) || '{}') || {};
				} catch (e) {}
				for (var k in this.defaults) {
					this.data[k] = (k in stored) ? stored[k] : this.defaults[k];
				}
			},
			get: function (k) {
				return this.data[k];
			},
			set: function (k, v) {
				this.data[k] = v;
				try {
					localStorage.setItem(this.key, JSON.stringify(this.data));
				} catch (e) {}
			}
		};

		/* ================= GAME HELPERS (from Wavy) ================= */
		function installHacks() {
			var tries = [
				function () {
					if (typeof webfrontend.gui.region.RegionCityInfo.prototype.getObject !== 'function') {
						var src = webfrontend.gui.region.RegionCityInfo.prototype.setObject.toString();
						var member = src.match(/\|\|0[,;if(]+this\.([a-zA-Z_]+)/)[1];
						webfrontend.gui.region.RegionCityInfo.prototype.getObject = function () {
							return this[member];
						};
					}
				},
				function () {
					if (typeof ClientLib.Data.WorldSector.WorldObjectNPCBase.prototype.get_BaseLevel !== 'function') {
						var src = ClientLib.Vis.Region.RegionNPCBase.prototype.get_BaseLevel.toString();
						var member = src.match(/return this\.[A-Z]{6}\.([A-Z]{6})/)[1];
						ClientLib.Data.WorldSector.WorldObjectNPCBase.prototype.get_BaseLevel = function () {
							return this[member];
						};
					}
				}
			];
			for (var i = 0; i < tries.length; i++) {
				try {
					tries[i]();
				} catch (e) {
					log('helper ' + i + ' not installed - ' + e.message);
				}
			}
		}

		/* ================= FORGOTTEN COUNTER (one rule for everything) ================= */
		var Forgotten = {
			scan: function (x, y) {
				var world = ClientLib.Data.MainData.GetInstance().get_World();
				var range = attackRange();
				var r = Math.ceil(range);
				var count = 0;
				var levels = {};
				var levelSum = 0;
				var levelCount = 0;
				for (var sx = x - r; sx <= x + r; sx++) {
					for (var sy = y - r; sy <= y + r; sy++) {
						if (distance(x, y, sx, sy) > range) continue;
						var o = world.GetObjectFromPosition(sx, sy);
						if (o === null || o.Type !== ClientLib.Data.WorldSector.ObjectType.NPCBase) continue;
						count++;
						var lvl = null;
						try {
							lvl = o.get_BaseLevel();
						} catch (e) {}
						if (typeof lvl === 'number' && lvl > 0) {
							levels[lvl] = (levels[lvl] || 0) + 1;
							levelSum += lvl;
							levelCount++;
						}
					}
				}
				return {
					count: count,
					levels: levels,
					average: levelCount ? levelSum / levelCount : 0
				};
			},
			waves: function (count) {
				return Math.max(1, Math.min(5, Math.floor(count / 10)));
			},
			fa: true,
			wavesText: function (count) {
				var w = this.waves(count);
				return w + ' wave' + (w === 1 ? '' : 's');
			},
			levelsText: function (levels, sep) {
				var keys = Object.keys(levels).sort(function (a, b) {
					return b - a;
				});
				if (!keys.length) return '-';
				return keys.map(function (k) {
					return levels[k] + ' x ' + k;
				}).join(sep || ', ');
			}
		};

		/* ================= MOVE INFO: FORGOTTEN LINES ================= */
		var ForgottenMoveInfo = {
			countLabel: null,
			levelLabel: null,
			cache: null,
			init: function () {
				var count = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
				count.add(new qx.ui.basic.Label('Forgotten bases within range:').set({
					alignY: 'middle'
				}));
				count.add(this.countLabel = new qx.ui.basic.Label('').set({
					alignY: 'middle',
					font: 'bold',
					textColor: 'text-region-value'
				}));
				var lv = new qx.ui.container.Composite(new qx.ui.layout.HBox(6));
				lv.add(new qx.ui.basic.Label('Levels:').set({
					alignY: 'middle'
				}));
				lv.add(this.levelLabel = new qx.ui.basic.Label('').set({
					alignY: 'middle',
					font: 'bold',
					textColor: 'text-region-value',
					rich: true,
					maxWidth: 320
				}));
				var box = new qx.ui.container.Composite(new qx.ui.layout.VBox()).set({
					textColor: 'text-region-tooltip'
				});
				box.add(count);
				box.add(lv);
				webfrontend.gui.region.RegionCityMoveInfo.getInstance().addAt(box, 3);

				var tool = ClientLib.Vis.VisMain.GetInstance().GetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.MoveBase);
				phe.cnc.Util.attachNetEvent(tool, 'OnActivate', ClientLib.Vis.MouseTool.OnActivate, this, function () {
					this.cache = {};
				});
				phe.cnc.Util.attachNetEvent(tool, 'OnDeactivate', ClientLib.Vis.MouseTool.OnDeactivate, this, function () {
					this.cache = null;
				});
				phe.cnc.Util.attachNetEvent(tool, 'OnCellChange', ClientLib.Vis.MouseTool.OnCellChange, this, this.onCell);
			},
			onCell: function (x, y) {
				try {
					if (!this.cache) this.cache = {};
					var key = x + ':' + y;
					if (!(key in this.cache)) this.cache[key] = Forgotten.scan(x, y);
					var c = this.cache[key];
					this.countLabel.setValue(c.count + ' (' + Forgotten.wavesText(c.count) + ')');
					this.levelLabel.setValue(Forgotten.levelsText(c.levels));
				} catch (e) {
					log('move info update error', e);
				}
			}
		};

		/* ================= OBJECT INFO POPUP (from Wavy) ================= */
		var ForgottenPopup = {
			box: null,
			countLabel: null,
			levelLabel: null,
			init: function () {
				var c = new qx.ui.container.Composite(new qx.ui.layout.HBox(4));
				c.add(new qx.ui.basic.Label('Forgotten bases within attack range:'));
				c.add(this.countLabel = new qx.ui.basic.Label('').set({
					textColor: 'text-region-value'
				}));
				var l = new qx.ui.container.Composite(new qx.ui.layout.HBox(4));
				l.add(new qx.ui.basic.Label('Levels:'));
				l.add(this.levelLabel = new qx.ui.basic.Label('').set({
					textColor: 'text-region-value',
					rich: true,
					maxWidth: 300
				}));
				this.box = new qx.ui.container.Composite(new qx.ui.layout.VBox()).set({
					marginTop: 6,
					textColor: 'text-region-tooltip'
				});
				this.box.add(new qx.ui.basic.Label('Forgotten').set({
					font: 'font_size_14',
					textColor: 'text-region-value'
				}));
				this.box.add(c);
				this.box.add(l);

				var infos = ['RegionCityStatusInfoOwn', 'RegionCityStatusInfoAlliance', 'RegionCityStatusInfoEnemy',
					'RegionNPCBaseStatusInfo', 'RegionNPCCampStatusInfo', 'RegionRuinStatusInfo'
				];
				for (var i = 0; i < infos.length; i++) {
					var cls = webfrontend.gui.region[infos[i]];
					if (cls) cls.getInstance().addListener('appear', this.onAppear, this);
				}
			},
			onAppear: function (event) {
				try {
					var info = event.getTarget();
					var obj = info.getLayoutParent().getObject();
					var r = Forgotten.scan(obj.get_RawX(), obj.get_RawY());
					this.countLabel.setValue(r.count + ' (' + Forgotten.wavesText(r.count) + ')');
					this.levelLabel.setValue(Forgotten.levelsText(r.levels));
					info.add(this.box);
				} catch (e) {
					log('popup error', e);
				}
			}
		};

		/* ================= COOLDOWN DATE (from CityMoveInfoExtend) ================= */
		function installCooldownDate() {
			var proto = webfrontend.gui.region.RegionCityMoveInfo.prototype;
			if (typeof proto.updateBases !== 'undefined') throw new Error('CityMoveInfoExtend is still active - skipped to avoid a double date');
			proto.updateBases = function () {}; // blocks CityMoveInfoExtend if it loads after us
			var name = null;
			for (var k in proto) {
				try {
					if (typeof proto[k] === 'function' && /GetCityMoveCooldownTime/.test(proto[k].toString())) {
						name = k;
						break;
					}
				} catch (e) {}
			}
			if (!name) throw new Error('move info method not found');
			var m = /this\.(__\w{3})\.setValue\(webfrontend.phe\.cnc\.Util\.getTimespanString\(\w\.GetTimeSpan\(\w+\)\)/.exec(proto[name].toString());
			if (!m) throw new Error('cooldown label not found');
			var labelName = m[1];
			var orig = proto[name];
			proto[name] = function (x, y) {
				orig.apply(this, arguments);
				try {
					var city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentOwnCity();
					var label = this[labelName];
					if (!city || !label) return;
					var t = city.GetCityMoveCooldownTime(x, y);
					if (t > 0) label.setValue(label.getValue() + ' (' + phe.cnc.Util.getDateTimeString(new Date(Date.now() + t * 1000)) + ')');
				} catch (e) {}
			};
		}

		/* ================= MAP MARKERS (BaseMove Highlighter + Attack Range) ================= */
		var COLORS = {
			forgotten: {
				square: '#ffde17',
				text: '#000000',
				shade: '#06ff00'
			},
			alliance: {
				square: '#0036ff',
				text: '#ffffff',
				shade: '#0036ff'
			},
			enemy: {
				square: '#ff3600',
				text: '#000000',
				shade: '#ff3600'
			}
		};

		var Markers = {
			items: [], // {shade, square, x, y}
			poolShade: [],
			poolSquare: [],
			app: null,
			vis: null,
			gw: 0,
			gh: 0,
			zoom: 1,
			init: function () {
				this.app = qx.core.Init.getApplication();
				this.vis = ClientLib.Vis.VisMain.GetInstance();
				var tools = [ClientLib.Vis.MouseTool.EMouseTool.MoveBase, ClientLib.Vis.MouseTool.EMouseTool.SelectSupport];
				for (var i = 0; i < tools.length; i++) {
					var tool = this.vis.GetMouseTool(tools[i]);
					if (!tool) continue;
					phe.cnc.Util.attachNetEvent(tool, 'OnActivate', ClientLib.Vis.MouseTool.OnActivate, this, this.onActivate);
					phe.cnc.Util.attachNetEvent(tool, 'OnDeactivate', ClientLib.Vis.MouseTool.OnDeactivate, this, this.onDeactivate);
					phe.cnc.Util.attachNetEvent(tool, 'OnCellChange', ClientLib.Vis.MouseTool.OnCellChange, this, this.onCell);
				}
			},
			readSizes: function () {
				var region = this.vis.get_Region();
				this.gw = region.get_GridWidth();
				this.gh = region.get_GridHeight();
				this.zoom = region.get_ZoomFactor();
			},
			onActivate: function () {
				try {
					this.readSizes();
					var region = this.vis.get_Region();
					phe.cnc.Util.attachNetEvent(region, 'PositionChange', ClientLib.Vis.PositionChange, this, this.reposition);
					phe.cnc.Util.attachNetEvent(region, 'ZoomFactorChange', ClientLib.Vis.ZoomFactorChange, this, this.onZoom);
				} catch (e) {
					log('markers activate error', e);
				}
			},
			onDeactivate: function () {
				try {
					var region = this.vis.get_Region();
					phe.cnc.Util.detachNetEvent(region, 'PositionChange', ClientLib.Vis.PositionChange, this, this.reposition);
					phe.cnc.Util.detachNetEvent(region, 'ZoomFactorChange', ClientLib.Vis.ZoomFactorChange, this, this.onZoom);
				} catch (e) {}
				this.clear(true);
			},
			onZoom: function () {
				this.readSizes();
				this.reposition();
			},
			onCell: function (x, y) {
				try {
					this.clear(false);
					var cp = Settings.get('cpMarkers');
					var shade = Settings.get('shadeMarkers');
					if (!cp && !shade) return;
					this.readSizes();

					var region = this.vis.get_Region();
					var md = ClientLib.Data.MainData.GetInstance();
					var range = attackRange();
					var scan = Math.ceil(range);
					var ownAllianceId = 0;
					try {
						ownAllianceId = md.get_Alliance().get_Id() || 0;
					} catch (e) {}
					var T = ClientLib.Vis.VisObject.EObjectType;

					for (var sx = x - scan; sx <= x + scan; sx++) {
						for (var sy = y - scan; sy <= y + scan; sy++) {
							var o = region.GetObjectFromPosition(sx * this.gw, sy * this.gh);
							if (o === null) continue;
							var type = o.get_VisObjectType();
							if (type !== T.RegionNPCBase && type !== T.RegionCityType) continue;
							var bx = o.get_RawX();
							var by = o.get_RawY();
							if (bx !== sx || by !== sy) continue; // count each base once
							var dist = distance(x, y, bx, by);
							if (dist > range) continue;

							var kind, cost;
							if (type === T.RegionNPCBase) {
								kind = 'forgotten';
								cost = Math.floor(10 + dist * 3);
							} else {
								if (typeof o.IsOwnBase === 'function' && o.IsOwnBase()) continue;
								var aid = typeof o.get_AllianceId === 'function' ? o.get_AllianceId() : 0;
								kind = (ownAllianceId > 0 && aid === ownAllianceId) ? 'alliance' : 'enemy';
								cost = Math.floor(3 + dist);
							}
							this.add(bx, by, kind, cost, shade, cp);
						}
					}
					this.reposition();
				} catch (e) {
					log('markers error', e);
				}
			},
			squareSize: function () {
				return Math.round(Math.max(16, Math.min(26, this.gw * this.zoom * 0.3)));
			},
			add: function (bx, by, kind, cost, withShade, withSquare) {
				var col = COLORS[kind];
				var item = {
					x: bx,
					y: by,
					shade: null,
					square: null
				};
				var bg = this.app.getBackgroundArea();
				var desk = this.app.getDesktop();
				if (withShade) {
					var s = this.poolShade.pop() || new qx.ui.core.Widget().set({
						opacity: 0.45,
						anonymous: true
					});
					s.setBackgroundColor(col.shade);
					if (!s.getLayoutParent()) desk.addAfter(s, bg, {
						left: 0,
						top: 0
					});
					s.show();
					item.shade = s;
				}
				if (withSquare) {
					var q = this.poolSquare.pop() || new qx.ui.basic.Label('').set({
						font: 'bold',
						rich: true,
						textAlign: 'center',
						anonymous: true
					});
					q.setValue('' + cost);
					q.setDecorator(new qx.ui.decoration.Decorator(1, 'solid', '#000000').set({
						backgroundColor: col.square
					}));
					q.setTextColor(col.text);
					if (!q.getLayoutParent()) desk.addAfter(q, bg, {
						left: 0,
						top: 0
					});
					q.show();
					item.square = q;
				}
				this.items.push(item);
			},
			place: function (w, left, top) {
				left = Math.round(left);
				top = Math.round(top);
				if (w.getContentElement().getDomElement()) {
					w.setDomLeft(left);
					w.setDomTop(top);
				}
				w.setLayoutProperties({
					left: left,
					top: top
				});
			},
			reposition: function () {
				try {
					var cw = this.gw * this.zoom;
					var ch = this.gh * this.zoom;
					var size = this.squareSize();
					for (var i = 0; i < this.items.length; i++) {
						var it = this.items[i];
						var left = this.vis.ScreenPosFromWorldPosX(it.x * this.gw);
						var top = this.vis.ScreenPosFromWorldPosY(it.y * this.gh);
						if (it.shade) {
							it.shade.setWidth(Math.round(cw));
							it.shade.setHeight(Math.round(ch));
							this.place(it.shade, left, top);
						}
						if (it.square) {
							it.square.setWidth(size);
							it.square.setHeight(size);
							this.place(it.square, left, top); // top-left corner, as in BaseMove Highlighter
						}
					}
				} catch (e) {
					log('reposition error', e);
				}
			},
			clear: function (dispose) {
				var desk = this.app ? this.app.getDesktop() : null;
				for (var i = 0; i < this.items.length; i++) {
					var it = this.items[i];
					if (it.shade) {
						it.shade.exclude();
						this.poolShade.push(it.shade);
					}
					if (it.square) {
						it.square.exclude();
						this.poolSquare.push(it.square);
					}
				}
				this.items = [];
				if (dispose && desk) {
					var all = this.poolShade.concat(this.poolSquare);
					for (var j = 0; j < all.length; j++) {
						try {
							if (all[j].getLayoutParent()) desk.remove(all[j]);
							all[j].dispose();
						} catch (e) {}
					}
					this.poolShade = [];
					this.poolSquare = [];
				}
			}
		};

		/* ================= PASTE COUNT (from Count Forgotten Bases) ================= */
		var PasteCount = {
			selected: null,
			init: function () {
				var proto = webfrontend.gui.region.RegionCityMenu.prototype;
				if (proto.__countButton_showMenu) throw new Error('Count Forgotten Bases script is still active - skipped');
				if (proto.__moveSuite_showMenu) return;
				proto.__moveSuite_showMenu = proto.showMenu;
				proto.showMenu = function (obj) {
					try {
						PasteCount.selected = obj;
						if (!this.__moveSuiteButtons) {
							this.__moveSuiteButtons = [];
							for (var k in this) {
								try {
									if (this[k] && this[k].basename === 'Composite') {
										var b = new qx.ui.form.Button('Paste Count');
										b.addListener('execute', PasteCount.paste, PasteCount);
										this[k].add(b);
										this.__moveSuiteButtons.push(b);
									}
								} catch (e) {}
							}
						}
						var n = Forgotten.scan(obj.get_RawX(), obj.get_RawY()).count;
						for (var i = 0; i < this.__moveSuiteButtons.length; i++) {
							this.__moveSuiteButtons[i].setLabel('Paste Count (' + n + ')');
						}
					} catch (e) {
						log('paste count menu error', e);
					}
					return this.__moveSuite_showMenu(obj);
				};
			},
			paste: function () {
				try {
					var o = this.selected;
					if (!o) return;
					var x = o.get_RawX();
					var y = o.get_RawY();
					var r = Forgotten.scan(x, y);
					var text = '[coords]' + x + ':' + y + '[/coords] [' + r.count + ' Bases (' + Forgotten.waves(r.count) + ' waves): ' +
						Forgotten.levelsText(r.levels, ' ').replace(/ x /g, 'x') + ' (' + r.average.toFixed(2) + ')]';
					var input = qx.core.Init.getApplication().getChat().getChatWidget().getEditable();
					var dom = input.getContentElement().getDomElement();
					var v = dom.value || '';
					input.setValue([v.substring(0, dom.selectionStart), text, v.substring(dom.selectionEnd)].join(' ').trim());
				} catch (e) {
					log('paste error', e);
				}
			}
		};

		/* ================= AUTO-READ FORGOTTEN REPORTS (from Wavy, off by default) ================= */
		var AutoRead = {
			init: function () {
				phe.cnc.Util.attachNetEvent(ClientLib.Data.MainData.GetInstance().get_Notifications(), 'NotificationAdded', ClientLib.Data.NotificationAdded, this, this.onNotification);
			},
			onNotification: function (n) {
				if (!Settings.get('autoReadForgottenReports')) return;
				try {
					if (n.get_CategoryId() !== ClientLib.Data.ENotificationCategory.Combat) return;
					var id = n.get_MdbId();
					var N = ClientLib.Data.ENotificationId;
					if (id !== N.NPCPlayerCombatBattleDefaultDefense && id !== N.NPCPlayerCombatBattleTotalLostDefense) return;
					var params = n.get_Parameters();
					var key = webfrontend.gui.notifications.NotificationsUtil.ParameterReportId;
					for (var i = 0; i < params.length; i++) {
						if (params[i].t === key) {
							ClientLib.Data.MainData.GetInstance().get_Reports().MarkReportsAsRead([params[i].v[0]], params[i].v[1], false);
							return;
						}
					}
				} catch (e) {
					log('auto-read error', e);
				}
			}
		};

		/* ================= SETTINGS WINDOW ================= */
		var SettingsUI = {
			win: null,
			init: function () {
				// Same way ReplayShare adds its entry: the game's own "Scripts" menu in the top bar.
				try {
					var scriptsButton = qx.core.Init.getApplication().getMenuBar().getScriptsButton();
					scriptsButton.Add('Movement Suite');
					var children = scriptsButton.getMenu().getChildren();
					children[children.length - 1].addListener('execute', this.open, this);
					return;
				} catch (e) {
					log('Scripts menu not available, using map button instead -', e && e.message);
				}
				var btn = new qx.ui.form.Button('Movement Suite').set({
					toolTipText: 'Move Suite settings',
					minWidth: 110,
					height: 32,
					padding: [2, 6],
					font: 'bold'
				});
				btn.addListener('execute', this.open, this);
				qx.core.Init.getApplication().getDesktop().add(btn, {
					right: 150,
					top: 65
				});
			},
			open: function () {
				if (!this.win) {
					var w = new qx.ui.window.Window('Move Suite').set({
						layout: new qx.ui.layout.VBox(6),
						showMinimize: false,
						showMaximize: false,
						allowMaximize: false,
						resizable: false,
						contentPadding: 10
					});
					var add = function (key, text) {
						var cb = new qx.ui.form.CheckBox(text).set({
							value: !!Settings.get(key),
							textColor: '#ffffff'
						});
						cb.addListener('changeValue', function (e) {
							Settings.set(key, e.getData());
						});
						w.add(cb);
					};
					add('cpMarkers', 'CP number squares while moving');
					add('shadeMarkers', 'Green / red cell shading while moving');
					add('autoReadForgottenReports', 'Mark Forgotten attack reports as read automatically');
					w.add(new qx.ui.basic.Label('Marker changes apply on the next cell you hover.').set({
						textColor: '#cccccc'
					}));
					qx.core.Init.getApplication().getDesktop().add(w, {
						right: 190,
						top: 65
					});
					this.win = w;
				}
				this.win.open();
			}
		};


		/* ================= THE MOVEMENT (petui, GPL) ================= */
        function createTheMovement() {
            console.log('[MoveSuite] The Movement classes loaded');
            qx.Class.define('MSMovement', {
                type: 'singleton',
                extend: Object,
                members: {
                    entrypoints: [],
                    actions: [],
                    /**
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     */
                    registerEntrypoint: function (entrypoint) {
                        qx.core.Assert.assertInterface(entrypoint, MSMovement.Entrypoint.Interface);
                        this.entrypoints.push(entrypoint);
                        for (var i = 0; i < this.actions.length; i++) {
                            entrypoint.addAction(this.actions[i]);
                        }
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     */
                    registerAction: function (action) {
                        qx.core.Assert.assertInterface(action, MSMovement.Action.Interface);
                        this.actions.push(action);
                        for (var i = 0; i < this.entrypoints.length; i++) {
                            this.entrypoints[i].addAction(action);
                        }
                    }
                }
            });
            qx.Interface.define('MSMovement.Entrypoint.Interface', {
                members: {
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @returns {Number}
                     */
                    addAction: function (action) {
                        this.assertInterface(action, MSMovement.Action.Interface);
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     */
                    execute: function (action, regionObject) {
                        this.assertInterface(action, MSMovement.Action.Interface);
                        this.assertInstance(regionObject, ClientLib.Vis.Region.RegionObject);
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {Object} undoDetails
                     */
                    onExecution: function (action, regionObject, undoDetails) {
                        this.assertInterface(action, MSMovement.Action.Interface);
                        this.assertInstance(regionObject, ClientLib.Vis.Region.RegionObject);
                        this.assertInstance(undoDetails, Object);
                    }
                }
            });
            qx.Class.define('MSMovement.Entrypoint.Abstract', {
                type: 'abstract',
                extend: Object,
                implement: [MSMovement.Entrypoint.Interface],
                construct: function (history) {
                    this.history = history;
                    this.actions = {};
                },
                members: {
                    actions: null,
                    history: null,
                    actionCount: 0,
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @returns {Number}
                     */
                    addAction: function (action) {
                        this.actions[this.actionCount] = action;
                        return this.actionCount++;
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     */
                    execute: function (action, regionObject) {
                        var undoDetails = action.execute(regionObject, this);
                        if (!qx.Class.hasInterface(action.constructor, MSMovement.Action.IndirectExecutionInterface)) {
                            this.onExecution(action, regionObject, undoDetails);
                        }
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {Object} undoDetails
                     */
                    onExecution: function (action, regionObject, undoDetails) {
                        for (var i in this.actions) {
                            if (qx.Class.hasInterface(this.actions[i].constructor, MSMovement.Action.ObserverInterface)) {
                                this.actions[i].onActionExecute(action, regionObject);
                            }
                        }
                        this.history.push(action, undoDetails);
                    }
                }
            });
            qx.Class.define('MSMovement.Entrypoint.RegionMenu', {
                extend: MSMovement.Entrypoint.Abstract,
                construct: function (history) {
                    MSMovement.Entrypoint.Abstract.call(this, history);
                    // MOD 22.3-6
                    this.selectedObjectMemberName = webfrontend.gui.region.RegionCityMenu.prototype.onTick.toString().match(/this\.([A-Za-z0-9_]+)!==null\)?{?&?&?this\.[A-Za-z0-9_]+\(\)/)[1];
                    this.actionButtons = {};
                    this.blankMenu = new qx.ui.container.Composite(new qx.ui.layout.VBox(0)).set({
                        padding: 2
                    });
                    webfrontend.gui.region.RegionCityMenu.getInstance().addListener('appear', this.__onRegionCityMenuAppear, this);
                },
                members: {
                    actionButtons: null,
                    blankMenu: null,
                    selectedObjectMemberName: null,
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @returns {Number}
                     */
                    addAction: function (action) {
                        var id = MSMovement.Entrypoint.Abstract.prototype.addAction.call(this, action);
                        var button;
                        if (qx.Class.hasInterface(action.constructor, MSMovement.Action.TwoStepExecutionInterface)) {
                            button = new qx.ui.form.MenuButton().set({
                                appearance: 'button',
                                menu: new qx.ui.menu.Menu().set({
                                    position: 'right-top'
                                })
                            });
                            if (this.__isMenuButtonBroken()) {
                                button.addListener('pointerdown', button.open, button);
                            }
                        } else {
                            button = new qx.ui.form.Button();
                        }
                        button.set({
                            label: this.__formatActionName(action),
                            paddingLeft: -1,
                            paddingRight: -1
                        });
                        button.setUserData('actionId', id);
                        button.addListener('execute', this.__onClickActionButton, this);
                        this.actionButtons[id] = button;
                        return id;
                    },
                    /**
                     * Detects if browser is affected by {@link https://github.com/qooxdoo/qooxdoo/issues/9182}
                     * @returns {Boolean}
                     */
                    __isMenuButtonBroken: function () {
                        return 'PointerEvent' in window && !qx.bom.client.Event.getMsPointer();
                    },
                    __onRegionCityMenuAppear: function () {
                        var menu = webfrontend.gui.region.RegionCityMenu.getInstance();
                        var regionObject = menu[this.selectedObjectMemberName];
                        if (!menu.hasChildren()) {
                            menu.add(this.blankMenu);
                        }
                        var subMenu = menu.getChildren()[0];
                        for (var id in this.actions) {
                            if (this.actions[id].supports(regionObject)) {
                                subMenu.add(this.actionButtons[id]);
                                this.actionButtons[id].setLabel(this.__formatActionName(this.actions[id]));
                            } else if (this.actionButtons[id].getLayoutParent() === subMenu) {
                                subMenu.remove(this.actionButtons[id]);
                            }
                        }
                    },
                    /**
                     * @param {qx.event.type.Event} event
                     */
                    __onClickActionButton: function (event) {
                        var id = event.getTarget().getUserData('actionId');
                        var action = this.actions[id];
                        var regionObject = webfrontend.gui.region.RegionCityMenu.getInstance()[this.selectedObjectMemberName];
                        this.execute(action, regionObject);
                        if (qx.Class.hasInterface(action.constructor, MSMovement.Action.TwoStepExecutionInterface)) {
                            var options = action.getTwoStepOptions();
                            var twoStepMenu = event.getTarget().getMenu();
                            this.__clearMenu(twoStepMenu);
                            for (var i = 0; i < options.length; i++) {
                                var option = options[i];
                                var menuButton = new qx.ui.menu.Button(option.label).set({
                                    marginLeft: -12,
                                    textColor: option.color
                                });
                                menuButton.setUserData('actionId', id);
                                menuButton.setUserData('optionData', option.data);
                                menuButton.addListener('execute', this.__onClickTwoStepMenuButton, this);
                                twoStepMenu.add(menuButton);
                            }
                        } else {
                            // MOD 20.3 by Netquik
                            try {
                                var city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentCityId();
                                qx.core.Init.getApplication().getBackgroundArea().closeCityInfo();
                                ClientLib.Data.MainData.GetInstance().get_Cities().set_CurrentCityId(city);
                            } catch (e) {
                                console.log('[MoveSuite] menu close: error from another script ignored -', e && e.message);
                            }
                        }
                    },
                    /**
                     * @param {qx.event.type.Event} event
                     */
                    __onClickTwoStepMenuButton: function (event) {
                        var button = event.getTarget();
                        var id = button.getUserData('actionId');
                        var optionData = button.getUserData('optionData');
                        this.actions[id].onTwoStepOptionSelected(optionData, button.getLabel());
                    },
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @returns {String}
                     */
                    __formatActionName: function (action) {
                        var name = action.getName();
                        if (qx.Class.hasInterface(action.constructor, MSMovement.Action.TwoStepExecutionInterface)) {
                            name += ' \u00BB';
                        }
                        return name;
                    },
                    /**
                     * @param {qx.ui.menu.Menu} menu
                     */
                    __clearMenu: function (menu) {
                        var children = menu.getChildren();
                        menu.removeAll();
                        for (var i = 0; i < children.length; i++) {
                            children[i].dispose();
                        }
                    }
                }
            });
            qx.Class.define('MSMovement.History', {
                extend: Object,
                construct: function () {
                    this.changes = [];
                },
                members: {
                    changes: null,
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {Object} undoDetails
                     */
                    push: function (action, undoDetails) {
                        this.changes.push({
                            action: action,
                            details: undoDetails
                        });
                    },
                    /**
                     * @returns {Boolean}
                     */
                    isEmpty: function () {
                        return !this.changes.length;
                    },
                    /**
                     * @returns {String}
                     */
                    getLastActionName: function () {
                        if (!this.changes.length) {
                            throw new Error(this.name + '.prototype.getLastActionName called when history is empty');
                        }
                        return this.changes[this.changes.length - 1].action.getName();
                    },
                    /**
                     * @returns {Boolean}
                     */
                    undo: function () {
                        if (!this.changes.length) {
                            throw new Error(this.name + '.prototype.undo called when history is empty');
                        }
                        var entry = this.changes.pop();
                        entry.action.undo(entry.details);
                        return this.changes.length > 0;
                    },
                    clear: function () {
                        this.changes = [];
                    }
                }
            });
            qx.Class.define('MSMovement.WorldManipulator', {
                extend: Object,
                construct: function (regionManipulator, worldObjectWrapper, hash) {
                    this.regionManipulator = regionManipulator;
                    this.worldObjectWrapper = worldObjectWrapper;
                    this.hash = hash;
                    this.dirtySectors = {};
                    //MOD 22.3-4 (multiple)
                    var matches = ClientLib.Data.WorldSector.prototype.SetDetails.toString().match(/case \$I\.[A-Z]{6}\.City:.+?this\.([A-Z]{6})\.[A-Z]{6}\(\(?\(?[a-z]<<(?:16|0x10)\)?\|[a-z]\)?,[a-z]\).+?[a-z]=this\.([A-Z]{6})\.d\[[a-z]\.[A-Z]{6}\].+?[a-z]=\(?\(?[a-z]\.([A-Z]{6})!=0.+?this\.([A-Z]{6})\.d\[[a-z]\.\3\]\s?:\s?null/);
                    this.worldSectorObjectsMemberName = matches[1];
                    this.worldSectorPlayersMemberName = matches[2];
                    this.playerAllianceDataIndexMemberName = matches[3];
                    this.worldSectorAlliancesMemberName = matches[4];
                    this.playerIdMemberName = ClientLib.Vis.Region.RegionCity.prototype.get_PlayerId.toString().match(/(?:return |:)[A-Za-z]+\.([A-Z]{6});?}/)[1];
                    this.playerNameMemberName = ClientLib.Vis.Region.RegionCity.prototype.get_PlayerName.toString().match(/(?:return |:)[A-Za-z]+\.([A-Z]{6});?}/)[1];
                    this.playerFactionMemberName = ClientLib.Vis.Region.RegionCity.prototype.get_PlayerFaction.toString().match(/(?:return |:)[A-Za-z]+\.([A-Z]{6});?}/)[1];
                    this.allianceIdMemberName = ClientLib.Vis.Region.RegionCity.prototype.get_AllianceId.toString().match(/(?:return |:)[A-Za-z]+\.([A-Z]{6});?}/)[1];
                    this.allianceNameMemberName = ClientLib.Vis.Region.RegionCity.prototype.get_AllianceName.toString().match(/(?:return |:)[A-Za-z]+\.([A-Z]{6});?}/)[1];
                    this.worldSectorVersionMemberName = ClientLib.Data.WorldSector.prototype.get_Version.toString().match(/return this\.([A-Z]{6})/)[1];
                    this.updateData$ctorMethodName = ClientLib.Vis.MouseTool.CreateUnitTool.prototype.Activate.toString().match(/\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\(new \$I\.[A-Z]{6}\)\.([A-Z]{6})\(this,this\.[A-Z]{6}\)\);/)[1];
                },
                members: {
                    regionManipulator: null,
                    worldObjectWrapper: null,
                    hash: null,
                    dirtySectors: null,
                    worldSectorObjectsMemberName: null,
                    worldSectorPlayersMemberName: null,
                    playerAllianceDataIndexMemberName: null,
                    worldSectorAlliancesMemberName: null,
                    playerIdMemberName: null,
                    playerNameMemberName: null,
                    playerFactionMemberName: null,
                    allianceIdMemberName: null,
                    allianceNameMemberName: null,
                    worldSectorVersionMemberName: null,
                    updateData$ctorMethodName: null,
                    /**
                     * @param {ClientLib.Data.WorldSector} sector
                     */
                    markDirty: function (sector) {
                        if (!(sector.get_Id() in this.dirtySectors)) {
                            this.dirtySectors[sector.get_Id()] = {
                                alliance: [],
                                player: []
                            };
                        }
                    },
                    /**
                     * @returns {Boolean}
                     */
                    isDirty: function () {
                        return Object.keys(this.dirtySectors).length > 0;
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector} sourceSector
                     * @param {ClientLib.Data.WorldSector} targetSector
                     * @param {ClientLib.Data.WorldSector.WorldObjectCity} worldObject
                     * @returns {Number}
                     */
                    __getOrCreatePlayerDataIdFromWorldObject: function (sourceSector, targetSector, worldObject) {
                        var playerData = sourceSector.GetPlayer(this.worldObjectWrapper.getPlayerDataIndex(worldObject));
                        var allianceData = sourceSector.GetAlliance(playerData[this.playerAllianceDataIndexMemberName]);
                        return this.getOrCreatePlayerDataId(targetSector, playerData[this.playerIdMemberName], playerData[this.playerNameMemberName], playerData[this.playerFactionMemberName], allianceData ? allianceData[this.allianceIdMemberName] : 0, allianceData ? allianceData[this.allianceNameMemberName] : '');
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector} targetSector
                     * @param {Number} allianceId
                     * @param {String} allianceName
                     * @param {ClientLib.Base.EFactionType} [playerFaction]
                     * @returns {Number}
                     */
                    createAnonymousPlayerDataId: function (targetSector, allianceId, allianceName, playerFaction) {
                        playerFaction = playerFaction || ClientLib.Base.EFactionType.NotInitialized;
                        return this.getOrCreatePlayerDataId(targetSector, 0, '\uFEFF', playerFaction, allianceId, allianceName);
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector} targetSector
                     * @param {Number} playerId
                     * @param {String} playerName
                     * @param {ClientLib.Base.EFactionType} playerFaction
                     * @param {Number} allianceId
                     * @param {String} allianceName
                     * @returns {Number}
                     */
                    getOrCreatePlayerDataId: function (targetSector, playerId, playerName, playerFaction, allianceId, allianceName) {
                        var sectorPlayers = targetSector[this.worldSectorPlayersMemberName];
                        var playerDataId = null;
                        if (playerId !== 0) {
                            for (var dataId in sectorPlayers.d) {
                                if (sectorPlayers.d[dataId][this.playerIdMemberName] === playerId) {
                                    playerDataId = dataId;
                                    break;
                                }
                            }
                        }
                        if (playerDataId === null) {
                            var sectorChanges = this.dirtySectors[targetSector.get_Id()] || {
                                alliance: [],
                                player: []
                            };
                            var sectorAlliances = targetSector[this.worldSectorAlliancesMemberName];
                            var allianceDataId = null;
                            for (dataId in sectorAlliances.d) {
                                if (sectorAlliances.d[dataId][this.allianceIdMemberName] === allianceId) {
                                    allianceDataId = dataId;
                                    break;
                                }
                            }
                            if (allianceDataId === null) {
                                var allianceData = (new ClientLib.Data.WorldSector.Alliance).$ctor(
                                    this.hash.encodeNumber(allianceId) + this.hash.encodeNumber(0) // unused
                                    +
                                    allianceName, 0);
                                var index = 1024;
                                while (sectorAlliances.d[--index]);
                                sectorAlliances.d[index] = allianceData;
                                sectorAlliances.c++;
                                allianceDataId = index;
                                sectorChanges.alliance.push(index);
                            }
                            var factionAndAllianceMask = ((playerFaction % 4) << 1) | (allianceDataId << 3);
                            var playerData = (new ClientLib.Data.WorldSector.Player).$ctor(
                                this.hash.encodeNumber(playerId) + this.hash.encodeNumber(0) // unused
                                +
                                this.hash.encodeNumber(factionAndAllianceMask, 2) + playerName, 0);
                            index = 1024;
                            while (sectorPlayers.d[--index]);
                            sectorPlayers.d[index] = playerData;
                            sectorPlayers.c++;
                            playerDataId = index;
                            sectorChanges.player.push(index);
                            this.dirtySectors[targetSector.get_Id()] = sectorChanges;
                        }
                        return playerDataId;
                    },
                    /**
                     * @param {Object} object
                     * @returns {Object}
                     */
                    __clone: function (object) {
                        var clone = new object.constructor();
                        for (var key in object) {
                            if (object.hasOwnProperty(key)) {
                                clone[key] = object[key];
                            }
                        }
                        return clone;
                    },
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     * @returns {Number}
                     */
                    __encodeSectorCoords: function (x, y) {
                        return ((y % 0x20) << 0x10) | (x % 0x20);
                    },
                    /**
                     * @param {Number} sourceX
                     * @param {Number} sourceY
                     * @param {Number} destinationX
                     * @param {Number} destinationY
                     */
                    relocate: function (sourceX, sourceY, destinationX, destinationY) {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        var sourceSector = world.GetWorldSectorByCoords(sourceX, sourceY);
                        var destinationSector = world.GetWorldSectorByCoords(destinationX, destinationY);
                        var encodedSourceSectorCoords = this.__encodeSectorCoords(sourceX, sourceY);
                        var worldObject = sourceSector[this.worldSectorObjectsMemberName].d[encodedSourceSectorCoords];
                        if (sourceSector !== destinationSector) {
                            var playerDataId = this.__getOrCreatePlayerDataIdFromWorldObject(sourceSector, destinationSector, worldObject);
                            this.worldObjectWrapper.setPlayerDataIndex(worldObject, playerDataId);
                        }
                        this.insertWorldObject(worldObject, destinationX, destinationY);
                        this.removeWorldObject(sourceX, sourceY);
                        this.markDirty(sourceSector);
                        this.markDirty(destinationSector);
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @param {Number} x
                     * @param {Number} y
                     */
                    insertWorldObject: function (worldObject, x, y) {
                        var sector = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y);
                        var encodedSectorCoords = this.__encodeSectorCoords(x, y);
                        sector[this.worldSectorObjectsMemberName].d[encodedSectorCoords] = worldObject;
                    },
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     */
                    removeWorldObject: function (x, y) {
                        var sector = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y);
                        var encodedSectorCoords = this.__encodeSectorCoords(x, y);
                        delete sector[this.worldSectorObjectsMemberName].d[encodedSectorCoords];
                    },
                    reset: function () {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        for (var sectorId in this.dirtySectors) {
                            var changes = this.dirtySectors[sectorId];
                            var sector = world.GetSector(sectorId);
                            if (changes.alliance.length > 0) {
                                var alliances = sector[this.worldSectorAlliancesMemberName];
                                for (var i = 0; i < changes.alliance.length; i++) {
                                    delete alliances.d[changes.alliance[i]];
                                }
                            }
                            if (changes.player.length > 0) {
                                var players = sector[this.worldSectorPlayersMemberName];
                                for (var i = 0; i < changes.player.length; i++) {
                                    delete players.d[changes.player[i]];
                                }
                            }
                            // Resetting version causes the whole sector to reload in next Poll request
                            sector[this.worldSectorVersionMemberName] = 0;
                        }
                        this.dirtySectors = {};
                        ClientLib.Net.CommunicationManager.GetInstance().RegisterDataReceiver('WORLD', (new ClientLib.Net.UpdateData)[this.updateData$ctorMethodName](this, this.__updateWorldDetour));
                    },
                    /**
                     * @param {String} type
                     * @param {Object} data
                     */
                    __updateWorldDetour: function (type, data) {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        world.Update(type, data);
                        if (type === 'WORLD') {
                            this.regionManipulator.updateVisuals();
                            ClientLib.Net.CommunicationManager.GetInstance().RegisterDataReceiver('WORLD', (new ClientLib.Net.UpdateData)[this.updateData$ctorMethodName](world, world.Update));
                        }
                    }
                }
            });
            qx.Class.define('MSMovement.RegionManipulator', {
                extend: Object,
                construct: function (worldObjectWrapper) {
                    this.worldObjectWrapper = worldObjectWrapper;
                    // MOD 22.3-3 (multiple)
                    this.worldSetTerritoryOwnershipMethodName = ClientLib.Data.EndGame.HubCenter.prototype.$ctor.toString().match(/[a-z]\.([A-Z]{6})\([a-z],[a-z],\$I\.[A-Z]{6}\.NPC,0,0,100,(?:true|!0)\);/)[1];
                    this.regionUpdateMethodName = ClientLib.Vis.Region.Region.prototype.SetPosition.toString().match(/this\.([A-Z]{6})\(\)/)[1];
                    var updateSectorsMethodName = ClientLib.Vis.Region.Region.prototype.SetActive.toString().match(/this\.([A-Z]{6})\(\)/)[1];
                    var matches = ClientLib.Vis.Region.Region.prototype[updateSectorsMethodName].toString().match(/([a-z])\.\$r=this\.([A-Z]{6})\.([A-Z]{6})\([a-z],\1\),([a-z])=\1\.b,\1\.\$r.+\4=\(new \$I\.([A-Z]{6})\)\.([A-Z]{6})\(this,\s?\(?([a-z])\.[A-Z]{6}\(\)\*(?:32|0x20)\)?,\s?\(?\7\.[A-Z]{6}\(\)\*(?:32|0x20)\)\)?/);
                    this.regionSectorsMemberName = matches[2];
                    this.regionSectorsTryGetValueMethodName = matches[3];
                    var regionSectorClassName = matches[5];
                    var regionSector$ctorMethodName = matches[6];
                    this.regionSectorObjectsMemberName = $I[regionSectorClassName].prototype[regionSector$ctorMethodName].toString().match(/this\.([A-Z]{6})=\$I\.[A-Z]{6,12}\.[A-Z]{6}\(\$I\.[A-Z]{6},(?:32|0x20),\s?(?:32|0x20)\)/)[1];
                },
                members: {
                    worldObjectWrapper: null,
                    worldSetTerritoryOwnershipMethodName: null,
                    regionUpdateMethodName: null,
                    regionSectorsMemberName: null,
                    regionSectorsTryGetValueMethodName: null,
                    regionSectorObjectsMemberName: null,
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     */
                    removeInfluence: function (x, y) {
                        this.setInfluence(x, y, ClientLib.Data.EOwnerType.Player, 0, 0, 0, false);
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @param {Number} x
                     * @param {Number} y
                     * @param {Number} [allianceId]
                     * @param {Number} [playerId]
                     */
                    insertObjectInfluence: function (worldObject, x, y, allianceId, playerId) {
                        var ownerType, ownerId;
                        switch (worldObject.Type) {
                            case ClientLib.Data.WorldSector.ObjectType.City:
                            case ClientLib.Data.WorldSector.ObjectType.Ruin:
                                var hasAlliance = allianceId !== 0 || playerId === 0;
                                ownerType = hasAlliance ? ClientLib.Data.EOwnerType.Alliance : ClientLib.Data.EOwnerType.Player;
                                ownerId = hasAlliance ? allianceId : playerId;
                                break;
                            case ClientLib.Data.WorldSector.ObjectType.NPCBase:
                                ownerType = ClientLib.Data.EOwnerType.NPC;
                                ownerId = 0;
                                break;
                            default:
                                throw new Error(this.name + '.prototype.insertObjectInfluence called with unsupported worldObject');
                        }
                        this.setInfluence(x, y, ownerType, ownerId, this.worldObjectWrapper.getTerritoryRadius(worldObject), this.worldObjectWrapper.getBaseLevel(worldObject), true);
                    },
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     * @param {Number} allianceId
                     * @param {Number} playerId
                     * @param {Number} territoryRadius
                     * @param {Number} baseLevel
                     */
                    insertPlayerInfluence: function (x, y, allianceId, playerId, territoryRadius, baseLevel) {
                        var hasAlliance = allianceId !== 0 || playerId === 0;
                        var ownerId = hasAlliance ? allianceId : playerId;
                        this.setInfluence(x, y, hasAlliance ? ClientLib.Data.EOwnerType.Alliance : ClientLib.Data.EOwnerType.Player, ownerId, territoryRadius, baseLevel, true);
                    },
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     * @param {ClientLib.Data.EOwnerType} ownerType
                     * @param {Number} ownerId
                     * @param {Number} territoryRadius
                     * @param {Number} baseLevel
                     * @param {Boolean} isBlocked
                     * @returns {Boolean} True if territory changed, false if it remained as is
                     */
                    setInfluence: function (x, y, ownerType, ownerId, territoryRadius, baseLevel, isBlocked) {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        return world[this.worldSetTerritoryOwnershipMethodName](x, y, ownerType, ownerId, territoryRadius, baseLevel, isBlocked);
                    },
                    updateVisuals: function () {
                        ClientLib.Vis.VisMain.GetInstance().get_Region()[this.regionUpdateMethodName]();
                    },
                    /**
                     * @param {Number} territoryRadius
                     * @param {Number} baseLevel
                     * @param {Number} allianceId
                     * @param {Number} playerId
                     * @param {Number} sourceX
                     * @param {Number} sourceY
                     * @param {Number} destinationX
                     * @param {Number} destinationY
                     */
                    __relocateTerritory: function (territoryRadius, baseLevel, allianceId, playerId, sourceX, sourceY, destinationX, destinationY) {
                        this.removeInfluence(sourceX, sourceY);
                        this.insertPlayerInfluence(destinationX, destinationY, allianceId, playerId, territoryRadius, baseLevel);
                        this.updateVisuals();
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObjectCity} worldObjectCity
                     * @param {Number} allianceId
                     * @param {Number} playerId
                     * @param {Number} sourceX
                     * @param {Number} sourceY
                     * @param {Number} destinationX
                     * @param {Number} destinationY
                     */
                    relocateWorldObjectCityTerritory: function (worldObjectCity, allianceId, playerId, sourceX, sourceY, destinationX, destinationY) {
                        var territoryRadius = this.worldObjectWrapper.getTerritoryRadius(worldObjectCity);
                        var baseLevel = this.worldObjectWrapper.getBaseLevel(worldObjectCity);
                        this.__relocateTerritory(territoryRadius, baseLevel, allianceId, playerId, sourceX, sourceY, destinationX, destinationY);
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity} regionCity
                     * @param {Number} destinationX
                     * @param {Number} destinationY
                     */
                    relocateRegionCityTerritory: function (regionCity, destinationX, destinationY) {
                        var worldObject = this.worldObjectWrapper.getWorldObject(regionCity);
                        this.relocateWorldObjectCityTerritory(worldObject, regionCity.get_AllianceId(), regionCity.get_PlayerId(), regionCity.get_RawX(), regionCity.get_RawY(), destinationX, destinationY);
                    },
                    /**
                     * @param {Number} x
                     * @param {Number} y
                     */
                    removeObject: function (x, y) {
                        var sectorId = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y).get_Id();
                        var region = ClientLib.Vis.VisMain.GetInstance().get_Region();
                        var regionX = x % 0x20;
                        var regionY = y % 0x20;
                        var temp = {};
                        if (region[this.regionSectorsMemberName][this.regionSectorsTryGetValueMethodName](sectorId, temp)) {
                            var regionSector = temp.b;
                            if (regionSector[this.regionSectorObjectsMemberName][regionX][regionY] !== null) {
                                regionSector[this.regionSectorObjectsMemberName][regionX][regionY].Dispose();
                                regionSector[this.regionSectorObjectsMemberName][regionX][regionY] = null;
                            }
                        }
                    }
                }
            });
            qx.Class.define('MSMovement.WorldObjectWrapper', {
                extend: Object,
                construct: function () {
                    this.visObjectTypeNameMap = {};
                    // MOD 22.3-2 (multiple)
                    this.visObjectTypeNameMap[ClientLib.Vis.VisObject.EObjectType.RegionCityType] = ClientLib.Vis.Region.RegionCity.prototype.get_ConditionDefense.toString().match(/&&\(?this\.([A-Z]{6})\.[A-Z]{6}>=0/)[1];
                    this.visObjectTypeNameMap[ClientLib.Vis.VisObject.EObjectType.RegionNPCBase] = ClientLib.Vis.Region.RegionNPCBase.prototype.get_BaseLevel.toString().match(/return this\.([A-Z]{6})\.[A-Z]{6}/)[1];
                    this.territoryRadiusMemberNameMap = {};
                    this.territoryRadiusMemberNameMap[ClientLib.Data.WorldSector.ObjectType.City] = ClientLib.Data.WorldSector.WorldObjectCity.prototype.$ctor.toString().match(/this\.([A-Z]{6})=\(?\(?[a-z]>>(?:17|0x\d+)\)?&15\)?/)[1];
                    this.territoryRadiusMemberNameMap[ClientLib.Data.WorldSector.ObjectType.NPCBase] = ClientLib.Data.WorldSector.WorldObjectNPCBase.prototype.$ctor.toString().match(/this\.([A-Z]{6})=\(?\(?[a-z]>>(?:18|0x\d+)\)?&15\)?/)[1];
                    this.territoryRadiusMemberNameMap[ClientLib.Data.WorldSector.ObjectType.Ruin] = ClientLib.Data.WorldSector.WorldObjectRuin.prototype.$ctor.toString().match(/this\.([A-Z]{6})=\(?\(?[a-z]>>9\)?&15\)?/)[1];
                    this.baseLevelMemberNameMap = {};
                    this.baseLevelMemberNameMap[ClientLib.Data.WorldSector.ObjectType.City] = ClientLib.Vis.Region.RegionCity.prototype.get_BaseLevel.toString().match(/return this\.[A-Z]{6}\.([A-Z]{6})/)[1];
                    this.baseLevelMemberNameMap[ClientLib.Data.WorldSector.ObjectType.NPCBase] = ClientLib.Vis.Region.RegionNPCBase.prototype.get_BaseLevel.toString().match(/return this\.[A-Z]{6}\.([A-Z]{6})/)[1];
                    this.baseLevelMemberNameMap[ClientLib.Data.WorldSector.ObjectType.Ruin] = ClientLib.Vis.Region.RegionRuin.prototype.get_BaseLevel.toString().match(/return this\.[A-Z]{6}\.([A-Z]{6})/)[1];
                    this.playerDataIndexMemberNameMap = {};
                    this.playerDataIndexMemberNameMap[ClientLib.Data.WorldSector.ObjectType.City] = ClientLib.Data.WorldSector.prototype.SetDetails.toString().match(/case \$I\.[A-Z]{6}\.City:.+?([a-z])=this\.[A-Z]{6}\.d\[[a-z]\.([A-Z]{6})\].+?\1==null\)(?:{return false;}|\?!1)/)[2];
                    this.playerDataIndexMemberNameMap[ClientLib.Data.WorldSector.ObjectType.Ruin] = ClientLib.Data.WorldSector.prototype.SetDetails.toString().match(/case \$I\.[A-Z]{6}\.Ruin:.+?([a-z])=this\.[A-Z]{6}\.d\[[a-z]\.([A-Z]{6})\].+?\1==null\)(?:{return false;}|\?!1)/)[2];
                },
                members: {
                    visObjectTypeNameMap: null,
                    territoryRadiusMemberNameMap: null,
                    baseLevelMemberNameMap: null,
                    playerDataIndexMemberNameMap: null,
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {ClientLib.Data.WorldSector.WorldObject}
                     */
                    getWorldObject: function (regionObject) {
                        var visObjectType = regionObject.get_VisObjectType();
                        if (visObjectType in this.visObjectTypeNameMap) {
                            return regionObject[this.visObjectTypeNameMap[visObjectType]];
                        }
                        return ClientLib.Data.MainData.GetInstance().get_World().GetObjectFromPosition(regionObject.get_RawX(), regionObject.get_RawY());
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @returns {Number}
                     */
                    getTerritoryRadius: function (worldObject) {
                        if (!(worldObject.Type in this.territoryRadiusMemberNameMap)) {
                            throw new Error(this.name + '.prototype.getTerritoryRadius called with unsupported worldObject');
                        }
                        return worldObject[this.territoryRadiusMemberNameMap[worldObject.Type]];
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @param {Number} territoryRadius
                     */
                    setTerritoryRadius: function (worldObject, territoryRadius) {
                        if (!(worldObject.Type in this.territoryRadiusMemberNameMap)) {
                            throw new Error(this.name + '.prototype.setTerritoryRadius called with unsupported worldObject');
                        }
                        worldObject[this.territoryRadiusMemberNameMap[worldObject.Type]] = territoryRadius;
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @returns {Number}
                     */
                    getBaseLevel: function (worldObject) {
                        if (!(worldObject.Type in this.baseLevelMemberNameMap)) {
                            throw new Error(this.name + '.prototype.getBaseLevel called with unsupported worldObject');
                        }
                        return worldObject[this.baseLevelMemberNameMap[worldObject.Type]];
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObject} worldObject
                     * @param {Number} baseLevel
                     */
                    setBaseLevel: function (worldObject, baseLevel) {
                        if (!(worldObject.Type in this.baseLevelMemberNameMap)) {
                            throw new Error(this.name + '.prototype.setBaseLevel called with unsupported worldObject');
                        }
                        worldObject[this.baseLevelMemberNameMap[worldObject.Type]] = baseLevel;
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObjectCity|ClientLib.Data.WorldSector.WorldObjectRuin} worldObject
                     * @returns {Number}
                     */
                    getPlayerDataIndex: function (worldObject) {
                        if (!(worldObject.Type in this.playerDataIndexMemberNameMap)) {
                            throw new Error(this.name + '.prototype.getPlayerDataIndex called with unsupported worldObject');
                        }
                        return worldObject[this.playerDataIndexMemberNameMap[worldObject.Type]];
                    },
                    /**
                     * @param {ClientLib.Data.WorldSector.WorldObjectCity|ClientLib.Data.WorldSector.WorldObjectRuin} worldObject
                     * @param {Number} playerDataIndex
                     */
                    setPlayerDataIndex: function (worldObject, playerDataIndex) {
                        if (!(worldObject.Type in this.playerDataIndexMemberNameMap)) {
                            throw new Error(this.name + '.prototype.setPlayerDataIndex called with unsupported worldObject');
                        }
                        worldObject[this.playerDataIndexMemberNameMap[worldObject.Type]] = playerDataIndex;
                    }
                }
            });
            qx.Class.define('MSMovement.TerritoryIdentity', {
                extend: Object,
                construct: function () { //MOD NOEVIL
                    this.GetTerritoryTypeByCoordinatesMethodName = ClientLib.Data.World.prototype.CheckFoundBase.toString().match(/switch\s?\(this\.([A-Z]{6})\([a-z],[a-z]\)\)/)[1];
                    /*  var rewrittenFunctionBody = ClientLib.Data.World.prototype.GetTerritoryTypeByCoordinates.toString().replace(/^(function\s*\()/, '$1territoryIdentity,').replace(/var ([a-z])=(\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\))\.[A-Z]{6}\(\);var ([a-z])=\2\.[A-Z]{6}\(\);/, 'var $1=territoryIdentity.playerId;var $3=territoryIdentity.allianceId;');
                     var fnBody = rewrittenFunctionBody.substring(rewrittenFunctionBody.indexOf('{') + 1, rewrittenFunctionBody.lastIndexOf('}'));
                     var args = rewrittenFunctionBody.substring(rewrittenFunctionBody.indexOf("(") + 1, rewrittenFunctionBody.indexOf(")"));
                     this.GetTerritoryTypeByCoordinatesPatched = new Evil(args, fnBody); */
                    /* var GTTM = ClientLib.Data.World.prototype.GetTerritoryTypeByCoordinates.toString().match(/var \$.+this\.([a-zA-Z]+).+{case \$\I.([a-zA-Z]+).+{return \$\I.([a-zA-Z]+)/); */
                    this.GetTerritoryTypeByCoordinatesPatched = function (territoryIdentity, a, b) {
                        //var $createHelper;
                        var c = this.GetOwner(a, b);
                        var d = territoryIdentity.playerId;
                        var e = territoryIdentity.allianceId;
                        var f = c >> 29;
                        var g = c & 536870911;
                        switch (f) {
                            case ClientLib.Data.EOwnerType.Player:
                                if (g == 0 || g != d) {
                                    if (g == 0) return ClientLib.Data.ETerritoryType.Neutral;
                                    break
                                }
                                return ClientLib.Data.ETerritoryType.Own;
                            case ClientLib.Data.EOwnerType.Alliance:
                                if (g != e) break;
                                return ClientLib.Data.ETerritoryType.Alliance;
                            case ClientLib.Data.EOwnerType.StartSlot:
                                return ClientLib.Data.ETerritoryType.SpawnZone;
                            case ClientLib.Data.EOwnerType.NPC:
                                if (g != 1) break;
                                return ClientLib.Data.ETerritoryType.Restricted
                        }
                        return ClientLib.Data.ETerritoryType.Enemy
                    };
                    // MOD 22.3-5 (multiple)
                    this.CheckMoveBaseMethodName = ClientLib.Vis.MouseTool.MoveBaseTool.prototype.VisUpdate.toString().match(/[A-Za-z]+=[A-Za-z]+\.([A-Z]{6})\([A-Za-z]+,[A-Za-z]+,this\.[A-Z]{6}\.[A-Z]{6}\(\),this\.[A-Z]{6}\.[A-Z]{6}\(\),this\.[A-Z]{6}\)/)[1];
                    // The second replace takes care of landing on a ruin and the third one landing next to a ruin
                    // MOD fixed regex by Netquik
                    /* var rewrittenFunctionBody = ClientLib.Data.World.prototype[this.CheckMoveBaseMethodName].toString().replace(/^(function\s*\()/, '$1territoryIdentity,').replace(/(var ([A-Za-z]+)=([A-Za-z]+)\.[A-Z]{6}\(([A-Za-z]\.[A-Z]{6})\);if\(\(\2!=\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\)&&)\(\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\2\)==null\)(\)\{[A-Za-z]+\|=\$I\.[A-Z]{6}\.FailFieldOccupied;)/, '$1 $3.GetPlayerAllianceId($4) != territoryIdentity.allianceId$5').replace(/(var ([A-Za-z]+)=([A-Za-z]+)\.[A-Z]{6}\(([A-Za-z]\.[A-Z]{6})\);if\(\(\2!=\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\)&&)\(\$I\.[A-Z]{6}\.[A-Z]{6}\(\)\.[A-Z]{6}\(\)\.[A-Z]{6}\(\2\)==null\)(\)\{[A-Za-z]+\|=\(\$I\.[A-Z]{6}\.FailNeighborRuin)/, '$1 $3.GetPlayerAllianceId($4) != territoryIdentity.allianceId$5');
                    var fnBody = rewrittenFunctionBody.substring(rewrittenFunctionBody.indexOf('{') + 1, rewrittenFunctionBody.lastIndexOf('}'));
                    var args = rewrittenFunctionBody.substring(rewrittenFunctionBody.indexOf("(") + 1, rewrittenFunctionBody.indexOf(")"));
                    this.CheckMoveBasePatched = new Evil(args, fnBody); */

                    var CMBM = ClientLib.Data.World.prototype[this.CheckMoveBaseMethodName].toString().match(/this\.([A-Z]{6})\(.,.,.,.\).+[a-z]\.([A-Z]{6})!=\$I.+&&\(?[a-z]\.([A-Z]{6})>\$I.+[a-z]\.([A-Z]{6})\(.,.\)\)?&?&?[{(][a-z]\|=.+[a-z]=[a-z]\.[A-Z]{6}\([a-z]+\.([A-Z]{6})\).+([A-Z]{6})\[[a-z]\]\[1\].+[a-z]+\.([A-Z]{6})!=.+([A-Z]{6})\.len/);
                    this.CheckMoveBasePatched = function (territoryIdentity, a, b, c, d, e) {
                        //var $createHelper;
                        var xx = ClientLib.Data.EMoveBaseResult;
                        var f = xx.OK;
                        var g = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentOwnCity();
                        var h = a - g.get_X();
                        var i = b - g.get_Y();
                        var j = h * h + i * i;
                        var k = ClientLib.Data.MainData.GetInstance().get_Server().get_MaxBaseMoveDistance();
                        if (g.get_IsGhostMode()) k = ClientLib.Data.MainData.GetInstance().get_Server().get_MaxMaterializeMoveDistance();
                        if (j > k * k) f |= xx.FailDistance;
                        f |= this.CheckMoveBaseRestrictions(a,
                            b, g);
                        var l = this[CMBM[1]](g, a, b, e);
                        if (l != 0) {
                            var m = this.GetObjectFromPosition(a, b);
                            if ((l & 8192) == 8192) f |= xx.FailReservedTerritory;
                            else if ((l & 4096) == 4096) f |= xx.FailNotOwned;
                            else if ((l & 2) == 2) f |= xx.FailBlocked;
                            else if ((l & 4) == 4)
                                if (a == g.get_X() && b == g.get_Y()) f |= xx.FailOldBasePosition;
                                else f |= xx.FailFieldOccupied;
                            else if ((l & 1024) == 1024 || (l & 512) == 512 || ((l & 2048) == 2048 || (l & 32) == 32)) f |= xx.FailFieldOccupied;
                            else if ((l & 16) == 16) {
                                var n = m;
                                if (n[CMBM[2]] != ClientLib.Data.WorldSector.WorldObjectNPCCamp.ECampType.Destroyed &&
                                    n[CMBM[3]] > ClientLib.Data.MainData.GetInstance().get_Time().GetServerStep()) f |= xx.FailCampIsAttacked
                            } else if ((l & 256) == 256) {
                                var o = ClientLib.Data.MainData.GetInstance().get_EndGame().GetObjectFromPosition(a, b);
                                if (o != null && o.get_Type() == ClientLib.Data.EndGame.EHubType.Server)
                                    if (g.get_IsGhostMode()) f |= xx.FailGhostSatellite;
                                    else if (o[CMBM[4]](a, b)) f |= xx.FailSatellite;
                                var p = ClientLib.Data.MainData.GetInstance().get_EndGame().GetServer(a, b);
                                if (p != null && (p.get_ServerState() == ClientLib.Data.EndGame.EHubState.Crater ||
                                        p.get_ServerState() == ClientLib.Data.EndGame.EHubState.Impact) && ClientLib.Data.MainData.GetInstance().get_Player().get_HasControlHubCode()) f |= xx.FailSatellitePlayerHasCode
                            } else if ((l & 128) == 128) f |= this.CheckMoveBaseControlHub(a, b, g);
                            else if ((l & 8) == 8) {
                                var q = m;
                                var r = this.GetWorldSectorByCoords(a, b);
                                if (r != null) {
                                    var s = r.GetPlayerId(q[CMBM[5]]);
                                    if (s != ClientLib.Data.MainData.GetInstance().get_Player().get_Id() && r.GetPlayerAllianceId(q[CMBM[5]]) != territoryIdentity.allianceId) f |= xx.FailFieldOccupied;
                                    else f |=
                                        this.CheckMoveBaseControlHub(a, b, g)
                                }
                            } else if ((l & 1) == 1) f |= xx.FailBlocked
                        }
                        if (f == xx.OK) {
                            for (var t = 0; t < ClientLib.Data.World[CMBM[6]].length; t++) {
                                var u = a + ClientLib.Data.World[CMBM[6]][t][0];
                                var v = b + ClientLib.Data.World[CMBM[6]][t][1];
                                l = this[CMBM[1]](g, u, v, e);
                                if (l != 0) {
                                    var w = this.GetObjectFromPosition(u, v);
                                    if ((l & 8) == 8) {
                                        var x = w;
                                        var y = this.GetWorldSectorByCoords(u, v);
                                        if (y != null) {
                                            var z = y.GetPlayerId(x[CMBM[5]]);
                                            if (z != ClientLib.Data.MainData.GetInstance().get_Player().get_Id() && y.GetPlayerAllianceId(x[CMBM[5]]) !=
                                                territoryIdentity.allianceId) f |= xx.FailNeighborRuin | xx.FailNeighbor
                                        }
                                    } else if ((l & 4) == 4 || (l & 16384) == 16384) {
                                        var ab = w;
                                        if (ab[CMBM[7]] != g.get_Id()) f |= xx.FailNeighborCity | xx.FailNeighbor
                                    } else if ((l & 2048) == 2048) f |= xx.FailNeighborNewPlayerSlot | xx.FailNeighbor;
                                    else if ((l & 32) == 32) f |= xx.FailNeighborBase | xx.FailNeighbor;
                                    else if ((l & 64) == 64) f |= xx.FailNeighborHubCenter | xx.FailNeighbor;
                                    if (g.get_IsGhostMode()) {
                                        if ((l & 1024) == 1024) f |= xx.FailGhostNeighbor | xx.FailNeighborPOI;
                                        if ((l & 128) == 128) f |= xx.FailGhostNeighbor | xx.FailNeighborHub;
                                        else if ((l & 256) == 256) f |= xx.FailGhostNeighbor | xx.FailNeighborHubServer
                                    }
                                }
                                if (f != xx.OK) return f
                            }
                            if (!g.get_IsGhostMode()) return f;
                            for (var bb = 0; bb < ClientLib.Data.World[CMBM[8]].length; bb++) {
                                var cb = a + ClientLib.Data.World[CMBM[8]][bb][0];
                                var db = b + ClientLib.Data.World[CMBM[8]][bb][1];
                                l = this[CMBM[1]](g, cb, db, e);
                                if (l != 0)
                                    if ((l & 1024) == 1024) f |= xx.FailGhostNeighbor | xx.FailNeighborPOI;
                                    else if ((l & 64) == 64) f |= xx.FailGhostNeighbor | xx.FailNeighborHubCenter;
                                if (f != xx.OK) return f
                            }
                        }
                        return f
                    };
                },
                members: {
                    playerId: null,
                    allianceId: null,
                    active: false,
                    GetTerritoryTypeByCoordinatesMethodName: null,
                    GetTerritoryTypeByCoordinatesPatched: null,
                    CheckMoveBaseMethodName: null,
                    CheckMoveBasePatched: null,
                    /**
                     * @param {Number} playerId
                     * @param {Number} allianceId
                     */
                    activate: function (playerId, allianceId) {
                        this.playerId = playerId;
                        this.allianceId = allianceId;
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        world[this.GetTerritoryTypeByCoordinatesMethodName] = this.GetTerritoryTypeByCoordinatesPatched.bind(world, this);
                        world[this.CheckMoveBaseMethodName] = this.CheckMoveBasePatched.bind(world, this);
                        this.active = true;
                    },
                    deactivate: function () {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        world[this.GetTerritoryTypeByCoordinatesMethodName] = ClientLib.Data.World.prototype[this.GetTerritoryTypeByCoordinatesMethodName];
                        world[this.CheckMoveBaseMethodName] = ClientLib.Data.World.prototype[this.CheckMoveBaseMethodName];
                        this.active = false;
                    },
                    /**
                     * @returns {Boolean}
                     */
                    isActive: function () {
                        return this.active;
                    }
                }
            });
            qx.Class.define('MSMovement.Hash', {
                extend: Object,
                construct: function () {
                    var matches = ClientLib.Data.AllianceSupportState.prototype.Update.toString().match(/switch\s?\(\$I\.([A-Z]{6})\.([A-Z]{6})\([a-z]\.c\[[a-z]\]\.charCodeAt\(0\)\)\)\{/);
                    var hashEncoderClassname = matches[1];
                    var decodeCharCodeMethodName = matches[2];
                    // MOD 22.3-1
                    var hashTableMemberName = $I[hashEncoderClassname][decodeCharCodeMethodName].toString().match(/return \$I\.[A-Z]{6}\.([A-Z]{6})\[[a-z]\]/)[1];
                    this.hashTable = $I[hashEncoderClassname][hashTableMemberName];
                },
                members: {
                    hashTable: null,
                    /**
                     * @param {Number} value
                     * @param {Number} [length]
                     * @returns {String}
                     */
                    encodeNumber: function (value, length) {
                        length = length || 5;
                        var result = [];
                        for (var i = length - 1; i >= 0; i--) {
                            var exponent = Math.pow(0x5b, i);
                            var addition = Math.floor(value / exponent);
                            value %= exponent;
                            result.push(String.fromCharCode(this.hashTable.indexOf(addition)));
                        }
                        return result.reverse().join('');
                    },
                    /**
                     * @param {String} value
                     * @returns {String}
                     */
                    encodeString: function (value) {
                        return '' + this.encodeNumber(value.length, 1) + value;
                    }
                }
            });
            qx.Interface.define('MSMovement.Action.Interface', {
                members: {
                    /**
                     * @returns {String}
                     */
                    getName: function () {},
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        this.assertInstance(regionObject, ClientLib.Vis.Region.RegionObject);
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     * @returns {Object} Undo details; information needed by the action to revert the change later
                     */
                    execute: function (regionObject, entrypoint) {
                        this.assertInstance(regionObject, ClientLib.Vis.Region.RegionObject);
                        this.assertInterface(entrypoint, MSMovement.Entrypoint.Interface);
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        this.assertInstance(details, Object);
                    }
                }
            });
            /**
             * Implementation may call entrypoint.onExecution() on actual execution to propagate history change
             */
            qx.Interface.define('MSMovement.Action.IndirectExecutionInterface');
            /**
             * For implementations that have a selection of options the user should choose from before executing
             */
            qx.Interface.define('MSMovement.Action.TwoStepExecutionInterface', {
                members: {
                    /**
                     * @returns {Array}
                     */
                    getTwoStepOptions: function () {},
                    /**
                     * @param {*} data
                     * @param {String} label
                     */
                    onTwoStepOptionSelected: function (data, label) {}
                }
            });
            qx.Interface.define('MSMovement.Action.ObserverInterface', {
                members: {
                    /**
                     * @param {MSMovement.Action.Interface} action
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     */
                    onActionExecute: function (action, regionObject) {
                        this.assertInterface(action, MSMovement.Action.Interface);
                        this.assertInstance(regionObject, ClientLib.Vis.Region.RegionObject);
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanMove', {
                extend: Object,
                implement: [MSMovement.Action.Interface, MSMovement.Action.IndirectExecutionInterface],
                construct: function (worldManipulator, regionManipulator, territoryIdentity) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.territoryIdentity = territoryIdentity;
                    //MOD New way to find moveInfoOnMouseUpMethodName by NetquiK (Patch for 22.2)
                    /* this.moveInfoOnMouseUpMethodName = Function.prototype.toString.call(webfrontend.gui.region.RegionCityMoveInfo.constructor).match(/attachNetEvent\(this\.[A-Za-z0-9_]+,[A-Za-z]+,ClientLib\.Vis\.MouseTool\.OnMouseUp,this,this\.([A-Za-z0-9_]+)\);/)[1]; */
                    this.moveInfoOnMouseUpMethodName = null;
                    let MoveInfo = webfrontend.gui.region.RegionCityMoveInfo.$$original.toString(); //GameVersion
                    this.moveInfoOnMouseUpMethodName = MoveInfo.match(/attachNetEvent\(this\.[A-Za-z0-9_]+,[A-Za-z]+,ClientLib\.Vis\.MouseTool\.OnMouseUp,this,this\.([A-Za-z0-9_]+)\);/)[1];

                    //Alternative way by NetquiK
                    /* let MoveInfo = webfrontend.gui.region.RegionCityMoveInfo.prototype,
                        i;
                    for (i in MoveInfo) {
                        if (typeof MoveInfo[i] == "function" && MoveInfo[i].length == 3 && i.startsWith("__") && MoveInfo[i].toString().length > 1000) {
                            if (/VisMain\.GetInstance\(\)\.get_Region\(\)\.get_GridWidth\(\)/.test(MoveInfo[i].toString())) {
                                this.moveInfoOnMouseUpMethodName = i;
                                console.log('MSMovement: Found moveInfoOnMouseUpMethodName =' + i);
                                break;
                            }
                        }
                    } */
                    if (this.moveInfoOnMouseUpMethodName == null) throw 'MSMovement: Cannot find moveInfoOnMouseUpMethodName!! MSMovement not loaded!';
                    // MoveSuite safety: the handler we detach must be the game's 3-argument mouse-up handler,
                    // otherwise a planned move could turn into a real one. If not sure, Plan move is disabled.
                    var mouseUpFn = webfrontend.gui.region.RegionCityMoveInfo.prototype[this.moveInfoOnMouseUpMethodName];
                    if (typeof mouseUpFn !== 'function' || mouseUpFn.length !== 3) throw 'MoveSuite: move click handler not verified - Plan move disabled for safety';
                    //MOD End (Patch for 22.2)
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    territoryIdentity: null,
                    originalOwnCityId: null,
                    currentRegionCity: null,
                    entrypoint: null,
                    moveInfoOnMouseUpMethodName: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan move base';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return regionObject instanceof ClientLib.Vis.Region.RegionCity;
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity} regionCity
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     */
                    execute: function (regionCity, entrypoint) {
                        this.originalOwnCityId = null;
                        this.currentRegionCity = regionCity;
                        this.entrypoint = entrypoint;
                        var cities = ClientLib.Data.MainData.GetInstance().get_Cities();
                        if (regionCity.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType && regionCity.get_Type() !== ClientLib.Vis.Region.RegionCity.ERegionCityType.Own) {
                            var city = cities.GetCity(regionCity.get_Id());
                            var player = ClientLib.Data.MainData.GetInstance().get_Player();
                            if (city.get_Version() < 0) {
                                // City data is not available, so fill in the minimum required information based on the regionObject
                                city.SetPosition(regionCity.get_RawX(), regionCity.get_RawY());
                                city.set_BaseLevel(regionCity.get_BaseLevel());
                                if (regionCity.get_hasMoveRestriction()) {
                                    var restrictions = city.get_MoveRestrictions();
                                    restrictions.d[regionCity.get_MoveRestrictionCoord()] = regionCity.get_MoveRestrictionEndStep();
                                    restrictions.c++;
                                }
                            }
                            if (regionCity.get_AllianceId() !== player.get_AllianceId() || (!player.get_AllianceId() && !regionCity.IsOwnBase())) {
                                this.territoryIdentity.activate(regionCity.get_PlayerId(), regionCity.get_AllianceId());
                            }
                            this.originalOwnCityId = cities.get_CurrentOwnCityId();
                            cities.set_CurrentOwnCityId(regionCity.get_Id());
                        }
                        var mouseTool = ClientLib.Vis.VisMain.GetInstance().GetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.MoveBase);
                        webfrontend.phe.cnc.Util.attachNetEvent(mouseTool, 'OnDeactivate', ClientLib.Vis.MouseTool.OnDeactivate, this, this.__onDeactivateMoveBaseTool);
                        var cityMoveInfo = webfrontend.gui.region.RegionCityMoveInfo.getInstance();
                        webfrontend.phe.cnc.Util.detachNetEvent(mouseTool, 'OnMouseUp', ClientLib.Vis.MouseTool.OnMouseUp, cityMoveInfo, cityMoveInfo[this.moveInfoOnMouseUpMethodName]);
                        webfrontend.phe.cnc.Util.attachNetEvent(mouseTool, 'OnMouseUp', ClientLib.Vis.MouseTool.OnMouseUp, this, this.__onMouseUp);
                        cityMoveInfo.setCity(regionCity);
                        ClientLib.Vis.VisMain.GetInstance().SetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.MoveBase, cities.get_CurrentOwnCityId());
                    },
                    __onDeactivateMoveBaseTool: function () {
                        var mouseTool = ClientLib.Vis.VisMain.GetInstance().GetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.MoveBase);
                        webfrontend.phe.cnc.Util.detachNetEvent(mouseTool, 'OnDeactivate', ClientLib.Vis.MouseTool.OnDeactivate, this, this.__onDeactivateMoveBaseTool);
                        var cityMoveInfo = webfrontend.gui.region.RegionCityMoveInfo.getInstance();
                        webfrontend.phe.cnc.Util.detachNetEvent(mouseTool, 'OnMouseUp', ClientLib.Vis.MouseTool.OnMouseUp, this, this.__onMouseUp);
                        webfrontend.phe.cnc.Util.attachNetEvent(mouseTool, 'OnMouseUp', ClientLib.Vis.MouseTool.OnMouseUp, cityMoveInfo, cityMoveInfo[this.moveInfoOnMouseUpMethodName]);
                        if (this.originalOwnCityId !== null) {
                            ClientLib.Data.MainData.GetInstance().get_Cities().set_CurrentOwnCityId(this.originalOwnCityId);
                            this.originalOwnCityId = null;
                        }
                        if (this.territoryIdentity.isActive()) {
                            this.territoryIdentity.deactivate();
                        }
                    },
                    /**
                     * @param {Number} visX
                     * @param {Number} visY
                     * @param {String} mouseButton
                     */
                    __onMouseUp: function (visX, visY, mouseButton) {
                        if (mouseButton === 'right') {
                            return;
                        }
                        if (this.currentRegionCity === null) {
                            throw new Error(this.name + '.prototype.onMouseUp called without city being selected');
                        } else if (this.entrypoint === null) {
                            throw new Error(this.name + '.prototype.onMouseUp called without entrypoint');
                        }
                        var region = ClientLib.Vis.VisMain.GetInstance().get_Region();
                        var x = Math.floor(visX / region.get_GridWidth());
                        var y = Math.floor(visY / region.get_GridHeight());
                        var moveBaseResult = ClientLib.Vis.VisMain.GetInstance().GetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.MoveBase).GetCheckMoveBaseResult(x, y);
                        if (moveBaseResult === ClientLib.Data.EMoveBaseResult.OK || moveBaseResult === ClientLib.Data.EMoveBaseResult.FailCampIsAttacked) {
                            var undoDetails = {
                                cityId: this.currentRegionCity.get_Id(),
                                allianceId: this.currentRegionCity.get_AllianceId(),
                                playerId: this.currentRegionCity.get_PlayerId(),
                                source: {
                                    x: x,
                                    y: y
                                },
                                destination: {
                                    x: this.currentRegionCity.get_RawX(),
                                    y: this.currentRegionCity.get_RawY()
                                }
                            };
                            this.__moveRegionCity(this.currentRegionCity, x, y);
                            ClientLib.Vis.VisMain.GetInstance().SetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.SelectRegion, null);
                            this.entrypoint.onExecution(this, this.currentRegionCity, undoDetails);
                            this.entrypoint = this.currentRegionCity = null;
                        } else if (moveBaseResult & ClientLib.Data.EMoveBaseResult.FailOldBasePosition) {
                            ClientLib.Vis.VisMain.GetInstance().SetMouseTool(ClientLib.Vis.MouseTool.EMouseTool.SelectRegion, null);
                        }
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity} regionCity
                     * @param {Number} destinationX
                     * @param {Number} destinationY
                     */
                    __moveRegionCity: function (regionCity, destinationX, destinationY) {
                        this.regionManipulator.relocateRegionCityTerritory(regionCity, destinationX, destinationY);
                        this.worldManipulator.relocate(regionCity.get_RawX(), regionCity.get_RawY(), destinationX, destinationY);
                        var city = ClientLib.Data.MainData.GetInstance().get_Cities().GetCity(regionCity.get_Id());
                        city.SetPosition(destinationX, destinationY);
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        var worldObject = ClientLib.Data.MainData.GetInstance().get_World().GetObjectFromPosition(details.source.x, details.source.y);
                        var city = ClientLib.Data.MainData.GetInstance().get_Cities().GetCity(details.cityId);
                        if (worldObject === null || worldObject.Type !== ClientLib.Data.WorldSector.ObjectType.City) {
                            throw new Error(this.name + '.prototype.undo cannot find city at ' + details.source.x + ':' + details.source.y);
                        }
                        this.worldManipulator.relocate(details.source.x, details.source.y, details.destination.x, details.destination.y);
                        this.regionManipulator.relocateWorldObjectCityTerritory(worldObject, details.allianceId, details.playerId, details.source.x, details.source.y, details.destination.x, details.destination.y);
                        if (city !== null) {
                            city.SetPosition(details.destination.x, details.destination.y);
                        }
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanRuin', {
                extend: Object,
                implement: [MSMovement.Action.Interface],
                construct: function (worldManipulator, regionManipulator, worldObjectWrapper, hash) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.worldObjectWrapper = worldObjectWrapper;
                    this.hash = hash;
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    worldObjectWrapper: null,
                    hash: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan ruin';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionNPCBase || (regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType && regionObject.get_Type() !== ClientLib.Vis.Region.RegionCity.ERegionCityType.Own);
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     * @returns {Object}
                     */
                    execute: function (regionObject, entrypoint) {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        var sector = world.GetWorldSectorByCoords(regionObject.get_RawX(), regionObject.get_RawY());
                        var hash = this._createRuinHash(regionObject);
                        sector.SetDetails(hash, 1);
                        this.worldManipulator.markDirty(sector);
                        this.regionManipulator.updateVisuals();
                        return {
                            allianceId: regionObject.get_AllianceId(),
                            playerId: regionObject.get_PlayerId(),
                            worldObject: this.worldObjectWrapper.getWorldObject(regionObject),
                            x: regionObject.get_RawX(),
                            y: regionObject.get_RawY()
                        };
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity|ClientLib.Vis.Region.RegionNPCBase} regionObject
                     * @param {Number} [playerDataId]
                     * @param {String} [attackerCityName]
                     * @returns {String}
                     */
                    _createRuinHash: function (regionObject, playerDataId, attackerCityName) {
                        var encodeNumber = this.hash.encodeNumber.bind(this.hash);
                        var encodeString = this.hash.encodeString.bind(this.hash);
                        if (playerDataId === undefined || attackerCityName === undefined) {
                            var attackerCity = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentOwnCity();
                            var world = ClientLib.Data.MainData.GetInstance().get_World();
                            var targetSector = world.GetWorldSectorByCoords(regionObject.get_RawX(), regionObject.get_RawY());
                            this.worldManipulator.markDirty(targetSector);
                            playerDataId = this.worldManipulator.getOrCreatePlayerDataId(targetSector, attackerCity.get_PlayerId(), attackerCity.get_PlayerName(), attackerCity.get_CityFaction(), attackerCity.get_AllianceId(), attackerCity.get_AllianceName());
                            attackerCityName = attackerCity.get_Name();
                        }
                        var isPlayerCity = regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType;
                        var worldObject = this.worldObjectWrapper.getWorldObject(regionObject);
                        var mask = isPlayerCity ? 1 : 0;
                        mask |= (regionObject.get_BaseLevel() & 0xff) << 1;
                        mask |= (this.worldObjectWrapper.getTerritoryRadius(worldObject) & 0xf) << 9;
                        mask |= (playerDataId & 0x3ff) << 13;
                        var detailsHash = '';
                        detailsHash += encodeNumber(ClientLib.Data.MainData.GetInstance().get_Time().GetServerStep());
                        detailsHash += encodeString(attackerCityName);
                        if (isPlayerCity) {
                            detailsHash += encodeNumber(regionObject.get_PlayerId());
                            detailsHash += encodeNumber(regionObject.get_AllianceId());
                            detailsHash += encodeNumber(regionObject.get_PlayerFaction());
                            detailsHash += encodeString(regionObject.get_PlayerName());
                            detailsHash += encodeString(regionObject.get_AllianceName());
                            detailsHash += regionObject.get_Name();
                        }
                        var locationMask = (regionObject.get_RawX() % 0x20) | ((regionObject.get_RawY() % 0x20) << 5) | (ClientLib.Data.WorldSector.ObjectType.Ruin << 10);
                        var locationHash = 'C' + encodeNumber(locationMask, 2);
                        var maskHash = encodeNumber(mask, 4);
                        return locationHash + maskHash + detailsHash;
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        // Replace ruin with whatever was at the coordinates
                        this.worldManipulator.insertWorldObject(details.worldObject, details.x, details.y);
                        this.regionManipulator.insertObjectInfluence(details.worldObject, details.x, details.y, details.allianceId, details.playerId);
                        try {
                            // Remove object from region to make visual update immediate. If this fails, region will still be updated a second later
                            this.regionManipulator.removeObject(details.x, details.y);
                        } catch (e) {}
                        this.regionManipulator.updateVisuals();
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanRuinFor', {
                extend: MSMovement.Action.PlanRuin,
                implement: [MSMovement.Action.IndirectExecutionInterface, MSMovement.Action.TwoStepExecutionInterface],
                statics: {
                    RelationshipColors: {}
                },
                defer: function (statics) {
                    statics.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.None] = '#ff4500';
                    statics.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.Friend] = '#00cc00';
                    statics.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.NAP] = '#f5f5dc';
                    statics.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.Foe] = '#960018';
                    statics.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.Neutral] = '#ff4500';
                },
                members: {
                    relationshipColors: null,
                    regionObject: null,
                    entrypoint: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan ruin for';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     */
                    execute: function (regionObject, entrypoint) {
                        this.regionObject = regionObject;
                        this.entrypoint = entrypoint;
                    },
                    /**
                     * @returns {Array}
                     */
                    getTwoStepOptions: function () {
                        var ownAlliance = ClientLib.Data.MainData.GetInstance().get_Alliance();
                        var alliances = [{
                            label: 'No alliance',
                            color: this.constructor.RelationshipColors[ClientLib.Data.EAllianceDiplomacyStatus.None],
                            data: 0
                        }];
                        if (ownAlliance.get_Exists() && ownAlliance.get_Relationships() !== null) {
                            alliances = alliances.concat(ownAlliance.get_Relationships().filter(function (relationship) {
                                return relationship.IsConfirmed;
                            }, this).map(function (relationship) {
                                return {
                                    label: relationship.OtherAllianceName,
                                    color: this.constructor.RelationshipColors[relationship.Relationship],
                                    data: relationship.OtherAllianceId
                                };
                            }, this).sort(function (a, b) {
                                return a.label.localeCompare(b.label);
                            }));
                        }
                        return alliances;
                    },
                    /**
                     * @param {*} id
                     * @param {String} label
                     */
                    onTwoStepOptionSelected: function (id, label) {
                        var world = ClientLib.Data.MainData.GetInstance().get_World();
                        var sector = world.GetWorldSectorByCoords(this.regionObject.get_RawX(), this.regionObject.get_RawY());
                        var playerDataId = this.worldManipulator.createAnonymousPlayerDataId(sector, id, label);
                        var hash = this._createRuinHash(this.regionObject, playerDataId, label);
                        sector.SetDetails(hash, 1);
                        this.worldManipulator.markDirty(sector);
                        this.regionManipulator.updateVisuals();
                        this.entrypoint.onExecution(this, this.regionObject, {
                            allianceId: this.regionObject.get_AllianceId(),
                            playerId: this.regionObject.get_PlayerId(),
                            worldObject: this.worldObjectWrapper.getWorldObject(this.regionObject),
                            x: this.regionObject.get_RawX(),
                            y: this.regionObject.get_RawY()
                        });
                        this.entrypoint = this.regionObject = null;
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanLevelUp', {
                extend: Object,
                implement: [MSMovement.Action.Interface],
                construct: function (worldManipulator, regionManipulator, worldObjectWrapper) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.worldObjectWrapper = worldObjectWrapper;
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    worldObjectWrapper: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan level up';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType && regionObject.get_BaseLevel() < ClientLib.Data.MainData.GetInstance().get_Server().get_PlayerUpgradeCap();
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity} regionCity
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     * @returns {Object}
                     */
                    execute: function (regionCity, entrypoint) {
                        var x = regionCity.get_RawX();
                        var y = regionCity.get_RawY();
                        var sector = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y);
                        this.worldManipulator.markDirty(sector);
                        var worldObjectCity = this.worldObjectWrapper.getWorldObject(regionCity);
                        this.worldObjectWrapper.setBaseLevel(worldObjectCity, regionCity.get_BaseLevel() + 1);
                        this.regionManipulator.insertObjectInfluence(worldObjectCity, x, y, regionCity.get_AllianceId(), regionCity.get_PlayerId());
                        this.regionManipulator.removeObject(x, y);
                        this.regionManipulator.updateVisuals();
                        return {
                            allianceId: regionCity.get_AllianceId(),
                            playerId: regionCity.get_PlayerId(),
                            worldObject: worldObjectCity,
                            x: x,
                            y: y
                        };
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        var baseLevel = this.worldObjectWrapper.getBaseLevel(details.worldObject) - 1;
                        this.worldObjectWrapper.setBaseLevel(details.worldObject, baseLevel);
                        this.regionManipulator.insertObjectInfluence(details.worldObject, details.x, details.y, details.allianceId, details.playerId);
                        this.regionManipulator.removeObject(details.x, details.y);
                        this.regionManipulator.updateVisuals();
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanLevelDown', {
                extend: Object,
                implement: [MSMovement.Action.Interface],
                construct: function (worldManipulator, regionManipulator, worldObjectWrapper) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.worldObjectWrapper = worldObjectWrapper;
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    worldObjectWrapper: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan level down';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType && regionObject.get_BaseLevel() > 1;
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionCity} regionCity
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     * @returns {Object}
                     */
                    execute: function (regionCity, entrypoint) {
                        var x = regionCity.get_RawX();
                        var y = regionCity.get_RawY();
                        var sector = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y);
                        this.worldManipulator.markDirty(sector);
                        var worldObjectCity = this.worldObjectWrapper.getWorldObject(regionCity);
                        this.worldObjectWrapper.setBaseLevel(worldObjectCity, regionCity.get_BaseLevel() - 1);
                        this.regionManipulator.insertObjectInfluence(worldObjectCity, x, y, regionCity.get_AllianceId(), regionCity.get_PlayerId());
                        this.regionManipulator.removeObject(x, y);
                        this.regionManipulator.updateVisuals();
                        return {
                            allianceId: regionCity.get_AllianceId(),
                            playerId: regionCity.get_PlayerId(),
                            worldObject: worldObjectCity,
                            x: x,
                            y: y
                        };
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        var baseLevel = this.worldObjectWrapper.getBaseLevel(details.worldObject) + 1;
                        this.worldObjectWrapper.setBaseLevel(details.worldObject, baseLevel);
                        this.regionManipulator.insertObjectInfluence(details.worldObject, details.x, details.y, details.allianceId, details.playerId);
                        this.regionManipulator.removeObject(details.x, details.y);
                        this.regionManipulator.updateVisuals();
                    }
                }
            });
            qx.Class.define('MSMovement.Action.PlanRemove', {
                extend: Object,
                implement: [MSMovement.Action.Interface],
                construct: function (worldManipulator, regionManipulator, worldObjectWrapper) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.worldObjectWrapper = worldObjectWrapper;
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    worldObjectWrapper: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Plan remove';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionNPCBase || regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionRuin || (regionObject.get_VisObjectType() === ClientLib.Vis.VisObject.EObjectType.RegionCityType)
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     * @returns {Object}
                     */
                    execute: function (regionObject, entrypoint) {
                        var x = regionObject.get_RawX();
                        var y = regionObject.get_RawY();
                        var sector = ClientLib.Data.MainData.GetInstance().get_World().GetWorldSectorByCoords(x, y);
                        this.worldManipulator.markDirty(sector);
                        var worldObject = this.worldObjectWrapper.getWorldObject(regionObject);
                        this.worldManipulator.removeWorldObject(x, y);
                        this.regionManipulator.removeInfluence(x, y);
                        this.regionManipulator.updateVisuals();
                        return {
                            allianceId: regionObject.get_AllianceId(),
                            playerId: regionObject.get_PlayerId(),
                            worldObject: worldObject,
                            x: x,
                            y: y
                        };
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        this.worldManipulator.insertWorldObject(details.worldObject, details.x, details.y);
                        this.regionManipulator.insertObjectInfluence(details.worldObject, details.x, details.y, details.allianceId, details.playerId);
                        this.regionManipulator.updateVisuals();
                    }
                }
            });
            qx.Class.define('MSMovement.Action.Undo', {
                extend: Object,
                implement: [MSMovement.Action.Interface, MSMovement.Action.IndirectExecutionInterface],
                construct: function (regionManipulator, history) {
                    this.regionManipulator = regionManipulator;
                    this.history = history;
                },
                members: {
                    regionManipulator: null,
                    history: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        var name = 'Undo';
                        if (!this.history.isEmpty()) {
                            var actionName = this.history.getLastActionName();
                            name += ' ' + actionName.substr(0, 1).toLowerCase() + actionName.substr(1);
                        }
                        return name;
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return !this.history.isEmpty();
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     */
                    execute: function (regionObject, entrypoint) {
                        try {
                            this.history.undo();
                        } finally {
                            this.regionManipulator.updateVisuals();
                        }
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        // Class implements IndirectExecutionInterface, but never calls Entrypoint.onExecution() -> nothing to undo
                    }
                }
            });
            qx.Class.define('MSMovement.Action.Reset', {
                extend: Object,
                implement: [MSMovement.Action.Interface, MSMovement.Action.IndirectExecutionInterface],
                construct: function (worldManipulator, regionManipulator, history) {
                    this.worldManipulator = worldManipulator;
                    this.regionManipulator = regionManipulator;
                    this.history = history;
                },
                members: {
                    worldManipulator: null,
                    regionManipulator: null,
                    history: null,
                    /**
                     * @returns {String}
                     */
                    getName: function () {
                        return 'Reset plans';
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @returns {Boolean}
                     */
                    supports: function (regionObject) {
                        return this.worldManipulator.isDirty();
                    },
                    /**
                     * @param {ClientLib.Vis.Region.RegionObject} regionObject
                     * @param {MSMovement.Entrypoint.Interface} entrypoint
                     */
                    execute: function (regionObject, entrypoint) {
                        try {
                            if (!this.history.isEmpty()) {
                                while (this.history.undo());
                            }
                        } catch (e) {
                            this.history.clear();
                            throw e;
                        } finally {
                            this.regionManipulator.updateVisuals();
                            this.worldManipulator.reset();
                        }
                    },
                    /**
                     * @param {Object} details
                     */
                    undo: function (details) {
                        // Class implements IndirectExecutionInterface, but never calls Entrypoint.onExecution() -> nothing to undo
                    }
                }
            });
        }

		function initMovement() {
			createTheMovement();
			var history = new MSMovement.History();
			var hash = new MSMovement.Hash();
			var worldObjectWrapper = new MSMovement.WorldObjectWrapper();
			var regionManipulator = new MSMovement.RegionManipulator(worldObjectWrapper);
			var worldManipulator = new MSMovement.WorldManipulator(regionManipulator, worldObjectWrapper, hash);
			var territoryIdentity = new MSMovement.TerritoryIdentity();
			var instance = MSMovement.getInstance();
			instance.registerEntrypoint(new MSMovement.Entrypoint.RegionMenu(history));
			var actions = [
				['Reset plans', function () { return new MSMovement.Action.Reset(worldManipulator, regionManipulator, history); }],
				['Undo', function () { return new MSMovement.Action.Undo(regionManipulator, history); }],
				['Plan move base', function () { return new MSMovement.Action.PlanMove(worldManipulator, regionManipulator, territoryIdentity); }],
				['Plan ruin', function () { return new MSMovement.Action.PlanRuin(worldManipulator, regionManipulator, worldObjectWrapper, hash); }],
				['Plan ruin for', function () { return new MSMovement.Action.PlanRuinFor(worldManipulator, regionManipulator, worldObjectWrapper, hash); }],
				['Plan level up', function () { return new MSMovement.Action.PlanLevelUp(worldManipulator, regionManipulator, worldObjectWrapper); }],
				['Plan level down', function () { return new MSMovement.Action.PlanLevelDown(worldManipulator, regionManipulator, worldObjectWrapper); }],
				['Plan remove', function () { return new MSMovement.Action.PlanRemove(worldManipulator, regionManipulator, worldObjectWrapper); }]
			];
			for (var i = 0; i < actions.length; i++) {
				try {
					instance.registerAction(actions[i][1]());
				} catch (e) {
					log('The Movement - "' + actions[i][0] + '" disabled: ' + (e && e.message ? e.message : e));
				}
			}
		}


		/* ================= START ================= */
		function start() {
			if (window.MoveSuite) return;
			window.MoveSuite = {
				version: '1.0.4',
				openSettings: function () {
					SettingsUI.open();
				},
				scan: function (x, y) {
					return Forgotten.scan(x, y);
				}
			};
			log('loading');
			Settings.load();
			installHacks();

			var fa = false;
			try {
				fa = !!ClientLib.Data.MainData.GetInstance().get_Server().get_ForgottenAttacksEnabled();
			} catch (e) {}

			safe('Map markers', function () {
				Markers.init();
			});
			safe('Cooldown date', installCooldownDate);
			Forgotten.fa = fa;
			if (fa) {
				safe('Forgotten count in move info', function () {
					ForgottenMoveInfo.init();
				});
				safe('Forgotten info popup', function () {
					ForgottenPopup.init();
				});
				safe('Paste Count', function () {
					PasteCount.init();
				});
			} else {
				log('No Forgotten attacks on this world - Forgotten count, waves and Paste Count are off');
			}
			safe('Auto-read reports (setting)', function () {
				AutoRead.init();
			});
			safe('Settings button', function () {
				SettingsUI.init();
			});
			safe('The Movement', initMovement);
		}

		var attempts = 0;

		function waitForGame() {
			attempts++;
			try {
				if (typeof qx !== 'undefined' && typeof ClientLib !== 'undefined' && qx.core.Init.getApplication() &&
					qx.core.Init.getApplication().initDone && ClientLib.Data.MainData.GetInstance().get_Player().get_Name() !== '') {
					start();
					return;
				}
			} catch (e) {}
			if (attempts < 300) setTimeout(waitForGame, 1000);
			else log('game did not load in time - not started');
		}
		setTimeout(waitForGame, 1000);
	};

	var script = document.createElement('script');
	script.textContent = '(' + main.toString() + ')();';
	script.type = 'text/javascript';
	document.getElementsByTagName('head')[0].appendChild(script);
})();