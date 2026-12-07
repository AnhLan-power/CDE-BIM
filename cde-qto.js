/* =====================================================================
   CDE QTO MODULE — Bóc Tách Khối Lượng (Quantity Takeoff)
   Tương đương Quantification Workbook của Navisworks, phân loại theo
   hạng mục quen thuộc với dự toán Việt Nam (Phần Ngầm/Phần Thân/Hoàn
   Thiện/Điện Nước...) thay vì UniFormat kiểu Mỹ.

   ⚠️ CHỈ hỗ trợ trích xuất KHỐI LƯỢNG từ mô hình BIM. Mã hiệu định mức
   và đơn giá theo Định mức dự toán xây dựng Việt Nam (Thông tư
   12/2021/TT-BXD và các văn bản liên quan) cần tự tra cứu/nhập — không
   nhúng sẵn bộ định mức đầy đủ vì có hàng nghìn mã hiệu, thay đổi theo
   thời gian và địa phương.
   ===================================================================== */

const QTO_CATEGORY_LABELS = {
  phan_ngam: "Phần Ngầm", phan_than: "Phần Thân", phan_bao_che: "Phần Bao Che",
  hoan_thien: "Hoàn Thiện", dien_nuoc: "Điện Nước", ha_tang: "Hạ Tầng", khac: "Khác"
};
const QTO_UNIT_LABELS = { m3: "m³", m2: "m²", md: "md", kg: "kg", tan: "tấn", cai: "cái", bo: "bộ" };

let qtoItems = []; // toàn bộ item của dự án, tải 1 lần rồi lọc theo tab
let qtoActiveCategory = "phan_ngam";

function injectQtoUI() {
  const panel = document.createElement("div");
  panel.className = "panel";
  panel.id = "qtoPanel";
  panel.style.display = "none";
  panel.innerHTML = `
    <div class="panel-header">
      <b>📐 Bóc Tách Khối Lượng</b>
      <span style="cursor:pointer" onclick="document.getElementById('qtoPanel').style.display='none'">✕</span>
    </div>
    <div style="font-size:10px;color:#888;background:#fff8e1;padding:6px 8px;border-radius:6px;margin-bottom:8px;">
      ⚠️ Chỉ trích xuất khối lượng từ mô hình. Mã hiệu/đơn giá theo Định mức dự toán XD Việt Nam cần tự tra cứu, không nhúng sẵn.
    </div>
    <div id="qtoNoProjectMsg" style="color:#999;padding:8px 0;">Vào panel 📁 CDE, chọn dự án trước đã.</div>
    <div id="qtoContent" style="display:none;">
      <div id="qtoLibraryBox"></div>
      <div class="cde-status-tabs" id="qtoCategoryTabs"></div>
      <div id="qtoAddBox"></div>
      <div id="qtoListBox"></div>
      <div id="qtoSummaryBox"></div>
    </div>`;
  document.body.appendChild(panel);
}

/* ---------------------------------------------------------------------
   0. THƯ VIỆN MÃ HIỆU ĐỊNH MỨC (dùng chung mọi dự án)
   --------------------------------------------------------------------- */
function renderQtoLibraryBox() {
  const box = document.getElementById("qtoLibraryBox");
  const isLibAdmin = !!(currentProfile && currentProfile.is_library_admin);

  box.innerHTML = `
    <div class="cde-file-card">
      <div class="fname">📚 Thư Viện Mã Hiệu Định Mức</div>
      <div class="meta" id="qtoLibCount">Đang kiểm tra...</div>
      ${isLibAdmin ? `
        <input type="file" id="qtoLibFileInput" accept=".xlsx,.xls" style="display:none;">
        <button class="btn" style="width:100%;margin-top:6px;" id="qtoLibImportBtn">📥 Import Excel (Mã hiệu / Tên công tác / Đơn vị)</button>
      ` : `
        <div class="meta" style="color:#999;">🔒 Chỉ admin thư viện mới thêm/sửa được mã hiệu — mọi người vẫn tìm kiếm/dùng bình thường.</div>
      `}
    </div>`;

  if (isLibAdmin) {
    document.getElementById("qtoLibImportBtn").addEventListener("click", () => {
      document.getElementById("qtoLibFileInput").click();
    });
    document.getElementById("qtoLibFileInput").addEventListener("change", handleLibraryImport);
  }
  updateQtoLibCount();
}

async function updateQtoLibCount() {
  const { count } = await sb.from("norm_code_library").select("*", { count: "exact", head: true });
  const el = document.getElementById("qtoLibCount");
  if (el) el.innerText = `Đã có ${count || 0} mã hiệu trong thư viện.`;
}

