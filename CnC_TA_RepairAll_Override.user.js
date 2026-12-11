// ==UserScript==
// @name         CnC TA RepairAll Override
// @namespace    http://tampermonkey.net/
// @version      2026-12-12.2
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

    // ---------- 1. UI-level override (auto-detects obfuscated names) ----------
    // Finds the game's RepairAll method by its content (stable m_ field names + "Repair" command),
    // then wraps it: low-level units are removed from the pending-repair list before the game runs it.
    function isRepairEntryDict(v) {
        if (!v || typeof v !== 'object' || !v.d || typeof v.d !== 'object') return false;
        let seen = 0;
        for (const k in v.d) {
            const e = v.d[k];
            if (!e || !e.m_oEntity || !('m_dctResTypeValueFullRepairCost' in e)) return false;
            seen++;
        }
        return seen > 0;
    }

    function filterLowLevel(obj) {
        for (const key in obj) {
            let v;
            try { v = obj[key]; } catch (e) { continue; }
            if (!isRepairEntryDict(v)) continue;
            for (const f in v.d) {
                try {
                    const lvl = v.d[f].m_oEntity.get_CurrentLevel();
                    if (lvl < MIN_REPAIR_LEVEL) {
                        delete v.d[f];
                        console.log(`${LOG} Skipped unit ${f} (level ${lvl}) in Repair All.`);
                    }
                } catch (e) { /* ignore */ }
            }
        }
    }

    function findRepairMethods() {
        const found = [];
        const I = window.$I;
        if (!I) return found;
        for (const cls in I) {
            let C;
            try { C = I[cls]; } catch (e) { continue; }
            if (typeof C !== 'function' || !C.prototype) continue;
            for (const m of Object.getOwnPropertyNames(C.prototype)) {
                let fn;
                try { fn = C.prototype[m]; } catch (e) { continue; }
                if (typeof fn !== 'function' || fn.__repairWrapped) continue;
                let src;
                try { src = Function.prototype.toString.call(fn); } catch (e) { continue; }
                if (src.includes('m_dctResTypeValueFullRepairCost') && src.includes('"Repair"') && /for\s*\(/.test(src)) {
                    found.push({ cls, m, proto: C.prototype, fn });
                }
            }
        }
        return found;
    }

    function initUiOverride() {
        const methods = findRepairMethods();
        if (!methods.length) return false;
        for (const { cls, m, proto, fn } of methods) {
            const wrapped = function() {
                try { filterLowLevel(this); } catch (e) { console.warn(`${LOG} filter failed`, e); }
                return fn.apply(this, arguments);
            };
            wrapped.__repairWrapped = true;
            proto[m] = wrapped;
            if (proto.RepairAll === fn) proto.RepairAll = wrapped;
            console.log(`${LOG} UI override applied to $I.${cls}.prototype.${m}`);
        }
        return true;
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
        if (!uiDone && window.$I) {
            try { uiDone = initUiOverride(); } catch (e) { console.error(`${LOG} UI override failed`, e); }
        }
        if (!netDone && window.ClientLib?.Net?.CommunicationManager?.prototype?.SendCommand) {
            try { initNetworkGuard(); } catch (e) { console.error(`${LOG} Network guard failed`, e); }
            netDone = true;
        }
        if (uiDone && netDone) return;
        if (tries === 240 && !uiDone) {
            console.warn(`${LOG} RepairAll method not found after 2 min. Network guard still active if applied.`);
        }
        if (tries < 240 || !netDone) setTimeout(wait, 500);
    }
    wait();
})();
