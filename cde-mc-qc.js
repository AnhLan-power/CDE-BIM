/* =====================================================================
   CDE MODEL CHECKER — QUALITY CHECK (QC01, QC03, QC05, QC06) + xuất BCF
   Quy tắc theo "CORENET X Model Checker Step-by-Step Industry Guide". QC02 (va chạm) và QC04 (phủ phòng) cần hình học
   nên không nằm trong lõi này. Kết quả: Pass / Fail / Alert (+ Info). Bản THAM CHIẾU, không thay thế CORENET X chính thức.
   ===================================================================== */
(function (G) {
  "use strict";
  const C = G.CxMC; if (!C) throw new Error("Cần nạp cde-mc-core.js trước");
  const { norm } = C;
  const SCH = (G.MC_IFC4 && G.MC_IFC4.e) || {};
  const pretty = (t) => (SCH[t] && SCH[t][3]) || t;

  /* ------------------------- QC01: tên tầng ------------------------- */
  // Bảng 6A của hướng dẫn: tên tầng "thông dụng". Không phân biệt hoa/thường (hướng dẫn chỉ minh hoạ bằng chữ thường-hoa chuẩn).
  const DATUMS = ["AMSL", "MPL"];   // tên chỉ gồm mốc cao độ chung (hướng dẫn nêu AMSL, MPL)
  function ordinalOk(n, suf) {
    const m100 = n % 100, m10 = n % 10;
    const want = m100 >= 11 && m100 <= 13 ? "th" : m10 === 1 ? "st" : m10 === 2 ? "nd" : m10 === 3 ? "rd" : "th";
    return suf.toLowerCase() === want;
  }
  function baseKind(s) {   // tên tầng "cơ bản" (chưa có tiền tố khối/hậu tố) → loại hoặc null
    let m;
    if ((m = /^(\d+)(st|nd|rd|th) (Storey|Level)$/i.exec(s))) return +m[1] >= 1 && ordinalOk(+m[1], m[2]) ? "above" : null;
    if ((m = /^(Storey|Level) (\d+)$/i.exec(s))) return +m[2] >= 1 ? "above" : null;
    if ((m = /^(?:(\d+)(st|nd|rd|th) (?:Storey|Level)|(?:Storey|Level) (\d+)) Mezzanine(?: (\d+))?$/i.exec(s))) return m[1] ? (+m[1] >= 1 && ordinalOk(+m[1], m[2]) ? "mezzanine" : null) : +m[3] >= 1 ? "mezzanine" : null;
    if ((m = /^(\d+)(st|nd|rd|th) (?:Storey|Level) (\d+)([A-Z])$/i.exec(s))) return +m[1] === +m[3] && ordinalOk(+m[1], m[2]) ? "split" : null;   // 2nd Storey 2A (số phải trùng số tầng)
    if (/^Basement \d+$/i.test(s)) return "basement";
    if (/^Attic(?: Storey)?$/i.test(s)) return "attic";
    if (/^(?:(?:Upper|Lower) )?Roof(?: Storey)?$/i.test(s)) return "roof";
    if (DATUMS.includes(s.toUpperCase())) return "datum";
    return null;
  }
  // Trả {ok, kind}. Khối/toà: "Block 1_1st Storey" (tiền tố) hoặc "1st Storey_club house" (hậu tố) — ngăn cách bằng dấu gạch dưới.
  function checkStoreyName(name) {
    const s = String(name === null || name === undefined ? "" : name).trim();
    if (!s) return { ok: false, kind: "empty" };
    const k = baseKind(s); if (k) return { ok: true, kind: k };
    let m = /^Block [A-Za-z0-9]+_(.+)$/i.exec(s);
    if (m) { const b = baseKind(m[1].trim()); if (b && b !== "datum") return { ok: true, kind: b + "+block" }; }
    m = /^([^_]+)_(.+)$/.exec(s);
    if (m && m[2].trim()) { const b = baseKind(m[1].trim()); if (b && b !== "datum") return { ok: true, kind: b + "+suffix" }; }
    return { ok: false, kind: "invalid" };
  }

  /* ------------------------- kết quả ------------------------- */
  const R = (qc, level, requirement, message, o) => Object.assign({ qc, level, requirement, message, guid: "", name: "", ifcType: "", model: "" }, o || {});
  const REQ = { QC01: "Building Storey Naming Convention", QC03: "IFC+SG Modelling Inputs", QC05: "Alignment of BIM Model Coordinates", QC06: "Level Consistency" };

  function qc01(models) {
    const out = [];
    for (const m of models) for (const s of m.A.storeys) {
      const r = checkStoreyName(s.name), nm = s.name === null || s.name === undefined ? "" : String(s.name);
      out.push(R("QC01", r.ok ? "Pass" : "Fail", REQ.QC01, r.ok ? "Building Storey Name follows typical Naming Convention." : `Building Storey Name does not follow typical Naming Convention (“${nm}”).`, { guid: s.guid || "", name: nm, ifcType: "IfcBuildingStorey", model: m.name }));
    }
    return out;
  }

  /* ------------------------- QC05: toạ độ giữa các model ------------------------- */
  const SVY21 = { E: [0, 60000], N: [20000, 50000] };   // "Model Submission Checklist" của CORENET X
  const fmtN = (v) => (Math.round(v * 1000) / 1000).toLocaleString("en-US", { maximumFractionDigits: 3 });
  function coordOf(A) {
    const mc = A.georef.mapConversion;
    if (mc && isFinite(mc.E) && isFinite(mc.N)) return { x: mc.E, y: mc.N, z: isFinite(mc.H) ? mc.H : 0, src: "IfcMapConversion" };
    const sp = A.georef.sitePlacement; if (sp) return { x: sp.x, y: sp.y, z: sp.z, src: "IfcSite.ObjectPlacement" };
    return null;
  }
  function qc05(models, tol) {
    tol = tol === undefined ? 0.001 : tol; const out = [], req = REQ.QC05;
    const cs = models.map((m) => ({ m, c: coordOf(m.A) }));
    cs.forEach(({ m, c }) => { if (!c) out.push(R("QC05", "Alert", req, "Không tìm thấy toạ độ địa lý (IfcMapConversion hoặc vị trí IfcSite) trong model.", { model: m.name, ifcType: "IfcProject" })); });
    const have = cs.filter((x) => x.c);
    have.forEach(({ m, c }) => out.push(R("QC05", "Info", req, `Cartesian (x, y, z) coordinates of ${m.name} are (${fmtN(c.x)}, ${fmtN(c.y)}, ${fmtN(c.z)}) [${c.src}].`, { model: m.name, ifcType: "IfcProject" })));
    if (have.length >= 2) {
      const a = have[0].c, same = have.every(({ c }) => Math.abs(c.x - a.x) <= tol && Math.abs(c.y - a.y) <= tol && Math.abs(c.z - a.z) <= tol);
      out.push(same ? R("QC05", "Pass", req, "Cartesian (x, y, z) coordinates of all models are the same.") : R("QC05", "Alert", req, "Cartesian (x, y, z) coordinates of all models are not the same."));
    }
    // Bổ sung (không có trong hướng dẫn Model Checker): CRS và phạm vi SVY21 theo Model Submission Checklist
    for (const { m, c } of have) {
      const crs = m.A.georef.crs;
      if (c.src === "IfcMapConversion") {
        if (!crs || !/3414/.test(String(crs.name))) out.push(R("QC05", "Alert", req, `[Bổ sung] IfcProjectedCRS không phải EPSG:3414 (SVY21)${crs && crs.name ? ` — hiện là “${crs.name}”` : " — không có IfcProjectedCRS"}.`, { model: m.name, ifcType: "IfcProjectedCRS" }));
        if (c.x < SVY21.E[0] || c.x > SVY21.E[1] || c.y < SVY21.N[0] || c.y > SVY21.N[1]) out.push(R("QC05", "Alert", req, `[Bổ sung] Toạ độ (E ${fmtN(c.x)}, N ${fmtN(c.y)}) nằm ngoài phạm vi SVY21 thường gặp (Easting 0–60.000 m, Northing 20.000–50.000 m).`, { model: m.name, ifcType: "IfcMapConversion" }));
      }
    }
    return out;
  }

  /* ------------------------- QC06: cao độ & tên tầng giữa các model ------------------------- */
  function qc06(models, tol) {
    tol = tol === undefined ? 0.001 : tol; const out = [], req = REQ.QC06;
    const rows = []; for (const m of models) for (const s of m.A.storeys) if (s.elevationM !== null && s.name) rows.push({ name: String(s.name).trim(), key: norm(s.name), z: s.elevationM, model: m.name, guid: s.guid });
    if (!rows.length) return [R("QC06", "Alert", req, "Không có tầng nào có cao độ (Elevation) để kiểm tra.")];
    const zKey = (z) => Math.round(z / tol);
    const byName = new Map(); rows.forEach((r) => { if (!byName.has(r.key)) byName.set(r.key, []); byName.get(r.key).push(r); });
    let problems = 0;
    for (const [, list] of byName) {
      const groups = new Map(); list.forEach((r) => { const k = zKey(r.z); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
      if (groups.size > 1) {
        problems++;
        const txt = [...groups.values()].map((g) => `${g[0].z.toFixed(3)}m (from ${[...new Set(g.map((x) => x.model))].join(", ")})`).join(", ");
        out.push(R("QC06", "Alert", req, `There are ${list.length} no.s of ${list[0].name} with different Finished Floor Levels ${txt}.`, { name: list[0].name, guid: list[0].guid || "", ifcType: "IfcBuildingStorey", model: [...new Set(list.map((x) => x.model))].join(", ") }));
      }
    }
    const byZ = new Map(); rows.forEach((r) => { const k = zKey(r.z); if (!byZ.has(k)) byZ.set(k, []); byZ.get(k).push(r); });
    for (const [, list] of byZ) {
      const names = new Map(); list.forEach((r) => { if (!names.has(r.key)) names.set(r.key, r); });
      if (names.size > 1) {
        problems++;
        const txt = [...names.values()].map((r) => `${r.name} (from ${[...new Set(list.filter((x) => x.key === r.key).map((x) => x.model))].join(", ")})`).join(", ");
        out.push(R("QC06", "Alert", req, `${txt} contain the same Finished Floor Levels of ${list[0].z.toFixed(3)}m.`, { name: [...names.values()][0].name, guid: list[0].guid || "", ifcType: "IfcBuildingStorey", model: [...new Set(list.map((x) => x.model))].join(", ") }));
      }
    }
    if (!problems) out.push(R("QC06", "Pass", req, models.length > 1 ? "All building storeys have consistent names and Finished Floor Levels across models." : "Tên và cao độ các tầng nhất quán (chỉ có 1 model nên chưa so sánh giữa các model)."));
    return out;
  }

  /* ------------------------- QC03: thuộc tính theo file mapping IFC+SG ------------------------- */
  // Đọc sheet Excel "IFC+SG Industry Mapping": nhận dạng cột theo tên tiêu đề (không cố định chữ cái cột), điền xuống các ô gộp
  // (Entity / Sub Type / Property Set để trống nghĩa là lặp lại dòng trên).
  const COLS = [
    ["agency", /^(agency|co quan)/], ["entity", /ifc ?4? ?entit|^entity|^ifc entity/], ["subtype", /sub ?type|predefined/],
    ["pset", /property ?set|^pset/], ["prop", /property ?name|^property$|^prop name/], ["ptype", /property ?type|data ?type|value ?type/],
    ["unit", /^property ?unit|^unit/], ["accepted", /accepted|allowed|valid value|value list|enumer/], ["required", /required|mandatory|compulsory/],
  ];
  function parseMapping(sheets) {
    const rows = [], info = { sheets: [], agencies: new Set(), requiredColumn: false, skipped: 0 };
    for (const sh of sheets) {
      const aoa = sh.aoa || []; let hr = -1, cols = null;
      for (let r = 0; r < Math.min(aoa.length, 25) && hr < 0; r++) {
        const found = {}; (aoa[r] || []).forEach((cell, c) => { const t = norm(cell); if (!t) return; for (const [key, re] of COLS) if (found[key] === undefined && re.test(t)) { found[key] = c; break; } });
        if (found.entity !== undefined && found.pset !== undefined && found.prop !== undefined) { hr = r; cols = found; }
      }
      if (hr < 0) continue;
      info.sheets.push(sh.name); if (cols.required !== undefined) info.requiredColumn = true;
      let last = { entity: "", subtype: "", pset: "", agency: "" }, n = 0;
      for (let r = hr + 1; r < aoa.length; r++) {
        const row = aoa[r] || [], get = (k) => (cols[k] === undefined || row[cols[k]] === null || row[cols[k]] === undefined ? "" : String(row[cols[k]]).trim());
        const ent = get("entity"), sub = get("subtype"), ps = get("pset"), ag = get("agency"), pr = get("prop");
        if (ent) { last.entity = ent; last.subtype = sub; last.pset = ""; } else if (sub) last.subtype = sub;
        if (ps) last.pset = ps; if (ag) last.agency = ag;
        if (!pr) { if (row.some((x) => x !== null && x !== "")) info.skipped++; continue; }
        const reqRaw = get("required"), required = cols.required === undefined ? true : /^(y|yes|r|req|required|m|mandatory|x|✓|✔|1|true)/i.test(reqRaw);
        const accRaw = get("accepted"), accepted = accRaw ? accRaw.split(/[;,\n|]+/).map((x) => x.trim()).filter(Boolean) : [];
        const enumerated = accepted.length > 0 && accepted.length <= 300 && !accepted.some((x) => /^(any|free ?text|text|number|positive|n\/?a|not applicable|-)$/i.test(x));
        const subRaw = (ent ? sub : last.subtype), user = /^\(?\*\)?/.test(subRaw);
        info.agencies.add(last.agency || "(không ghi)");
        String(last.entity).split(/[\n,/]+/).map((x) => x.trim().toUpperCase().replace(/\s+/g, "")).filter(Boolean).forEach((entity) => {
          rows.push({ agency: last.agency || "(không ghi)", entity, subtype: subRaw.replace(/^\(?\*\)?\s*/, "").trim(), userDefined: user, pset: last.pset, prop: pr, ptype: get("ptype"), unit: get("unit"), accepted: enumerated ? accepted : [], required, sheet: sh.name, row: r + 1 });
        });
        n++;
      }
    }
    info.agencies = [...info.agencies].sort(); info.count = rows.length;
    return { rows, info };
  }

  // Chỉ mục quan hệ thuộc tính: phần tử → các Pset (trực tiếp + theo type)
  function buildPropIndex(M) {
    const direct = new Map(), byType = new Map();
    for (const k of M.byType("IFCRELDEFINESBYPROPERTIES")) { const a = M.args(k), rs = a[4], def = a[5]; if (!Array.isArray(rs)) continue; const ids = Array.isArray(def) ? def : [def]; for (const o of rs) if (o && o.r) for (const d of ids) if (d && d.r) { if (!direct.has(o.r)) direct.set(o.r, []); direct.get(o.r).push(d.r); } }
    for (const k of M.byType("IFCRELDEFINESBYTYPE")) { const a = M.args(k), rs = a[4], t = a[5]; if (!Array.isArray(rs) || !t || !t.r) continue; for (const o of rs) if (o && o.r) byType.set(o.r, t.r); }
    return { direct, byType };
  }
  const QTY = new Set(["IFCQUANTITYLENGTH", "IFCQUANTITYAREA", "IFCQUANTITYVOLUME", "IFCQUANTITYCOUNT", "IFCQUANTITYWEIGHT", "IFCQUANTITYTIME"]);
  function readPset(M, id) {
    const e = M.byId(id); if (!e) return null;
    if (e.type === "IFCPROPERTYSET") {
      const props = new Map();
      for (const r of Array.isArray(e.args[4]) ? e.args[4] : []) {
        const p = r && r.r ? M.byId(r.r) : null; if (!p) continue;
        const nm = String(p.args[0] === null ? "" : p.args[0]); let v = null, t = "";
        if (p.type === "IFCPROPERTYSINGLEVALUE") { const nv = p.args[2]; if (nv && typeof nv === "object" && nv.t) { t = nv.t; v = nv.v; } else v = nv; }
        else if (p.type === "IFCPROPERTYENUMERATEDVALUE") { const ev = Array.isArray(p.args[2]) ? p.args[2] : []; t = ev[0] && ev[0].t ? ev[0].t : "ENUM"; v = ev.map((x) => (x && x.v !== undefined ? x.v : x)).join(", "); if (!ev.length) v = null; }
        else if (p.type === "IFCPROPERTYLISTVALUE") { const lv = Array.isArray(p.args[2]) ? p.args[2] : []; t = lv[0] && lv[0].t ? lv[0].t : "LIST"; v = lv.map((x) => (x && x.v !== undefined ? x.v : x)).join(", "); if (!lv.length) v = null; }
        else { t = p.type; v = p.args[2] === undefined ? null : p.args[2]; }
        props.set(norm(nm), { name: nm, ifcType: t, value: v });
      }
      return { name: String(e.args[2] === null ? "" : e.args[2]), props, kind: "pset" };
    }
    if (e.type === "IFCELEMENTQUANTITY") {
      const props = new Map();
      for (const r of Array.isArray(e.args[5]) ? e.args[5] : []) { const q = r && r.r ? M.byId(r.r) : null; if (q && QTY.has(q.type)) props.set(norm(q.args[0]), { name: String(q.args[0]), ifcType: q.type.replace("IFCQUANTITY", "IFC"), value: q.args[3] }); }
      return { name: String(e.args[2] === null ? "" : e.args[2]), props, kind: "qto" };
    }
    return null;
  }
  function psetsOf(M, idx, id, cache) {
    // Pset khai ở phần tử (occurrence) ưu tiên hơn ở Type; cùng tên bộ thì gộp từng thuộc tính (occurrence thắng)
    const out = new Map(), add = (pid) => {
      if (!cache.has(pid)) cache.set(pid, readPset(M, pid)); const ps = cache.get(pid); if (!ps) return;
      const key = norm(ps.name), cur = out.get(key);
      if (!cur) { out.set(key, { name: ps.name, kind: ps.kind, props: new Map(ps.props) }); return; }
      for (const [pk, pv] of ps.props) if (!cur.props.has(pk)) cur.props.set(pk, pv);
    };
    (idx.direct.get(id) || []).forEach(add);
    const tid = idx.byType.get(id);
    if (tid) { const t = M.byId(tid); if (t) { const hp = C.attrIdx(t.type, "HasPropertySets"); if (hp >= 0 && Array.isArray(t.args[hp])) t.args[hp].forEach((r) => r && r.r && add(r.r)); } }
    return out;
  }
  const KIND_OF = (t) => { t = String(t || "").toUpperCase(); if (/BOOLEAN|LOGICAL/.test(t)) return "bool"; if (/INTEGER|COUNTMEASURE/.test(t)) return "int"; if (/LABEL|TEXT|IDENTIFIER|DESCRIPTIVEMEASURE|ENUM|LIST/.test(t)) return "str"; if (/REAL|MEASURE|LENGTH|AREA|VOLUME|WEIGHT|TIME|NUMBER|RATIO/.test(t)) return "num"; return ""; };
  function valueProblem(p, rule) {   // trả mô tả lỗi giá trị hoặc ""
    const v = p.value; if (v === null || v === undefined || (typeof v === "string" && v.trim() === "")) return "giá trị trống";
    const want = KIND_OF(rule.ptype), have = typeof v === "boolean" ? "bool" : typeof v === "number" ? (Number.isInteger(v) ? "int" : "num") : "str";
    if (want === "bool" && have !== "bool") return "phải là Boolean";
    if (want === "str" && have !== "str") return "phải là văn bản";
    if ((want === "num" || want === "int") && have !== "num" && have !== "int") return "phải là số";
    if (want === "int" && have === "num") return "phải là số nguyên";
    if (rule.accepted.length) { const sv = String(v).trim().toLowerCase(); if (!rule.accepted.some((a) => a.toLowerCase() === sv || (have !== "str" && !isNaN(+a) && Math.abs(+a - +v) < 1e-9))) return `không thuộc danh sách chấp nhận (${rule.accepted.slice(0, 6).join(", ")}${rule.accepted.length > 6 ? "…" : ""})`; }
    return "";
  }

  // QC03 cho một model. opts: {agencies:[...], reportUnmapped:bool}. Chỉ kiểm các phần tử có thực thể xuất hiện trong mapping.
  function qc03(m, mapping, opts) {
    opts = opts || {}; const M = m.M, out = [], req = REQ.QC03;
    const rules = mapping.rows.filter((r) => r.required && (!opts.agencies || !opts.agencies.length || opts.agencies.includes(r.agency)));
    if (!rules.length) return out;
    const byEntity = new Map(); rules.forEach((r) => { if (!byEntity.has(r.entity)) byEntity.set(r.entity, []); byEntity.get(r.entity).push(r); });
    const psetEntities = new Map(); rules.forEach((r) => { if (!r.pset) return; const k = norm(r.pset); if (!psetEntities.has(k)) psetEntities.set(k, new Set()); psetEntities.get(k).add(r.entity); });
    const idx = buildPropIndex(M), cache = new Map(), sub = (e) => (C.attrIdx(e, "PredefinedType"));
    const seen = new Set();
    const typeNames = M.typeNames.filter((tn) => tn !== "(COMPLEX)" && C.isA(tn, "IFCPRODUCT"));
    for (const tn of typeNames) {
      const myRules = [...byEntity.entries()].filter(([ent]) => C.isA(tn, ent)).flatMap(([, rs]) => rs);
      for (const k of M.byType(tn)) {
        const a = M.args(k), id = M.ids[k], guid = typeof a[0] === "string" ? a[0] : "", name = a[2] === null ? "" : String(a[2]);
        const who = { guid, name, ifcType: pretty(tn), model: m.name };
        const psets = psetsOf(M, idx, id, cache);
        // Bộ thuộc tính có trong mapping nhưng gắn cho thực thể KHÁC (vd SGPset_Column trên một bức tường)
        for (const [pk, ps] of psets) { const allowed = psetEntities.get(pk); if (allowed && ![...allowed].some((ent) => C.isA(tn, ent))) out.push(R("QC03", "Alert", req, `The property set <${ps.name}> is found under the wrong IFC element.`, who)); }
        if (!myRules.length) {
          if (tn === "IFCBUILDINGELEMENTPROXY" || (opts.reportUnmapped && C.isA(tn, "IFCELEMENT") && !/^IFC(OPENINGELEMENT|VIRTUALELEMENT)$/.test(tn))) out.push(R("QC03", "Alert", req, "The element is not mapped to the valid Ifc Entity.", who));
          continue;
        }
        const pi = sub(tn), pre = pi >= 0 && a[pi] && a[pi].e ? String(a[pi].e) : "", ot = String(a[C.attrIdx(tn, "ObjectType")] || "");
        const applicable = myRules.filter((r) => !r.subtype || (r.userDefined ? pre === "USERDEFINED" && ot.toLowerCase() === r.subtype.toLowerCase() : r.subtype.toUpperCase().replace(/\s+/g, "_") === pre));
        if (!applicable.length) continue;
        for (const r of applicable) {
          const key = id + "|" + norm(r.pset) + "|" + norm(r.prop); if (seen.has(key)) continue; seen.add(key);
          const ps = r.pset ? psets.get(norm(r.pset)) : null; const p = ps ? ps.props.get(norm(r.prop)) : null;
          if (!p) {
            const other = [...psets.values()].find((x) => x.props.has(norm(r.prop)) && norm(x.name) !== norm(r.pset));
            if (other) out.push(R("QC03", "Alert", req, `The property <${r.prop}> is found under the wrong property set.`, who));   // có ở bộ thuộc tính khác của chính phần tử
            else out.push(R("QC03", "Alert", req, `The property set <${r.pset}> or the required property <${r.prop}> is not found.`, who));
            continue;
          }
          const bad = valueProblem(p, r); if (bad) out.push(R("QC03", "Alert", req, `The property <${r.prop}> does not have a valid value (${bad}).`, who));
        }
      }
    }
    return out;
  }

  /* ------------------------- tổng hợp & BCF ------------------------- */
  const BCF_MAX = 1300;
  function summarize(results) {
    const s = {}; for (const r of results) { const x = s[r.qc] || (s[r.qc] = { Pass: 0, Fail: 0, Alert: 0, Info: 0 }); x[r.level]++; } return s;
  }
  function runQuality(models, mapping, opts) {
    opts = opts || {}; const results = [];
    results.push(...qc01(models));
    if (mapping && mapping.rows && mapping.rows.length) for (const m of models) results.push(...qc03(m, mapping, opts));
    results.push(...qc05(models)); results.push(...qc06(models));
    return { results, summary: summarize(results) };
  }

  const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const uuid = () => (G.crypto && G.crypto.randomUUID ? G.crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); }));
  // BCF 2.1: mỗi kết quả Fail/Alert là một topic; tiêu đề QC001:000001; mô tả "yêu cầu; thông báo; GUID; model" (đúng cấu trúc CORENET X)
  async function buildBcf(results, opts) {
    opts = opts || {}; const JS = opts.JSZip || G.JSZip; if (!JS) throw new Error("Thiếu thư viện JSZip");
    const flagged = results.filter((r) => r.level === "Fail" || r.level === "Alert");
    const used = flagged.slice(0, BCF_MAX), serial = {}, now = new Date().toISOString(), author = opts.author || "cde-model-checker";
    const zip = new JS();
    zip.file("bcf.version", '<?xml version="1.0" encoding="UTF-8"?>\n<Version VersionId="2.1" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><DetailedVersion>2.1</DetailedVersion></Version>');
    for (const r of used) {
      serial[r.qc] = (serial[r.qc] || 0) + 1; const n = r.qc.replace("QC", "QC0"), title = `${n}:${String(serial[r.qc]).padStart(6, "0")}`, guid = uuid();
      const desc = [r.requirement, String(r.message).replace(/\.\s*$/, ""), r.guid, r.model].filter((x) => x !== "" && x !== undefined).join("; ");
      zip.file(`${guid}/markup.bcf`, `<?xml version="1.0" encoding="UTF-8"?>\n<Markup xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><Topic Guid="${guid}" TopicType="${r.level}" TopicStatus="Open"><Title>${xml(title)}</Title><CreationDate>${now}</CreationDate><CreationAuthor>${xml(author)}</CreationAuthor><Description>${xml(desc)}</Description></Topic></Markup>`);
    }
    const blob = await zip.generateAsync({ type: opts.type || "uint8array" });
    return { data: blob, count: used.length, total: flagged.length, truncated: flagged.length > BCF_MAX };
  }

  Object.assign(C, { checkStoreyName, qc01, qc05, qc06, parseMapping, qc03, runQuality, summarize, buildBcf, buildPropIndex, psetsOf, pretty, BCF_MAX, REQ });
})(typeof window !== "undefined" ? window : globalThis);