function handleLibraryImport(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (ev) => {
    try {
      const workbook = XLSX.read(ev.target.result, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
      if (rows.length === 0) { alert("File rỗng."); return; }

      const headers = Object.keys(rows[0]);
      const codeCol = headers.find(h => /mã\s*hiệu|ma\s*hieu|code/i.test(h));
      const nameCol = headers.find(h => /tên\s*công\s*tác|ten\s*cong\s*tac|name|công\s*tác/i.test(h));
      const unitCol = headers.find(h => /đơn\s*vị|don\s*vi|unit/i.test(h));
      const chapterCol = headers.find(h => /chương|chuong|chapter/i.test(h));
      if (!codeCol || !nameCol) { alert("Không tìm thấy cột 'Mã hiệu' và 'Tên công tác' trong file."); return; }

      const entries = rows
        .map(r => ({
          norm_code: String(r[codeCol]).trim(),
          task_name: String(r[nameCol]).trim(),
          unit: unitCol ? String(r[unitCol]).trim() : null,
          chapter: chapterCol ? String(r[chapterCol]).trim() : null,
          created_by: currentUser.id
        }))
        .filter(r => r.norm_code && r.task_name);

      if (!confirm(`Tìm thấy ${entries.length} mã hiệu trong file. Thêm vào thư viện?`)) return;

      // Chèn theo lô (500 dòng/lần) tránh vượt giới hạn 1 request
      for (let i = 0; i < entries.length; i += 500) {
        const chunk = entries.slice(i, i + 500);
        const { error } = await sb.from("norm_code_library").insert(chunk);
        if (error) { alert("Lỗi ở lô " + i + ": " + error.message); return; }
      }

      showToast ? showToast(`✅ Đã import ${entries.length} mã hiệu`, "success") : alert("Import xong.");
      updateQtoLibCount();
    } catch (err) {
      alert("Lỗi đọc file: " + err.message);
    }
  };
  reader.readAsArrayBuffer(file);
}

/* Tìm kiếm gợi ý theo tên công tác hoặc mã hiệu — gắn vào 1 ô input, hiện
   dropdown kết quả bên dưới, chọn 1 dòng sẽ tự điền tên/mã/đơn vị. */
function attachLibraryAutocomplete(inputEl, onPick) {
  const dropdown = document.createElement("div");
  dropdown.style.cssText = "position:relative;";
  const list = document.createElement("div");
  list.style.cssText = "position:absolute;top:0;left:0;right:0;background:#fff;border:1px solid #ddd;border-radius:6px;max-height:160px;overflow-y:auto;z-index:200;display:none;box-shadow:0 4px 10px rgba(0,0,0,0.1);";
  inputEl.parentNode.insertBefore(dropdown, inputEl.nextSibling);
  dropdown.appendChild(list);

  let debounceTimer;
  inputEl.addEventListener("input", () => {
    clearTimeout(debounceTimer);
    const q = inputEl.value.trim();
    if (q.length < 2) { list.style.display = "none"; return; }
    debounceTimer = setTimeout(async () => {
      const { data } = await sb
        .from("norm_code_library")
        .select("norm_code, task_name, unit")
        .or(`task_name.ilike.%${q}%,norm_code.ilike.%${q}%`)
        .limit(15);
      if (!data || data.length === 0) { list.style.display = "none"; return; }
      list.innerHTML = data.map((r, i) =>
        `<div class="qto-lib-suggestion" data-idx="${i}" style="padding:5px 8px;font-size:11px;cursor:pointer;border-bottom:1px solid #f0f0f0;">
          <b>${r.norm_code}</b> — ${r.task_name} ${r.unit ? `<span style="color:#999;">(${r.unit})</span>` : ""}
        </div>`).join("");
      list.style.display = "block";
      list.querySelectorAll(".qto-lib-suggestion").forEach(el => {
        el.addEventListener("click", () => {
          const r = data[parseInt(el.dataset.idx)];
          onPick(r);
          list.style.display = "none";
        });
      });
    }, 300);
  });
  inputEl.addEventListener("blur", () => setTimeout(() => { list.style.display = "none"; }, 200));
}

window.toggleQtoPanel = function () {
  const p = document.getElementById("qtoPanel");
  const willShow = p.style.display !== "block";
  p.style.display = willShow ? "block" : "none";
  if (willShow) refreshQtoPanel();
};

async function refreshQtoPanel() {
  if (!activeProjectId) {
    document.getElementById("qtoNoProjectMsg").style.display = "block";
    document.getElementById("qtoContent").style.display = "none";
    return;
  }
  document.getElementById("qtoNoProjectMsg").style.display = "none";
  document.getElementById("qtoContent").style.display = "block";

  renderQtoLibraryBox();
  await loadQtoItems();
  renderQtoCategoryTabs();
}

function canEditQto() {
  return ["author", "task_team_manager", "bim_manager"].includes(activeRole);
}

async function loadQtoItems() {
  const { data, error } = await sb
    .from("qto_items")
    .select("*")
    .eq("project_id", activeProjectId)
    .order("created_at", { ascending: true });
  if (error) { alert("Lỗi tải khối lượng: " + error.message); return; }
  qtoItems = data || [];
}

/* ---------------------------------------------------------------------
   1. TAB HẠNG MỤC
   --------------------------------------------------------------------- */
function renderQtoCategoryTabs() {
  const tabsEl = document.getElementById("qtoCategoryTabs");
  tabsEl.innerHTML = "";
  Object.entries(QTO_CATEGORY_LABELS).forEach(([key, label]) => {
    const tab = document.createElement("div");
    tab.className = "cde-status-tab" + (qtoActiveCategory === key ? " active" : "");
    tab.innerText = label;
    tab.style.fontSize = "9px";
    tab.addEventListener("click", () => { qtoActiveCategory = key; renderQtoCategoryTabs(); });
    tabsEl.appendChild(tab);
  });
  renderAddQtoBox();
  renderQtoList();
  renderQtoSummary();
}

/* ---------------------------------------------------------------------
   2. THÊM HẠNG MỤC KHỐI LƯỢNG MỚI
   --------------------------------------------------------------------- */
function renderAddQtoBox() {
  const box = document.getElementById("qtoAddBox");
  if (!canEditQto()) { box.innerHTML = ""; return; }

  const unitOptions = Object.entries(QTO_UNIT_LABELS)
    .map(([k, v]) => `<option value="${k}">${v}</option>`).join("");

  box.innerHTML = `
    <div class="cde-file-card">
      <div class="fname">➕ Thêm công tác (${QTO_CATEGORY_LABELS[qtoActiveCategory]})</div>
      <input type="text" id="qtoNewName" placeholder="Tên công tác, vd: Bê tông cột C1 đá 1x2 M300">
      <input type="text" id="qtoNewCode" placeholder="Mã hiệu định mức (tuỳ chọn), vd: AF.611">
      <div style="display:flex;gap:6px;">
        <select id="qtoNewUnit" style="flex:1;">${unitOptions}</select>
        <input type="number" id="qtoNewPrice" placeholder="Đơn giá (VNĐ)" style="flex:1;">
      </div>
      <button class="btn btn-primary" style="width:100%;margin-top:6px;" id="qtoRunBtn">▶ Tính từ cấu kiện đã chọn</button>
      <div style="font-size:10px;color:#888;margin-top:4px;">Dùng "Chọn Nhiều" trên thanh công cụ để chọn cấu kiện trước khi bấm. Với đơn vị kg/tấn, app sẽ hỏi khối lượng riêng (kg/m³) để quy đổi từ thể tích.</div>
    </div>`;

  document.getElementById("qtoRunBtn").addEventListener("click", runQtoCalculation);

  const nameInput = document.getElementById("qtoNewName");
  const codeInput = document.getElementById("qtoNewCode");
  const unitSelect = document.getElementById("qtoNewUnit");

  const fillFromLibrary = (r) => {
    nameInput.value = r.task_name;
    codeInput.value = r.norm_code;
    const matchedUnitKey = Object.keys(QTO_UNIT_LABELS).find(k =>
      QTO_UNIT_LABELS[k] === r.unit || k === (r.unit || "").toLowerCase()
    );
    if (matchedUnitKey) unitSelect.value = matchedUnitKey;
  };
  attachLibraryAutocomplete(nameInput, fillFromLibrary);
  attachLibraryAutocomplete(codeInput, fillFromLibrary);
}

function findQuantityFromPsets(entityId, patterns) {
  const metaObject = viewer.metaScene && viewer.metaScene.metaObjects[entityId];
  if (!metaObject || !metaObject.propertySets) return null;
  for (const pattern of patterns) {
    for (const pset of metaObject.propertySets) {
      if (!pset.properties) continue;
      for (const p of pset.properties) {
        if (pattern.test(p.name) && p.value !== undefined && !isNaN(parseFloat(p.value))) {
          return parseFloat(p.value);
        }
      }
    }
  }
  return null;
}

function getElementQuantity(entityId, unit, density) {
  const entity = viewer.scene.objects[entityId];
  if (!entity) return { value: 0, estimated: true };

  if (unit === "cai" || unit === "bo") return { value: 1, estimated: false };

  if (unit === "m3") {
    const v = findQuantityFromPsets(entityId, [/netvolume/i, /grossvolume/i, /^volume$/i]);
    if (v !== null && v > 0) return { value: v, estimated: false };
    if (entity.aabb) {
      const a = entity.aabb;
      return { value: Math.max(0, a[3] - a[0]) * Math.max(0, a[4] - a[1]) * Math.max(0, a[5] - a[2]), estimated: true };
    }
    return { value: 0, estimated: true };
  }

  if (unit === "m2") {
    const v = findQuantityFromPsets(entityId, [/netarea/i, /grossarea/i, /^area$/i]);
    if (v !== null && v > 0) return { value: v, estimated: false };
    if (entity.aabb) {
      const a = entity.aabb;
      const dims = [a[3] - a[0], a[4] - a[1], a[5] - a[2]].sort((x, y) => y - x);
      return { value: Math.max(0, dims[0]) * Math.max(0, dims[1]), estimated: true }; // 2 chiều lớn nhất ~ diện tích mặt lớn nhất
    }
    return { value: 0, estimated: true };
  }

  if (unit === "md") {
    const v = findQuantityFromPsets(entityId, [/^length$/i, /netlength/i]);
    if (v !== null && v > 0) return { value: v, estimated: false };
    if (entity.aabb) {
      const a = entity.aabb;
      return { value: Math.max(a[3] - a[0], a[4] - a[1], a[5] - a[2]), estimated: true }; // chiều dài nhất của khối bao
    }
    return { value: 0, estimated: true };
  }

  if (unit === "kg" || unit === "tan") {
    const volResult = getElementQuantity(entityId, "m3", null);
    const kg = volResult.value * (density || 0);
    return { value: unit === "tan" ? kg / 1000 : kg, estimated: volResult.estimated };
  }

  return { value: 0, estimated: true };
}

async function runQtoCalculation() {
  if (!activeProjectId) { alert("Chọn dự án trong panel CDE trước."); return; }
  if (typeof multiSelectedIds === "undefined" || multiSelectedIds.size === 0) {
    alert("Bấm 'Chọn Nhiều' trên thanh công cụ và chọn ít nhất 1 cấu kiện trước.");
    return;
  }

  const name = document.getElementById("qtoNewName").value.trim();
  const normCode = document.getElementById("qtoNewCode").value.trim();
  const unit = document.getElementById("qtoNewUnit").value;
  const unitPrice = parseFloat(document.getElementById("qtoNewPrice").value) || 0;
  if (!name) { alert("Nhập tên công tác."); return; }

  let density = null;
  if (unit === "kg" || unit === "tan") {
    const input = prompt("Khối lượng riêng vật liệu (kg/m³)? Vd: bê tông ~2400, thép ~7850", "2400");
    density = parseFloat(input);
    if (isNaN(density) || density <= 0) { alert("Khối lượng riêng không hợp lệ."); return; }
  }

  const btn = document.getElementById("qtoRunBtn");
  btn.disabled = true; btn.innerText = "⏳ Đang tính...";

  const ids = [...multiSelectedIds];
  const elements = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const entity = viewer.scene.objects[id];
    if (!entity) continue;
    const { value, estimated } = getElementQuantity(id, unit, density);
    const globalId = entity.originalSystemId || id;
    elements.push({ id, globalId, name: entity.name || id, value, estimated });
    if (i % 10 === 0) await new Promise(r => setTimeout(r, 0));
  }

  const totalQuantity = elements.reduce((s, e) => s + e.value, 0);
  const estimatedCount = elements.filter(e => e.estimated).length;

  const { error } = await sb.from("qto_items").insert({
    project_id: activeProjectId,
    category: qtoActiveCategory,
    name, norm_code: normCode || null,
    unit, quantity: totalQuantity, unit_price: unitPrice,
    elements, estimated_count: estimatedCount,
    created_by: currentUser.id
  });
  if (error) { alert("Lỗi lưu: " + error.message); btn.disabled = false; btn.innerText = "▶ Tính từ cấu kiện đã chọn"; return; }

  document.getElementById("qtoNewName").value = "";
  document.getElementById("qtoNewCode").value = "";
  document.getElementById("qtoNewPrice").value = "";
  showToast ? showToast("✅ Đã thêm công tác", "success") : alert("Đã thêm.");

  await loadQtoItems();
  renderQtoList();
  renderQtoSummary();
  btn.disabled = false; btn.innerText = "▶ Tính từ cấu kiện đã chọn";
}

