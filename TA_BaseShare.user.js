// ==UserScript==
// @name        Base Share (tacc00)
// @description Shares scanned Forgotten base layouts, so bases out of your range can be viewed
// @namespace   tacc00.cncta.baseshare
// @match       https://*.alliances.commandandconquer.com/*/index.aspx*
// @icon        data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACoAAAAqCAMAAADyHTlpAAAABGdBTUEAALGPC/xhBQAAAAFzUkdCAK7OHOkAAADYUExURQAAAP/YZf/SXv/ebeLi4sSLOf/MV6WlpczMzOHh4f/GUP/rfP/icv/md97e3v/DTP+/SP/VYmEpAKGhof77rnE+AmYwA//PW6N/OPq0Pv/bav+8Q66ursvLy8unSrW1tfDllNycOVEdAIJSFsWrYP30nf/+tf/wi9HR0f//wv/5o5hwLf/ETdnFdv76qYteHcy1aLudU6+ORMapgcbGxnlHEtqyUeLQfdS8avXto72gdsqfQuzOZfXrmP//y6CgoOnBWOvbiP7xlvjdcL6hd8WpgJycnPvXaAl6Tu4AAAAKdFJOUwD///84//84Nzjgp7DKAAACz0lEQVQ4y4XV6VriMBQG4FoGdVhsiW0oFLV2Cbalq5YWBWTRmfu/ozlZWKwMfn/C8j4nSUkOkgT5dfNDriWR3zdPz80zeb67uz7Ix4FpqqqiTFpHmSiKqprm4HFnhVSVVuvyW1otRd1bLgFeXvb7ci39PmhFFXYv+3Kvd1FLryf3d/ZFevoUEtxw2PiS4RC0sJ8P0lNzYIKUexfgOoc0EseZg77oyWDNQZNSU2U1Kewesk38zNh2Gg1WVzU5VZgUsC3SoXTehfLUKpxCURlm7xwYTeX4eTLvdjuwBliCKigr+kVuHWMdL7KCWSgrKJ2fFm23x/sU1TL2gqWF57QsXYGgMD8tGlgRxNKqyDCWLiwg9Ktky1dA6V1zApTNT3IbITs1MMazBYZt2ZXvFInzBnTCaEvQMUmQrqM0IZoWeJrmxZoHA7GcFezrmLbHcaHrOi6dKq3iRVrG63StlW6ZOtM63QQzmjjKsyLSMPYN25rpeRg2v9G4LBxIYDlh4ZBZpqXrZZhZ09VKrlOS2bAhrEU21lE48z0C+7S8KTzYGh2TEMNSC1IhumQnJ5WOUKqdoJtYRxgjx3ehOEIlPFcb2yGptpyODtQLLJpF4LHBSpZ5NoO35fwbDSyXJoLnQ1MWlmGkrustpnXaJi78Vsg2lgYbowzTddjr+L5Ox8Sg20GZz8d0SXep0339FfRF0I2WsK9c3/gy5qSc7yk/LsEMpkUYTkhiYxhz+gAQRoVmTdlxoZQdQjiBoQEJ11pGX4QpidgHhufds0PIKRztMT1ENN4mZmOwCdgYe95U7gvKL8zq7e3+RN5oVvTCcHrqGvIcXUNKT19uyiCHy82oyppLrWXsYIO1F5XT042Id6OjRgT0A9rbhNnT7Q3kBNrbx0h6eHjl9v9Nk8rX0a10NWL2h1b8Onq/koQ93+C53Nszfxs7ye25P6ODBHt7Nu9/mPwHuCKM2LRl3icAAAAASUVORK5CYII=
// @downloadURL none
// @version     2026.12.26
// @author      TheStriker
// @contributor NetquiK (https://github.com/netquik) (see first comments for changelog)
// @contributor tacc00 (bug and safety fixes, based on 22.07.22)
// @license     GPL-3.0
// @grant       none
// ==/UserScript==
/* 
codes by NetquiK
----------------
- Fix for potential icon overlaps
- First Try to speed up Attack buttons enabling
- NOEVIL
- Fix 22.3
----------------
2026.12.26 fixes by tacc00
----------------
- Scan can no longer get stuck when a base never returns data
- World info is read before every scan and request
- Script keeps waiting when the game loads slowly
- Bad or missing server replies are retried after 30 seconds
- No more repeated errors when the attack button is not found
- Overlapping bases are scanned once, only new data is uploaded
- Only scanned Forgotten bases are uploaded
- Server replies are checked before they are used in the game
----------------
*/
'use strict';
(function () {
  var b = function () {
    function killMe() {
      var a = document.getElementsByTagName("script");
      for (var i = 0; i < a.length; i++) {
        if (a[i].innerHTML.search(/icon_efficiency_target_range/g) != -1) {
          document.getElementsByTagName("head")[0].removeChild(a[i]);
          break;
        }
      }
    }

    function createTweak() {
      qx.Class.define("BaseShare", {
        type: "singleton",
        extend: qx.core.Object,
        members: {
          Trans: null,
          data: null,
          newData: null,
          processingData: null,
          cityData: {},
          updateTimeout: null,
          GetData: null,
          button: null,
          requested: null,
          scanning: false,
          scanPending: false,
          scanIds: {},
          unsent: {},
          batchDeadline: 0,
          batchReady: false,
          worldId: null,
          worldName: null,
          allianceId: null,
          playerId: null,
          playerName: null,
          Initialize: function () {
            try {
              this.GetData = this.FindMethod(ClientLib.Data.Cities.prototype, /OCITY/);
              if (typeof ClientLib.Data.WorldSector.WorldObjectNPCBase.prototype.get_Id === "undefined")
                this.QuickWrapProperty(
                  ClientLib.Data.WorldSector.WorldObjectNPCBase.prototype,
                  "$ctor",
                  // MOD 22.3
                  /this\.([A-Z]{6})=\(\w\.\$\w=\$I\.[A-Z]{6}\.[A-Z]{6}\(\w,\w,\w\),\w=\w.\w,\w\.\$\w\)[,;](?:return\s)?this;?}/,
                  "get_Id"
                );
              if (typeof ClientLib.Data.City.prototype.Update === "undefined") {
                var tmp = this.FindMethod(ClientLib.Data.City.prototype, /Math\.(?:floor|round)\([a-z]+\.adb\)/);
                this.AliasMethod(ClientLib.Data.City.prototype, tmp, "Update");
              }
              this.data = [];
              this.newData = [];
              this.processingData = [];
              this.requested = [];
              this.button = new qx.ui.form.Button(
                null,
                "webfrontend/ui/icons/efficiency_icons/icon_efficiency_target_range.png"
              ).set({
                //FactionUI/icons/icon_search_rank.png
                padding: 0,
                toolTipText: "BaseShare"
              });
              this.addButtonToDesktop(this.button);
              //app.getDesktop().remove(button);
              this.button.addListener(
                "execute",
                function () {
                  setTimeout(this.Scan.bind(this), 0);
                },
                this
              );
              this.resizeIcon(this.button.getChildControl("icon"), 40);
              this.createAttackButtonPatch();
              this.createCityMovePatch();
              killMe();
            } catch (t) {
              console.log("BaseShare.init: " + t.message, t);
              console.error(t, t.stack);
            }
          },
          AliasMethod: function (_target, _oldName, _newName) {
            _target[_newName] = _target[_oldName];
          },
          QuickWrapProperty: function (_target, _fromName, _regexp, _funcName) {
            var tempName = this.FindRegexSubStr(_target[_fromName], _regexp, 1);
            _target[_funcName] = function () {
              return this[tempName];
            };
          },
          FindRegexSubStr: function (_funcStr, _regex, _pos) {
            _funcStr = typeof _funcStr === "function" ? _funcStr.toString() : _funcStr;
            var matches = _regex.exec(_funcStr);
            if (matches === null || _pos >= matches.length) {
              throw "FindRegexSubStr: no match error " + _regex.toString();
            }
            if (_pos == -1) {
              return matches;
            }
            return matches[_pos];
          },
          FindMethod: function (_target, _feats) {
            for (var key in _target) {
              if (typeof _target[key] === "function" && _feats.test(_target[key].toString())) {
                return key;
              }
            }
            throw "FindMethod Error: " + _feats;
          },
          resizeIcon: function (icon, size) {
            var newWidth;
            if (icon._getContentHint().height === 0 || icon._getContentHint().width === 0) {
              setTimeout(this.resizeIcon.bind(this), 1000, icon, size);
              return;
            }
            if (icon._getContentHint().height > icon._getContentHint().width)
              newWidth = icon._getContentHint().width * (size / icon._getContentHint().height);
            else {
              newWidth = size;
              size = icon._getContentHint().height * (size / icon._getContentHint().width);
            }

            icon.set({
              scale: true,
              width: parseInt(newWidth, 10),
              height: parseInt(size, 10),
            });
          },
          addButtonToDesktop: function (button) { // MOD Fix for potential icon overlaps
            var app = qx.core.Init.getApplication();
            var topy = 0;
            try {
              let nospace = false,
                leo, BIB;
              if (typeof leoStats !== "undefined") {
                nospace = true;
                leo = BaseScanner.getInstance().GuiButtonBaseScanner.getBounds();
                topy = leo.top + leo.height + 1;
              }
              if (typeof BaseInfo !== "undefined") {
                let BI = BaseInfo.getInstance().BaseinfoButton
                if (BI.getLayoutProperties().right == 125) {
                  BIB = BI.getBounds();
                  topy = topy + BIB.top + BIB.height + 1;
                  if (nospace) BI.setLayoutProperties({
                    top: leo.top + leo.height + 1
                  });
                }
              }
            } catch (e) {
              console.log("addButtonToDesktop: ", e.toString());
            }
            app.getDesktop().add(button, {
              top: topy,
              right: app.getRightBar().getBounds().width + 5,
            });
          },
          setInfo: function () {
            this.worldId = ClientLib.Data.MainData.GetInstance().get_Server().get_WorldId();
            this.worldName = ClientLib.Data.MainData.GetInstance().get_Server().get_Name();
            this.allianceId = ClientLib.Data.MainData.GetInstance().get_Alliance().get_Id();
            this.playerId = ClientLib.Data.MainData.GetInstance().get_Player().get_Id();
            this.playerName = ClientLib.Data.MainData.GetInstance().get_Player().get_Name();
          },
          createCityMovePatch: function () {
            if (typeof ClientLib.Data.City.prototype.MoveToResult === "undefined") {
              var tmp = this.FindRegexSubStr(ClientLib.Data.City.prototype.MoveTo, /\.[A-Z]{6}\(this\,this\.([A-Z]{6})\)/, 1);
              this.AliasMethod(ClientLib.Data.City.prototype, tmp, "MoveToResult");
              ClientLib.Data.City.prototype[tmp] = function (a, b) {
                this.MoveToResult(a, b);
                a = BaseShare.getInstance();
                setTimeout(a.Scan.bind(a), 1000);
              };
            }
          },
          createAttackButtonPatch: function () {
            //reset att btn patch
            if (typeof webfrontend.gui.region.RegionCityMenu.prototype.showMenuAttPatch !== "undefined") {
              webfrontend.gui.region.RegionCityMenu.prototype.showMenu =
                webfrontend.gui.region.RegionCityMenu.prototype.showMenuAttPatch;
              webfrontend.gui.region.RegionCityMenu.prototype.onTick =
                webfrontend.gui.region.RegionCityMenu.prototype.onTickAttPatch;
            }
            webfrontend.gui.region.RegionCityMenu.prototype.updateAtkBtn = function () {
              if (typeof this.selectedVisObject === "undefined" || this.selectedVisObject === null || this.selectedVisObject.get_VisObjectType() !== ClientLib.Vis.VisObject.EObjectType.RegionNPCBase) {
                return;
              }
              if (typeof this.atkBtn === "undefined") {
                //this.atkBtn = []; 
                for (var i in this) {
                  if (this[i] && this[i].basename == "Composite") {
                    var children = this[i].getChildren();
                    for (var child in children) {
                      if (children[child].basename == "SoundButton" && children[child].getLabel() && children[child].getLabel().indexOf("!") != -1 && children[child].isSeeable()) { //MOD TRY SPEED UP ATTACK BUTTON ENABLING by Netquik
                        //this.atkBtn.push(children[child]);
                        this.atkBtn = children[child];
                        break;
                      }
                    }
                  }
                }
              }
              var city = ClientLib.Data.MainData.GetInstance().get_Cities().get_CurrentCity();
              if (city === null) {
                return;
              }
              var scanner = BaseShare.getInstance();
              var cityId = city.get_Id();
              //console.log(city.get_Id() + " " + city.get_OwnerId());
              if (city.get_OwnerId() === 0 && this.selectedVisObject.get_ConditionDefense() === 100 && this.selectedVisObject.get_ConditionBuildings() === 100) {
                var minDistance = -1;
                var cities = ClientLib.Data.MainData.GetInstance().get_Cities().get_AllCities().d;
                for (var id in cities) {
                  var selectedBase = cities[id];
                  var iX = Math.abs(selectedBase.get_PosX() - this.selectedVisObject.get_RawX());
                  var iY = Math.abs(selectedBase.get_PosY() - this.selectedVisObject.get_RawY());
                  var distance = iX * iX + iY * iY;
                  if (minDistance === -1 || distance < minDistance) minDistance = distance;
                }
                var maxDistance = ClientLib.Data.MainData.GetInstance().get_Server().get_MaxAttackDistance();
                if (minDistance > maxDistance * maxDistance) {
                  if (typeof scanner.requested[cityId] === "undefined") {
                    scanner.requestBase(cityId);
                  } else if (
                    scanner.requested[cityId] !== null &&
                    city.get_Version() < scanner.requested[cityId].l[0].v
                  ) {
                    try {
                      ClientLib.Data.MainData.GetInstance().get_Cities().UpdateCity(null, scanner.requested[cityId]);
                    } catch (e) {
                      console.log("BaseShare: shared data for base " + cityId + " could not be used", e);
                      scanner.retryLater(cityId);
                    }
                  }
                }
                return;
              }
              if (city.get_OwnerId() === 0 && (typeof scanner.requested[cityId] === "undefined" || scanner.requested[cityId] === null)) return;
              /*  for (var i = 0; i < this.atkBtn.length; i++) {
                 if (this.atkBtn[i].isVisible() && !this.atkBtn[i].isEnabled()) {
                   this.atkBtn[i].setEnabled(true);
                 }
               } */
              if (this.atkBtn && this.atkBtn.isVisible() && !this.atkBtn.isEnabled()) { //MOD TRY SPEED UP ATTACK BUTTON ENABLING by Netquik
                this.atkBtn.setEnabled(true);
              }
            };
            webfrontend.gui.region.RegionCityMenu.prototype.showMenuAttPatch =
              webfrontend.gui.region.RegionCityMenu.prototype.showMenu;
            webfrontend.gui.region.RegionCityMenu.prototype.showMenu = function (selectedVisObject) {
              this.showMenuAttPatch(selectedVisObject);
              this.selectedVisObject = selectedVisObject;
              this.updateAtkBtn();
            };
            webfrontend.gui.region.RegionCityMenu.prototype.onTickAttPatch =
              webfrontend.gui.region.RegionCityMenu.prototype.onTick;
            webfrontend.gui.region.RegionCityMenu.prototype.onTick = function () {
              this.onTickAttPatch();
              this.updateAtkBtn();
            };
          },
          retryLater: function (cityId) {
            this.requested[cityId] = null;
            setTimeout(function () {
              delete this.requested[cityId];
            }.bind(this), 30 * 1000);
          },
          // Returns the shared base, or null when the reply is not usable for this base
          parseReply: function (text, cityId) {
            var reply;
            try {
              // < and > are removed so shared names can not carry HTML into the game
              reply = JSON.parse(text, function (key, value) {
                return typeof value === "string" ? value.replace(/[<>]/g, "") : value;
              });
            } catch (e) {
              return null;
            }
            if (reply === null || typeof reply !== "object") return null;
            if (Number(reply.i) !== Number(cityId) || isNaN(parseInt(reply.v, 10))) return null;
            return reply;
          },
          requestBase: function (cityId) {
            var scanner = this;
            scanner.requested[cityId] = null;
            try {
              scanner.setInfo();
              var request = new window.XMLHttpRequest();
              request.open(
                "GET",
                "https://project-exception.net/download/script/base.php?wid=" + scanner.worldId + "&bid=" + cityId + "&aid=" + scanner.allianceId + "&pid=" + scanner.playerId + "&pn=" + encodeURIComponent(scanner.playerName),
                true
              );
              request.timeout = 20 * 1000;
              request.onload = function () {
                var reply = scanner.parseReply(this.responseText, cityId);
                if (reply === null) {
                  scanner.retryLater(cityId);
                  return;
                }
                scanner.requested[cityId] = {
                  l: [reply]
                };
              };
              request.onerror = request.ontimeout = function () {
                scanner.retryLater(cityId);
              };
              request.send();
            } catch (e) {
              console.log("BaseShare request error: ", e);
              scanner.retryLater(cityId);
            }
          },
          Scan: function () {
            if (this.scanning) {
              // a base moved during a scan: scan again when this one is done
              this.scanPending = true;
              return;
            }
            this.scanning = true;
            try {
              this.setInfo();
              this.scanIds = {};
              this.button.setEnabled(false);
              this.data = [];
              this.newData = [];
              this.processingData = [];
              var visMode = ClientLib.Vis.VisMain.GetInstance().get_Mode();
              if (visMode != ClientLib.Vis.Mode.Region) {
                ClientLib.Vis.VisMain.GetInstance().set_Mode(ClientLib.Vis.Mode.Region);
                ClientLib.Vis.VisMain.GetInstance().set_Mode(visMode);
              }
              var maxDistance = ClientLib.Data.MainData.GetInstance().get_Server().get_MaxAttackDistance();
              var world = ClientLib.Data.MainData.GetInstance().get_World();
              var cities = ClientLib.Data.MainData.GetInstance().get_Cities().get_AllCities().d;
              for (var id in cities) {
                var selectedBase = cities[id];
                console.log("Scanning from: " + selectedBase.get_Name());
                var baseX = selectedBase.get_PosX();
                var baseY = selectedBase.get_PosY();
                for (var y = baseY - Math.ceil(maxDistance); y <= baseY + Math.ceil(maxDistance); y++) {
                  for (var x = baseX - Math.ceil(maxDistance); x <= baseX + Math.ceil(maxDistance); x++) {
                    var iX = Math.abs(baseX - x);
                    var iY = Math.abs(baseY - y);
                    var distance = iX * iX + iY * iY;
                    if (distance <= maxDistance * maxDistance) {
                      var obj = world.GetObjectFromPosition(x, y);
                      if (obj !== null) {
                        switch (obj.Type) {
                          case ClientLib.Data.WorldSector.ObjectType.NPCBase:
                            var npcId = obj.get_Id();
                            if (!this.scanIds[npcId]) {
                              this.scanIds[npcId] = true;
                              this.newData.push([npcId, -1, "", x + ":" + y]);
                            }
                            break;
                        }
                      }
                    }
                  }
                }
              }
              if (this.newData.length > 0) {
                this.processingData = this.newData.splice(0, 75);
                var com = ClientLib.Net.CommunicationManager.GetInstance();
                com.RegisterDataReceiver(
                  "OCITY",
                  phe.cnc.Util.createEventDelegate(ClientLib.Net.UpdateData, this, this.ReceiveData)
                );
                var requester = {};
                requester[this.GetData] = function () {
                  var scanner = BaseShare.getInstance();
                  if (scanner.processingData !== null && scanner.processingData.length > 0) {
                    var curId = scanner.processingData[0][0];
                    var result, curData;
                    if (typeof scanner.cityData[curId] === "undefined") {
                      result = curId + ":-1:0";
                    } else {
                      curData = scanner.cityData[curId];
                      result = curId + ":" + curData.v + ":" + (!curData.am ? 0 : curData.am.length);
                    }
                    for (var i = 1; i < scanner.processingData.length; i++) {
                      curId = scanner.processingData[i][0];
                      if (typeof scanner.cityData[curId] === "undefined") {
                        result += "\\fOCITY:" + curId + ":-1:0";
                      } else {
                        curData = scanner.cityData[curId];
                        result +=
                          "\\fOCITY:" + curId + ":" + curData.v + ":" + (!curData.am ? 0 : curData.am.length);
                      }
                    }
                    return result;
                  }
                  return null;
                };
                com.RegisterDataRequester("OCITY", requester);
                this.batchReady = false; this.batchDeadline = Date.now() + 15 * 1000;
                this.updateTimeout = setTimeout(this.UpdateData.bind(this), 2000);
              } else {
                this.StopScan();
              }
            } catch (O) {
              this.newData = [];
              this.processingData = [];
              this.StopScan();
              console.log("BaseShare Scan error: " + O.stack);
            }
          },
          ReceiveData: function (tag, data) {
            if (!data || !data.l) return;
            var $a = data.l;
            var cityData;
            var others = [];
            for (var $b = 0; $b < $a.length; $b++) {
              cityData = $a[$b];
              if (typeof cityData.i !== "undefined" && this.scanIds[cityData.i]) {
                this.cityData[cityData.i] = cityData;
                this.unsent[cityData.i] = cityData;
              } else {
                others.push(cityData);
              }
            }
            if (others.length > 0) {
              // not part of the scan (e.g. an own base): pass it to the game, never upload it
              try {
                ClientLib.Data.MainData.GetInstance().get_Cities().UpdateCity(tag, { l: others });
              } catch (e) {
                console.log("BaseShare: ", e);
              }
            }
            for (var i = 0; i < this.processingData.length; i++) {
              if (typeof this.cityData[this.processingData[i][0]] === "undefined") {
                return;
              }
            }
            if (this.batchReady) return; // timer already set, later replies must not delay it
            this.batchReady = true;
            clearTimeout(this.updateTimeout);
            this.updateTimeout = setTimeout(this.UpdateData.bind(this), 1500);
          },
          UpdateData: function () {
            for (var i = 0; i < this.processingData.length; i++) {
              if (typeof this.cityData[this.processingData[i][0]] === "undefined" && Date.now() < this.batchDeadline) {
                // keep waiting, but only until the deadline
                clearTimeout(this.updateTimeout);
                this.updateTimeout = setTimeout(this.UpdateData.bind(this), 1500);
                return;
              }
            }
            for (var i = 0; i < this.processingData.length; i++) {
              var entry = this.processingData[i];
              var cityId = entry[0];
              if (typeof this.cityData[cityId] === "undefined") {
                console.info("BaseShare: no data for base", cityId, "on", entry[3], "- skipped");
                continue;
              }
              try {
                var city = new ClientLib.Data.City().$ctor(0);
                city.Update(this.cityData[cityId]);
                if (!city.get_IsGhostMode()) {
                  entry[2] = city.get_Name();
                  if (city.GetBuildingsConditionInPercent() !== 0 && city.get_ActiveModules().length > 0) {
                    entry[1] = 0;
                  } else {
                    console.info(
                      entry[2],
                      " on ",
                      entry[3],
                      " removed (GetBuildingsConditionInPercent === 0 || get_ActiveModules().length === 0)",
                      cityId
                    );
                  }
                } else {
                  console.info(entry[2], " on ", entry[3], " removed (IsGhostMode)", cityId);
                }
              } catch (e) {
                console.log("BaseShare: base " + cityId + " could not be read", e);
              }
            }
            for (var i = this.processingData.length - 1; i >= 0; i--) {
              if (this.processingData[i][1] == -1) {
                this.processingData.splice(i, 1);
              }
            }
            this.StopScan();
          },
          StopScan: function () {
            this.data = this.data.concat(this.processingData);
            if (this.newData.length > 0) {
              this.processingData = this.newData.splice(0, 75);
              this.batchReady = false; this.batchDeadline = Date.now() + 15 * 1000;
              this.updateTimeout = setTimeout(this.UpdateData.bind(this), 2000);
              return;
            }
            clearTimeout(this.updateTimeout);
            this.processingData = [];
            this.scanning = false;
            this.button.setEnabled(true);
            var com = ClientLib.Net.CommunicationManager.GetInstance();
            //com.UnregisterDataRequester("OCITY");
            //com.UnregisterDataReceiver("OCITY");
            var cities = ClientLib.Data.MainData.GetInstance().get_Cities();
            com.RegisterDataReceiver(
              "OCITY",
              phe.cnc.Util.createEventDelegate(ClientLib.Net.UpdateData, cities, cities.UpdateCity)
            );
            com.RegisterDataRequester("OCITY", cities);
            setTimeout(this.onScannedData.bind(this), 0);
            if (this.scanPending) {
              this.scanPending = false;
              setTimeout(this.Scan.bind(this), 1000);
            }
          },
          sendData: function (data) {
            var scanner = this;
            var request = new window.XMLHttpRequest();
            request.open("POST", "https://project-exception.net/download/script/base.php", true);
            request.setRequestHeader("Content-type", "application/json");
            request.onload = function () {
              if (this.status < 200 || this.status > 299) {
                console.log("BaseShare: upload failed, status " + this.status);
                return;
              }
              // uploaded: do not send the same data again
              for (var id in data.data) {
                if (scanner.unsent[id] === data.data[id]) delete scanner.unsent[id];
              }
            };
            request.onerror = function () {
              console.log("BaseShare: upload failed, it will be sent again with the next scan");
            };
            request.send(JSON.stringify(data));
          },
          onScannedData: function () {
            var data = {};
            var count = 0;
            for (var id in this.unsent) {
              data[id] = this.unsent[id];
              count++;
            }
            if (count === 0) return;
            this.sendData({
              action: "send",
              worldid: this.worldId,
              worldname: this.worldName,
              data: data,
            });
          },
        },
      });
      console.info("BaseShare initalisiert");
    }

    function checkIfLoaded() {
      var loaded = false;
      try {
        loaded =
          typeof qx !== "undefined" &&
          typeof ClientLib !== "undefined" &&
          qx.core.Init.getApplication() !== null &&
          qx.core.Init.getApplication().getMenuBar() !== null &&
          ClientLib.Data.MainData.GetInstance().get_Player().get_Id() !== 0;
      } catch (k) {
        console.debug("BaseShare checkIfLoaded: ", k);
      }
      if (!loaded) {
        setTimeout(checkIfLoaded, 1000);
        return;
      }
      if (typeof BaseShare !== "undefined") {
        console.warn("BaseShare: another copy is already running, this one stays off");
        return;
      }
      createTweak();
      BaseShare.getInstance().Initialize();
    }
    setTimeout(checkIfLoaded, 5000);
  };
  var a = document.createElement("script");
  a.textContent = "(" + b.toString() + ")();";
  a.type = "text/javascript";
  document.getElementsByTagName("head")[0].appendChild(a);
})();