// ==UserScript==
// @name         CnC TA RepairAll Override
// @namespace    http://tampermonkey.net/
// @version      2026-12-12.6
// @description  Prevents low level units from being repaired via Repair All buttons (UI override + network-level guard).
// @author       sourcecaster@gmail.com
// @contributor  tacc00 Visual hiccups handled
// @match        https://*.alliances.commandandconquer.com/*/index.aspx*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=commandandconquer.com
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const MIN_REPAIR_LEVEL = 10;
    const BLOCK_SINGLE_REPAIRS = false; // true = also block manual (single unit) repairs of low-level units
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

    // Units the game itself queued for Repair All (after removing low-level ones), captured just before it sends the command
    let lastEligible = null;

    // Visual fix: remember skipped units' numeric state before the game marks them repaired, then put it back
    function snapshot(ent) {
        const snap = [];
        for (const k of Object.keys(ent)) {
            const v = ent[k];
            if (typeof v === 'number') snap.push([ent, k, v]);
            else if (v && typeof v === 'object' && !Array.isArray(v)) {
                for (const k2 of Object.keys(v)) {
                    if (typeof v[k2] === 'number') snap.push([v, k2, v[k2]]);
                }
            }
        }
        return snap;
    }

    function restore(snaps) {
        for (const snap of snaps) for (const [o, k, v] of snap) { try { o[k] = v; } catch (e) { /* ignore */ } }
    }

    function filterLowLevel(obj) {
        const snaps = [];
        for (const key in obj) {
            let v;
            try { v = obj[key]; } catch (e) { continue; }
            if (!isRepairEntryDict(v)) continue;
            for (const f in v.d) {
                try {
                    const lvl = v.d[f].m_oEntity.get_CurrentLevel();
                    if (lvl < MIN_REPAIR_LEVEL) {
                        try { snaps.push(snapshot(v.d[f].m_oEntity)); } catch (e) { /* ignore */ }
                        delete v.d[f];
                        console.log(`${LOG} Skipped unit ${f} (level ${lvl}) in Repair All.`);
                    }
                } catch (e) { /* ignore */ }
            }
            lastEligible = { time: Date.now(), ids: Object.keys(v.d).map(k => isNaN(k) ? k : Number(k)) };
        }
        return snaps;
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
                let snaps = [];
                try { snaps = filterLowLevel(this) || []; } catch (e) { console.warn(`${LOG} filter failed`, e); }
                const ret = fn.apply(this, arguments);
                if (snaps.length) {
                    restore(snaps);
                    setTimeout(() => restore(snaps), 100);
                    setTimeout(() => restore(snaps), 1000);
                }
                return ret;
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

    // Repair "mode" values used by bulk Repair All for army units (4 = offense army, seen in game logs)
    const ARMY_BULK_MODES = [4];

    function isDamaged(unit) {
        try {
            if (unit.get_HitpointsPercent) return unit.get_HitpointsPercent() < 1;
            if (unit.get_CurrentHealth && unit.get_MaxHealth) return unit.get_CurrentHealth() < unit.get_MaxHealth();
        } catch (e) { /* ignore */ }
        return true; // unknown -> let server decide
    }

    function eligibleUnitIds(cityId, mode) {
        try {
            const city = window.ClientLib.Data.MainData.GetInstance().get_Cities().GetCity(cityId);
            if (!city) return null;
            const list = city.get_CityUnitsData().get_OffenseUnits();
            if (!list || !list.d) return null;
            const ids = [];
            for (const k in list.d) {
                const u = list.d[k];
                if (!u) continue;
                const lvl = u.get_CurrentLevel();
                const id = u.get_Id ? u.get_Id() : k;
                if (lvl < MIN_REPAIR_LEVEL) {
                    if (isDamaged(u)) console.log(`${LOG} Skipped unit ${id} (level ${lvl}).`);
                    continue;
                }
                if (isDamaged(u)) ids.push(id);
            }
            return ids;
        } catch (e) {
            console.warn(`${LOG} eligibleUnitIds failed`, e);
            return null;
        }
    }

    function initNetworkGuard() {
        const CM = window.ClientLib.Net.CommunicationManager;
        const proto = CM.prototype;
        if (proto.__repairGuard) return;
        const original = proto.SendCommand;

        proto.SendCommand = function(name, args, cb, ctx, flag) {
            if (name === 'Repair' && args && args.entityId != null) {
                // Bulk "Repair All" (entityId -1): split into per-unit repairs for eligible units only
                if (args.entityId == -1 && ARMY_BULK_MODES.includes(args.mode)) {
                    let ids;
                    if (lastEligible && Date.now() - lastEligible.time < 3000) {
                        ids = lastEligible.ids;   // list prepared by the game, low-level units already removed
                    } else {
                        ids = eligibleUnitIds(args.cityid, args.mode);   // fallback: scan army
                    }
                    lastEligible = null;
                    if (ids === null) {
                        console.warn(`${LOG} Could not read units, bulk repair passed through.`);
                        return original.apply(this, arguments);
                    }
                    console.log(`${LOG} Bulk Repair All replaced by ${ids.length} unit repair(s), skipping units below level ${MIN_REPAIR_LEVEL}.`);
                    let ret;
                    ids.forEach((id, idx) => {
                        const last = idx === ids.length - 1;
                        ret = original.call(this, 'Repair', { cityid: args.cityid, entityId: id, mode: args.mode },
                            last ? cb : null, last ? ctx : null, flag);
                    });
                    return ret;
                }
                if (args.entityId == -1) {
                    console.log(`${LOG} Bulk repair with mode ${args.mode} passed through (not an army mode).`);
                    return original.apply(this, arguments);
                }
                const lvl = findUnitLevel(args.cityid, args.entityId);
                if (BLOCK_SINGLE_REPAIRS && lvl !== null && lvl < MIN_REPAIR_LEVEL) {
                    console.log(`${LOG} Blocked repair of unit ${args.entityId} (level ${lvl}).`);
                    return;
                }
            } else if (typeof name === 'string' && /repair/i.test(name) && name !== 'Repair') {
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