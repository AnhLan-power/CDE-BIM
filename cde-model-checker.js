/* =====================================================================
   CDE MODEL CHECKER — Giao diện (panel "🛡 Model Checker")
   Kiểm tra file IFC trước khi nộp thẩm định theo CORENET X Model Checker / IFC+SG.
   Lõi kiểm tra: cde-mc-core.js + cde-mc-qc.js (cần nạp trước, cùng cde-mc-ifc4-schema.js).
   File IFC được đọc NGAY TRONG TRÌNH DUYỆT, không tải lên máy chủ.
   ===================================================================== */
(function () {
  "use strict";
  const C = window.CxMC;
  if (!C || !C.schemaCheck || !C.runQuality) { console.error("Model Checker: thiếu cde-mc-core.js / cde-mc-qc.js"); return; }

  const S = { files: [], seq: 0, mapping: null, mappingName: "", agencies: [], agenciesSel: [], reportUnmapped: false, forceQc: false, result: null, ranAt: null, running: false, busy: "", filter: "", more: {}, msg: "" };
  const DISC = [["ARC", "Kiến trúc"], ["STR", "Kết cấu"], ["MEP", "Cơ điện (MEP)"], ["OTH", "Khác"]];
  const QC_LIST = [["QC01", "Tên tầng"], ["QC02", "Va chạm"], ["QC03", "Thuộc tính IFC+SG"], ["QC04", "Phủ phòng (IfcSpace)"], ["QC05", "Toạ độ giữa các model"], ["QC06", "Cao độ & tên tầng"]];
  const UNSUPPORTED = { QC02: "Chưa có trong bản này (cần hình học — sẽ dùng bộ máy va chạm của ứng dụng)", QC04: "Chưa có trong bản này (cần hình học sàn/phòng)" };

  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v === null || v === undefined ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const sz = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB");
  const toast = (m, t) => (typeof window.showToast === "function" ? window.showToast(m, t || "info") : null);
  const tick = () => new Promise((r) => setTimeout(r, 15));
  const ICON = { Pass: "✅", Fail: "❌", Alert: "⚠️", Info: "ℹ️" };

  /* ------------------------- panel ------------------------- */
  function ensurePanel() {
    if ($("mcPanel")) return;
    const st = document.createElement("style");
    st.textContent = `
      #mcPanel { position:absolute; left:15px; top:70px; width:640px; min-width:340px; max-width:98vw; max-height:calc(100vh - 90px); overflow:auto; font-size:12px; z-index:300; box-sizing:border-box; display:none; }
      #mcPanel .mc-box { border:1px solid #d7dee8; border-radius:8px; padding:8px 10px; margin-bottom:8px; background:#fff; }
      #mcPanel .mc-h { font-weight:700; margin-bottom:4px; }
      #mcPanel .mc-btn { padding:4px 10px; border:1px solid #ccd; background:#f8f9fa; border-radius:5px; cursor:pointer; font-size:11px; }
      #mcPanel .mc-btn.primary { background:#1a73e8; color:#fff; border-color:#1a73e8; }
      #mcPanel .mc-btn:disabled { opacity:.5; cursor:not-allowed; }
      #mcPanel .mc-row { display:flex; gap:6px; align-items:center; padding:3px 0; border-bottom:1px solid #f0f0f0; }
      #mcPanel .mc-sub { color:#777; font-size:10px; }
      #mcPanel table { width:100%; border-collapse:collapse; font-size:11px; } #mcPanel th { text-align:left; background:#f1f3f5; padding:3px 4px; } #mcPanel td { padding:3px 4px; border-top:1px solid #eee; vertical-align:top; }
      #mcPanel .mc-pill { display:inline-block; padding:0 6px; border-radius:9px; font-size:10px; }
      #mcPanel .mc-Pass { background:#e6f4ea; color:#188038; } #mcPanel .mc-Fail { background:#fce8e6; color:#c5221f; } #mcPanel .mc-Alert { background:#fef7e0; color:#b06000; } #mcPanel .mc-Info { background:#e8f0fe; color:#1a73e8; }`;
    document.head.appendChild(st);
    const p = document.createElement("div");
    p.id = "mcPanel"; p.className = "panel";
    p.innerHTML = `<div class="panel-header"><b>🛡 Model Checker (CORENET X · IFC+SG)</b><span style="cursor:pointer" id="mcClose">✕</span></div><div id="mcBody"></div>`;
    document.body.appendChild(p);
    $("mcClose").addEventListener("click", () => { p.style.display = "none"; });
    p.addEventListener("click", onClick); p.addEventListener("change", onChange);
    render();
  }
  window.toggleModelChecker = function () { ensurePanel(); const p = $("mcPanel"); p.style.display = p.style.display === "block" ? "none" : "block"; if (p.style.display === "block") render(); };

  /* ------------------------- nạp file ------------------------- */
  async function addFiles(list) {
    for (const f of Array.from(list)) {
      const rec = { id: ++S.seq, name: f.name, size: f.size, discipline: /str|struct|kết cấu/i.test(f.name) ? "STR" : /mep|me_|mec|elec|plumb|cơ điện/i.test(f.name) ? "MEP" : /arc|arch|kiến trúc/i.test(f.name) ? "ARC" : "OTH", state: "reading", M: null, A: null, SC: null, error: "" };
      S.files.push(rec); S.result = null; render(); await tick();
      try {
        const text = await f.text();
        rec.state = "checking"; render(); await tick();
        rec.M = C.indexIfc(text); rec.SC = C.schemaCheck(rec.M);
        rec.A = rec.SC.readable ? C.analyze(rec.M) : null; rec.state = "done";
      } catch (e) { rec.state = "error"; rec.error = /string length|memory|allocation/i.test(String(e.message)) ? "File quá lớn để đọc trong trình duyệt (vượt giới hạn bộ nhớ)." : "Không đọc được file: " + e.message; }
      render();
    }
  }
  async function addMapping(file) {
    S.busy = "Đang đọc file mapping…"; render(); await tick();
    try {
      if (typeof XLSX === "undefined") throw new Error("Chưa nạp được thư viện Excel (SheetJS)");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheets = wb.SheetNames.map((n) => ({ name: n, aoa: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null }) }));
      const mp = C.parseMapping(sheets);
      if (!mp.rows.length) { S.msg = "❌ Không nhận dạng được bảng mapping trong file (cần các cột Entity, Property Set, Property Name). Hãy dùng file “IFC+SG Industry Mapping” chính thức."; S.mapping = null; }
      else { S.mapping = mp; S.mappingName = file.name; S.agencies = mp.info.agencies; S.agenciesSel = mp.info.agencies.slice(); S.msg = ""; }
    } catch (e) { S.msg = "❌ Không đọc được file mapping: " + e.message; S.mapping = null; }
    S.busy = ""; S.result = null; render();
  }

  /* ------------------------- chạy ------------------------- */
  async function run() {
    S.running = true; S.msg = ""; render(); await tick();
    const readable = S.files.filter((f) => f.SC && f.SC.readable), passing = readable.filter((f) => f.SC.pass);
    const targets = S.forceQc ? readable : passing;
    try {
      const models = targets.map((f) => ({ name: f.name, M: f.M, A: f.A, discipline: f.discipline }));
      S.result = models.length ? C.runQuality(models, S.mapping, { agencies: S.agenciesSel, reportUnmapped: S.reportUnmapped }) : { results: [], summary: {} };
      S.result.models = models.map((m) => m.name); S.result.skipped = S.files.filter((f) => !targets.includes(f)).map((f) => f.name);
      S.ranAt = new Date();
    } catch (e) { S.msg = "❌ Lỗi khi chạy kiểm tra: " + e.message; S.result = null; }
    S.running = false; render();
  }

  /* ------------------------- chọn trong 3D ------------------------- */
  function selectGuid(guid) {
    if (typeof viewer === "undefined" || !viewer.scene || !guid) return false;
    const sc = viewer.scene; const id = (sc.objectIds || []).find((oid) => sc.objects[oid] && (sc.objects[oid].originalSystemId === guid || oid === guid));
    if (!id) { toast("Không thấy cấu kiện này trong mô hình đang mở (hãy nạp đúng file IFC vào khung nhìn).", "error"); return false; }
    if (window.multiSelectedIds && window.multiSelectedIds.clear) window.multiSelectedIds.clear();
    sc.setObjectsSelected(sc.selectedObjectIds || [], false); sc.setObjectsSelected([id], true);
    const en = sc.objects[id]; if (viewer.cameraFlight && (en.aabb || en.worldAABB)) viewer.cameraFlight.flyTo({ aabb: en.aabb || en.worldAABB, duration: 0.6 });
    return true;
  }

  /* ------------------------- xuất ------------------------- */
  const stamp = () => new Date().toISOString().slice(0, 10);
  async function exportBcf() {
    if (!S.result) return;
    try {
      const out = await C.buildBcf(S.result.results, { author: (window.currentProfile && (window.currentProfile.email || window.currentProfile.full_name)) || "cde-model-checker", type: "blob" });
      if (!out.count) return toast("Không có kết quả Fail/Alert nào để xuất BCF.", "info");
      const a = document.createElement("a"); a.href = URL.createObjectURL(out.data); a.download = `ModelChecker_${stamp()}.bcfzip`; document.body.appendChild(a); a.click(); a.remove();
      toast(`Đã xuất BCF: ${out.count} kết quả${out.truncated ? ` (cắt ở ${C.BCF_MAX}/${out.total} — giới hạn của CORENET X)` : ""}.`, "success");
    } catch (e) { alert("Không xuất được BCF: " + e.message); }
  }
  function exportXlsx() {
    if (typeof XLSX === "undefined") return alert("Chưa nạp được thư viện Excel (SheetJS).");
    const wb = XLSX.utils.book_new(), D = (k) => (DISC.find((d) => d[0] === k) || [k, k])[1];
    const over = [["BÁO CÁO MODEL CHECKER (tham chiếu CORENET X · IFC+SG)"], [`Ngày ${stamp()} — bản tham chiếu, không thay thế kết quả chính thức`], [], ["File IFC", "Bộ môn", "Dung lượng", "IFC Schema Check", "Số thực thể"]];
    S.files.forEach((f) => over.push([f.name, D(f.discipline), sz(f.size), f.state === "error" ? "Không đọc được" : f.SC ? (f.SC.pass ? "ĐẠT" : "KHÔNG ĐẠT: " + [...new Set(f.SC.issues.map((i) => i.code))].join(", ")) : "", f.SC ? f.SC.entities : ""]));
    if (S.result) { over.push([], ["Quality Check", "Pass", "Fail", "Alert", "Info"]); QC_LIST.forEach(([k, t]) => { const x = S.result.summary[k]; over.push([`${k} ${t}`, x ? x.Pass : UNSUPPORTED[k] ? "chưa hỗ trợ" : "—", x ? x.Fail : "", x ? x.Alert : "", x ? x.Info : ""]); }); }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(over), "Tổng quan");
    const sc = [["File", "Mã lỗi", "Nội dung", "Số lần", "Ví dụ (#id)"]];
    S.files.forEach((f) => (f.SC ? f.SC.issues : []).forEach((i) => sc.push([f.name, i.code, i.message, i.count, (i.examples || []).map((e) => "#" + e.id).join(" ")])));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sc), "IFC Schema");
    if (S.result) {
      const q = [["QC", "Kết quả", "Yêu cầu", "Thông báo", "Tên phần tử", "Loại IFC", "GUID", "Model"]];
      S.result.results.forEach((r) => q.push([r.qc, r.level, r.requirement, r.message, r.name, r.ifcType, r.guid, r.model]));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(q), "Quality Check");
    }
    XLSX.writeFile(wb, `ModelChecker_${stamp()}.xlsx`);
  }

  /* ------------------------- sự kiện ------------------------- */
  function onChange(e) {
    const t = e.target;
    if (t.id === "mcFileIn") { addFiles(t.files); t.value = ""; return; }
    if (t.id === "mcMapIn") { if (t.files && t.files[0]) addMapping(t.files[0]); t.value = ""; return; }
    if (t.dataset.disc) { const f = S.files.find((x) => x.id === +t.dataset.disc); if (f) f.discipline = t.value; return; }
    if (t.dataset.agency !== undefined) { const a = t.dataset.agency; S.agenciesSel = t.checked ? [...new Set([...S.agenciesSel, a])] : S.agenciesSel.filter((x) => x !== a); S.result = null; render(); return; }
    if (t.id === "mcUnmapped") { S.reportUnmapped = t.checked; S.result = null; render(); return; }
    if (t.id === "mcForce") { S.forceQc = t.checked; S.result = null; render(); return; }
    if (t.id === "mcFilter") { S.filter = t.value; render(); }
  }
  function onClick(e) {
    const b = e.target.closest ? e.target.closest("[data-act]") : null; if (!b) return;
    const act = b.dataset.act;
    if (act === "run") return run();
    if (act === "rm") { S.files = S.files.filter((f) => f.id !== +b.dataset.id); S.result = null; return render(); }
    if (act === "clearmap") { S.mapping = null; S.mappingName = ""; S.agencies = []; S.agenciesSel = []; S.result = null; return render(); }
    if (act === "bcf") return exportBcf();
    if (act === "xlsx") return exportXlsx();
    if (act === "more") { S.more[b.dataset.qc] = (S.more[b.dataset.qc] || 100) + 200; return render(); }
    if (act === "sel") return selectGuid(b.dataset.guid);
  }

  /* ------------------------- hiển thị ------------------------- */
  function renderFiles() {
    if (!S.files.length) return `<div class="mc-sub">Chưa có file nào. Chọn một hoặc nhiều file IFC (kiến trúc, kết cấu, MEP…) — QC05/QC06 so sánh giữa các model nên nên nạp đủ bộ môn của cùng dự án.</div>`;
    return S.files.map((f) => {
      const st = f.state === "reading" ? "⏳ Đang đọc…" : f.state === "checking" ? "⏳ Đang kiểm tra Schema…" : f.state === "error" ? `<span class="mc-pill mc-Fail">Lỗi</span> ${esc(f.error)}` : f.SC.pass ? `<span class="mc-pill mc-Pass">Schema đạt</span> <span class="mc-sub">${f.SC.entities.toLocaleString("vi-VN")} thực thể</span>` : `<span class="mc-pill mc-Fail">Schema không đạt</span>`;
      const issues = f.SC && !f.SC.pass ? `<div style="margin:2px 0 4px 8px;">${f.SC.issues.map((i) => `<div><b style="color:#c5221f;">${esc(i.code)}</b> ${esc(i.message)}</div>`).join("")}</div>` : "";
      const notes = f.SC && f.SC.pass && f.SC.notes && f.SC.notes.length ? `<div class="mc-sub" style="margin-left:8px;">Lưu ý: ${esc(f.SC.notes.join(" "))}</div>` : "";
      const dup = f.A && f.A.guidDup ? `<div class="mc-sub" style="margin-left:8px;color:#b06000;">⚠️ Có ${f.A.guidDup} GUID trùng lặp trong file (CORENET X yêu cầu GUID duy nhất).</div>` : "";
      return `<div class="mc-row" style="flex-wrap:wrap;"><span style="flex:1;min-width:140px;"><b>${esc(f.name)}</b> <span class="mc-sub">${sz(f.size)}</span><div>${st}</div></span>
        <select data-disc="${f.id}" title="Bộ môn của model">${DISC.map(([k, v]) => `<option value="${k}" ${f.discipline === k ? "selected" : ""}>${v}</option>`).join("")}</select>
        <button class="mc-btn" data-act="rm" data-id="${f.id}" title="Bỏ file này">✕</button></div>${issues}${notes}${dup}`;
    }).join("");
  }
  function renderMapping() {
    let h = `<div class="mc-sub" style="margin-bottom:4px;">QC03 kiểm tra thuộc tính theo bảng <b>IFC+SG Industry Mapping</b> (Excel do CORENET X phát hành, tải ở trang IFC+SG → Excel Mapping File). Không nạp thì bỏ qua QC03.</div>
      <input type="file" id="mcMapIn" accept=".xlsx,.xls">${S.mapping ? ` <button class="mc-btn" data-act="clearmap">Bỏ mapping</button>` : ""}`;
    if (S.mapping) {
      const i = S.mapping.info;
      h += `<div style="margin-top:4px;color:#188038;">✅ ${esc(S.mappingName)}: <b>${i.count}</b> yêu cầu thuộc tính từ sheet ${i.sheets.map(esc).join(", ")}${i.requiredColumn ? " (chỉ tính dòng bắt buộc theo cột Mandatory/Required)" : ""}.</div>
        <div style="margin-top:3px;">Cơ quan áp dụng: ${S.agencies.map((a) => `<label style="margin-right:8px;"><input type="checkbox" data-agency="${esc(a)}" ${S.agenciesSel.includes(a) ? "checked" : ""}> ${esc(a)}</label>`).join("")}</div>
        <label style="display:block;margin-top:3px;"><input type="checkbox" id="mcUnmapped" ${S.reportUnmapped ? "checked" : ""}> Báo cả các phần tử có loại IFC không có trong mapping</label>`;
    }
    return h;
  }
  function renderResults() {
    const R = S.result; if (!R) return "";
    const sum = R.summary;
    let h = `<div class="mc-box"><div class="mc-h">Kết quả Quality Check <span class="mc-sub">(${S.ranAt ? S.ranAt.toLocaleTimeString("vi-VN") : ""})</span></div>`;
    if (R.skipped && R.skipped.length) h += `<div style="color:#b06000;margin-bottom:4px;">⚠️ Chưa chạy QC cho ${R.skipped.map(esc).join(", ")} vì chưa đạt IFC Schema Check (CORENET X yêu cầu sửa lỗi Schema trước).</div>`;
    if (!R.models.length) return h + `<div>Không có file nào đạt Schema Check để chạy QC.</div></div>`;
    h += `<table><thead><tr><th>Kiểm tra</th><th>Pass</th><th>Fail</th><th>Alert</th><th>Info</th><th></th></tr></thead><tbody>
      ${QC_LIST.map(([k, t]) => { const x = sum[k]; if (!x) return `<tr><td><b>${k}</b> ${esc(t)}</td><td colspan="4" class="mc-sub">${esc(UNSUPPORTED[k] || (k === "QC03" ? "Chưa nạp file mapping IFC+SG" : "Không có dữ liệu"))}</td><td>⏸</td></tr>`;
        const st = x.Fail ? "❌" : x.Alert ? "⚠️" : "✅"; return `<tr><td><b>${k}</b> ${esc(t)}</td><td>${x.Pass}</td><td style="${x.Fail ? "color:#c5221f;font-weight:700;" : ""}">${x.Fail}</td><td style="${x.Alert ? "color:#b06000;font-weight:700;" : ""}">${x.Alert}</td><td>${x.Info}</td><td>${st}</td></tr>`; }).join("")}</tbody></table>
      <div style="margin-top:6px;"><label>Lọc: <select id="mcFilter"><option value="">Fail + Alert</option><option value="all" ${S.filter === "all" ? "selected" : ""}>Tất cả</option>${["Fail", "Alert", "Info", "Pass"].map((l) => `<option ${S.filter === l ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <button class="mc-btn" data-act="bcf" style="margin-left:6px;">📥 Xuất BCF (Fail/Alert)</button> <button class="mc-btn" data-act="xlsx">📥 Báo cáo Excel</button></div></div>`;
    const want = S.filter === "all" ? null : S.filter || "FA";
    for (const [k, t] of QC_LIST) {
      const list = R.results.filter((r) => r.qc === k && (want === null || (want === "FA" ? r.level === "Fail" || r.level === "Alert" : r.level === want)));
      if (!list.length) continue; const lim = S.more[k] || 100;
      h += `<div class="mc-box"><div class="mc-h">${k} — ${esc(t)} <span class="mc-sub">(${list.length})</span></div><table><thead><tr><th></th><th>Thông báo</th><th>Phần tử</th><th>Model</th><th></th></tr></thead><tbody>
        ${list.slice(0, lim).map((r) => `<tr><td><span class="mc-pill mc-${r.level}">${ICON[r.level] || ""} ${r.level}</span></td><td>${esc(r.message)}</td><td>${r.name || r.ifcType ? `${esc(r.name)} <span class="mc-sub">${esc(r.ifcType)}</span>` : ""}${r.guid ? `<div class="mc-sub">${esc(r.guid)}</div>` : ""}</td><td class="mc-sub">${esc(r.model)}</td><td>${r.guid ? `<span data-act="sel" data-guid="${esc(r.guid)}" style="cursor:pointer;" title="Chọn cấu kiện này trong mô hình 3D">🎯</span>` : ""}</td></tr>`).join("")}</tbody></table>
        ${list.length > lim ? `<button class="mc-btn" data-act="more" data-qc="${k}">Hiện thêm (${list.length - lim} dòng nữa)</button>` : ""}</div>`;
    }
    return h;
  }
  function render() {
    const body = $("mcBody"); if (!body) return;
    const readable = S.files.filter((f) => f.SC && f.SC.readable), bad = S.files.filter((f) => f.SC && !f.SC.pass).length, pending = S.files.some((f) => f.state === "reading" || f.state === "checking");
    body.innerHTML = `
      <div class="mc-sub" style="margin-bottom:6px;">Kiểm tra IFC trước khi nộp theo quy tắc của <b>CORENET X Model Checker</b> (IFC Schema Check + Quality Check). Bản <b>tham chiếu</b> để tự rà soát — không thay thế kết quả của Model Checker chính thức. File được đọc ngay trong trình duyệt, không tải lên máy chủ.</div>
      <div class="mc-box"><div class="mc-h">1. Chọn file IFC (yêu cầu IFC4 Reference View)</div><input type="file" id="mcFileIn" accept=".ifc" multiple>${renderFiles()}</div>
      <div class="mc-box"><div class="mc-h">2. Mapping IFC+SG (cho QC03)</div>${renderMapping()}</div>
      ${S.msg ? `<div class="mc-box" style="color:#c5221f;">${esc(S.msg)}</div>` : ""}
      ${S.busy ? `<div class="mc-box">⏳ ${esc(S.busy)}</div>` : ""}
      <div class="mc-box"><div class="mc-h">3. Chạy kiểm tra</div>
        ${bad ? `<label style="display:block;margin-bottom:4px;"><input type="checkbox" id="mcForce" ${S.forceQc ? "checked" : ""}> Vẫn chạy QC cho file chưa đạt Schema (không đúng quy trình của CORENET X)</label>` : ""}
        <button class="mc-btn primary" data-act="run" ${!readable.length || S.running || pending ? "disabled" : ""}>${S.running ? "⏳ Đang kiểm tra…" : "▶ Chạy Quality Check"}</button>
        <span class="mc-sub">IFC Schema Check chạy tự động ngay khi nạp file; Quality Check chạy cho các file đã đạt Schema.</span></div>
      ${renderResults()}
      <details class="mc-box"><summary style="cursor:pointer;font-weight:700;">Giả định và giới hạn của bản này</summary><ul style="margin:4px 0 0 16px;padding:0;">
        <li><b>QC02 (va chạm)</b> và <b>QC04 (phủ phòng)</b> cần hình học — chưa có trong bản này.</li>
        <li><b>IFC Schema Check</b>: kiểm tra phiên bản/MVD, IfcProject/IfcSite, thực thể lạ hoặc trừu tượng, thuộc tính bắt buộc (gồm ContextOfItems, RepresentationType của IfcShapeRepresentation), tham chiếu hỏng — tương đương nhưng <b>không phải</b> bộ kiểm tra EXPRESS đầy đủ (không kiểm tra kiểu giá trị và ràng buộc WHERE).</li>
        <li><b>QC01</b>: theo bảng ví dụ chính thức; không phân biệt hoa/thường; số tầng từ 1.</li>
        <li><b>QC03</b>: dựa hoàn toàn vào file mapping bạn nạp; “bắt buộc” = mọi dòng của cơ quan đã chọn (hoặc dòng đánh dấu ở cột Mandatory/Required nếu có); chưa phân biệt Gateway.</li>
        <li><b>QC05</b>: so (E, N, cao độ) của IfcMapConversion giữa các model, dung sai 1 mm (nếu thiếu thì dùng vị trí IfcSite). Kiểm tra EPSG:3414 và phạm vi SVY21 là phần <b>bổ sung</b>.</li>
        <li><b>QC06</b>: cao độ sàn hoàn thiện lấy từ <code>IfcBuildingStorey.Elevation</code>, đổi theo đơn vị dự án.</li></ul></details>`;
  }

  /* ------------------------- khởi tạo ------------------------- */
  function setup() { ensurePanel(); }
  setup();    // tạo panel NGAY khi nạp file để mã kéo thả panel của index.html gắn được vào tiêu đề
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup);
  window.ModelChecker = { state: S, render, run, addFiles, addMapping, selectGuid, exportBcf, exportXlsx };   // phục vụ kiểm thử
})();
