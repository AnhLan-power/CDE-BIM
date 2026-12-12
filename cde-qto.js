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
    <div id="qtoNoProjectMsg" style="color:#999;padding:8px 0;">Vào panel 📁 Dự Án, chọn dự án trước đã.</div>
    <div id="qtoContent" style="display:none;">
      <div id="qtoLibraryBox"></div>
      <div class="cde-status-tabs" id="qtoCategoryTabs"></div>
      <div id="qtoAddBox"></div>
      <div id="qtoListBox"></div>
      <div id="qtoSummaryBox"></div>
      <div id="qtoElemBox"></div>
    </div>`;
  document.body.appendChild(panel);
  panel.addEventListener("click", (e) => {   // nút 🎯 trong bảng theo cấu kiện: chọn và bay tới cấu kiện trong 3D
    const b = e.target.closest ? e.target.closest("[data-qto-sel]") : null;
    if (b) qtoSelectElement(b.dataset.qtoSel, b.dataset.qtoGid);
  });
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
    const cost = qtoCost(it);
    const costLine = cost.source === "eta"
      ? `${Number(it.quantity).toFixed(2)} ${QTO_UNIT_LABELS[it.unit]} · <span title="Kết quả từ Eta">Eta</span>: VL ${formatVND(cost.vl)} · NC ${formatVND(cost.nc)} · Máy ${formatVND(cost.may)} = <b>${formatVND(cost.total)}</b>
         ${cost.stale ? `<br>⚠️ Khối lượng đã đổi sau khi nhập Eta (${Number(it.eta_app_qty).toFixed(2)} → ${Number(it.quantity).toFixed(2)}): thành tiền đang quy theo tỉ lệ — nên xuất lại cho Eta` : ""}`
      : `${Number(it.quantity).toFixed(2)} ${QTO_UNIT_LABELS[it.unit]} × ${formatVND(it.unit_price)} = <b>${formatVND(cost.total)}</b>`;
    const resLines = qtoResourceLines(it);
    const fq = (n) => Number(n).toLocaleString("vi-VN", { maximumFractionDigits: 4 });
    const KLAB = { VL: "VL", NC: "NC", M: "Máy" };
    const resHtml = (cost.source === "eta" ? `${it.eta_full_amount != null ? `<div style="margin-top:3px;">Đơn giá tổng hợp ${formatVND(it.eta_full_price)}/ĐVT định mức → <b>Tổng dự toán ${formatVND(cost.full)}</b> <span style="color:#777;">(đã gồm chi phí chung, thu nhập chịu thuế, thuế…)</span></div>` : ""}` : "") +
      (resLines.length ? `<details style="margin-top:4px;"><summary style="cursor:pointer;color:#1a73e8;">Hao phí chi tiết (${resLines.length} dòng)</summary>
        <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:3px;"><thead><tr style="background:#f1f3f5;text-align:left;"><th>Loại</th><th>Mã</th><th>Tên</th><th>ĐV</th><th title="Hao phí trên 1 ĐVT của công tác">Định mức</th><th>Tổng SL</th><th>Thành tiền</th></tr></thead><tbody>
        ${resLines.map((l) => `<tr style="border-top:1px solid #eee;"><td>${KLAB[l.kind] || ""}</td><td>${escQ(l.code)}</td><td>${escQ(l.name)}</td><td>${escQ(l.unit)}</td><td>${fq(l.norm)}${l.pct ? "%" : ""}${Number(l.coef) !== 1 ? ` ×${fq(l.coef)}` : ""}</td><td>${l.qty === null ? "—" : fq(l.qty)}</td><td style="text-align:right;">${formatVND(l.total)}</td></tr>`).join("")}</tbody></table></div></details>` : "");
    const erows = qtoElementRows(it);
    const elemHtml = erows.length ? `<details style="margin-top:4px;"><summary style="cursor:pointer;color:#1a73e8;">Theo cấu kiện (${erows.length})</summary>
      <div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:3px;"><thead><tr style="background:#f1f3f5;text-align:left;"><th></th><th>Cấu kiện</th><th>Khối lượng</th><th>Tỉ lệ</th>${cost.source === "eta" ? "<th>VL</th><th>NC</th><th>Máy</th>" : ""}<th>Thành tiền</th></tr></thead><tbody>
      ${erows.slice(0, 100).map((r) => `<tr style="border-top:1px solid #eee;"><td><span data-qto-sel="${escQ(r.el.id || "")}" data-qto-gid="${escQ(r.el.globalId || "")}" style="cursor:pointer;" title="Chọn cấu kiện này trong mô hình 3D">🎯</span></td><td>${escQ(r.el.name || r.el.id)}${r.el.estimated ? ' <span title="Khối lượng ước tính theo khối bao">⚠️</span>' : ""}</td><td>${fq(Number(r.el.value) || 0)}</td><td>${(r.share * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}%${r.equal ? " (chia đều)" : ""}</td>${cost.source === "eta" ? `<td style="text-align:right;">${formatVND(r.vl)}</td><td style="text-align:right;">${formatVND(r.nc)}</td><td style="text-align:right;">${formatVND(r.may)}</td>` : ""}<td style="text-align:right;">${formatVND(r.total)}</td></tr>`).join("")}</tbody></table></div>${erows.length > 100 ? `<div style="color:#777;">… hiển thị 100/${erows.length} cấu kiện; xuất Excel để xem đủ.</div>` : ""}</details>` : "";
    card.innerHTML = `
      <div class="fname">${escQ(it.name)} ${it.norm_code ? `<span style="color:#888;font-weight:400;">(${escQ(it.norm_code)})</span>` : ""}</div>
      <div class="meta">
        ${costLine}
        ${resHtml}
        ${elemHtml}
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
  const split = { vl: 0, nc: 0, may: 0, eta: 0, stale: 0, full: 0, fullN: 0, res: 0 };
  qtoItems.forEach(it => {
    if (!byCategory[it.category]) byCategory[it.category] = 0;
    const c = qtoCost(it);
    byCategory[it.category] += c.total;
    if (c.source === "eta") { split.vl += c.vl; split.nc += c.nc; split.may += c.may; split.eta++; if (c.stale) split.stale++; if (c.full !== null) { split.full += c.full; split.fullN++; } }
    if (Array.isArray(it.eta_resources) && it.eta_resources.length) split.res++;
  });
  const grandTotal = Object.values(byCategory).reduce((s, v) => s + v, 0);
  const splitHtml = split.eta ? `
      <div style="font-size:11px;margin:6px 0;padding:6px;background:#f6f8fa;border-radius:6px;">
        <div style="font-weight:600;">Theo kết quả Eta (${split.eta}/${qtoItems.length} công tác)</div>
        <div style="display:flex;justify-content:space-between;"><span>Vật liệu</span><b>${formatVND(split.vl)}</b></div>
        <div style="display:flex;justify-content:space-between;"><span>Nhân công</span><b>${formatVND(split.nc)}</b></div>
        <div style="display:flex;justify-content:space-between;"><span>Máy thi công</span><b>${formatVND(split.may)}</b></div>
        ${split.fullN ? `<div style="display:flex;justify-content:space-between;border-top:1px solid #dde;margin-top:3px;padding-top:3px;" title="Theo đơn giá tổng hợp của Eta: đã gồm chi phí chung, thu nhập chịu thuế tính trước, thuế GTGT…"><span>Tổng dự toán Eta (${split.fullN}/${split.eta} công tác, sau chi phí chung, thuế…)</span><b>${formatVND(split.full)}</b></div>` : ""}
        ${qtoItems.length - split.eta > 0 ? `<div style="color:#8a4b00;">${qtoItems.length - split.eta} công tác chưa có kết quả Eta — tính theo đơn giá nhập tay</div>` : ""}
        ${split.stale ? `<div style="color:#c5221f;">⚠️ ${split.stale} công tác đã đổi khối lượng sau khi nhập Eta</div>` : ""}
      </div>` : "";

  const rows = Object.entries(byCategory).map(([cat, total]) => `
    <div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid #f0f0f0;">
      <span>${QTO_CATEGORY_LABELS[cat]}</span><b>${formatVND(total)}</b>
    </div>`).join("");

  box.innerHTML = `
    <div class="cde-file-card">
      <div class="fname">📊 Tổng hợp toàn dự án (${qtoItems.length} công tác)</div>
      <div style="font-size:16px;font-weight:700;color:#0275d8;text-align:center;margin:8px 0;">${formatVND(grandTotal)}</div>
      ${splitHtml}
      <div style="font-size:11px;">${rows}</div>
      <div class="actions" style="margin-top:8px;">
        <button id="qtoExportExcelBtn">📥 Xuất Excel</button>
        <button id="qtoExportPdfBtn">📄 Xuất PDF</button>
      </div>
      <div class="actions" style="margin-top:6px;">
        <button id="qtoExportEtaBtn" style="width:100%;" title="Xuất khối lượng theo đúng đơn vị định mức để nhập vào Dự toán Eta (File → Lấy Excel vào tiên lượng)">📤 Xuất cho Eta (nhập vào dự toán)</button>
      </div>
      <div class="actions" style="margin-top:6px;">
        <button id="qtoImportEtaBtn" style="width:100%;" title="Nhập lại file Excel xuất từ Eta để nhận vật liệu, nhân công, máy theo từng mã hiệu">📥 Nhập kết quả từ Eta (VL · NC · Máy)</button>
      </div>
      ${split.res ? `<div class="actions" style="margin-top:6px;"><button id="qtoResSummaryBtn" style="width:100%;" title="Tổng hợp số lượng vật tư, nhân công, máy toàn dự án từ hao phí chi tiết">📦 Tổng hợp vật tư · nhân công · máy (${split.res} công tác)</button></div>` : ""}
      <div class="actions" style="margin-top:6px;">
        <button id="qtoHideTakeoffBtn" title="Ẩn hết cấu kiện đã bóc tách — phần còn hiện là chưa tính, giúp soát sót">🙈 Hide Takeoff</button>
        <button id="qtoShowTakeoffBtn" title="Hiện lại toàn bộ mô hình">👁 Show Takeoff</button>
      </div>
    </div>`;
  document.getElementById("qtoExportExcelBtn").addEventListener("click", exportQtoExcel);
  document.getElementById("qtoExportPdfBtn").addEventListener("click", exportQtoPdf);
  document.getElementById("qtoExportEtaBtn").addEventListener("click", exportQtoForEta);
  document.getElementById("qtoImportEtaBtn").addEventListener("click", openEtaImport);
  const resBtn = document.getElementById("qtoResSummaryBtn"); if (resBtn) resBtn.addEventListener("click", openResourceSummary);
  renderQtoElementBox();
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

  // Thành tiền dùng CÙNG cách tính với màn hình: kết quả Eta (VL/NC/Máy) nếu đã nhập, không thì khối lượng × đơn giá nhập tay
  const hasEta = qtoItems.some((it) => qtoCost(it).source === "eta");
  const blank = { "STT": "", "Mã hiệu": "", "Tên công tác": "", "Đơn vị": "", "Khối lượng": "", "Đơn giá": "", ...(hasEta ? { "Vật liệu": "", "Nhân công": "", "Máy": "", "Nguồn giá": "" } : {}), "Thành tiền": "" };
  const rows = [];
  let stt = 1;
  Object.keys(QTO_CATEGORY_LABELS).forEach(cat => {
    const items = qtoItems.filter(it => it.category === cat);
    if (items.length === 0) return;
    rows.push({ ...blank, "Tên công tác": QTO_CATEGORY_LABELS[cat].toUpperCase() });
    items.forEach(it => {
      const c = qtoCost(it), qty = Number(it.quantity) || 0;
      rows.push({
        "STT": stt++,
        "Mã hiệu": it.norm_code || "",
        "Tên công tác": it.name,
        "Đơn vị": QTO_UNIT_LABELS[it.unit],
        "Khối lượng": Number(qty.toFixed(3)),
        "Đơn giá": c.source === "eta" ? (qty > 0 ? Math.round(c.total / qty) : 0) : it.unit_price,
        ...(hasEta ? c.source === "eta"
          ? { "Vật liệu": Math.round(c.vl), "Nhân công": Math.round(c.nc), "Máy": Math.round(c.may), "Nguồn giá": "Eta" }
          : { "Vật liệu": "", "Nhân công": "", "Máy": "", "Nguồn giá": "Nhập tay" } : {}),
        "Thành tiền": Number(c.total.toFixed(0))
      });
    });
  });

  const grandTotal = qtoItems.reduce((s, it) => s + qtoCost(it).total, 0);
  const etaSum = qtoItems.reduce((a, it) => { const c = qtoCost(it); if (c.source === "eta") { a.vl += c.vl; a.nc += c.nc; a.may += c.may; } return a; }, { vl: 0, nc: 0, may: 0 });
  rows.push({ ...blank, "Tên công tác": "TỔNG CỘNG", ...(hasEta ? { "Vật liệu": Math.round(etaSum.vl), "Nhân công": Math.round(etaSum.nc), "Máy": Math.round(etaSum.may) } : {}), "Thành tiền": Number(grandTotal.toFixed(0)) });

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