/* ---------------------------------------------------------------------
   3. DANH SÁCH + TỔNG HỢP
   --------------------------------------------------------------------- */
function formatVND(n) {
  return n.toLocaleString("vi-VN") + " đ";
}

function renderQtoList() {
  const box = document.getElementById("qtoListBox");
  const items = qtoItems.filter(it => it.category === qtoActiveCategory);
  if (items.length === 0) { box.innerHTML = `<div style="color:#999;padding:8px 0;">Chưa có công tác nào trong hạng mục này.</div>`; return; }

  box.innerHTML = "";
  items.forEach(it => {
    const card = document.createElement("div");
    card.className = "cde-file-card";
    const thanhTien = it.quantity * it.unit_price;
    card.innerHTML = `
      <div class="fname">${it.name} ${it.norm_code ? `<span style="color:#888;font-weight:400;">(${it.norm_code})</span>` : ""}</div>
      <div class="meta">
        ${it.quantity.toFixed(2)} ${QTO_UNIT_LABELS[it.unit]} × ${formatVND(it.unit_price)} = <b>${formatVND(thanhTien)}</b>
        ${it.estimated_count > 0 ? `<br>⚠️ ${it.estimated_count} cấu kiện dùng khối bao ước tính (không có Pset thật)` : ""}
      </div>
      <div class="actions" id="qtoActions_${it.id}"></div>`;
    box.appendChild(card);
    if (canEditQto()) {
      const btnDel = document.createElement("button");
      btnDel.innerText = "❌ Xoá";
      btnDel.addEventListener("click", () => deleteQtoItem(it.id));
      card.querySelector(".actions").appendChild(btnDel);
    }
  });
}

