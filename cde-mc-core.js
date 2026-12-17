/* =====================================================================
   CDE MODEL CHECKER — LÕI (không phụ thuộc giao diện)
   Kiểm tra mô hình IFC trước khi nộp thẩm định, bám theo CORENET X Model Checker (Singapore) & IFC+SG:
     • IFC Schema Check: IFC0000001 / 101 / 102 / 103 / 104 / 106
     • Quality Check: QC01 (tên tầng), QC03 (thuộc tính theo file mapping IFC+SG), QC05 (toạ độ), QC06 (cao độ tầng)
   Nguồn quy tắc: "CORENET X Model Checker Step-by-Step Industry Guide" (info.corenet.gov.sg). Đây là bản THAM CHIẾU
   để tự kiểm tra, KHÔNG thay thế kết quả của Model Checker chính thức trên CORENET X.
   Cần nạp trước: cde-mc-ifc4-schema.js (window.MC_IFC4). BCF cần JSZip (đã có trong ứng dụng).
   ===================================================================== */
(function (G) {
  "use strict";
  const SCH = (G.MC_IFC4 && G.MC_IFC4.e) || {};
  const DERIVED = { derived: true };

  /* ------------------------- tiện ích văn bản ------------------------- */
  // Giải mã chuỗi STEP: '' → ', \X2\0041\X0\ (UTF-16), \X4\ (UTF-32), \X\E9 (ISO-8859-1), \S\ , \\
  function decodeEsc(s) {
    if (s.indexOf("\\") < 0) return s;
    return s
      .replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (m, h) => { let o = ""; for (let i = 0; i + 3 < h.length + 0; i += 4) o += String.fromCharCode(parseInt(h.substr(i, 4), 16)); return o; })
      .replace(/\\X4\\([0-9A-Fa-f]+)\\X0\\/g, (m, h) => { let o = ""; for (let i = 0; i + 7 < h.length + 0; i += 8) o += String.fromCodePoint(parseInt(h.substr(i, 8), 16)); return o; })
      .replace(/\\X\\([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\S\\(.)/g, (m, c) => String.fromCharCode(c.charCodeAt(0) + 128))
      .replace(/\\\\/g, "\\");
  }
  // Bỏ dấu tiếng Việt/Anh, hạ chữ thường, gộp khoảng trắng — để so tên cột/tên thuộc tính ổn định
  function norm(s) { return String(s === null || s === undefined ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim(); }

  // Phân tích chuỗi tham số của một thực thể: $ → null, * → DERIVED, #n → {r:n}, 'text' → string, .ENUM. → {e}, .T./.F. → boolean,
  // (a,b) → mảng, IFCLABEL('x') → {t:'IFCLABEL', v:'x'}, số → number
  function parseArgs(src) {
    let p = 0; const n = src.length;
    const ws = () => { while (p < n && src.charCodeAt(p) <= 32) p++; };
    function val() {
      ws(); const c = src[p];
      if (c === "$") { p++; return null; }
      if (c === "*") { p++; return DERIVED; }
      if (c === "#") { let q = p + 1; while (q < n && src.charCodeAt(q) >= 48 && src.charCodeAt(q) <= 57) q++; const id = +src.slice(p + 1, q); p = q; return { r: id }; }
      if (c === "'") {
        let q = p + 1, out = "";
        for (;;) {
          const e = src.indexOf("'", q);
          if (e < 0) { out += src.slice(q); p = n; break; }
          if (src[e + 1] === "'") { out += src.slice(q, e + 1); q = e + 2; continue; }
          out += src.slice(q, e); p = e + 1; break;
        }
        return decodeEsc(out);
      }
      if (c === ".") { const e = src.indexOf(".", p + 1); const w = src.slice(p + 1, e < 0 ? n : e); p = e < 0 ? n : e + 1; return w === "T" ? true : w === "F" ? false : { e: w }; }
      if (c === "(") {
        p++; const arr = []; ws();
        if (src[p] === ")") { p++; return arr; }
        for (;;) { arr.push(val()); ws(); if (src[p] === ",") { p++; continue; } if (src[p] === ")") p++; break; }
        return arr;
      }
      let q = p; while (q < n && /[A-Za-z0-9_]/.test(src[q])) q++;
      if (q > p && src[q] === "(" && /[A-Za-z_]/.test(src[p])) {   // giá trị có kiểu: IFCLABEL('x')
        const name = src.slice(p, q).toUpperCase(); p = q; const inner = val();
        return { t: name, v: Array.isArray(inner) && inner.length === 1 ? inner[0] : inner };
      }
      q = p; while (q < n && ",) \t\r\n".indexOf(src[q]) < 0) q++;
      const tok = src.slice(p, q); p = q; const num = Number(tok); return isNaN(num) ? tok : num;
    }
    const out = []; ws();
    if (p >= n) return out;
    for (;;) { out.push(val()); ws(); if (src[p] === ",") { p++; continue; } break; }
    return out;
  }

  /* ------------------------- lược đồ ------------------------- */
  const attrCache = {};
  function attrInfo(type) {
    if (attrCache[type]) return attrCache[type];
    const e = SCH[type]; if (!e) return (attrCache[type] = null);
    const names = e[2] ? e[2].split(",") : [];
    const info = { abstract: !!e[0], sup: e[1], names: names.map((x) => x.replace(/^[*?]+/, "")), derived: names.map((x) => x[0] === "*" || x.indexOf("*") === 0), required: names.map((x) => x[0] !== "*" && x[0] !== "?") };
    return (attrCache[type] = info);
  }
  function isA(type, parent) { let t = type; for (let g = 0; t && g < 40; g++) { if (t === parent) return true; const e = SCH[t]; t = e ? e[1] : ""; } return false; }
  function attrIdx(type, name) { const a = attrInfo(type); return a ? a.names.indexOf(name) : -1; }

  /* ------------------------- đọc & lập chỉ mục file IFC ------------------------- */
  function indexIfc(text) {
    const M = { text, ids: [], tc: [], st: [], en: [], typeNames: [], typeCode: new Map(), bad: 0, complex: 0, maxId: 0, dupIds: 0,
      flags: { start: false, data: false, endsecData: false, end: false }, header: { description: [], schema: [], name: [] } };
    let section = "pre", n = text.length, start = 0, i = 0, inStr = false;
    const code = (name) => { let c = M.typeCode.get(name); if (c === undefined) { c = M.typeNames.length; M.typeNames.push(name); M.typeCode.set(name, c); } return c; };
    function handle(s, e) {
      for (;;) {   // bỏ khoảng trắng và chú thích /* ... */ đứng trước câu lệnh
        while (s < e && text.charCodeAt(s) <= 32) s++;
        if (text.charCodeAt(s) === 47 && text.charCodeAt(s + 1) === 42) { const ce = text.indexOf("*/", s + 2); if (ce < 0 || ce >= e) return; s = ce + 2; continue; }
        break;
      }
      if (s >= e) return;
      if (text.charCodeAt(s) === 35) {   // '#'
        if (section !== "data") { M.bad++; return; }
        let p = s + 1, id = 0;
        while (p < e) { const d = text.charCodeAt(p); if (d >= 48 && d <= 57) { id = id * 10 + d - 48; p++; } else break; }
        if (p === s + 1) { M.bad++; return; }
        while (p < e && text.charCodeAt(p) <= 32) p++;
        if (text.charCodeAt(p) !== 61) { M.bad++; return; }
        p++; while (p < e && text.charCodeAt(p) <= 32) p++;
        if (text.charCodeAt(p) === 40) { M.complex++; M.ids.push(id); M.tc.push(code("(COMPLEX)")); M.st.push(p); M.en.push(e); if (id > M.maxId) M.maxId = id; return; }
        let q = p; while (q < e) { const d = text.charCodeAt(q); if ((d >= 65 && d <= 90) || (d >= 97 && d <= 122) || (d >= 48 && d <= 57) || d === 95) q++; else break; }
        if (q === p) { M.bad++; return; }
        let r = q; while (r < e && text.charCodeAt(r) <= 32) r++;
        if (text.charCodeAt(r) !== 40) { M.bad++; return; }
        let last = e - 1; while (last > r && text.charCodeAt(last) <= 32) last--;
        if (text.charCodeAt(last) !== 41) { M.bad++; return; }
        M.ids.push(id); M.tc.push(code(text.substring(p, q).toUpperCase())); M.st.push(r + 1); M.en.push(last);
        if (id > M.maxId) M.maxId = id;
        return;
      }
      const kw = text.substring(s, Math.min(e, s + 60)); const up = kw.toUpperCase();
      if (up.startsWith("ISO-10303-21") && !up.startsWith("END")) M.flags.start = true;
      else if (up.startsWith("END-ISO-10303-21")) M.flags.end = true;
      else if (up === "HEADER" || up.startsWith("HEADER")) section = "header";
      else if (up.startsWith("DATA")) { section = "data"; M.flags.data = true; }
      else if (up.startsWith("ENDSEC")) { if (section === "data") M.flags.endsecData = true; section = "post"; }
      else if (section === "data") M.bad++;   // trong DATA chỉ được có thực thể (#n=...) hoặc ENDSEC
      else if (section === "header") {
        const m = /^([A-Z_]+)\s*\(/.exec(up);
        if (m) { try { const a = parseArgs(text.substring(s + m[0].length, e).replace(/\)\s*$/, "")); M.header[m[1] === "FILE_DESCRIPTION" ? "description" : m[1] === "FILE_SCHEMA" ? "schema" : "name"] = m[1] === "FILE_NAME" ? a : [].concat(a[0] === undefined ? [] : a[0]); } catch (err) { /* bỏ qua */ } }
      }
    }
    while (i < n) {
      const c = text.charCodeAt(i);
      if (inStr) { if (c === 39) { if (text.charCodeAt(i + 1) === 39) i++; else inStr = false; } }
      else if (c === 39) inStr = true;
      else if (c === 59) { handle(start, i); start = i + 1; }
      else if (c === 47 && text.charCodeAt(i + 1) === 42) { const e = text.indexOf("*/", i + 2); i = e < 0 ? n : e + 1; }
      i++;
    }
    if (start < n && text.slice(start).trim()) M.bad++;   // câu lệnh cuối không có dấu ';' (file bị cắt)
    M.n = M.ids.length;
    M.idx = new Int32Array(M.maxId + 2).fill(-1);
    for (let k = 0; k < M.n; k++) { if (M.idx[M.ids[k]] >= 0) M.dupIds++; M.idx[M.ids[k]] = k; }
    let byTypeCache = null;
    M.typeOf = (k) => M.typeNames[M.tc[k]];
    M.indexOf = (id) => (id >= 0 && id <= M.maxId ? M.idx[id] : -1);
    M.rawArgs = (k) => text.slice(M.st[k], M.en[k]);
    M.args = (k) => parseArgs(M.rawArgs(k));
    M.byType = (name, withSub) => {
      if (!byTypeCache) { byTypeCache = new Map(); for (let k = 0; k < M.n; k++) { const c = M.tc[k]; let a = byTypeCache.get(c); if (!a) byTypeCache.set(c, (a = [])); a.push(k); } }
      const out = []; const want = name.toUpperCase();
      M.typeNames.forEach((tn, c) => { if (tn === want || (withSub && isA(tn, want))) { const a = byTypeCache.get(c); if (a) for (const k of a) out.push(k); } });
      return out;
    };
    M.byId = (id) => { const k = M.indexOf(id); return k < 0 ? null : { k, type: M.typeOf(k), args: M.args(k) }; };
    return M;
  }

  /* ------------------------- IFC Schema Check ------------------------- */
  const SC_TEXT = {
    IFC0000001: "Không đọc được file IFC (file hỏng, thiếu hoặc không xử lý được).",
    IFC0000101: "Phiên bản IFC hoặc MVD không được hỗ trợ — yêu cầu IFC4 Reference View.",
    IFC0000102: "Thiếu IfcSite (phải có IfcSite dưới IfcProject).",
    IFC0000103: "Thực thể IFC không hợp lệ: không nhận dạng được hoặc là lớp trừu tượng dùng trực tiếp.",
    IFC0000104: "Dữ liệu không hợp lệ hoặc thiếu (thuộc tính bắt buộc của lược đồ IFC4).",
    IFC0000106: "Thiếu hoặc sai IfcProject ở đầu cây không gian.",
  };
  const EXTRA_REQUIRED = { IFCSHAPEREPRESENTATION: ["ContextOfItems", "RepresentationType"] };   // CORENET X coi RepresentationType là bắt buộc dù lược đồ để tuỳ chọn

  // Quét tham số của 1 thực thể không cấp phát: đếm số tham số, tìm tham số bắt buộc bị $, tham chiếu tới #id không tồn tại
  function scanEntityArgs(M, k, info, extraReq, onProblem) {
    const text = M.text, s = M.st[k], e = M.en[k];
    let depth = 0, inStr = false, arg = 0, atStart = true, count = (e > s && text.slice(s, e).trim() !== "") ? 1 : 0;
    for (let p = s; p < e; p++) {
      const c = text.charCodeAt(p);
      if (inStr) { if (c === 39) { if (text.charCodeAt(p + 1) === 39) p++; else inStr = false; } continue; }
      if (c === 39) { inStr = true; atStart = false; continue; }
      if (c === 40) { depth++; atStart = false; continue; }
      if (c === 41) { depth--; continue; }
      if (depth === 0 && c === 44) { arg++; count++; atStart = true; continue; }
      if (atStart && c > 32) {
        atStart = false;
        if (depth === 0 && info && c === 36 && arg < info.required.length && (info.required[arg] || (extraReq && extraReq.indexOf(info.names[arg]) >= 0))) onProblem("required", info.names[arg]);
      }
      if (c === 35) {   // #id
        let q = p + 1, id = 0; while (q < e) { const d = text.charCodeAt(q); if (d >= 48 && d <= 57) { id = id * 10 + d - 48; q++; } else break; }
        if (q > p + 1 && (id > M.maxId || M.idx[id] < 0)) onProblem("dangling", "#" + id);
        p = q - 1;
      }
    }
    if (info && count !== info.names.length) onProblem("count", count + "/" + info.names.length);
  }

  // Quan hệ cha → con theo IfcRelAggregates; trả {parent: Map(childId → parentId), children: Map(parentId → [childId])}
  function aggregates(M) {
    const parent = new Map(), children = new Map();
    for (const k of M.byType("IFCRELAGGREGATES")) {
      const a = M.args(k), rel = a[4], rs = a[5];
      if (!rel || !rel.r || !Array.isArray(rs)) continue;
      for (const c of rs) if (c && c.r) { parent.set(c.r, rel.r); if (!children.has(rel.r)) children.set(rel.r, []); children.get(rel.r).push(c.r); }
    }
    return { parent, children };
  }

  function schemaCheck(M, opts) {
    opts = opts || {};
    const issues = [];
    const add = (code, message, count, examples) => issues.push({ code, title: SC_TEXT[code], message, count: count || 1, examples: examples || [] });
    const fl = M.flags, read = [];
    if (!fl.start) read.push("thiếu dòng mở đầu ISO-10303-21");
    if (!fl.data) read.push("thiếu phần DATA");
    if (fl.data && !fl.endsecData) read.push("phần DATA không đóng bằng ENDSEC (file có thể bị cắt cụt)");
    if (!fl.end) read.push("thiếu END-ISO-10303-21 (file có thể bị cắt cụt)");
    if (M.bad > 0) read.push(M.bad + " câu lệnh không đọc được");
    if (M.n === 0) read.push("không có thực thể nào");
    if (read.length) { add("IFC0000001", "Không đọc được file: " + read.join("; ") + ".", read.length); return { pass: false, readable: false, issues, entities: M.n }; }

    // IFC0000101 — IFC4 Reference View
    const schemas = M.header.schema.map((x) => String(x).toUpperCase());
    const desc = M.header.description.join(" ");
    if (!schemas.includes("IFC4")) add("IFC0000101", `FILE_SCHEMA là ${schemas.length ? schemas.join(", ") : "(trống)"} — yêu cầu IFC4.`);
    if (!/ReferenceView/i.test(desc)) add("IFC0000101", `Không thấy ViewDefinition [ReferenceView…] trong FILE_DESCRIPTION (${desc ? '"' + desc.slice(0, 80) + '"' : "trống"}) — yêu cầu IFC4 Reference View.`);

    // IFC0000103 — thực thể không nhận dạng / trừu tượng ; IFC0000104 — dữ liệu thiếu
    const unknown = new Map(), abstract = new Map(), probs = new Map();
    const bucket = (map, key) => { let b = map.get(key); if (!b) map.set(key, (b = { count: 0, examples: [] })); return b; };
    const infoByCode = M.typeNames.map((tn) => (tn === "(COMPLEX)" ? null : attrInfo(tn)));
    for (let k = 0; k < M.n; k++) {
      const c = M.tc[k], tn = M.typeNames[c];
      if (tn === "(COMPLEX)") continue;
      const info = infoByCode[c];
      if (!info) { const b = bucket(unknown, tn); b.count++; if (b.examples.length < 5) b.examples.push(M.ids[k]); continue; }
      if (info.abstract) { const b = bucket(abstract, tn); b.count++; if (b.examples.length < 5) b.examples.push(M.ids[k]); continue; }
      scanEntityArgs(M, k, info, EXTRA_REQUIRED[tn], (kind, what) => {
        const b = bucket(probs, tn + "|" + kind + "|" + (kind === "dangling" ? "" : what)); b.count++; b.type = tn; b.kind = kind; b.what = what;
        if (b.examples.length < 5) b.examples.push(M.ids[k]);
      });
    }
    for (const [tn, b] of unknown) add("IFC0000103", `Thực thể ${tn} không có trong lược đồ IFC4 (${b.count} lần).`, b.count, b.examples.map((id) => ({ id, type: tn })));
    for (const [tn, b] of abstract) add("IFC0000103", `Lớp trừu tượng ${tn} được dùng trực tiếp (${b.count} lần) — phải dùng lớp con cụ thể.`, b.count, b.examples.map((id) => ({ id, type: tn })));
    for (const [, b] of probs) {
      const msg = b.kind === "required" ? `${b.type}.${b.what} là thuộc tính bắt buộc nhưng đang để trống ($) — ${b.count} lần.`
        : b.kind === "count" ? `${b.type} có số tham số ${b.what} (thực tế/chuẩn IFC4) — ${b.count} lần.`
        : `${b.type} tham chiếu tới thực thể không tồn tại (${b.count} lần, vd ${b.what}).`;
      add("IFC0000104", msg, b.count, b.examples.map((id) => ({ id, type: b.type })));
    }

    // IFC0000106 / IFC0000102 — IfcProject ở đầu cây, có IfcSite
    const prj = M.byType("IFCPROJECT"), { parent, children } = aggregates(M);
    if (prj.length === 0) add("IFC0000106", "Không có IfcProject.");
    else if (prj.length > 1) add("IFC0000106", `Có ${prj.length} IfcProject — chỉ được có đúng 1.`, prj.length, prj.slice(0, 5).map((k) => ({ id: M.ids[k], type: "IFCPROJECT" })));
    else if (parent.has(M.ids[prj[0]])) add("IFC0000106", "IfcProject đang là con của một đối tượng khác — phải nằm ở đầu cây không gian.");
    const sites = M.byType("IFCSITE");
    if (prj.length === 1) {
      const under = (children.get(M.ids[prj[0]]) || []).filter((id) => { const k = M.indexOf(id); return k >= 0 && M.typeOf(k) === "IFCSITE"; });
      if (!sites.length) add("IFC0000102", "Không có IfcSite nào trong file.");
      else if (!under.length) add("IFC0000102", `Có ${sites.length} IfcSite nhưng không cái nào thuộc IfcProject (thiếu IfcRelAggregates).`, sites.length, sites.slice(0, 5).map((k) => ({ id: M.ids[k], type: "IFCSITE" })));
    } else if (!sites.length) add("IFC0000102", "Không có IfcSite nào trong file.");

    // Cảnh báo bổ sung (không phải mã lỗi của CORENET X): thiếu IfcBuilding / IfcBuildingStorey, GUID trùng
    const notes = [];
    if (!M.byType("IFCBUILDING").length) notes.push("Không có IfcBuilding.");
    if (!M.byType("IFCBUILDINGSTOREY").length) notes.push("Không có IfcBuildingStorey.");
    return { pass: issues.length === 0, readable: true, issues, notes, entities: M.n, types: M.typeNames.length };
  }

  /* ------------------------- đơn vị, toạ độ, cây không gian ------------------------- */
  const PREFIX = { EXA: 1e18, PETA: 1e15, TERA: 1e12, GIGA: 1e9, MEGA: 1e6, KILO: 1e3, HECTO: 1e2, DECA: 10, DECI: 0.1, CENTI: 0.01, MILLI: 0.001, MICRO: 1e-6, NANO: 1e-9 };
  function lengthUnitScale(M, project) {   // hệ số đổi đơn vị dài của dự án sang mét
    try {
      const pa = M.args(project.k), ua = pa[8] && pa[8].r ? M.byId(pa[8].r) : null;
      if (!ua || !Array.isArray(ua.args[0])) return 1;
      for (const u of ua.args[0]) {
        const e = u && u.r ? M.byId(u.r) : null; if (!e) continue;
        if (e.type === "IFCSIUNIT" && e.args[1] && e.args[1].e === "LENGTHUNIT") return e.args[2] && e.args[2].e ? (PREFIX[e.args[2].e] || 1) : 1;
        if (e.type === "IFCCONVERSIONBASEDUNIT" && e.args[1] && e.args[1].e === "LENGTHUNIT") {
          const mw = e.args[3] && e.args[3].r ? M.byId(e.args[3].r) : null;
          if (mw) { const f = mw.args[0] && mw.args[0].v !== undefined ? mw.args[0].v : mw.args[0]; const base = mw.args[1] && mw.args[1].r ? M.byId(mw.args[1].r) : null; const bs = base && base.type === "IFCSIUNIT" && base.args[2] && base.args[2].e ? (PREFIX[base.args[2].e] || 1) : 1; if (typeof f === "number") return f * bs; }
        }
      }
    } catch (e) { /* mặc định mét */ }
    return 1;
  }
  const v3 = (a) => [Number(a[0]) || 0, Number(a[1]) || 0, Number(a[2]) || 0];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  // Vị trí gốc của một IfcLocalPlacement trong hệ toạ độ thế giới (đơn vị dài của model). Trả [x,y,z] hoặc null
  function placementOrigin(M, ref, guard) {
    if (!ref || !ref.r) return null; guard = guard || 0; if (guard > 40) return null;
    const lp = M.byId(ref.r); if (!lp || lp.type !== "IFCLOCALPLACEMENT") return null;
    const parent = lp.args[0] && lp.args[0].r ? placementFrame(M, lp.args[0], guard + 1) : { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
    const rel = frameOf(M, lp.args[1]); if (!parent || !rel) return null;
    const o = rel.o; return [parent.o[0] + parent.x[0] * o[0] + parent.y[0] * o[1] + parent.z[0] * o[2], parent.o[1] + parent.x[1] * o[0] + parent.y[1] * o[1] + parent.z[1] * o[2], parent.o[2] + parent.x[2] * o[0] + parent.y[2] * o[1] + parent.z[2] * o[2]];
  }
  function frameOf(M, ref) {
    const a = ref && ref.r ? M.byId(ref.r) : null; if (!a || a.type !== "IFCAXIS2PLACEMENT3D") return null;
    const pt = a.args[0] && a.args[0].r ? M.byId(a.args[0].r) : null; const o = pt && Array.isArray(pt.args[0]) ? v3(pt.args[0]) : [0, 0, 0];
    const zd = a.args[1] && a.args[1].r ? M.byId(a.args[1].r) : null, xd = a.args[2] && a.args[2].r ? M.byId(a.args[2].r) : null;
    const z = unit3(zd && Array.isArray(zd.args[0]) ? v3(zd.args[0]) : [0, 0, 1]); let x = xd && Array.isArray(xd.args[0]) ? v3(xd.args[0]) : [1, 0, 0];
    const dot = x[0] * z[0] + x[1] * z[1] + x[2] * z[2]; x = unit3([x[0] - dot * z[0], x[1] - dot * z[1], x[2] - dot * z[2]]);
    return { o, x, y: cross(z, x), z };
  }
  function placementFrame(M, ref, guard) {   // khung toạ độ đầy đủ của một placement cha
    const lp = ref && ref.r ? M.byId(ref.r) : null; if (!lp || lp.type !== "IFCLOCALPLACEMENT") return null;
    const rel = frameOf(M, lp.args[1]); if (!rel) return null;
    if (!(lp.args[0] && lp.args[0].r) || guard > 40) return rel;
    const par = placementFrame(M, lp.args[0], guard + 1); if (!par) return rel;
    const mul = (m, v) => [m.x[0] * v[0] + m.y[0] * v[1] + m.z[0] * v[2], m.x[1] * v[0] + m.y[1] * v[1] + m.z[1] * v[2], m.x[2] * v[0] + m.y[2] * v[1] + m.z[2] * v[2]];
    const o = mul(par, rel.o);
    return { o: [par.o[0] + o[0], par.o[1] + o[1], par.o[2] + o[2]], x: mul(par, rel.x), y: mul(par, rel.y), z: mul(par, rel.z) };
  }
  const num = (v) => (typeof v === "number" ? v : v && typeof v.v === "number" ? v.v : NaN);

  // Phân tích mức "mô hình": dự án, cây không gian, tầng (tên + cao độ), toạ độ địa lý
  function analyze(M) {
    const out = { project: null, sites: [], buildings: [], storeys: [], scaleToM: 1, georef: { mapConversion: null, crs: null, sitePlacement: null }, guidDup: 0, elements: 0 };
    const pk = M.byType("IFCPROJECT")[0];
    if (pk !== undefined) { const a = M.args(pk); out.project = { k: pk, id: M.ids[pk], guid: a[0], name: a[2] }; out.scaleToM = lengthUnitScale(M, out.project); }
    const item = (k) => { const a = M.args(k); return { k, id: M.ids[k], guid: a[0], name: a[2], args: a }; };
    out.sites = M.byType("IFCSITE").map(item); out.buildings = M.byType("IFCBUILDING").map(item);
    const eIdx = attrIdx("IFCBUILDINGSTOREY", "Elevation");
    out.storeys = M.byType("IFCBUILDINGSTOREY").map((k) => { const s = item(k); const el = num(s.args[eIdx]); return { ...s, elevation: isNaN(el) ? null : el, elevationM: isNaN(el) ? null : el * out.scaleToM }; });
    const mc = M.byType("IFCMAPCONVERSION")[0];
    if (mc !== undefined) { const a = M.args(mc); out.georef.mapConversion = { E: num(a[2]), N: num(a[3]), H: num(a[4]), xa: num(a[5]), xo: num(a[6]), scale: num(a[7]) }; }
    const crs = M.byType("IFCPROJECTEDCRS")[0];
    if (crs !== undefined) { const a = M.args(crs); out.georef.crs = { name: a[0], description: a[1], mapProjection: a[4], mapZone: a[5] }; }
    if (out.sites[0]) { const o = placementOrigin(M, out.sites[0].args[attrIdx("IFCSITE", "ObjectPlacement")]); if (o) out.georef.sitePlacement = { x: o[0] * out.scaleToM, y: o[1] * out.scaleToM, z: o[2] * out.scaleToM }; }
    // GUID trùng trong cùng file (bổ sung: CORENET X yêu cầu GUID duy nhất)
    const seen = new Set(); let dup = 0, total = 0;
    for (const k of M.byType("IFCROOT", true)) { const a = M.args(k); if (typeof a[0] !== "string") continue; total++; if (seen.has(a[0])) dup++; else seen.add(a[0]); }
    out.guidDup = dup; out.elements = total;
    return out;
  }

  G.CxMC = Object.assign(G.CxMC || {}, { norm, decodeEsc, parseArgs, indexIfc, isA, attrIdx, attrInfo, schemaCheck, SC_TEXT, aggregates, analyze, lengthUnitScale, placementOrigin, num });
})(typeof window !== "undefined" ? window : globalThis);