// =====================================================================
// NHẬP NGƯỢC KẾT QUẢ TỪ ETA: vật liệu / nhân công / máy theo từng MSCV
// Sau khi Eta tra lại đơn giá, người dùng xuất tiên lượng ra Excel (đơn giá và thành tiền Vật liệu / Nhân công / Máy)
// rồi nhập lại ở đây. Mỗi dòng Eta được ghép với công tác trong app theo MÃ HIỆU (MSCV); nếu một mã dùng ở nhiều công tác
// thì ghép theo thứ tự (cùng thứ tự lúc xuất cho Eta). Không đoán bố cục: tự nhận dạng tiêu đề, và luôn cho chỉnh cột tay.
// =====================================================================
function escQ(v) {
  return String(v === null || v === undefined ? "" : v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function etaNorm(s) {   // bỏ dấu tiếng Việt, hạ chữ thường, gộp khoảng trắng — để nhận tiêu đề dù viết hoa/thường/có dấu hay không
  return String(s === null || s === undefined ? "" : s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/\s+/g, " ").trim();
}
// Số trong Excel: kiểu số thì giữ nguyên; kiểu chữ thì hiểu cách viết Việt Nam ("4.944.726" = 4944726; "0,1783" = 0.1783)
function etaNumber(v) {
  if (typeof v === "number") return isFinite(v) ? v : NaN;
  if (v === null || v === undefined) return NaN;
  const t = String(v).replace(/[\s\u00a0]/g, "");
  if (!t) return NaN;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  if (/^-?\d+,\d+$/.test(t)) return Number(t.replace(",", "."));
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return NaN;
}
function etaColLetter(i) { let n = i + 1, s = ""; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function etaColIndex(letters) {
  const t = String(letters || "").trim().toUpperCase();
  if (!/^[A-Z]{1,3}$/.test(t)) return -1;
  let n = 0; for (const ch of t) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// Nhận dạng bố cục bảng tiên lượng Eta xuất ra. Tiêu đề thường 2 tầng: "Đơn giá" / "Thành tiền" (ô gộp) ở tầng trên,
// "Vật liệu" / "Nhân công" / "Máy" ở tầng dưới. Trả null nếu không thấy cột MSCV.
function etaDetectLayout(aoa) {
  const scan = Math.min(aoa.length, 40);
  let hr = -1, cMscv = -1;
  const MS = ["mscv", "ma so cong viec", "ma cv", "ma hieu", "ma hieu dinh muc", "mscv (ma hieu)"];
  for (let r = 0; r < scan && hr < 0; r++) {
    const row = aoa[r] || [];
    for (let c = 0; c < row.length; c++) if (MS.includes(etaNorm(row[c]))) { hr = r; cMscv = c; break; }
  }
  if (hr < 0) return null;
  const cols = { mscv: cMscv, name: -1, unit: -1, kl: -1, pVl: -1, pVlp: -1, pNc: -1, pMay: -1, aVl: -1, aVlp: -1, aNc: -1, aMay: -1 };
  const top = aoa[hr] || [], sub = aoa[hr + 1] || [];
  const width = Math.max(top.length, sub.length);
  for (const row of [top, sub]) {
    row.forEach((cell, c) => {
      const t = etaNorm(cell); if (!t) return;
      if (cols.name < 0 && /^ten cong (viec|tac)/.test(t)) cols.name = c;
      else if (cols.unit < 0 && ["don vi", "don vi tinh", "dvt", "dv tinh", "dv"].includes(t)) cols.unit = c;
      else if (cols.kl < 0 && t === "khoi luong") cols.kl = c;
    });
  }
  const groupOf = (c) => { for (let k = c; k >= 0; k--) { const t = etaNorm(top[k]); if (t) return t; } return ""; };   // ô gộp: nhãn nằm ở cột đầu của nhóm
  const comp = (t) => (/\bvl phu\b|vat lieu phu/.test(t) ? "Vlp" : /vat lieu|^vl$/.test(t) ? "Vl" : /nhan cong|^nc$/.test(t) ? "Nc" : /^may( thi cong)?$|^may\b/.test(t) ? "May" : "");
  for (let c = 0; c < width; c++) {
    const st = etaNorm(sub[c]), tt = etaNorm(top[c]);
    let kind = "", cp = "";
    if (st && comp(st)) { const g = groupOf(c); kind = /thanh tien/.test(g) ? "a" : /don gia/.test(g) ? "p" : ""; cp = comp(st); }
    if (!kind) {   // tiêu đề 1 tầng: "Đơn giá vật liệu", "Thành tiền nhân công"
      for (const t of [tt, st]) { if (!t) continue; const k = /thanh tien/.test(t) ? "a" : /don gia/.test(t) ? "p" : ""; if (k && comp(t.replace(/thanh tien|don gia/, "").trim())) { kind = k; cp = comp(t.replace(/thanh tien|don gia/, "").trim()); break; } }
    }
    if (kind && cp && cols[kind + cp] < 0) cols[kind + cp] = c;
  }
  return { headerRow: hr, startRow: hr + 1, cols };
}

// Đọc các dòng công tác: có MSCV và khối lượng hợp lệ. Dòng diễn giải ("11,2/100 = 0,112"), dòng cộng hạng mục... không có
// MSCV hoặc khối lượng nên tự bị bỏ qua. Thiếu thành tiền thì tính = khối lượng × đơn giá.
function etaReadRows(aoa, layout) {
  const rows = [], c = { pVlp: -1, aVlp: -1, ...layout.cols }, occCount = new Map();
  const cell = (row, i) => (i >= 0 ? row[i] : undefined);
  for (let r = layout.startRow; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const raw = cell(row, c.mscv);
    const mscv = raw === null || raw === undefined ? "" : String(raw).trim();
    if (!mscv || etaNorm(mscv) === "mscv") continue;
    const kl = etaNumber(cell(row, c.kl));
    if (!(kl >= 0)) continue;
    const n = (i) => { const v = etaNumber(cell(row, i)); return isFinite(v) ? v : NaN; };
    const z = (v) => (isFinite(v) ? v : 0);
    // Vật liệu phụ (nếu Eta có) được cộng vào vật liệu để tổng khớp với Thành tiền của Eta
    const both = (a, b) => (isFinite(a) || isFinite(b) ? z(a) + z(b) : NaN);
    const pVl = both(n(c.pVl), n(c.pVlp)), pNc = n(c.pNc), pMay = n(c.pMay);
    const aVl0 = both(n(c.aVl), n(c.aVlp));
    const fill = (a, p) => (isFinite(a) ? a : isFinite(p) ? Math.round(kl * p) : 0);
    const key = mscv.toUpperCase(); const occ = occCount.get(key) || 0; occCount.set(key, occ + 1);
    rows.push({
      rowNo: r + 1, mscv, occ, name: c.name >= 0 && row[c.name] != null ? String(row[c.name]).trim() : "", unit: c.unit >= 0 && row[c.unit] != null ? String(row[c.unit]).trim() : "",
      kl, pVl: z(pVl), pNc: z(pNc), pMay: z(pMay), aVl: fill(aVl0, pVl), aNc: fill(n(c.aNc), pNc), aMay: fill(n(c.aMay), pMay),
    });
  }
  return rows;
}

// Ghép dòng Eta ↔ công tác của app theo mã hiệu; trùng mã thì theo thứ tự (đúng thứ tự lúc xuất cho Eta).
function etaMatch(rows, items, unitsByCode, groupFilter) {
  const order = Object.keys(QTO_CATEGORY_LABELS);
  const pool = items.slice().sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category)).filter((i) => !groupFilter || i.category === groupFilter);
  const byCode = new Map();
  pool.forEach((it) => { const k = String(it.norm_code || "").trim().toUpperCase(); if (!k) return; if (!byCode.has(k)) byCode.set(k, []); byCode.get(k).push(it); });
  const used = new Map(), matches = [], unmatchedRows = [], usedIds = new Set();
  for (const row of rows) {
    const key = row.mscv.trim().toUpperCase(), list = byCode.get(key) || [], idx = used.get(key) || 0;
    if (idx >= list.length) { unmatchedRows.push({ row, reason: list.length ? `Eta có nhiều dòng ${row.mscv} hơn số công tác ${row.mscv} trong ${groupFilter ? "nhóm này" : "dự án"} (${list.length})` : `Không có công tác nào mang mã ${row.mscv}${groupFilter ? " trong nhóm đã chọn" : ""}` }); continue; }
    const item = list[idx]; used.set(key, idx + 1); usedIds.add(item.id);
    const lib = unitsByCode[key]; let expected = null, klWarn = false;
    if (lib) { const cv = etaConvertQuantity(item.quantity, item.unit, lib.unit); if (!cv.error) { expected = cv.kl; klWarn = Math.abs(row.kl - cv.kl) > Math.max(0.0005, 0.005 * cv.kl); } }
    matches.push({ row, item, expected, klWarn });
  }
  return { matches, unmatchedRows, unmatchedItems: pool.filter((i) => !usedIds.has(i.id)) };
}

// Chi phí 1 công tác: ưu tiên kết quả Eta (VL/NC/Máy). Khối lượng trong app đổi sau lúc nhập thì quy tỉ lệ và đánh dấu lỗi thời.
function qtoCost(it) {
  const hasEta = it.eta_imported_at && (it.eta_amount_vl != null || it.eta_amount_nc != null || it.eta_amount_may != null);
  if (hasEta) {
    const base = Number(it.eta_app_qty) > 0 ? Number(it.eta_app_qty) : Number(it.quantity);
    const ratio = base > 0 ? Number(it.quantity) / base : 1;
    const vl = (Number(it.eta_amount_vl) || 0) * ratio, nc = (Number(it.eta_amount_nc) || 0) * ratio, may = (Number(it.eta_amount_may) || 0) * ratio;
    const full = it.eta_full_amount != null ? Number(it.eta_full_amount) * ratio : null;
    return { source: "eta", vl, nc, may, total: vl + nc + may, full, stale: Math.abs(ratio - 1) > 0.005 };
  }
  return { source: "manual", vl: 0, nc: 0, may: 0, total: (Number(it.quantity) || 0) * (Number(it.unit_price) || 0), full: null, stale: false };
}

// ---------- Hao phí chi tiết: sheet "Chiết tính" (Bảng đơn giá chi tiết) ----------
// Mỗi công tác một khối: dòng tiêu đề (Mã CV), rồi nhóm Vật liệu / Nhân công / Máy thi công, mỗi dòng là một vật tư với Định mức
// (hao phí trên 1 ĐVT của công tác), Đơn giá, Hệ số, Thành tiền; sau đó là các dòng chi phí chung/thuế (bỏ qua ở đây).
function etaDetectResourceLayout(aoa) {
  for (let r = 0; r < Math.min(aoa.length, 40); r++) {
    const cols = { mscv: -1, code: -1, name: -1, unit: -1, norm: -1, price: -1, coef: -1, amount: -1 };
    (aoa[r] || []).forEach((cell, c) => {
      const t = etaNorm(cell);
      if (t === "ma cv" || t === "ma cong viec" || t === "mscv") cols.mscv = c;
      else if (t === "ma vt" || t === "ma vat tu") cols.code = c;
      else if (/^thanh phan hao phi/.test(t) || t === "ten vat tu") cols.name = c;
      else if (t === "don vi" || t === "dvt") cols.unit = c;
      else if (t === "dinh muc") cols.norm = c;
      else if (t === "don gia") cols.price = c;
      else if (t === "he so") cols.coef = c;
      else if (t === "thanh tien") cols.amount = c;
    });
    if (cols.mscv >= 0 && cols.code >= 0 && cols.name >= 0 && cols.norm >= 0 && cols.price >= 0 && cols.amount >= 0) return { headerRow: r, startRow: r + 1, cols };
  }
  return null;
}
function etaReadResources(aoa, layout) {
  const c = layout.cols, blocks = [], occCount = new Map();
  const text = (v) => (v === null || v === undefined ? "" : String(v).trim());
  const KIND = { "vat lieu": "VL", "nhan cong": "NC", "may thi cong": "M" };
  let cur = null, kind = null;
  for (let r = layout.startRow; r < aoa.length; r++) {
    const row = aoa[r] || [], code = text(row[c.mscv]);
    if (code) {   // dòng tiêu đề của một công tác
      const key = code.toUpperCase(), occ = occCount.get(key) || 0; occCount.set(key, occ + 1);
      cur = { mscv: code, occ, name: text(row[c.name]), unit: c.unit >= 0 ? text(row[c.unit]) : "", rowNo: r + 1, lines: [], sub: { VL: 0, NC: 0, M: 0 }, direct: null };
      blocks.push(cur); kind = null; continue;
    }
    if (!cur) continue;
    const name = text(row[c.name]), nn = etaNorm(name), unitN = etaNorm(c.unit >= 0 ? row[c.unit] : "");
    if (KIND[nn] && ["vl", "nc", "m"].includes(unitN)) { kind = KIND[nn]; const v = etaNumber(row[c.amount]); cur.sub[kind] = isFinite(v) ? v : 0; continue; }
    if (/^chi phi truc tiep/.test(nn)) { const v = etaNumber(row[c.amount]); cur.direct = isFinite(v) ? v : null; kind = null; continue; }
    const vt = text(row[c.code]);
    if (kind && vt) {
      const norm = etaNumber(row[c.norm]), price = c.price >= 0 ? etaNumber(row[c.price]) : NaN, coefR = c.coef >= 0 ? etaNumber(row[c.coef]) : NaN, amt = etaNumber(row[c.amount]);
      const coef = isFinite(coefR) ? coefR : 1, unit = c.unit >= 0 ? text(row[c.unit]) : "";
      cur.lines.push({ kind, code: vt, name: name.replace(/^\s*[-–]\s*/, ""), unit, norm: isFinite(norm) ? norm : 0, coef, price: isFinite(price) ? price : 0,
        amount: isFinite(amt) ? amt : (isFinite(norm) && isFinite(price) ? norm * price * coef : 0), pct: unit === "%" });
    }
  }
  return blocks;
}
// ---------- Đơn giá tổng hợp: sheet "ĐGTH" (đã gồm chi phí chung, thu nhập chịu thuế, thuế…) ----------
function etaDetectFullLayout(aoa) {
  for (let r = 0; r < Math.min(aoa.length, 40); r++) {
    const cols = { mscv: -1, kl: -1, price: -1, amount: -1 };
    (aoa[r] || []).forEach((cell, c) => {
      const t = etaNorm(cell);
      if (t === "ma cv" || t === "ma cong viec" || t === "mscv") cols.mscv = c;
      else if (t === "khoi luong") cols.kl = c;
      else if (t === "don gia") cols.price = c;
      else if (t === "tong tien") cols.amount = c;   // chỉ "Tổng tiền": sheet Tiên lượng có "Thành tiền" theo từng thành phần nên không được lẫn vào
    });
    if (cols.mscv >= 0 && cols.kl >= 0 && cols.price >= 0 && cols.amount >= 0) return { headerRow: r, startRow: r + 1, cols };
  }
  return null;
}
function etaReadFull(aoa, layout) {
  const out = [], c = layout.cols, occCount = new Map();
  for (let r = layout.startRow; r < aoa.length; r++) {
    const row = aoa[r] || [], raw = row[c.mscv], mscv = raw === null || raw === undefined ? "" : String(raw).trim();
    if (!mscv) continue;
    const kl = etaNumber(row[c.kl]), price = etaNumber(row[c.price]), amount = etaNumber(row[c.amount]);
    if (!isFinite(kl) || !isFinite(price)) continue;
    const key = mscv.toUpperCase(), occ = occCount.get(key) || 0; occCount.set(key, occ + 1);
    out.push({ mscv, occ, kl, price, amount: isFinite(amount) ? amount : kl * price });
  }
  return out;
}
// Gắn hao phí + đơn giá tổng hợp vào từng dòng tiên lượng (theo mã + thứ tự xuất hiện) và đối soát với đơn giá trong tiên lượng
function etaAttachDetails(rows, blocks, fullRows) {
  const map = (list) => { const m = new Map(); (list || []).forEach((x) => { const k = x.mscv.toUpperCase(); if (!m.has(k)) m.set(k, []); m.get(k)[x.occ] = x; }); return m; };
  const bm = map(blocks), fm = map(fullRows);
  const close = (a, b) => Math.abs(a - b) <= Math.max(1, 0.001 * Math.abs(b));
  for (const row of rows) {
    const k = row.mscv.toUpperCase(), b = (bm.get(k) || [])[row.occ], f = (fm.get(k) || [])[row.occ];
    row.block = b || null; row.full = f || null; row.detailWarn = "";
    if (b) {
      const bad = [];
      if (!close(b.sub.VL, row.pVl)) bad.push("vật liệu");
      if (!close(b.sub.NC, row.pNc)) bad.push("nhân công");
      if (!close(b.sub.M, row.pMay)) bad.push("máy");
      if (bad.length) row.detailWarn = `Tổng hao phí ${bad.join(", ")} lệch đơn giá trong tiên lượng (có thể do hệ số điều chỉnh)`;
    }
  }
  return rows;
}

// Hao phí của 1 công tác, quy theo khối lượng hiện tại (cùng tỉ lệ với qtoCost): tổng số lượng và thành tiền từng dòng
function qtoResourceLines(it) {
  if (!Array.isArray(it.eta_resources) || !it.eta_resources.length) return [];
  const klEta = Number(it.eta_kl) || 0, base = Number(it.eta_app_qty) > 0 ? Number(it.eta_app_qty) : Number(it.quantity);
  const ratio = base > 0 ? Number(it.quantity) / base : 1, f = klEta * ratio;
  return it.eta_resources.map((l) => ({ ...l, qty: l.pct ? null : (Number(l.norm) || 0) * (Number(l.coef) || 1) * f, total: (Number(l.amount) || 0) * f }));
}
// Tổng hợp vật tư / nhân công / máy toàn dự án: gộp theo (loại, mã vật tư, đơn vị) — cùng cách Eta làm ở "Tổng hợp VT"
function qtoResourceSummary(items) {
  const groups = { VL: new Map(), NC: new Map(), M: new Map() }, totals = { VL: 0, NC: 0, M: 0 };
  let n = 0;
  for (const it of items) {
    const lines = qtoResourceLines(it); if (!lines.length) continue; n++;
    for (const l of lines) {
      const key = `${l.code}|${l.unit}`; let g = groups[l.kind].get(key);
      if (!g) { g = { kind: l.kind, code: l.code, name: l.name, unit: l.unit, pct: !!l.pct, qty: 0, total: 0, count: 0 }; groups[l.kind].set(key, g); }
      g.total += l.total; g.count++; if (l.qty !== null) g.qty += l.qty;
      totals[l.kind] += l.total;
    }
  }
  const list = (k) => [...groups[k].values()].sort((a, b) => a.code.localeCompare(b.code));
  return { VL: list("VL"), NC: list("NC"), M: list("M"), totals, items: n };
}

// ---------- hộp thoại nhập kết quả Eta ----------
let etaDlg = null;
const ETA_FIELDS = [["mscv", "MSCV", true], ["name", "Tên CV", false], ["unit", "Đơn vị", false], ["kl", "Khối lượng", true],
  ["pVl", "ĐG Vật liệu", false], ["pVlp", "ĐG VL phụ", false], ["pNc", "ĐG Nhân công", false], ["pMay", "ĐG Máy", false],
  ["aVl", "TT Vật liệu", false], ["aVlp", "TT VL phụ", false], ["aNc", "TT Nhân công", false], ["aMay", "TT Máy", false]];

function openEtaImport() {
  if (!canEditQto()) return alert("Vai trò của bạn không được nhập kết quả Eta (cần Author trở lên).");
  if (!qtoItems.length) return alert("Chưa có công tác nào trong dự án để ghép kết quả.");
  if (typeof XLSX === "undefined") return alert("Chưa nạp được thư viện Excel (SheetJS). Kiểm tra kết nối mạng rồi thử lại.");
  etaDlg = { fileName: "", wb: null, sheet: "", aoa: null, letters: {}, startRow: 2, group: "", rows: null, res: null, units: null, msg: "", err: false, busy: false, note: "" };
  renderEtaDlg();
}
function closeEtaDlg() { const o = document.getElementById("qtoEtaOverlay"); if (o) o.remove(); etaDlg = null; }

function etaSetLettersFromLayout(layout) {
  etaDlg.letters = {}; ETA_FIELDS.forEach(([k]) => { etaDlg.letters[k] = layout && layout.cols[k] >= 0 ? etaColLetter(layout.cols[k]) : ""; });
  etaDlg.startRow = layout ? layout.startRow + 1 : 2;
}

function etaSheetAoa(name) {
  const d = etaDlg; d.aoas = d.aoas || {};
  if (!d.aoas[name]) d.aoas[name] = XLSX.utils.sheet_to_json(d.wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true });
  return d.aoas[name];
}
async function etaLoadSheet(name) {
  const d = etaDlg; d.sheet = name; d.rows = null; d.res = null; d.msg = ""; d.err = false;
  d.aoa = etaSheetAoa(name);
  const layout = etaDetectLayout(d.aoa);
  etaSetLettersFromLayout(layout);
  d.note = layout ? `Tự nhận dạng: tiêu đề ở dòng ${layout.headerRow + 1}, dữ liệu bắt đầu dòng ${layout.startRow + 1}.` : "Không tự nhận dạng được tiêu đề (không thấy cột MSCV) — hãy nhập chữ cái cột bên dưới.";
  if (layout) await etaAnalyze();
}

async function etaAnalyze() {
  const d = etaDlg; d.err = false; d.msg = "";
  const idx = {}; ETA_FIELDS.forEach(([k]) => { idx[k] = etaColIndex(d.letters[k]); });
  if (idx.mscv < 0 || idx.kl < 0) { d.err = true; d.msg = "Cần khai báo ít nhất cột MSCV và cột Khối lượng."; d.rows = null; d.res = null; return; }
  const hasPrice = [idx.pVl, idx.pNc, idx.pMay, idx.aVl, idx.aNc, idx.aMay].some((i) => i >= 0);
  if (!hasPrice) { d.err = true; d.msg = "Chưa có cột đơn giá hoặc thành tiền nào (Vật liệu / Nhân công / Máy) — không có gì để nhập."; d.rows = null; d.res = null; return; }
  const start = Number(d.startRow) - 1;
  if (!Number.isInteger(start) || start < 0) { d.err = true; d.msg = "Dòng bắt đầu không hợp lệ."; return; }
  d.rows = etaReadRows(d.aoa, { startRow: start, cols: idx });
  etaAttachDetails(d.rows, d.resSheet ? d.resSheet.blocks : [], d.fullSheet ? d.fullSheet.rows : []);
  if (!d.units) { try { d.units = await etaLookupUnits(qtoItems.map((i) => i.norm_code)); } catch (e) { d.units = {}; } }
  d.res = etaMatch(d.rows, qtoItems, d.units, d.group);
  if (!d.rows.length) { d.err = true; d.msg = "Không đọc được dòng công tác nào (cần có MSCV và khối lượng). Kiểm tra lại chữ cái cột và dòng bắt đầu."; }
}

function renderEtaDlg() {
  let o = document.getElementById("qtoEtaOverlay");
  if (!etaDlg) { if (o) o.remove(); return; }
  if (!o) {
    o = document.createElement("div"); o.id = "qtoEtaOverlay";
    o.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:flex-start;justify-content:center;padding:30px 10px;overflow:auto;";
    document.body.appendChild(o);
    o.addEventListener("click", onEtaDlgClick); o.addEventListener("change", onEtaDlgChange); o.addEventListener("input", onEtaDlgInput);
  }
  const d = etaDlg; const fmt = (n) => formatVND(n).replace(/\s?đ$/, "");
  let h = `<div style="background:#fff;border-radius:10px;max-width:1000px;width:100%;padding:16px;font-size:12px;box-shadow:0 8px 30px rgba(0,0,0,.3);">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><b style="font-size:14px;">📥 Nhập kết quả từ Eta (vật liệu · nhân công · máy)</b><button data-act="close" style="cursor:pointer;">✕</button></div>
    <div style="color:#555;margin-bottom:8px;">Trong Eta xuất tiên lượng ra Excel (sau khi đã tra lại đơn giá), rồi chọn file ở đây. Mỗi dòng Eta được ghép với công tác trong app theo <b>mã hiệu (MSCV)</b>; bạn xem trước kết quả rồi mới áp dụng.</div>
    <div style="margin-bottom:8px;"><input type="file" id="etaFileInput" accept=".xlsx,.xls">${d.wb ? ` <label>Sheet <select data-f="sheet">${d.wb.SheetNames.map((n) => `<option ${n === d.sheet ? "selected" : ""}>${escQ(n)}</option>`).join("")}</select></label>` : ""}
      ${d.busy ? " ⏳ Đang xử lý…" : ""}</div>`;
  if (d.aoa) {
    h += `<div style="background:#f6f8fa;border:1px solid #d7dee8;border-radius:6px;padding:8px;margin-bottom:8px;">
      <div style="color:#555;margin-bottom:4px;">${escQ(d.note)} Chữ cái cột có thể sửa nếu nhận sai:</div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">${ETA_FIELDS.map(([k, label, req]) => `<label>${label}${req ? "*" : ""} <input data-f="letter" data-k="${k}" value="${escQ(d.letters[k] || "")}" maxlength="3" style="width:34px;text-transform:uppercase;text-align:center;"></label>`).join("")}
        <label>Dòng bắt đầu <input data-f="startRow" value="${escQ(d.startRow)}" style="width:38px;text-align:center;"></label></div>
      <div style="margin-top:6px;"><label>Chỉ ghép với nhóm <select data-f="group"><option value="">Tất cả nhóm</option>${Object.entries(QTO_CATEGORY_LABELS).map(([k, v]) => `<option value="${k}" ${d.group === k ? "selected" : ""}>${escQ(v)}</option>`).join("")}</select></label>
        <button data-act="analyze" style="margin-left:8px;">🔄 Phân tích lại</button></div></div>`;
  }
  if (d.msg) h += `<div style="color:${d.err ? "#c5221f" : "#188038"};margin-bottom:8px;white-space:pre-line;">${d.err ? "❌ " : ""}${escQ(d.msg)}</div>`;
  if (d.res && d.rows && d.rows.length) {
    const R = d.res, sum = (k) => R.matches.reduce((s, m) => s + (Number(m.row[k]) || 0), 0), warn = R.matches.filter((m) => m.klWarn).length;
    h += `<div style="margin-bottom:6px;"><b>${R.matches.length}</b> dòng ghép được · <b style="color:${R.unmatchedRows.length ? "#c5221f" : "#188038"};">${R.unmatchedRows.length}</b> dòng Eta không ghép được · <b>${R.unmatchedItems.length}</b> công tác chưa có kết quả${warn ? ` · <b style="color:#e37400;">⚠️ ${warn} dòng lệch khối lượng</b>` : ""}</div>
      <div style="margin-bottom:6px;">Tổng sẽ nhập: Vật liệu <b>${fmt(sum("aVl"))}</b> · Nhân công <b>${fmt(sum("aNc"))}</b> · Máy <b>${fmt(sum("aMay"))}</b> = <b style="color:#0275d8;">${fmt(sum("aVl") + sum("aNc") + sum("aMay"))} đ</b></div>
      ${(() => {
        const withBlock = R.matches.filter((m) => m.row.block), lines = withBlock.reduce((t, m) => t + m.row.block.lines.length, 0), warnN = R.matches.filter((m) => m.row.detailWarn).length;
        const withFull = R.matches.filter((m) => m.row.full).length;
        let x = "";
        if (d.resSheet) x += `<div style="margin-bottom:6px;padding:6px;background:#eef6ff;border:1px solid #cfe2ff;border-radius:6px;"><label><input type="checkbox" data-f="useDetails" ${d.useDetails ? "checked" : ""}> <b>Nhập cả hao phí chi tiết</b> (vật liệu · nhân công · máy từng công tác)</label><div style="color:#555;">Sheet “${escQ(d.resSheet.sheet)}”: ghép được <b>${withBlock.length}/${R.matches.length}</b> công tác, ${lines} dòng hao phí${warnN ? ` · <span style="color:#e37400;">⚠️ ${warnN} công tác có tổng hao phí lệch đơn giá trong tiên lượng (rê chuột vào ô “Hao phí”)</span>` : ""}.</div></div>`;
        else x += `<div style="margin-bottom:6px;color:#8a4b00;">⚠️ Không thấy sheet “Chiết tính” (đơn giá chi tiết) trong file — chỉ nhập được thành tiền, chưa có hao phí. Hãy xuất file Eta đầy đủ các sheet để có hao phí chi tiết.</div>`;
        if (d.fullSheet) x += `<div style="margin-bottom:6px;color:#555;">Đơn giá tổng hợp (sheet “${escQ(d.fullSheet.sheet)}”, đã gồm chi phí chung, thu nhập chịu thuế, thuế…): ghép được <b>${withFull}/${R.matches.length}</b> công tác — sẽ nhập kèm.</div>`;
        return x;
      })()}
      <div style="max-height:260px;overflow:auto;border:1px solid #e3e6ea;"><table style="width:100%;border-collapse:collapse;font-size:11px;"><thead style="position:sticky;top:0;background:#f1f3f5;"><tr>
        ${["Dòng", "MSCV", "Tên công việc (Eta)", "KL Eta", "KL app (quy đổi)", "Vật liệu", "Nhân công", "Máy", "Hao phí", "→ Công tác trong app"].map((t) => `<th style="text-align:left;padding:4px;">${t}</th>`).join("")}</tr></thead><tbody>
        ${R.matches.slice(0, 300).map((m) => `<tr style="border-top:1px solid #eee;${m.klWarn ? "background:#fff7e6;" : ""}"><td style="padding:3px;">${m.row.rowNo}</td><td style="padding:3px;">${escQ(m.row.mscv)}</td><td style="padding:3px;">${escQ(m.row.name)}</td>
          <td style="padding:3px;">${m.row.kl}</td><td style="padding:3px;">${m.expected === null ? "—" : m.expected}${m.klWarn ? " ⚠️" : ""}</td><td style="padding:3px;text-align:right;">${fmt(m.row.aVl)}</td><td style="padding:3px;text-align:right;">${fmt(m.row.aNc)}</td><td style="padding:3px;text-align:right;">${fmt(m.row.aMay)}</td>
          <td style="padding:3px;white-space:nowrap;" ${m.row.detailWarn ? `title="${escQ(m.row.detailWarn)}"` : ""}>${m.row.block ? `${m.row.block.lines.length} dòng${m.row.detailWarn ? " ⚠️" : ""}` : "—"}</td>
          <td style="padding:3px;">${escQ(m.item.name)} <span style="color:#999;">(${escQ(QTO_CATEGORY_LABELS[m.item.category] || m.item.category)})</span></td></tr>`).join("")}</tbody></table></div>
      ${R.matches.length > 300 ? `<div style="color:#777;">… hiển thị 300 dòng đầu; vẫn nhập đủ ${R.matches.length} dòng.</div>` : ""}
      ${R.unmatchedRows.length ? `<details style="margin-top:6px;" open><summary style="cursor:pointer;color:#c5221f;">${R.unmatchedRows.length} dòng Eta không ghép được</summary>${R.unmatchedRows.slice(0, 50).map((u) => `<div>• dòng ${u.row.rowNo} · ${escQ(u.row.mscv)} · ${escQ(u.row.name)} — <i>${escQ(u.reason)}</i></div>`).join("")}</details>` : ""}
      ${R.unmatchedItems.length ? `<details style="margin-top:6px;"><summary style="cursor:pointer;color:#8a4b00;">${R.unmatchedItems.length} công tác trong app chưa có kết quả</summary>${R.unmatchedItems.slice(0, 50).map((i) => `<div>• ${escQ(i.name)} (${escQ(i.norm_code || "chưa có mã hiệu")})</div>`).join("")}</details>` : ""}
      ${warn ? `<div style="color:#8a4b00;margin-top:6px;">⚠️ Dòng nền cam: khối lượng trong Eta khác khối lượng app đã quy đổi (có thể đã sửa tay trong Eta hoặc khối lượng đã đổi sau khi xuất). Thành tiền vẫn lấy theo Eta.</div>` : ""}`;
  }
  h += `<div style="display:flex;gap:8px;margin-top:12px;align-items:center;flex-wrap:wrap;">
      <button data-act="apply" ${d.res && d.res.matches.length && !d.busy ? "" : "disabled"} style="background:#1a73e8;color:#fff;border:none;border-radius:5px;padding:6px 14px;cursor:pointer;">✅ Áp dụng${d.res ? ` ${d.res.matches.length} công tác` : ""}</button>
      <button data-act="close" style="padding:6px 12px;cursor:pointer;">Đóng</button>
      <button data-act="clear" style="margin-left:auto;color:#c5221f;padding:6px 12px;cursor:pointer;" title="Xoá toàn bộ kết quả Eta đã nhập của dự án để nhập lại từ đầu">🗑 Xoá kết quả Eta đã nhập</button></div></div>`;
  o.innerHTML = h;
}

async function onEtaDlgChange(e) {
  const t = e.target, d = etaDlg; if (!d) return;
  try {
    if (t.id === "etaFileInput") {
      const f = t.files && t.files[0]; if (!f) return;
      d.busy = true; d.fileName = f.name; renderEtaDlg();
      d.wb = XLSX.read(await f.arrayBuffer(), { type: "array" }); d.units = null; d.aoas = {};
      // Duyệt các sheet: (1) tiên lượng = sheet đọc được nhiều dòng công tác nhất và CÓ cột tiền; (2) hao phí chi tiết = sheet
      // "Chiết tính"; (3) đơn giá tổng hợp = sheet "ĐGTH". File Eta xuất đủ có cả ba.
      let best = d.wb.SheetNames[0], bestScore = -1, resBest = null, fullBest = null;
      for (const n of d.wb.SheetNames) {
        const a = etaSheetAoa(n);
        const l = etaDetectLayout(a);
        if (l) {
          const k = etaReadRows(a, { startRow: l.startRow, cols: l.cols }).length, priced = [l.cols.pVl, l.cols.pNc, l.cols.pMay, l.cols.aVl, l.cols.aNc, l.cols.aMay].some((i) => i >= 0);
          const score = k + (priced ? 1e6 : 0) + (etaNorm(n) === "tien luong" ? 0.5 : 0);
          if (k > 0 && score > bestScore) { best = n; bestScore = score; }
        }
        const rl = etaDetectResourceLayout(a);
        if (rl) { const blocks = etaReadResources(a, rl), score = blocks.reduce((t, b) => t + b.lines.length, 0) + (etaNorm(n) === "chiet tinh" ? 0.5 : 0); if (blocks.length && (!resBest || score > resBest.score)) resBest = { sheet: n, blocks, score }; }
        const fl = etaDetectFullLayout(a);
        if (fl) { const rows = etaReadFull(a, fl), score = rows.length + (etaNorm(n) === "dgth" ? 0.5 : 0); if (rows.length && (!fullBest || score > fullBest.score)) fullBest = { sheet: n, rows, score }; }
      }
      d.resSheet = resBest; d.fullSheet = fullBest; d.useDetails = !!resBest;
      await etaLoadSheet(best); d.busy = false; renderEtaDlg(); return;
    }
    if (t.dataset.f === "sheet") { d.busy = true; renderEtaDlg(); await etaLoadSheet(t.value); d.busy = false; renderEtaDlg(); return; }
    if (t.dataset.f === "useDetails") { d.useDetails = t.checked; renderEtaDlg(); return; }
    if (t.dataset.f === "group") { d.group = t.value; if (d.rows) d.res = etaMatch(d.rows, qtoItems, d.units || {}, d.group); renderEtaDlg(); }
  } catch (err) { d.busy = false; d.err = true; d.msg = "Không đọc được file: " + err.message; renderEtaDlg(); }
}
function onEtaDlgInput(e) {
  const t = e.target, d = etaDlg; if (!d) return;
  if (t.dataset.f === "letter") d.letters[t.dataset.k] = t.value.toUpperCase();
  else if (t.dataset.f === "startRow") d.startRow = t.value;
}
async function onEtaDlgClick(e) {
  const b = e.target.closest ? e.target.closest("[data-act]") : null; const d = etaDlg; if (!b || !d) return;
  const act = b.dataset.act;
  try {
    if (act === "close") return closeEtaDlg();
    if (act === "analyze") { d.busy = true; renderEtaDlg(); await etaAnalyze(); d.busy = false; return renderEtaDlg(); }
    if (act === "clear") {
      if (!confirm("Xoá TOÀN BỘ kết quả Eta (vật liệu, nhân công, máy) đã nhập cho dự án này?\nKhối lượng và công tác không bị xoá; sau đó có thể nhập lại từ file Eta.")) return;
      const { data, error } = await sb.rpc("qto_clear_eta", { p_project_id: activeProjectId });
      if (error) { d.err = true; d.msg = "Không xoá được: " + error.message; return renderEtaDlg(); }
      await loadQtoItems(); renderQtoList(); renderQtoSummary();
      d.err = false; d.msg = `✅ Đã xoá kết quả Eta của ${data} công tác.`; return renderEtaDlg();
    }
    if (act === "apply") {
      if (!d.res || !d.res.matches.length) return;
      const payload = d.res.matches.map((m) => ({
        id: m.item.id, kl: m.row.kl, price_vl: m.row.pVl, price_nc: m.row.pNc, price_may: m.row.pMay, amount_vl: m.row.aVl, amount_nc: m.row.aNc, amount_may: m.row.aMay, app_qty: Number(m.item.quantity),
        ...(m.row.full ? { full_price: m.row.full.price, full_amount: m.row.full.amount } : {}),
        ...(d.useDetails && m.row.block ? { resources: m.row.block.lines.map((l) => ({ kind: l.kind, code: l.code, name: l.name, unit: l.unit, norm: l.norm, coef: l.coef, price: l.price, amount: l.amount, pct: !!l.pct })) } : {}),
      }));
      const sentDetails = payload.some((x) => x.resources || x.full_price !== undefined);
      d.busy = true; renderEtaDlg();
      const { data, error } = await sb.rpc("qto_apply_eta", { p_project_id: activeProjectId, p_rows: payload, p_source: d.fileName });
      d.busy = false;
      if (error) { d.err = true; d.msg = /qto_apply_eta|schema cache|could not find/i.test(error.message) ? "Chưa chạy SQL migration_qto_eta.sql nên chưa lưu được kết quả Eta." : "Không lưu được: " + error.message; return renderEtaDlg(); }
      await loadQtoItems(); renderQtoList(); renderQtoSummary();
      d.err = data !== payload.length;
      d.msg = data === payload.length ? `✅ Đã nhập kết quả Eta cho ${data} công tác.` : `Chỉ cập nhật được ${data}/${payload.length} công tác (số còn lại không thuộc dự án này hoặc đã bị xoá).`;
      // Bản SQL cũ bỏ qua hao phí/đơn giá tổng hợp mà không báo lỗi: nếu cột mới chưa có thì nhắc chạy SQL
      if (sentDetails && !qtoItems.some((i) => Object.prototype.hasOwnProperty.call(i, "eta_resources"))) { d.err = true; d.msg += "\n⚠️ Hao phí chi tiết và đơn giá tổng hợp CHƯA được lưu: hãy chạy SQL migration_qto_eta_resources.sql rồi nhập lại."; }
      d.res = null; return renderEtaDlg();
    }
  } catch (err) { d.busy = false; d.err = true; d.msg = err.message; renderEtaDlg(); }
}

const RES_SECTIONS = [["VL", "I. VẬT LIỆU"], ["NC", "II. NHÂN CÔNG"], ["M", "III. MÁY THI CÔNG"]];

// =====================================================================
// VẬT TƯ THEO TỪNG CẤU KIỆN
// Hao phí được tính cho cả công tác; mỗi công tác lưu danh sách cấu kiện nguồn với phần khối lượng của từng cấu kiện
// (cùng đơn vị với công tác). Vật tư/nhân công/máy của một cấu kiện = của công tác × (khối lượng cấu kiện / tổng khối lượng
// các cấu kiện trong công tác). Cộng mọi cấu kiện lại phải ra đúng tổng hợp toàn dự án (có test đối chiếu).
// Nếu mọi cấu kiện đều khối lượng 0 (thiếu Pset và khối bao) thì chia đều, và đánh dấu để người dùng biết.
// =====================================================================
function qtoElementShares(it) {
  const els = Array.isArray(it.elements) ? it.elements : [];
  if (!els.length) return [];
  const val = (e) => (Number(e.value) > 0 ? Number(e.value) : 0);
  const total = els.reduce((t, e) => t + val(e), 0);
  return els.map((e) => ({ el: e, share: total > 0 ? val(e) / total : 1 / els.length, equal: !(total > 0) }));
}
const qtoElKeyHit = (keys, e) => keys.has(e.id) || (e.globalId && keys.has(e.globalId));

// Nhu cầu của một nhóm cấu kiện (sel = [{id, globalId, name}]): theo từng công tác + gộp theo mã vật tư
function qtoElementNeeds(items, sel) {
  const keys = new Set(); sel.forEach((x) => { if (x.id) keys.add(x.id); if (x.globalId) keys.add(x.globalId); });
  const per = [], groups = { VL: new Map(), NC: new Map(), M: new Map() }, totals = { vl: 0, nc: 0, may: 0, full: 0, fullN: 0, total: 0 };
  const hit = new Set(); let estimated = 0, equal = 0, noRes = 0;
  for (const it of items) {
    const m = qtoElementShares(it).filter((x) => qtoElKeyHit(keys, x.el)); if (!m.length) continue;
    const share = m.reduce((t, x) => t + x.share, 0);
    m.forEach((x) => { hit.add(x.el.globalId || x.el.id); if (x.el.estimated) estimated++; if (x.equal) equal++; });
    const c = qtoCost(it), lines = qtoResourceLines(it).map((l) => ({ ...l, qty: l.qty === null ? null : l.qty * share, total: l.total * share }));
    const cost = { source: c.source, vl: c.vl * share, nc: c.nc * share, may: c.may * share, total: c.total * share, full: c.full == null ? null : c.full * share, stale: c.stale };
    per.push({ item: it, share, elements: m.map((x) => x.el), cost, lines });
    totals.total += cost.total; if (c.source === "eta") { totals.vl += cost.vl; totals.nc += cost.nc; totals.may += cost.may; }
    if (cost.full !== null) { totals.full += cost.full; totals.fullN++; }
    if (!lines.length) noRes++;
    for (const l of lines) {
      const key = `${l.code}|${l.unit}`; let g = groups[l.kind].get(key);
      if (!g) { g = { kind: l.kind, code: l.code, name: l.name, unit: l.unit, pct: !!l.pct, qty: 0, total: 0 }; groups[l.kind].set(key, g); }
      g.total += l.total; if (l.qty !== null) g.qty += l.qty;
    }
  }
  const list = (k) => [...groups[k].values()].sort((a, b) => a.code.localeCompare(b.code));
  const unassigned = sel.filter((x) => !hit.has(x.globalId || x.id) && !hit.has(x.id));
  return { per, VL: list("VL"), NC: list("NC"), M: list("M"), totals, matched: hit.size, unassigned, estimated, equal, noRes };
}

// Từng cấu kiện của một công tác với phần chi phí được chia (dùng cho bảng trong thẻ công tác)
function qtoElementRows(it) {
  const c = qtoCost(it);
  return qtoElementShares(it).map((x) => ({ el: x.el, share: x.share, equal: x.equal, vl: c.vl * x.share, nc: c.nc * x.share, may: c.may * x.share, total: c.total * x.share, full: c.full == null ? null : c.full * x.share }));
}

// Cấu kiện đang chọn trong khung nhìn 3D: chọn đơn lẻ (scene.selectedObjectIds) hợp với chế độ "Chọn Nhiều"
function qtoCurrentSelection() {
  if (typeof viewer === "undefined" || !viewer || !viewer.scene) return [];
  const ids = new Set(viewer.scene.selectedObjectIds || []);
  if (window.multiSelectedIds && window.multiSelectedIds.forEach) window.multiSelectedIds.forEach((id) => ids.add(id));
  return [...ids].map((id) => { const en = viewer.scene.objects && viewer.scene.objects[id]; return { id, globalId: (en && en.originalSystemId) || id, name: (en && en.name) || id }; });
}

// Chọn một cấu kiện trong 3D và bay tới (nút 🎯 trong bảng theo cấu kiện)
function qtoSelectElement(id, globalId) {
  if (typeof viewer === "undefined" || !viewer.scene) return false;
  const sc = viewer.scene; let en = sc.objects[id];
  if (!en && globalId) { const hit = (sc.objectIds || []).find((oid) => sc.objects[oid] && sc.objects[oid].originalSystemId === globalId); if (hit) { en = sc.objects[hit]; id = hit; } }
  if (!en) { if (typeof showToast === "function") showToast("Cấu kiện này không còn trong mô hình đang mở.", "error"); return false; }
  if (window.multiSelectedIds && window.multiSelectedIds.clear) window.multiSelectedIds.clear();
  sc.setObjectsSelected(sc.selectedObjectIds || [], false); sc.setObjectsSelected([id], true);
  if (viewer.cameraFlight && (en.aabb || en.worldAABB)) viewer.cameraFlight.flyTo({ aabb: en.aabb || en.worldAABB, duration: 0.6 });
  return true;
}

// ---------- Khung "Vật tư theo cấu kiện đang chọn" trong panel ----------
let qtoElemKey = null;
function renderQtoElementBox() {
  const box = document.getElementById("qtoElemBox"); if (!box) return;
  const sel = qtoCurrentSelection(), key = sel.map((x) => x.id).sort().join("|"), keepOpen = box.querySelector("details") ? box.querySelector("details").open : true;
  qtoElemKey = key;
  const head = (open, inner) => `<details ${open ? "open" : ""} style="margin-top:10px;border:1px solid #d7dee8;border-radius:8px;padding:6px 8px;"><summary style="cursor:pointer;font-weight:700;">🔎 Vật tư theo cấu kiện đang chọn${sel.length ? ` <span style="font-weight:400;color:#666;">(${sel.length} cấu kiện)</span>` : ""}</summary>${inner}</details>`;
  if (!sel.length) { box.innerHTML = head(keepOpen, `<div style="color:#888;padding:6px 0;">Bấm chọn một cấu kiện trên mô hình (hoặc dùng “Chọn Nhiều”) để xem vật tư, nhân công, máy tương ứng — chia theo tỉ lệ khối lượng của cấu kiện trong công tác.</div>`); return; }
  const N = qtoElementNeeds(qtoItems, sel), fq = (n) => Number(n).toLocaleString("vi-VN", { maximumFractionDigits: 4 });
  if (!N.per.length) { box.innerHTML = head(keepOpen, `<div style="color:#8a4b00;padding:6px 0;">${sel.length} cấu kiện đang chọn chưa thuộc công tác bóc khối lượng nào.</div>`); return; }
  const sect = ([k, title]) => (N[k].length ? `<div style="font-weight:600;margin:6px 0 2px;">${title}</div><table style="width:100%;border-collapse:collapse;font-size:10px;"><thead><tr style="background:#f1f3f5;text-align:left;"><th>Mã</th><th>Tên</th><th>ĐV</th><th style="text-align:right;">Số lượng</th><th style="text-align:right;">Thành tiền</th></tr></thead><tbody>
      ${N[k].map((g) => `<tr style="border-top:1px solid #eee;"><td>${escQ(g.code)}</td><td>${escQ(g.name)}</td><td>${escQ(g.unit)}</td><td style="text-align:right;">${g.pct ? "—" : fq(g.qty)}</td><td style="text-align:right;">${formatVND(g.total)}</td></tr>`).join("")}</tbody></table>` : "");
  const T = N.totals;
  box.innerHTML = head(keepOpen, `
    <div style="margin:4px 0;color:#555;">${N.matched}/${sel.length} cấu kiện thuộc <b>${N.per.length}</b> công tác${N.unassigned.length ? ` · <span style="color:#8a4b00;">${N.unassigned.length} cấu kiện chưa thuộc công tác nào</span>` : ""}</div>
    ${N.per.slice(0, 20).map((p) => `<div style="border-top:1px solid #eee;padding:3px 0;"><b>${escQ(p.item.name)}</b> <span style="color:#888;">${p.item.norm_code ? "(" + escQ(p.item.norm_code) + ")" : ""}</span><div style="color:#666;">${p.elements.length} cấu kiện · chiếm ${(p.share * 100).toLocaleString("vi-VN", { maximumFractionDigits: 2 })}% khối lượng công tác (${fq(p.share * (Number(p.item.quantity) || 0))}/${fq(Number(p.item.quantity) || 0)} ${escQ(QTO_UNIT_LABELS[p.item.unit] || p.item.unit)}) · ${p.cost.source === "eta" ? `VL ${formatVND(p.cost.vl)} · NC ${formatVND(p.cost.nc)} · Máy ${formatVND(p.cost.may)} = ` : "theo đơn giá nhập tay: "}<b>${formatVND(p.cost.total)}</b>${!p.lines.length ? ` <span style="color:#8a4b00;">(chưa có hao phí chi tiết)</span>` : ""}</div></div>`).join("")}
    ${N.per.length > 20 ? `<div style="color:#777;">… và ${N.per.length - 20} công tác khác (xuất Excel để xem đủ).</div>` : ""}
    ${T.total ? `<div style="margin-top:6px;padding:6px;background:#f6f8fa;border-radius:6px;"><b>Chi phí trực tiếp: ${formatVND(T.total)}</b>${T.fullN ? `<div>Tổng dự toán Eta (chia theo tỉ lệ): <b>${formatVND(T.full)}</b></div>` : ""}</div>` : ""}
    ${RES_SECTIONS.map(sect).join("")}
    ${N.estimated ? `<div style="color:#8a4b00;margin-top:4px;">⚠️ ${N.estimated} cấu kiện dùng khối lượng ước tính theo khối bao — vật tư chia theo đó nên chỉ mang tính tham khảo.</div>` : ""}
    ${N.equal ? `<div style="color:#8a4b00;">⚠️ ${N.equal} cấu kiện thuộc công tác không có khối lượng riêng — đang chia đều.</div>` : ""}
    <div style="margin-top:6px;"><button id="qtoElemExportBtn" style="width:100%;">📥 Xuất Excel vật tư của cấu kiện đang chọn</button></div>`);
  const eb = document.getElementById("qtoElemExportBtn"); if (eb) eb.addEventListener("click", () => exportElementResources("sel"));
}
function qtoElementTick() {
  const panel = document.getElementById("qtoPanel");
  if (!panel || panel.style.display === "none" || !document.getElementById("qtoElemBox")) return;
  const sel = qtoCurrentSelection(), key = sel.map((x) => x.id).sort().join("|");
  if (key !== qtoElemKey) renderQtoElementBox();
}

// Excel: vật tư theo từng cấu kiện × từng dòng hao phí. mode "sel" = cấu kiện đang chọn, "all" = toàn dự án
function exportElementResources(mode) {
  if (typeof XLSX === "undefined") return alert("Chưa nạp được thư viện Excel (SheetJS).");
  const sel = mode === "sel" ? qtoCurrentSelection() : null, keys = sel ? new Set(sel.flatMap((x) => [x.id, x.globalId].filter(Boolean))) : null;
  const order = Object.keys(QTO_CATEGORY_LABELS), KL = { VL: "Vật liệu", NC: "Nhân công", M: "Máy" };
  const rows = [["Nhóm", "Công tác", "Mã CV", "Cấu kiện", "GlobalId", "Khối lượng cấu kiện", "ĐVT bóc", "Tỉ lệ trong công tác", "Ước tính", "Loại", "Mã VT", "Tên vật tư", "ĐV", "Số lượng", "Thành tiền"]];
  let nEl = 0;
  qtoItems.slice().sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category)).forEach((it) => {
    const lines = qtoResourceLines(it), unit = QTO_UNIT_LABELS[it.unit] || it.unit;
    qtoElementShares(it).forEach((x) => {
      if (keys && !qtoElKeyHit(keys, x.el)) return; nEl++;
      const base = [QTO_CATEGORY_LABELS[it.category] || it.category, it.name, it.norm_code || "", x.el.name || "", x.el.globalId || x.el.id || "", Number((Number(x.el.value) || 0).toFixed(4)), unit, Number(x.share.toFixed(6)), x.el.estimated ? "Có" : ""];
      if (!lines.length) rows.push([...base, "", "", "(chưa có hao phí chi tiết)", "", "", Math.round(qtoCost(it).total * x.share)]);
      lines.forEach((l) => rows.push([...base, KL[l.kind], l.code, l.name, l.unit, l.qty === null ? "" : Number((l.qty * x.share).toFixed(4)), Math.round(l.total * x.share)]));
    });
  });
  if (!nEl) return alert(mode === "sel" ? "Các cấu kiện đang chọn chưa thuộc công tác nào." : "Chưa có cấu kiện nào trong các công tác.");
  const ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = [{ wch: 12 }, { wch: 36 }, { wch: 11 }, { wch: 28 }, { wch: 24 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 10 }, { wch: 40 }, { wch: 7 }, { wch: 12 }, { wch: 14 }];
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Vật tư theo cấu kiện");
  XLSX.writeFile(wb, `VatTuTheoCauKien_${mode === "sel" ? "DangChon" : "ToanDuAn"}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

// ---------- Tổng hợp vật tư / nhân công / máy toàn dự án ----------
function openResourceSummary() {
  const S = qtoResourceSummary(qtoItems);
  if (!S.items) return alert("Chưa có công tác nào có hao phí chi tiết. Hãy nhập kết quả từ Eta (file đầy đủ có sheet “Chiết tính”).");
  let o = document.getElementById("qtoResOverlay"); if (o) o.remove();
  o = document.createElement("div"); o.id = "qtoResOverlay";
  o.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2200;display:flex;align-items:flex-start;justify-content:center;padding:30px 10px;overflow:auto;";
  const fq = (n) => Number(n).toLocaleString("vi-VN", { maximumFractionDigits: 4 });
  const sec = ([k, title]) => {
    const list = S[k]; if (!list.length) return "";
    return `<div style="font-weight:700;margin:10px 0 3px;">${title} <span style="font-weight:400;color:#777;">(${list.length} loại · ${formatVND(S.totals[k])})</span></div>
      <table style="width:100%;border-collapse:collapse;font-size:11px;"><thead style="background:#f1f3f5;"><tr style="text-align:left;"><th style="padding:3px;">STT</th><th>Mã</th><th>Tên</th><th>ĐV</th><th style="text-align:right;">Khối lượng</th><th style="text-align:right;">Đơn giá bq</th><th style="text-align:right;">Thành tiền</th></tr></thead><tbody>
      ${list.slice(0, 500).map((g, i) => `<tr style="border-top:1px solid #eee;"><td style="padding:3px;">${i + 1}</td><td>${escQ(g.code)}</td><td>${escQ(g.name)}</td><td>${escQ(g.unit)}</td><td style="text-align:right;">${g.pct ? "—" : fq(g.qty)}</td><td style="text-align:right;">${g.pct || !(g.qty > 0) ? "—" : formatVND(g.total / g.qty)}</td><td style="text-align:right;">${formatVND(g.total)}</td></tr>`).join("")}</tbody></table>`;
  };
  o.innerHTML = `<div style="background:#fff;border-radius:10px;max-width:980px;width:100%;padding:16px;font-size:12px;box-shadow:0 8px 30px rgba(0,0,0,.3);">
    <div style="display:flex;justify-content:space-between;align-items:center;"><b style="font-size:14px;">📦 Tổng hợp vật tư · nhân công · máy thi công</b><button data-act="close" style="cursor:pointer;">✕</button></div>
    <div style="color:#555;margin:6px 0;">Cộng từ hao phí chi tiết của <b>${S.items}</b> công tác, theo khối lượng hiện tại. Vật liệu <b>${formatVND(S.totals.VL)}</b> · Nhân công <b>${formatVND(S.totals.NC)}</b> · Máy <b>${formatVND(S.totals.M)}</b>.</div>
    ${qtoItems.length - S.items > 0 ? `<div style="color:#8a4b00;margin-bottom:4px;">${qtoItems.length - S.items} công tác chưa có hao phí chi tiết nên chưa nằm trong bảng này.</div>` : ""}
    ${RES_SECTIONS.map(sec).join("")}
    <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap;"><button data-act="xlsx" style="background:#1a73e8;color:#fff;border:none;border-radius:5px;padding:6px 14px;cursor:pointer;">📥 Xuất Excel</button><button data-act="xel" style="padding:6px 12px;cursor:pointer;" title="Mỗi cấu kiện một nhóm dòng vật tư — chia theo tỉ lệ khối lượng trong công tác">📥 Xuất theo từng cấu kiện (toàn dự án)</button><button data-act="close" style="padding:6px 12px;cursor:pointer;">Đóng</button></div></div>`;
  o.addEventListener("click", (e) => { const b = e.target.closest ? e.target.closest("[data-act]") : null; if (!b) return; if (b.dataset.act === "close") o.remove(); else if (b.dataset.act === "xlsx") exportResourceSummary(); else if (b.dataset.act === "xel") exportElementResources("all"); });
  document.body.appendChild(o);
}
function exportResourceSummary() {
  if (typeof XLSX === "undefined") return alert("Chưa nạp được thư viện Excel (SheetJS).");
  const S = qtoResourceSummary(qtoItems); if (!S.items) return alert("Chưa có hao phí chi tiết để xuất.");
  const aoa = [["TỔNG HỢP VẬT TƯ · NHÂN CÔNG · MÁY THI CÔNG"], [`Từ hao phí chi tiết của ${S.items} công tác (theo khối lượng hiện tại) — ${new Date().toISOString().slice(0, 10)}`], [],
    ["STT", "Mã", "Tên", "Đơn vị", "Khối lượng", "Đơn giá bình quân", "Thành tiền"]];
  for (const [k, title] of RES_SECTIONS) {
    const list = S[k]; if (!list.length) continue;
    aoa.push([title, "", "", "", "", "", Math.round(S.totals[k])]);
    list.forEach((g, i) => aoa.push([i + 1, g.code, g.name, g.unit, g.pct ? "" : Number(g.qty.toFixed(4)), g.pct || !(g.qty > 0) ? "" : Math.round(g.total / g.qty), Math.round(g.total)]));
  }
  aoa.push([], ["", "", "TỔNG CỘNG", "", "", "", Math.round(S.totals.VL + S.totals.NC + S.totals.M)]);
  const det = [["Nhóm", "Mã CV", "Công tác", "Loại", "Mã VT", "Tên vật tư", "ĐV", "Định mức", "Hệ số", "Đơn giá", "Thành tiền / 1 ĐVT CT", "KL (ĐVT định mức)", "Tổng số lượng", "Tổng tiền"]];
  const order = Object.keys(QTO_CATEGORY_LABELS);
  qtoItems.slice().sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category)).forEach((it) => {
    const f = (Number(it.eta_kl) || 0) * ((Number(it.eta_app_qty) > 0 ? Number(it.quantity) / Number(it.eta_app_qty) : 1));
    qtoResourceLines(it).forEach((l) => det.push([QTO_CATEGORY_LABELS[it.category] || it.category, it.norm_code || "", it.name, { VL: "Vật liệu", NC: "Nhân công", M: "Máy" }[l.kind], l.code, l.name, l.unit,
      Number(l.norm), Number(l.coef), Number(l.price), Number(l.amount), Number(f.toFixed(4)), l.qty === null ? "" : Number(l.qty.toFixed(4)), Math.round(l.total)]));
  });
  const wb = XLSX.utils.book_new();
  const w1 = XLSX.utils.aoa_to_sheet(aoa); w1["!cols"] = [{ wch: 6 }, { wch: 12 }, { wch: 50 }, { wch: 9 }, { wch: 14 }, { wch: 16 }, { wch: 18 }];
  const w2 = XLSX.utils.aoa_to_sheet(det); w2["!cols"] = [{ wch: 12 }, { wch: 11 }, { wch: 40 }, { wch: 10 }, { wch: 10 }, { wch: 44 }, { wch: 7 }, { wch: 10 }, { wch: 7 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, w1, "Tổng hợp vật tư"); XLSX.utils.book_append_sheet(wb, w2, "Hao phí chi tiết");
  XLSX.writeFile(wb, `TongHopVatTu_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

window.QtoEta = { parseNormUnit, etaConvertQuantity, buildEtaSheets, exportQtoForEta, etaNumber, etaNorm, etaColLetter, etaColIndex, etaDetectLayout, etaReadRows, etaMatch, qtoCost, openEtaImport,
  etaDetectResourceLayout, etaReadResources, etaDetectFullLayout, etaReadFull, etaAttachDetails, qtoResourceLines, qtoResourceSummary, openResourceSummary, exportResourceSummary,
  qtoElementShares, qtoElementNeeds, qtoElementRows, qtoCurrentSelection, qtoSelectElement, renderQtoElementBox, exportElementResources, qtoElementTick };   // phục vụ kiểm thử

function exportQtoPdf() {
  if (qtoItems.length === 0) { alert("Chưa có dữ liệu."); return; }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape" });
  const grandTotal = qtoItems.reduce((s, it) => s + qtoCost(it).total, 0);
  const hasEta = qtoItems.some((it) => qtoCost(it).source === "eta");
  const vnd = (n) => Math.round(n).toLocaleString("vi-VN");

  doc.setFontSize(16);
  doc.text("Bảng Tiên Lượng / Bóc Tách Khối Lượng", 14, 15);
  doc.setFontSize(10);
  doc.text(`Ngày xuất: ${new Date().toLocaleString("vi-VN")}  ·  Tổng cộng: ${formatVND(grandTotal)}`, 14, 22);
  doc.setFontSize(8);
  doc.text(hasEta ? "Lưu ý: công tác có kết quả Eta lấy vật liệu/nhân công/máy từ Dự toán Eta; công tác còn lại tính theo đơn giá nhập tay (cột Vật liệu/Nhân công/Máy để trống)."
                  : "Lưu ý: mã hiệu/đơn giá do người dùng tự nhập, cần đối chiếu Định mức dự toán XD Việt Nam hiện hành.", 14, 27);

  const body = [];
  let stt = 1;
  Object.keys(QTO_CATEGORY_LABELS).forEach(cat => {
    const items = qtoItems.filter(it => it.category === cat);
    if (items.length === 0) return;
    body.push([{ content: QTO_CATEGORY_LABELS[cat].toUpperCase(), colSpan: hasEta ? 9 : 7, styles: { fontStyle: "bold", fillColor: [240, 240, 240] } }]);
    items.forEach(it => {
      const c = qtoCost(it), qty = Number(it.quantity) || 0;
      const head = [stt++, it.norm_code || "", it.name + (it.estimated_count > 0 ? " (*)" : ""), QTO_UNIT_LABELS[it.unit], qty.toFixed(2)];
      if (hasEta) body.push([...head, c.source === "eta" ? vnd(c.vl) : "", c.source === "eta" ? vnd(c.nc) : "", c.source === "eta" ? vnd(c.may) : "", vnd(c.total)]);
      else body.push([...head, (Number(it.unit_price) || 0).toLocaleString("vi-VN"), vnd(c.total)]);
    });
  });

  doc.autoTable({
    startY: 32,
    head: [hasEta ? ["STT", "Mã hiệu", "Tên công tác", "Đơn vị", "Khối lượng", "Vật liệu", "Nhân công", "Máy", "Thành tiền"]
                  : ["STT", "Mã hiệu", "Tên công tác", "Đơn vị", "Khối lượng", "Đơn giá", "Thành tiền"]],
    body,
    styles: { fontSize: 8 }
  });

  doc.save(`BangTienLuong_${new Date().toISOString().slice(0, 10)}.pdf`);
}

injectQtoUI();
setInterval(qtoElementTick, 700);   // cập nhật khung "vật tư theo cấu kiện" khi người dùng đổi lựa chọn trong 3D
