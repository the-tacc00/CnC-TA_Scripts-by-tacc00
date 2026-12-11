// ==UserScript==
// @name         CnC TA RepairAll Override
// @namespace    http://tampermonkey.net/
// @version      2026-12-12
// @description  Prevents low level units from being repaired via Repair All buttons (UI override + network-level guard).
// @author       sourcecaster@gmail.com
// @match        https://*.alliances.commandandconquer.com/*/index.aspx*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=commandandconquer.com
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const MIN_REPAIR_LEVEL = 10;
    const LOG = '[RepairAll Override]';

    // ---------- 1. Original UI-level override (keeps client display in sync) ----------
    function initUiOverride() {
        const proto = window.$I.WUBJCP.prototype;
        proto.TUZZHD = function(n) {
            var i = n, u, r, f, t;
            if (i == window.$I.GZQEAT.UseCurrent && (i = window.$I.UGULXW.QRIGVB().ZYJAWS()), this.POZMCN(i) && this.QRICLO != null) {
                u = this.QRICLO.d;
                r = { k: null, v: null };
                for (f in u) {
                    if (u[f].m_oEntity.get_CurrentLevel() < MIN_REPAIR_LEVEL) continue;
                    r.k = f;
                    r.v = u[f];
                    t = r.v;
                    t.m_oEntity.XNXYYE(t.m_dHitpoints);
                    this.RYRAWW(t.m_oEntity.UCOYNO());
                    this.BTZSAY.VZGXNV(t.m_dctResTypeValueFullRepairCost, !1);
                    this.BTZSAY.CJABFC() || window.ClientLib.Net.CommunicationManager.GetInstance().SendCommand("Repair", {
                        cityid: this.BTZSAY.UCOYNO(),
                        entityId: f,
                        mode: i
                    }, (new window.$I.UWCZGV).GOGIJS(this, this.OFILCI), null, !0);
                }
                this.QRICLO = null;
                this.BTZSAY.BDKMKR();
                this.CSVSMJ();
                this.BTZSAY.CQOIBE(1);
                this.BTZSAY.XSNVXW();
            }
            return !1;
        };
        proto.RepairAll = proto.TUZZHD;
        console.log(`${LOG} UI override applied.`);
    }

    // ---------- 2. Network-level guard (safety net for any code path) ----------
    function findUnitLevel(cityId, entityId) {
        try {
            const city = window.ClientLib.Data.MainData.GetInstance().get_Cities().GetCity(cityId);
            if (!city) return null;
            const ud = city.get_CityUnitsData();
            const lists = [ud.get_OffenseUnits(), ud.get_DefenseUnits()];
            for (const list of lists) {
                if (!list || !list.d) continue;
                const byKey = list.d[entityId];
                if (byKey) return byKey.get_CurrentLevel();
                for (const k in list.d) {
                    const unit = list.d[k];
                    if (unit && unit.get_Id && unit.get_Id() == entityId) return unit.get_CurrentLevel();
                }
            }
        } catch (e) {
            console.warn(`${LOG} level lookup failed`, e);
        }
        return null; // not a unit (e.g. building) or not found -> allow
    }

    function initNetworkGuard() {
        const CM = window.ClientLib.Net.CommunicationManager;
        const proto = CM.prototype;
        if (proto.__repairGuard) return;
        const original = proto.SendCommand;

        proto.SendCommand = function(name, args) {
            if (name === 'Repair' && args && args.entityId != null) {
                const lvl = findUnitLevel(args.cityid, args.entityId);
                if (lvl !== null && lvl < MIN_REPAIR_LEVEL) {
                    console.log(`${LOG} Blocked repair of unit ${args.entityId} (level ${lvl}).`);
                    return;
                }
            } else if (typeof name === 'string' && /repair/i.test(name) && name !== 'Repair') {
                // Unknown repair command (e.g. bulk) - log it so it can be handled later
                console.warn(`${LOG} Unhandled repair command passed through: ${name}`, args);
            }
            return original.apply(this, arguments);
        };
        proto.__repairGuard = true;

        // In case the instance already holds its own copy of SendCommand
        const inst = CM.GetInstance && CM.GetInstance();
        if (inst && Object.prototype.hasOwnProperty.call(inst, 'SendCommand')) {
            inst.SendCommand = proto.SendCommand;
        }
        console.log(`${LOG} Network guard applied. Units below level ${MIN_REPAIR_LEVEL} will not be repaired.`);
    }

    // ---------- Wait for game code ----------
    let uiDone = false, netDone = false, tries = 0;
    function wait() {
        tries++;
        if (!uiDone && window.$I?.WUBJCP?.prototype?.TUZZHD != null) {
            try { initUiOverride(); } catch (e) { console.error(`${LOG} UI override failed`, e); }
            uiDone = true;
        }
        if (!netDone && window.ClientLib?.Net?.CommunicationManager?.prototype?.SendCommand) {
            try { initNetworkGuard(); } catch (e) { console.error(`${LOG} Network guard failed`, e); }
            netDone = true;
        }
        if (uiDone && netDone) return;
        if (tries === 240 && !uiDone) {
            console.warn(`${LOG} UI class not found after 2 min (game update renamed it?). Network guard still active if applied.`);
        }
        setTimeout(wait, 500);
    }
    wait();
})();