async function deleteQtoItem(id) {
  if (!confirm("Xoá công tác này?")) return;
  const { error } = await sb.from("qto_items").delete().eq("id", id);
  if (error) { alert("Lỗi xoá: " + error.message); return; }
  await loadQtoItems();
  renderQtoList();
  renderQtoSummary();
}

function renderQtoSummary() {
  const box = document.getElementById("qtoSummaryBox");
  if (qtoItems.length === 0) { box.innerHTML = ""; return; }

  const byCategory = {};
  qtoItems.forEach(it => {
    if (!byCategory[it.category]) byCategory[it.category] = 0;
    byCategory[it.category] += it.quantity * it.unit_price;
  });
  const grandTotal = Object.values(byCategory).reduce((s, v) => s + v, 0);

  const rows = Object.entries(byCategory).map(([cat, total]) => `
    <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #f0f0f0;">
      <span>${QTO_CATEGORY_LABELS[cat]}</span><b>${formatVND(total)}</b>
    </div>`).join("");

  box.innerHTML = `
    <div class="cde-file-card">
      <div class="fname">📊 Tổng hợp toàn dự án (${qtoItems.length} công tác)</div>
      <div style="font-size:16px;font-weight:700;color:#0275d8;text-align:center;margin:8px 0;">${formatVND(grandTotal)}</div>
      <div style="font-size:11px;">${rows}</div>
      <div class="actions" style="margin-top:8px;">
        <button id="qtoExportExcelBtn">📥 Xuất Excel</button>
        <button id="qtoExportPdfBtn">📄 Xuất PDF</button>
      </div>
      <div class="actions" style="margin-top:6px;">
        <button id="qtoExportEtaBtn" style="width:100%;" title="Xuất khối lượng theo đúng đơn vị định mức để nhập vào Dự toán Eta (File → Lấy Excel vào tiên lượng)">📤 Xuất cho Eta (nhập vào dự toán)</button>
      </div>
      <div class="actions" style="margin-top:6px;">
        <button id="qtoHideTakeoffBtn" title="Ẩn hết cấu kiện đã bóc tách — phần còn hiện là chưa tính, giúp soát sót">🙈 Hide Takeoff</button>
        <button id="qtoShowTakeoffBtn" title="Hiện lại toàn bộ mô hình">👁 Show Takeoff</button>
      </div>
    </div>`;
  document.getElementById("qtoExportExcelBtn").addEventListener("click", exportQtoExcel);
  document.getElementById("qtoExportPdfBtn").addEventListener("click", exportQtoPdf);
  document.getElementById("qtoExportEtaBtn").addEventListener("click", exportQtoForEta);
  document.getElementById("qtoHideTakeoffBtn").addEventListener("click", hideTakeoffElements);
  document.getElementById("qtoShowTakeoffBtn").addEventListener("click", showTakeoffElements);
}

// Ẩn hết cấu kiện đã có mặt trong BẤT KỲ công tác nào (toàn dự án, mọi
// hạng mục) — phần còn lại đang hiện trên mô hình chính là phần CHƯA
// được bóc tách, giúp soát nhanh xem có sót cấu kiện nào không, giống
// hệt "Hide Takeoff" của Navisworks Quantification.
function hideTakeoffElements() {
  const globalIdSet = new Set();
  qtoItems.forEach(it => (it.elements || []).forEach(e => {
    if (e.globalId) globalIdSet.add(e.globalId);
    else if (e.id) globalIdSet.add(e.id); // dữ liệu cũ chưa có globalId, tạm dùng id
  }));

  const idsToHide = [];
  viewer.scene.objectIds.forEach(id => {
    const entity = viewer.scene.objects[id];
    const gid = (entity && entity.originalSystemId) || id;
    if (globalIdSet.has(gid) || globalIdSet.has(id)) idsToHide.push(id);
  });

  if (idsToHide.length === 0) { alert("Chưa có cấu kiện nào được bóc tách."); return; }
  viewer.scene.setObjectsVisible(idsToHide, false);
  showToast ? showToast(`🙈 Đã ẩn ${idsToHide.length} cấu kiện đã bóc tách`, "success") : null;
}

function showTakeoffElements() {
  viewer.scene.setObjectsVisible(viewer.scene.objectIds, true);
}

/* ---------------------------------------------------------------------
   4. XUẤT BÁO CÁO — DẠNG BẢNG TIÊN LƯỢNG QUEN THUỘC
   --------------------------------------------------------------------- */
function exportQtoExcel() {
  if (qtoItems.length === 0) { alert("Chưa có dữ liệu."); return; }

  const rows = [];
  let stt = 1;
  Object.keys(QTO_CATEGORY_LABELS).forEach(cat => {
    const items = qtoItems.filter(it => it.category === cat);
    if (items.length === 0) return;
    rows.push({ "STT": "", "Mã hiệu": "", "Tên công tác": QTO_CATEGORY_LABELS[cat].toUpperCase(), "Đơn vị": "", "Khối lượng": "", "Đơn giá": "", "Thành tiền": "" });
    items.forEach(it => {
      rows.push({
        "STT": stt++,
        "Mã hiệu": it.norm_code || "",
        "Tên công tác": it.name,
        "Đơn vị": QTO_UNIT_LABELS[it.unit],
        "Khối lượng": Number(it.quantity.toFixed(3)),
        "Đơn giá": it.unit_price,
        "Thành tiền": Number((it.quantity * it.unit_price).toFixed(0))
      });
    });
  });

  const grandTotal = qtoItems.reduce((s, it) => s + it.quantity * it.unit_price, 0);
  rows.push({ "STT": "", "Mã hiệu": "", "Tên công tác": "TỔNG CỘNG", "Đơn vị": "", "Khối lượng": "", "Đơn giá": "", "Thành tiền": Number(grandTotal.toFixed(0)) });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Bảng Tiên Lượng");
  XLSX.writeFile(wb, `BangTienLuong_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// =====================================================================
// XUẤT KHỐI LƯỢNG CHO PHẦN MỀM DỰ TOÁN ETA
// Eta có chức năng "Lấy Excel vào tiên lượng hiện tại": người dùng khai báo cột nào là Mã số công việc (MSCV),
// Tên công việc, Đơn vị tính, Khối lượng và dòng bắt đầu; sau đó Eta tự tra định mức/đơn giá để ra vật liệu,
// nhân công, máy. Vì vậy ở đây xuất đúng 4 cột đó (+ cột phụ để đối chiếu). File riêng của Eta (.etaxp…) không được
// công bố nên KHÔNG tự sinh.
//
// ĐIỂM DỄ SAI NHẤT: khối lượng trong Eta là theo ĐƠN VỊ CỦA ĐỊNH MỨC. Công tác AF.86211 tính theo "100m2" thì
// 114,04 m² phải nhập là 1,1404 (Eta hiển thị "114,04/100 = 1,14"). Xuất khối lượng thô sẽ lệch gấp 100 lần,
// nên khối lượng được QUY ĐỔI theo đơn vị của mã hiệu trong thư viện định mức; không quy đổi được thì để ở sheet
// "Cần xử lý" thay vì đoán.
// =====================================================================

const ETA_OUR_UNITS = {   // đơn vị bóc của app → (loại đại lượng, hệ số về đơn vị gốc)
  m3: { dim: "volume", base: 1 }, m2: { dim: "area", base: 1 }, md: { dim: "length", base: 1 },
  kg: { dim: "mass", base: 1 }, tan: { dim: "mass", base: 1000 }, cai: { dim: "count", base: 1 }, bo: { dim: "count", base: 1 },
};
const ETA_METRIC = {      // đơn vị định mức đo lường: ký hiệu → (loại, hệ số về đơn vị gốc m, m2, m3, kg)
  km: { dim: "length", base: 1000 }, md: { dim: "length", base: 1 }, m: { dim: "length", base: 1 },
  ha: { dim: "area", base: 10000 }, m2: { dim: "area", base: 1 }, m3: { dim: "volume", base: 1 },
  "tấn": { dim: "mass", base: 1000 }, tan: { dim: "mass", base: 1000 }, "tạ": { dim: "mass", base: 100 }, kg: { dim: "mass", base: 1 },
};
const ETA_COUNT_WORDS = ["cái", "chiếc", "bộ", "cây", "tấm", "viên", "thanh", "tổ", "điểm", "vị trí", "hộ", "căn", "ô", "cọc", "hố", "giếng", "mối", "đoạn", "cặp", "bản", "lỗ", "cửa", "quả", "con", "cấu kiện", "mố", "trụ", "nhịp", "vỉ"];

// Phân tích đơn vị của định mức: "100m2", "m3", "1000m3", "100 m²", "tấn", "100m2 sàn", "10 cái"…
function parseNormUnit(raw) {
  if (raw === null || raw === undefined) return null;
  const t = String(raw).toLowerCase().replace(/²/g, "2").replace(/³/g, "3").replace(/\s+/g, " ").trim();
  if (!t) return null;
  const mult = "^(\\d+(?:[.,]\\d+)?)?\\s*";
  const num = (v) => (v === undefined ? 1 : Number(String(v).replace(",", ".")));
  let m = t.match(new RegExp(mult + "(km|ha|md|m2|m3|m|kg|tấn|tan|tạ)(?![a-z0-9à-ỹ])\\s*(.*)$"));
  if (m && num(m[1]) > 0) {
    const u = ETA_METRIC[m[2]];
    return { factor: num(m[1]), dim: u.dim, perUnit: num(m[1]) * u.base, token: m[2], raw: String(raw).trim() };
  }
  m = t.match(new RegExp(mult + "([a-zà-ỹ ]+)$"));
  if (m && num(m[1]) > 0 && ETA_COUNT_WORDS.includes(m[2].trim())) {
    return { factor: num(m[1]), dim: "count", perUnit: num(m[1]), token: m[2].trim(), raw: String(raw).trim() };
  }
  return null;
}

// Khối lượng bóc (đơn vị của app) → khối lượng theo đơn vị định mức. Trả {kl} hoặc {error, detail}.
function etaConvertQuantity(rawQty, ourUnit, normUnitText) {
  const our = ETA_OUR_UNITS[ourUnit];
  if (!our) return { error: "unit_unknown", detail: `đơn vị bóc “${ourUnit}” không nhận dạng được` };
  const norm = parseNormUnit(normUnitText);
  if (!norm) return { error: "norm_unit_unrecognized", detail: `không nhận dạng được đơn vị định mức “${normUnitText}”` };
  if (norm.dim !== our.dim) return { error: "dim_mismatch", detail: `bóc theo ${QTO_UNIT_LABELS[ourUnit] || ourUnit} nhưng định mức tính theo “${norm.raw}” (khác loại đại lượng)` };
  const kl = (Number(rawQty) * our.base) / norm.perUnit;
  return { kl: Math.round(kl * 1e4) / 1e4, factor: norm.perUnit / our.base, norm };
}

function etaFmt(n) { return Number(n).toLocaleString("vi-VN", { maximumFractionDigits: 4 }); }

// Dựng nội dung các sheet (hàm thuần, kiểm thử được). unitsByCode: { MÃ_HOA: {unit, task_name} }
function buildEtaSheets(items, unitsByCode, meta) {
  const ready = [], issues = [], elemRows = [];
  const order = Object.keys(QTO_CATEGORY_LABELS);
  const sorted = items.slice().sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  for (const it of sorted) {
    const code = String(it.norm_code || "").trim();
    const groupLabel = QTO_CATEGORY_LABELS[it.category] || it.category;
    const unitLabel = QTO_UNIT_LABELS[it.unit] || it.unit;
    const base = { it, code, groupLabel, unitLabel };
    const bad = (reason, hint) => issues.push({ ...base, reason, hint });
    if (!(Number(it.quantity) > 0)) { bad("Khối lượng bằng 0 hoặc không hợp lệ", "Tính lại khối lượng cho công tác này"); continue; }
    if (!code) { bad("Chưa có mã hiệu định mức", "Nhập mã hiệu rồi xuất lại (hoặc nhập tay trong Eta)"); continue; }
    const lib = unitsByCode[code.toUpperCase()];
    if (!lib) { bad(`Mã hiệu ${code} không có trong thư viện nên chưa biết đơn vị định mức`, "Kiểm tra lại mã, hoặc nhờ admin bổ sung mã vào thư viện rồi xuất lại"); continue; }
    const conv = etaConvertQuantity(it.quantity, it.unit, lib.unit);
    if (conv.error) { bad(conv.detail.charAt(0).toUpperCase() + conv.detail.slice(1), conv.error === "dim_mismatch" ? "Đổi đơn vị bóc cho khớp định mức (vd m³ ↔ m²) rồi xuất lại" : "Kiểm tra cột đơn vị của mã này trong thư viện định mức"); continue; }
    const est = Number(it.estimated_count) || 0;
    const els = Array.isArray(it.elements) ? it.elements : [];
    // MSCV xuất ra là MÃ CHUẨN trong thư viện (viết hoa), không phải chuỗi người dùng đã gõ (vd "af.86211")
    const canon = String(lib.norm_code || code).trim().toUpperCase();
    const explain = conv.factor !== 1 ? `${etaFmt(it.quantity)} ${unitLabel} / ${etaFmt(conv.factor)} = ${etaFmt(conv.kl)}` : `${etaFmt(it.quantity)} ${unitLabel}`;
    const notes = [];
    if (est > 0) notes.push(`${Math.min(est, els.length || est)}/${els.length || est} cấu kiện dùng khối bao ước tính — nên kiểm lại`);
    if (conv.factor !== 1) notes.push(`đã quy đổi theo đơn vị định mức ${conv.norm.raw}`);
    ready.push({ ...base, code: canon, kl: conv.kl, normUnit: lib.unit, libName: lib.task_name || "", explain, note: notes.join("; "), est });
    els.forEach((e) => elemRows.push([canon, it.name, e.globalId || e.global_id || e.id || "", e.name || "", Number(e.value) || 0, unitLabel, e.estimated ? "Có" : ""]));
  }
  for (const it of issues) (it.it.elements || []).forEach((e) => elemRows.push([it.code, it.it.name, e.globalId || e.global_id || e.id || "", e.name || "", Number(e.value) || 0, it.unitLabel, "(công tác cần xử lý)"]));

  // Hộp thoại "Tùy chỉnh cột Excel cần lấy vào tiên lượng" của Eta (bản 3.1.3.40x) BẮT BUỘC khai báo cả cột đơn giá VL / NC / máy
  // (dấu *), nên các cột này luôn có mặt và cố định ở F–I trên mọi sheet. App chưa có hao phí/giá chi tiết nên để 0:
  // Eta sẽ tra lại theo bộ đơn giá đang chọn. Cột J trở đi chỉ để đối chiếu.
  const H = ["STT", "MSCV (Mã hiệu)", "Tên công việc", "Đơn vị tính", "Khối lượng", "Đơn giá VL", "Đơn giá VL phụ", "Đơn giá NC", "Đơn giá máy",
    "Diễn giải khối lượng", "Tên theo thư viện định mức", "Đơn giá trong app (tham khảo, theo ĐVT bóc)", "Ghi chú"];
  const row = (r, i, withGroup) => {
    const base = [i + 1, r.code, r.it.name, r.normUnit, r.kl, 0, 0, 0, 0, r.explain, r.libName,
      r.it.unit_price === null || r.it.unit_price === undefined || r.it.unit_price === "" ? "" : Number(r.it.unit_price) || 0, r.note];
    return withGroup ? [...base, r.groupLabel] : base;
  };
  const W = [6, 16, 52, 11, 12, 12, 14, 12, 12, 30, 40, 22, 40];
  const sheets = [];
  sheets.push({ name: "Tất cả", aoa: [[...H, "Nhóm"], ...ready.map((r, i) => row(r, i, true))], widths: [...W, 16] });
  for (const cat of order) {
    const list = ready.filter((r) => r.it.category === cat);
    if (list.length) sheets.push({ name: QTO_CATEGORY_LABELS[cat].slice(0, 31), aoa: [H, ...list.map((r, i) => row(r, i, false))], widths: W });
  }
  sheets.push({
    name: "Cần xử lý",
    aoa: [["Nhóm", "Mã hiệu", "Tên công tác", "ĐVT bóc", "KL bóc", "Vấn đề", "Cách xử lý"], ...issues.map((x) => [x.groupLabel, x.code, x.it.name, x.unitLabel, Number(x.it.quantity) || 0, x.reason, x.hint])],
    widths: [14, 14, 44, 10, 12, 60, 50],
  });
  sheets.push({ name: "Chi tiết cấu kiện", aoa: [["Mã hiệu", "Công tác", "GlobalId", "Tên cấu kiện", "Giá trị (ĐVT bóc)", "ĐVT bóc", "Ước tính"], ...elemRows], widths: [14, 40, 26, 40, 16, 10, 22] });
  const guide = [
    [`KHỐI LƯỢNG XUẤT CHO DỰ TOÁN ETA — ${meta.project || ""}`], [`Xuất ngày ${meta.date}`], [""],
    ["Kết quả", `${ready.length} công tác sẵn sàng nhập Eta · ${issues.length} công tác cần xử lý (xem sheet “Cần xử lý”) · ${ready.filter((r) => r.est > 0).length} công tác có cấu kiện dùng khối lượng ước tính`], [""],
    ["CÁCH NHẬP VÀO ETA"],
    ["1", "Mở file dự toán trong Eta; chọn sẵn bộ đơn giá/định mức của dự án (Tỉnh/TP, nút “Chọn đơn giá”) và đứng đúng hạng mục cần nhập."],
    ["2", "Menu File → “Lấy excel vào tiên lượng hiện tại” (tên có thể khác nhẹ tuỳ phiên bản), chọn file này và chọn sheet: một nhóm (Phần Thân, Điện Nước…) hoặc “Tất cả”."],
    ["3", "Trong hộp thoại “Tùy chỉnh cột Excel cần lấy vào tiên lượng”, điền: Mã CV = B · Tên CV = C · Đơn vị = D · Khối lượng = E · Đơn giá VL = F · Đơn giá NC = H · Đơn giá máy = I · (Đơn giá VL phụ = G, có thể để trống) · Dòng bắt đầu lấy dữ liệu = 2."],
    ["", "Các cột đơn giá F, G, H, I trong file này để 0 vì app chưa có giá chi tiết — Eta sẽ tra lại ở bước sau."],
    ["4", "Bấm Đồng ý. Khi Eta đã đọc được dữ liệu, nó hỏi “Tra lại” hoặc “giữ nguyên dữ liệu gốc”: chọn TRA LẠI để Eta tự điền vật liệu, nhân công, máy thi công theo bộ đơn giá đang chọn."],
    ["5", "Kiểm tra vài dòng: khối lượng đã QUY ĐỔI theo đơn vị định mức (vd 114,04 m² với định mức “100m2” → 1,1404); cột J ghi cách tính."],
    [""], ["NẾU BẤM ĐỒNG Ý MÀ KHÔNG THẤY GÌ — KIỂM TRA LẦN LƯỢT"],
    ["a", "Dự án trong Eta đã chọn bộ đơn giá/định mức chưa, và con trỏ đang ở đúng hạng mục? Mã hiệu phải có trong bộ đơn giá đó (thử một mã quen thuộc như AF.11111)."],
    ["b", "Mọi ô có dấu (*) trong hộp thoại đã điền chữ cái cột, và dòng bắt đầu = 2 (dòng 1 là tiêu đề)."],
    ["c", "Đã chọn đúng sheet có dữ liệu (không phải sheet “Hướng dẫn”, “Cần xử lý”, “Chi tiết cấu kiện”)."],
    ["d", "Kiểm tra hộp thoại bằng chính file do Eta xuất ra: File → xuất Excel vài công tác rồi lấy lại bằng đúng hộp thoại này; nếu được, gửi file đó để chỉnh bố cục xuất cho khớp hoàn toàn với Eta."],
    [""], ["LƯU Ý"],
    ["•", "Mã hiệu phải trùng với mã trong bộ định mức/đơn giá bạn chọn trong Eta (có địa phương dùng mã khác hoặc thêm tiền tố)."],
    ["•", "Khối lượng lấy từ mô hình BIM; cấu kiện không có thuộc tính khối lượng được ước tính theo khối bao (ghi ở cột Ghi chú) — cần kiểm lại."],
  ];
  sheets.unshift({ name: "Hướng dẫn nhập Eta", aoa: guide, widths: [10, 110] });
  return { sheets, ready, issues };
}

async function etaLookupUnits(codes) {
  const unique = [...new Set(codes.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
  const out = {};
  for (let i = 0; i < unique.length; i += 80) {
    const part = unique.slice(i, i + 80);
    const { data, error } = await sb.from("norm_code_library").select("norm_code, task_name, unit").in("norm_code", part);
    if (error) throw new Error("Không đọc được thư viện mã hiệu: " + error.message);
    (data || []).forEach((r) => { out[String(r.norm_code).trim().toUpperCase()] = r; });
  }
  return out;
}

async function exportQtoForEta() {
  if (!qtoItems.length) return alert("Chưa có công tác nào để xuất.");
  if (typeof XLSX === "undefined") return alert("Chưa nạp được thư viện Excel (SheetJS). Kiểm tra kết nối mạng rồi thử lại.");
  const btn = document.getElementById("qtoExportEtaBtn");
  const old = btn ? btn.textContent : "";
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Đang chuẩn bị…"; }
  try {
    const units = await etaLookupUnits(qtoItems.map((i) => i.norm_code));
    let projName = "";
    try { const p = currentProjects.find((x) => x.project_id === activeProjectId); projName = p ? p.name : ""; } catch (e) { /* bỏ qua */ }
    const date = new Date().toISOString().slice(0, 10);
    const { sheets, ready, issues } = buildEtaSheets(qtoItems, units, { project: projName, date });
    if (!ready.length) {
      return alert(`Chưa có công tác nào xuất được cho Eta.\n\n${issues.slice(0, 6).map((x) => `• ${x.it.name}: ${x.reason}`).join("\n")}${issues.length > 6 ? `\n… và ${issues.length - 6} công tác khác (xem “Cần xử lý” khi xuất)` : ""}\n\nHãy nhập mã hiệu định mức cho các công tác rồi thử lại.`);
    }
    if (issues.length && !confirm(`Có ${ready.length} công tác sẵn sàng nhập Eta và ${issues.length} công tác CẦN XỬ LÝ (thiếu mã hiệu, lệch đơn vị…).\n\nCác công tác cần xử lý sẽ nằm ở sheet “Cần xử lý”, không có trong các sheet nhập Eta.\nVẫn xuất file?`)) return;
    const wb = XLSX.utils.book_new();
    for (const sh of sheets) {
      const ws = XLSX.utils.aoa_to_sheet(sh.aoa);
      ws["!cols"] = sh.widths.map((w) => ({ wch: w }));
      XLSX.utils.book_append_sheet(wb, ws, sh.name);
    }
    const safe = (projName || "DuAn").replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "DuAn";
    XLSX.writeFile(wb, `TienLuong_Eta_${safe}_${date}.xlsx`);
  } catch (e) {
    alert("Không xuất được file cho Eta: " + e.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = old; }
  }
}

window.QtoEta = { parseNormUnit, etaConvertQuantity, buildEtaSheets, exportQtoForEta };   // phục vụ kiểm thử

function exportQtoPdf() {
  if (qtoItems.length === 0) { alert("Chưa có dữ liệu."); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape" });
  const grandTotal = qtoItems.reduce((s, it) => s + it.quantity * it.unit_price, 0);

  doc.setFontSize(16);
  doc.text("Bảng Tiên Lượng / Bóc Tách Khối Lượng", 14, 15);
  doc.setFontSize(10);
  doc.text(`Ngày xuất: ${new Date().toLocaleString("vi-VN")}  ·  Tổng cộng: ${formatVND(grandTotal)}`, 14, 22);
  doc.setFontSize(8);
  doc.text("Lưu ý: mã hiệu/đơn giá do người dùng tự nhập, cần đối chiếu Định mức dự toán XD Việt Nam hiện hành.", 14, 27);

  const body = [];
  let stt = 1;
  Object.keys(QTO_CATEGORY_LABELS).forEach(cat => {
    const items = qtoItems.filter(it => it.category === cat);
    if (items.length === 0) return;
    body.push([{ content: QTO_CATEGORY_LABELS[cat].toUpperCase(), colSpan: 6, styles: { fontStyle: "bold", fillColor: [240, 240, 240] } }]);
    items.forEach(it => {
      body.push([
        stt++, it.norm_code || "", it.name + (it.estimated_count > 0 ? " (*)" : ""),
        QTO_UNIT_LABELS[it.unit], it.quantity.toFixed(2),
        it.unit_price.toLocaleString("vi-VN"), (it.quantity * it.unit_price).toLocaleString("vi-VN")
      ]);
    });
  });

  doc.autoTable({
    startY: 32,
    head: [["STT", "Mã hiệu", "Tên công tác", "Đơn vị", "Khối lượng", "Đơn giá", "Thành tiền"]],
    body,
    styles: { fontSize: 8 }
  });

  doc.save(`BangTienLuong_${new Date().toISOString().slice(0, 10)}.pdf`);
}

injectQtoUI();
