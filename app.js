/* Sub-Meter Electricity Billing — Future Fashion Pvt Ltd, Lahore.
   Plain static app, no build step. Data: Supabase when configured,
   otherwise localStorage (browser-only). All amounts PKR. */
"use strict";

/* ================= PURE BILLING MATHS (no DOM — unit-testable) ================= */
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }
function daysInMonth(year, month1to12) { return new Date(year, month1to12, 0).getDate(); }
function daysBetween(startISO, endISO) {
  const a = new Date(startISO + "T00:00:00"), b = new Date(endISO + "T00:00:00");
  return Math.round((b - a) / 86400000) + 1; // inclusive day count
}
/* Project a partial-period reading to the full month. */
function dailyAverage(units, periodDays) { return periodDays > 0 ? units / periodDays : 0; }
function projectFullMonth(units, periodDays, monthDays) {
  return dailyAverage(units, periodDays) * monthDays;
}
/* Generator share of the month = generator hours / total hours in the month. */
function generatorShare(genHours, monthDays) {
  const totalHours = monthDays * 24;
  return totalHours > 0 ? genHours / totalHours : 0;
}
/* Split projected units between generator and WAPDA (full precision kept;
   display values rounded — amounts are computed from the precise split,
   which is what makes 262.5267 x 50 = 13,126.33, not 13,126.50). */
function splitUnits(totalUnits, genHours, monthDays) {
  const share = generatorShare(genHours, monthDays);
  const genUnits = totalUnits * share;
  return { share: share, genUnits: genUnits, wapdaUnits: totalUnits - genUnits };
}
function generatorCostPerUnit(totalCost, kwh) { return kwh > 0 ? totalCost / kwh : 0; }
/* Full bill computation from a partial-period reading.
   Returns precise + rounded-display values; amounts from precise values. */
function computeBill(opts) {
  const units = Number(opts.currReading) - Number(opts.prevReading);
  const periodDays = daysBetween(opts.periodStart, opts.periodEnd);
  const mDays = daysInMonth(opts.year, opts.month);
  const dailyAvg = dailyAverage(units, periodDays);
  const totalUnits = projectFullMonth(units, periodDays, mDays);
  const split = splitUnits(totalUnits, Number(opts.genHours) || 0, mDays);
  let genRate = Number(opts.genRate) || 0;
  let wapdaRate = Number(opts.wapdaRate) || 0;
  let overrideRate = null;
  if (opts.overrideRate != null && Number(opts.overrideRate) > 0) {
    overrideRate = Number(opts.overrideRate);
    genRate = overrideRate; wapdaRate = overrideRate;
  }
  const genAmount = round2(split.genUnits * genRate);
  const wapdaAmount = round2(split.wapdaUnits * wapdaRate);
  const electricity = round2(genAmount + wapdaAmount);
  const other = round2(Number(opts.otherCharges) || 0);
  const prevBal = round2(Number(opts.prevBalance) || 0);
  const total = round2(electricity + other + prevBal);
  return {
    units: round2(units), periodDays: periodDays, monthDays: mDays,
    dailyAvg: round2(dailyAvg), totalUnits: round2(totalUnits),
    totalUnitsPrecise: totalUnits,
    genSharePct: round2(split.share * 100),
    genUnits: round2(split.genUnits), wapdaUnits: round2(split.wapdaUnits),
    genUnitsPrecise: split.genUnits, wapdaUnitsPrecise: split.wapdaUnits,
    genRate: round2(genRate), wapdaRate: round2(wapdaRate),
    overrideRate: overrideRate, genAmount: genAmount, wapdaAmount: wapdaAmount,
    electricity: electricity, otherCharges: other, prevBalance: prevBal,
    total: total, blendedRate: totalUnits > 0 ? round2(electricity / totalUnits) : 0
  };
}
/* WAPDA record maths: units, cost, daily average, next-month estimate. */
function computeWapda(prev, curr, rate, installISO, readingISO) {
  const units = round2(Number(curr) - Number(prev));
  const cost = round2(units * Number(rate));
  let dailyAvg = null, nextEstimate = null, periodDays = null;
  if (installISO && readingISO) {
    periodDays = daysBetween(installISO, readingISO);
    dailyAvg = periodDays > 0 ? round2(units / periodDays) : null;
    if (dailyAvg != null) {
      const d = new Date(readingISO + "T00:00:00");
      const ny = d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
      const nm = d.getMonth() === 11 ? 1 : d.getMonth() + 2;
      nextEstimate = round2(dailyAvg * daysInMonth(ny, nm));
    }
  }
  return { units: units, cost: cost, dailyAvg: dailyAvg, nextEstimate: nextEstimate, periodDays: periodDays };
}
function billStatus(bill) {
  const paid = Number(bill.amountPaid) || 0, total = Number(bill.total) || 0;
  if (paid >= total - 0.005 && total > 0) return "paid";
  if (paid > 0) return "partial";
  return "unpaid";
}
function nextBillNo(bills, monthKey) {
  const yyyymm = monthKey.replace("-", "");
  const inMonth = bills.filter(function (b) { return b.month === monthKey; }).length;
  let n = inMonth + 1, no;
  do { no = "FF-" + yyyymm + "-" + String(n).padStart(3, "0"); n++; }
  while (bills.some(function (b) { return b.billNo === no; }));
  return no;
}

var SubMeterMath = { round2: round2, daysInMonth: daysInMonth, daysBetween: daysBetween,
  dailyAverage: dailyAverage, projectFullMonth: projectFullMonth,
  generatorShare: generatorShare, splitUnits: splitUnits,
  generatorCostPerUnit: generatorCostPerUnit, computeBill: computeBill,
  computeWapda: computeWapda, billStatus: billStatus, nextBillNo: nextBillNo };
if (typeof module !== "undefined" && module.exports) module.exports = SubMeterMath;
if (typeof window !== "undefined") window.SubMeterMath = SubMeterMath;

/* ================= CONFIG / SUPABASE ================= */
var CFG = (typeof window !== "undefined" && window.SUBMETER_CONFIG) || {};
var SUPABASE_URL = (CFG.SUPABASE_URL || "").trim();
var SUPABASE_KEY = (CFG.SUPABASE_ANON_KEY || "").trim();
var supabaseClient = null;
if (typeof window !== "undefined" && SUPABASE_URL && SUPABASE_KEY && window.supabase) {
  try { supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); } catch (e) { supabaseClient = null; }
}
var supabaseConnected = !!supabaseClient;

/* ================= STATE + PERSISTENCE ================= */
var LS_KEY = "submeter_billing_v1";
var state = { customers: [], wapda: [], generator: [], bills: [], payments: [] };
var cloudOk = false; // true once a Supabase round-trip has succeeded

function uid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 9);
}
function loadLocal() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (raw) { var d = JSON.parse(raw); if (d && typeof d === "object") state = Object.assign(state, d); }
  } catch (e) { /* corrupted local data: start empty rather than crash */ }
}
function saveLocal() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* storage full/blocked */ }
}
/* Supabase table <-> app-object mapping (snake_case columns). */
var TABLE_MAP = {
  customers: { table: "customers", toRow: function (c) { return { id: c.id, name: c.name, company: c.company || null, contact: c.contact || null, meter_no: c.meterNo, install_date: c.installDate || null, address: c.address || null, custom_rate: c.customRate != null ? c.customRate : null }; },
    fromRow: function (r) { return { id: r.id, name: r.name, company: r.company || "", contact: r.contact || "", meterNo: r.meter_no, installDate: r.install_date || "", address: r.address || "", customRate: r.custom_rate != null ? Number(r.custom_rate) : null }; } },
  wapda: { table: "wapda_records", toRow: function (w) { return { id: w.id, customer_id: w.customerId, month: w.month, prev_reading: w.prevReading, curr_reading: w.currReading, rate: w.rate, install_date: w.installDate || null, reading_date: w.readingDate || null, estimated: !!w.estimated }; },
    fromRow: function (r) { return { id: r.id, customerId: r.customer_id, month: r.month, prevReading: Number(r.prev_reading), currReading: Number(r.curr_reading), rate: Number(r.rate), installDate: r.install_date || "", readingDate: r.reading_date || "", estimated: !!r.estimated }; } },
  generator: { table: "generator_records", toRow: function (g) { return { id: g.id, month: g.month, hours: g.hours, kwh: g.kwh, fuel_liters: g.fuelLiters != null ? g.fuelLiters : null, diesel_cost: g.dieselCost, other_costs: g.otherCosts != null ? g.otherCosts : 0, note: g.note || null }; },
    fromRow: function (r) { return { id: r.id, month: r.month, hours: Number(r.hours), kwh: Number(r.kwh), fuelLiters: r.fuel_liters != null ? Number(r.fuel_liters) : null, dieselCost: Number(r.diesel_cost), otherCosts: r.other_costs != null ? Number(r.other_costs) : 0, note: r.note || "" }; } },
  bills: { table: "bills", toRow: function (b) { return { id: b.id, bill_no: b.billNo, customer_id: b.customerId, month: b.month, prev_reading: b.prevReading, curr_reading: b.currReading, total_units: b.totalUnits, wapda_units: b.wapdaUnits, gen_units: b.genUnits, gen_hours: b.genHours, wapda_rate: b.wapdaRate, gen_rate: b.genRate, wapda_amount: b.wapdaAmount, gen_amount: b.genAmount, elec_charges: b.electricity != null ? b.electricity : null, blended_rate: b.blendedRate != null ? b.blendedRate : null, other_charges: b.otherCharges, prev_balance: b.prevBalance, amount_paid: b.amountPaid, total: b.total, status: b.status, estimated: !!b.estimated, issue_date: b.issueDate || null, period_start: b.periodStart || null, period_end: b.periodEnd || null }; },
    fromRow: function (r) { var elec = r.elec_charges != null ? Number(r.elec_charges) : Number(r.wapda_amount) + Number(r.gen_amount); var br = r.blended_rate != null ? Number(r.blended_rate) : (Number(r.total_units) > 0 ? round2(elec / Number(r.total_units)) : 0); return { id: r.id, billNo: r.bill_no, customerId: r.customer_id, month: r.month, prevReading: Number(r.prev_reading), currReading: Number(r.curr_reading), totalUnits: Number(r.total_units), wapdaUnits: Number(r.wapda_units), genUnits: Number(r.gen_units), genHours: Number(r.gen_hours), wapdaRate: Number(r.wapda_rate), genRate: Number(r.gen_rate), wapdaAmount: Number(r.wapda_amount), genAmount: Number(r.gen_amount), electricity: elec, blendedRate: br, otherCharges: Number(r.other_charges), prevBalance: Number(r.prev_balance), amountPaid: Number(r.amount_paid), total: Number(r.total), status: r.status, estimated: !!r.estimated, issueDate: r.issue_date || "", periodStart: r.period_start || "", periodEnd: r.period_end || "" }; } },
  payments: { table: "payments", toRow: function (p) { return { id: p.id, bill_id: p.billId, amount: p.amount, date: p.date || null, method: p.method || null, note: p.note || null }; },
    fromRow: function (r) { return { id: r.id, billId: r.bill_id, amount: Number(r.amount), date: r.date || "", method: r.method || "", note: r.note || "" }; } }
};
/* Fetch only the columns each screen needs, all tables in parallel
   (one round-trip, no N+1 per-customer queries — every screen renders
   from this single in-memory snapshot afterwards). */
var TABLE_COLUMNS = {
  customers: "id,name,company,contact,meter_no,install_date,address,custom_rate",
  wapda: "id,customer_id,month,prev_reading,curr_reading,rate,install_date,reading_date,estimated",
  generator: "id,month,hours,kwh,fuel_liters,diesel_cost,other_costs,note",
  bills: "id,bill_no,customer_id,month,prev_reading,curr_reading,total_units,wapda_units,gen_units,gen_hours,wapda_rate,gen_rate,wapda_amount,gen_amount,elec_charges,blended_rate,other_charges,prev_balance,amount_paid,total,status,estimated,issue_date,period_start,period_end",
  payments: "id,bill_id,amount,date,method,note"
};
async function loadFromSupabase() {
  if (!supabaseClient) return false;
  try {
    var keys = Object.keys(TABLE_MAP);
    var results = await Promise.all(keys.map(function (key) {
      return supabaseClient.from(TABLE_MAP[key].table).select(TABLE_COLUMNS[key]);
    }));
    results.forEach(function (res, i) {
      if (res.error) throw res.error;
      state[keys[i]] = (res.data || []).map(TABLE_MAP[keys[i]].fromRow);
    });
    cloudOk = true; return true;
  } catch (e) { cloudOk = false; return false; }
}
/* Cloud sync: debounced (300 ms) and dirty-table-only — a save upserts just
   the table that changed instead of all five, and rapid edits collapse into
   one round-trip. Deletes are queued and applied as single-row deletes. */
var dirtyTables = new Set();
var pendingDeletes = [];
var cloudSyncTimer = null;
function queueCloudDelete(key, id) { pendingDeletes.push({ key: key, id: id }); }
function persist(changedKey) {
  saveLocal();
  if (changedKey) dirtyTables.add(changedKey);
  else Object.keys(TABLE_MAP).forEach(function (k) { dirtyTables.add(k); });
  scheduleCloudSync();
}
function scheduleCloudSync() {
  if (!supabaseClient) return;
  if (cloudSyncTimer) clearTimeout(cloudSyncTimer);
  cloudSyncTimer = setTimeout(saveToSupabase, 300);
}
async function saveToSupabase() {
  if (!supabaseClient) return;
  try {
    var deletes = pendingDeletes.splice(0, pendingDeletes.length);
    for (var d = 0; d < deletes.length; d++) {
      var del = await supabaseClient.from(TABLE_MAP[deletes[d].key].table).delete().eq("id", deletes[d].id);
      if (del.error) throw del.error;
    }
    var tables = Array.from(dirtyTables); dirtyTables.clear();
    for (var t = 0; t < tables.length; t++) {
      var m = TABLE_MAP[tables[t]];
      var rows = state[tables[t]].map(m.toRow);
      if (!rows.length) continue;
      var res = await supabaseClient.from(m.table).upsert(rows, { onConflict: "id" });
      if (res.error) throw res.error;
    }
    cloudOk = true;
  } catch (e) { cloudOk = false; /* local copy is already saved; retry on next save */ }
}
/* Lazy loaders: jsPDF and the export helpers are fetched only on first use. */
var jspdfPromise = null;
function loadJsPdf() {
  if (typeof window !== "undefined" && window.jspdf && window.jspdf.jsPDF) return Promise.resolve();
  if (jspdfPromise) return jspdfPromise;
  jspdfPromise = new Promise(function (resolve, reject) {
    var s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
    s.onload = function () { resolve(); };
    s.onerror = function () { jspdfPromise = null; reject(new Error("PDF library failed to load.")); };
    document.head.appendChild(s);
  });
  return jspdfPromise;
}
var exportUtilsPromise = null;
function loadExportUtils() {
  if (typeof window !== "undefined" && window.SubMeterExport) return Promise.resolve(window.SubMeterExport);
  if (exportUtilsPromise) return exportUtilsPromise;
  exportUtilsPromise = new Promise(function (resolve, reject) {
    var s = document.createElement("script");
    s.src = "export-utils.js";
    s.onload = function () { resolve(window.SubMeterExport); };
    s.onerror = function () { exportUtilsPromise = null; reject(new Error("Export helpers failed to load.")); };
    document.head.appendChild(s);
  });
  return exportUtilsPromise;
}

/* ================= UTILS (browser) ================= */
function $(id) { return document.getElementById(id); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function fmt(n) { return "Rs " + Number(n || 0).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
/* Whole rupees, no decimals — for the BILL document only (modal + PDF).
   Every other page keeps fmt() with decimals. */
function fmtRs0(n) { return "Rs " + Math.round(Number(n || 0)).toLocaleString("en-PK"); }
function fmtNum(n, d) { return Number(n || 0).toLocaleString("en-PK", { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }); }
function todayISO() { return new Date().toISOString().slice(0, 10); }
function currentMonthKey() { return todayISO().slice(0, 7); }
function monthLabel(key) {
  if (!key) return "—";
  var p = key.split("-");
  return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}
/* Short month label for the trend chart ("Nov 26"). */
function shortMonthLabel(key) {
  if (!key) return "—";
  var p = key.split("-");
  return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}
/* Short date for record rows ("19 Nov 2026"). */
function shortDate(iso) {
  if (!iso) return "—";
  var d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
/* Monthly cost trend for the Dashboard chart (display only): one entry per
   month that has bills, oldest first, last 6 months. */
function monthlyTrend() {
  var months = Array.from(new Set(state.bills.map(function (b) { return b.month; }))).sort().slice(-6);
  return months.map(function (m) {
    var bs = monthBills(m);
    return { month: m,
      total: bs.reduce(function (s, b) { return s + (Number(b.total) || 0); }, 0),
      units: bs.reduce(function (s, b) { return s + (Number(b.totalUnits) || 0); }, 0) };
  });
}
function monthKeyOf(iso) { return (iso || "").slice(0, 7); }
function customerById(id) { return state.customers.find(function (c) { return c.id === id; }); }
function billById(id) { return state.bills.find(function (b) { return b.id === id; }); }
function genRecordFor(monthKey) { return state.generator.find(function (g) { return g.month === monthKey; }); }
function customerBalance(customerId, excludeBillId) {
  var bal = 0;
  state.bills.forEach(function (b) {
    if (b.customerId === customerId && b.id !== excludeBillId) bal += (Number(b.total) || 0) - (Number(b.amountPaid) || 0);
  });
  return round2(Math.max(0, bal));
}
function lastReadingFor(customerId) {
  var best = null;
  state.bills.forEach(function (b) { if (b.customerId === customerId && (!best || b.month >= best.month)) best = b; });
  if (best) return Number(best.currReading);
  var w = null;
  state.wapda.forEach(function (r) { if (r.customerId === customerId && (!w || r.month >= w.month)) w = r; });
  return w ? Number(w.currReading) : 0;
}
function refreshBillStatus(bill) { bill.status = billStatus(bill); }

/* ================= CRUD ================= */
function saveCustomer(data) {
  if (state.customers.some(function (c) { return c.meterNo === data.meterNo && c.id !== data.id; }))
    throw new Error("Sub-meter number " + data.meterNo + " is already assigned to another customer.");
  if (data.id) {
    var i = state.customers.findIndex(function (c) { return c.id === data.id; });
    if (i >= 0) state.customers[i] = data;
  } else { data.id = uid(); state.customers.push(data); }
  persist("customers"); return data;
}
function deleteCustomer(id) {
  if (state.bills.some(function (b) { return b.customerId === id; }) || state.wapda.some(function (w) { return w.customerId === id; }))
    throw new Error("Cannot delete: this customer has bills or WAPDA records. Delete those first.");
  state.customers = state.customers.filter(function (c) { return c.id !== id; });
  queueCloudDelete("customers", id); persist("customers");
}
function saveWapda(data) {
  if (state.wapda.some(function (w) { return w.customerId === data.customerId && w.month === data.month && w.id !== data.id; }))
    throw new Error("A WAPDA record already exists for this customer in " + monthLabel(data.month) + ".");
  if (data.id) { var i = state.wapda.findIndex(function (w) { return w.id === data.id; }); if (i >= 0) state.wapda[i] = data; }
  else { data.id = uid(); state.wapda.push(data); }
  persist("wapda"); return data;
}
function deleteWapda(id) { state.wapda = state.wapda.filter(function (w) { return w.id !== id; }); queueCloudDelete("wapda", id); persist("wapda"); }
function saveGenerator(data) {
  if (state.generator.some(function (g) { return g.month === data.month && g.id !== data.id; }))
    throw new Error("A generator record already exists for " + monthLabel(data.month) + ".");
  if (data.id) { var i = state.generator.findIndex(function (g) { return g.id === data.id; }); if (i >= 0) state.generator[i] = data; }
  else { data.id = uid(); state.generator.push(data); }
  persist("generator"); return data;
}
function deleteGenerator(id) { state.generator = state.generator.filter(function (g) { return g.id !== id; }); queueCloudDelete("generator", id); persist("generator"); }

function saveBill(data, calc) {
  if (!data.id) {
    data.id = uid();
    data.billNo = nextBillNo(state.bills, data.month);
    data.amountPaid = 0;
    data.issueDate = todayISO();
    state.bills.push(data);
  } else {
    var i = state.bills.findIndex(function (b) { return b.id === data.id; });
    if (i >= 0) { data.billNo = state.bills[i].billNo; data.amountPaid = state.bills[i].amountPaid; data.issueDate = state.bills[i].issueDate; state.bills[i] = data; }
  }
  refreshBillStatus(data);
  persist("bills"); return data;
}
function deleteBill(id) {
  state.payments.filter(function (p) { return p.billId === id; }).forEach(function (p) { queueCloudDelete("payments", p.id); });
  state.payments = state.payments.filter(function (p) { return p.billId !== id; });
  state.bills = state.bills.filter(function (b) { return b.id !== id; });
  queueCloudDelete("bills", id); persist("bills"); persist("payments");
}
function recordPayment(billId, amount, date, method, note) {
  var bill = billById(billId);
  if (!bill) throw new Error("Bill not found.");
  var due = round2(Number(bill.total) - Number(bill.amountPaid));
  if (amount <= 0) throw new Error("Amount must be greater than zero.");
  if (amount > due + 0.005) throw new Error("Amount exceeds the outstanding " + fmt(due) + " on this bill.");
  state.payments.push({ id: uid(), billId: billId, amount: round2(amount), date: date || todayISO(), method: method || "Cash", note: note || "" });
  bill.amountPaid = round2(Number(bill.amountPaid) + Number(amount));
  refreshBillStatus(bill);
  persist("bills"); persist("payments"); return bill;
}

/* ================= RENDERING ================= */
function showTab(name) {
  document.querySelectorAll(".tab").forEach(function (t) { t.classList.toggle("active", t.dataset.tab === name); });
  document.querySelectorAll(".tabpane").forEach(function (p) { p.classList.toggle("active", p.id === "tab-" + name); });
  if (name === "dashboard") renderDashboard();
  if (name === "customers") renderCustomers();
  if (name === "wapda") renderWapda();
  if (name === "generator") renderGenerator();
  if (name === "bills") renderBills();
  if (name === "reports") runReport();
  window.scrollTo(0, 0);
}
/* Card-list labels on phones: copy each thead heading onto its cells as
   data-label, so the CSS card view can show "Label: value" with no sideways
   scrolling. Pure markup annotation — no data or logic change. */
function labelTableCells() {
  document.querySelectorAll("table.data").forEach(function (t) {
    var heads = Array.from(t.querySelectorAll("thead th")).map(function (h) { return h.textContent.trim(); });
    t.querySelectorAll("tbody tr").forEach(function (tr) {
      Array.from(tr.children).forEach(function (td, i) { td.setAttribute("data-label", heads[i] || ""); });
    });
  });
}
function statusBadge(s) {
  if (s === "paid") return '<span class="badge green">Paid</span>';
  if (s === "partial") return '<span class="badge warn">Partial</span>';
  return '<span class="badge red">Unpaid</span>';
}
function monthBills(monthKey) { return state.bills.filter(function (b) { return b.month === monthKey; }); }

/* WAPDA-vs-generator unit split for a month (display only — reuses the
   bill maths, nothing new is computed). Primary source: the month's bills.
   Fallback when no bill exists yet: project the month's WAPDA readings to a
   full month (same projection as computeBill) and split by generator hours.
   Returns null when the month has no usable data — the strip is hidden. */
function supplyMixFor(monthKey) {
  var bills = monthBills(monthKey);
  var w = 0, g = 0;
  if (bills.length) {
    bills.forEach(function (b) { w += Number(b.wapdaUnits) || 0; g += Number(b.genUnits) || 0; });
  } else {
    var wrecs = state.wapda.filter(function (r) { return r.month === monthKey; });
    if (!wrecs.length) return null;
    var mDays = daysInMonth(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)));
    var total = 0;
    wrecs.forEach(function (r) {
      var c = computeWapda(r.prevReading, r.currReading, r.rate, r.installDate, r.readingDate);
      total += (c.periodDays && c.periodDays > 0) ? projectFullMonth(c.units, c.periodDays, mDays) : c.units;
    });
    if (total <= 0) return null;
    var gen = genRecordFor(monthKey);
    var share = gen ? generatorShare(Number(gen.hours) || 0, mDays) : 0;
    g = total * share; w = total - g;
  }
  var total = w + g;
  if (total <= 0) return null;
  return { wapda: round2(w), gen: round2(g), total: round2(total),
    wapdaPct: Math.round(w / total * 1000) / 10, genPct: Math.round(g / total * 1000) / 10 };
}

/* Latest month that has supply-mix data (a bill or a WAPDA record). */
function latestMonthWithMixData() {
  var months = state.bills.map(function (b) { return b.month; })
    .concat(state.wapda.map(function (w) { return w.month; }));
  if (!months.length) return null;
  return months.sort()[months.length - 1];
}

/* Supply mix across ALL months (for the "All months" view): bills summed
   directly; when there are no bills at all, the per-month WAPDA
   projections are summed. Returns null when nothing has data. */
function supplyMixAll() {
  var w = 0, g = 0, have = false;
  state.bills.forEach(function (b) { w += Number(b.wapdaUnits) || 0; g += Number(b.genUnits) || 0; have = true; });
  if (!have) {
    var months = {};
    state.wapda.forEach(function (r) { months[r.month] = true; });
    var keys = Object.keys(months).sort();
    if (!keys.length) return null;
    keys.forEach(function (k) { var m = supplyMixFor(k); if (m) { w += m.wapda; g += m.gen; have = true; } });
  }
  var total = w + g;
  if (!have || total <= 0) return null;
  return { wapda: round2(w), gen: round2(g), total: round2(total),
    wapdaPct: Math.round(w / total * 1000) / 10, genPct: Math.round(g / total * 1000) / 10 };
}

/* Years that have data (bills, WAPDA or generator records), plus the
   current year ±1 so any nearby year is always pickable. */
function dataYears() {
  var ys = {};
  state.bills.forEach(function (b) { ys[b.month.slice(0, 4)] = true; });
  state.wapda.forEach(function (w) { ys[w.month.slice(0, 4)] = true; });
  state.generator.forEach(function (g) { ys[g.month.slice(0, 4)] = true; });
  var cy = Number(currentMonthKey().slice(0, 4));
  [cy - 1, cy, cy + 1].forEach(function (y) { ys[String(y)] = true; });
  return Object.keys(ys).sort();
}

/* Compact date picker: one Month select (All months + Jan..Dec) and one
   Year select. The pair replaces the old 25-row month list — both lists
   stay short on any screen. A picker's value is "all" or "YYYY-MM". */
var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function fillMonthPicker(monthSel, yearSel) {
  var mSel = $(monthSel), ySel = $(yearSel);
  if (!mSel || !ySel) return;
  var curKey = pickerKey(monthSel, yearSel);
  var html = '<option value="all">All months</option>';
  MONTH_NAMES.forEach(function (name, i) {
    html += '<option value="' + String(i + 1).padStart(2, "0") + '">' + name + '</option>';
  });
  mSel.innerHTML = html;
  ySel.innerHTML = dataYears().map(function (y) { return '<option value="' + y + '">' + y + '</option>'; }).join("");
  setPicker(monthSel, yearSel, curKey);
}

function setPicker(monthSel, yearSel, key) {
  var mSel = $(monthSel), ySel = $(yearSel);
  if (!mSel || !ySel) return;
  if (!key || key === "all") {
    mSel.value = "all";
  } else {
    mSel.value = key.slice(5, 7);
    if (!mSel.value) mSel.value = "01";
    ySel.value = key.slice(0, 4);
    if (!ySel.value) ySel.value = currentMonthKey().slice(0, 4);
  }
  ySel.disabled = (mSel.value === "all"); // year is meaningless for All months
}

function pickerKey(monthSel, yearSel) {
  var mSel = $(monthSel), ySel = $(yearSel);
  if (!mSel || !ySel) return currentMonthKey();
  if (mSel.value === "all") return "all";
  var m = mSel.value || currentMonthKey().slice(5, 7);
  var y = ySel.value || currentMonthKey().slice(0, 4);
  return y + "-" + m;
}

/* Skeleton shimmer for the Dashboard while the first cloud sync runs.
   renderDashboard() overwrites these containers, so any render clears it. */
function showDashboardSkeleton() {
  var sk = '<div class="stat skel"><div class="skel-bar"></div><div class="skel-bar big"></div></div>';
  $("dashCards").innerHTML = sk + sk + sk + sk + sk + sk;
  $("dashMix").innerHTML = "";
  $("dashTrend").innerHTML = "";
  $("dashBills").innerHTML = '<div class="card"><div class="skel-bar" style="width:40%"></div><div class="skel-bar big" style="margin-top:10px"></div><div class="skel-bar" style="margin-top:8px"></div><div class="skel-bar" style="margin-top:8px;width:80%"></div></div>';
}

function renderDashboard() {
  fillMonthPicker("dashMonth", "dashYear");
  var mk = pickerKey("dashMonth", "dashYear");
  var isAll = mk === "all";
  var bills = isAll ? state.bills.slice() : monthBills(mk);
  var totalUnits = bills.reduce(function (s, b) { return s + (Number(b.totalUnits) || 0); }, 0);
  var totalCost = bills.reduce(function (s, b) { return s + (Number(b.total) || 0); }, 0);
  var pendingAmt = bills.reduce(function (s, b) { return s + Math.max(0, (Number(b.total) || 0) - (Number(b.amountPaid) || 0)); }, 0);
  var genHours = isAll
    ? state.generator.reduce(function (s, g) { return s + (Number(g.hours) || 0); }, 0)
    : (function () { var gen = genRecordFor(mk); return gen ? Number(gen.hours) : 0; })();
  /* Stat cards: label + value only — no subtitle text (neat, clean). */
  $("dashCards").innerHTML =
    statCard("Total customers", state.customers.length, "") +
    statCard("Units", fmtNum(totalUnits, 2), "") +
    statCard("Total cost", fmt(totalCost), "") +
    statCard("Bills generated", bills.length, "") +
    statCard("Pending amount", fmt(pendingAmt), "") +
    statCard("Generator hours", fmtNum(genHours, 1) + " hrs", "");
  /* Supply mix strip: "All months" aggregates every month; a single month
     shows that month when it has data, otherwise the latest month that
     has data (the title names the month actually shown). Hidden only when
     no month has data at all. */
  var mix, mixMonth = mk, mixTag = "";
  if (isAll) { mix = supplyMixAll(); mixTag = "all months"; }
  else {
    mix = supplyMixFor(mk);
    if (!mix) {
      var latest = latestMonthWithMixData();
      if (latest && latest !== mk) { mix = supplyMixFor(latest); mixMonth = latest; mixTag = "latest month"; }
    }
  }
  var mx = $("dashMix");
  if (!mix) { mx.innerHTML = ""; }
  else {
    mx.innerHTML = '<div class="card"><div class="mix-head"><h3>Supply mix' + (mixMonth !== mk ? ' — ' + esc(monthLabel(mixMonth)) : '') + '</h3>' +
      (mixTag ? '<span class="mix-tag">' + mixTag + '</span>' : '') + '</div>' +
      '<div class="mix-bar"><div class="mix-wapda" style="width:' + mix.wapdaPct + '%">' + (mix.wapdaPct >= 10 ? '<span>' + mix.wapdaPct + '%</span>' : '') + '</div><div class="mix-gen" style="width:' + mix.genPct + '%">' + (mix.genPct >= 10 ? '<span>' + mix.genPct + '%</span>' : '') + '</div></div>' +
      '<div class="mix-legend"><span><span class="mix-dot" style="background:var(--navy)"></span>WAPDA <b>' + fmtNum(mix.wapda, 2) + ' units</b> · ' + mix.wapdaPct + '%</span>' +
      '<span><span class="mix-dot" style="background:var(--amber)"></span>Generator <b>' + fmtNum(mix.gen, 2) + ' units</b> · ' + mix.genPct + '%</span></div></div>';
  }
  /* Monthly cost trend chart (all months with bills — not month-scoped, so
     it also shows when the selected month has no bills yet). */
  var tr = monthlyTrend();
  var tx = $("dashTrend");
  if (!tr.length) { tx.innerHTML = ""; }
  else {
    var max = Math.max.apply(null, tr.map(function (t) { return t.total; }));
    tx.innerHTML = '<div class="card trend-card"><h3>Monthly cost trend</h3><div class="trend-bars">' +
      tr.map(function (t, i) {
        var h = max > 0 ? Math.max(6, Math.round(t.total / max * 100)) : 0;
        var ci = "c" + (i % 6);
        return '<div class="trend-col"><span class="trend-val ' + ci + '">' + fmtRs0(t.total) + '</span>' +
          '<div class="trend-track"><div class="trend-bar ' + ci + '" style="height:' + h + '%"></div></div>' +
          '<span class="trend-lab">' + esc(shortMonthLabel(t.month)) + '</span>' +
          '<span class="trend-units">' + fmtNum(t.units, 0) + ' units</span></div>';
      }).join("") + "</div></div>";
  }
  /* ALL bills (every month, newest first) as clean two-line rows:
     bill no. + customer · month on the left, amount + status on the right.
     Tapping a row opens the bill. */
  var db = $("dashBills");
  var allBills = state.bills.slice().sort(function (a, b) { return (b.month + (b.billNo || "")).localeCompare(a.month + (a.billNo || "")); });
  if (!allBills.length) {
    db.innerHTML = '<div class="card"><h3>Bills</h3><p class="empty">No bills yet.</p></div>';
  } else {
    db.innerHTML = '<div class="card bill-list-card"><h3>Bills</h3><div class="bill-list">' +
      allBills.map(function (b) {
        var c = customerById(b.customerId);
        return '<div class="bill-row" data-view-bill="' + b.id + '">' +
          '<div class="bill-main"><span class="bill-no">' + esc(b.billNo) + '</span>' + (b.estimated ? ' <span class="badge grey">Est.</span>' : "") +
          '<div class="bill-sub">' + esc(c ? c.name : "—") + ' · ' + esc(monthLabel(b.month)) + '</div></div>' +
          '<div class="bill-side"><span class="bill-amt">' + fmt(b.total) + '</span>' + statusBadge(b.status) + '</div></div>';
      }).join("") + "</div></div>";
  }
  labelTableCells();
}
function statCard(label, value, sub) {
  return '<div class="stat"><div class="label">' + esc(label) + '</div><div class="value">' + esc(value) + '</div>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : "") + '</div>';
}
/* Bills list: clean two-line rows (bill no. + customer · month · units on the
   left, total + paid-when-any + status on the right) with a compact actions
   row. Tapping a row opens the bill. Paid is shown only when > 0. */
function billsList(bills) {
  var rows = bills.slice().sort(function (a, b) { return (b.month + (b.billNo || "")).localeCompare(a.month + (a.billNo || "")); });
  return '<div class="bill-list">' + rows.map(function (b) {
    var c = customerById(b.customerId);
    var paid = Number(b.amountPaid) || 0;
    return '<div class="bill-item"><div class="bill-row" data-view-bill="' + b.id + '">' +
      '<div class="bill-main"><span class="bill-no">' + esc(b.billNo) + '</span>' + (b.estimated ? ' <span class="badge grey">Est.</span>' : "") +
      '<div class="bill-sub">' + esc(c ? c.name : "—") + ' · ' + esc(monthLabel(b.month)) + ' · ' + fmtNum(b.totalUnits, 2) + ' units</div></div>' +
      '<div class="bill-side"><span class="bill-amt">' + fmt(b.total) + '</span>' +
      (paid > 0 ? '<span class="bill-paid">Paid ' + fmt(paid) + '</span>' : "") +
      statusBadge(b.status) + '</div></div>' +
      '<div class="bill-actions"><button class="btn small" data-view-bill="' + b.id + '" type="button">View</button> ' +
      '<button class="btn small" data-edit-bill="' + b.id + '" type="button">Edit</button> ' +
      (b.status !== "paid" ? '<button class="btn small" data-pay-bill="' + b.id + '" type="button">Pay</button> ' : "") +
      '<button class="btn small danger" data-del-bill="' + b.id + '" type="button">Delete</button></div></div>';
  }).join("") + "</div>";
}

/* ---- Customers ---- */
/* Customers list: clean two-line rows (name + balance on the right;
   meter · company · contact below; custom rate + install date only when
   set). Rows are not tappable — Edit / Delete are the actions. */
function customersList(list) {
  return '<div class="rec-list">' + list.map(function (c) {
    var sub = [c.meterNo, c.company, c.contact].filter(function (x) { return x; }).join(" · ");
    var rate = c.customRate != null ? '<span class="bill-paid">Rate ' + fmt(c.customRate) + '/unit</span>' : "";
    var inst = c.installDate ? '<span class="bill-paid">Installed ' + esc(shortDate(c.installDate)) + '</span>' : "";
    return '<div class="bill-item"><div class="bill-row static">' +
      '<div class="bill-main"><span class="bill-no rec-title">' + esc(c.name) + '</span>' +
      '<div class="bill-sub wrap">' + esc(sub) + '</div></div>' +
      '<div class="bill-side"><span class="bill-amt">' + fmt(customerBalance(c.id)) + '</span>' + rate + inst + '</div></div>' +
      '<div class="bill-actions"><button class="btn small" data-edit-cust="' + c.id + '" type="button">Edit</button> ' +
      '<button class="btn small danger" data-del-cust="' + c.id + '" type="button">Delete</button></div></div>';
  }).join("") + "</div>";
}
function renderCustomers() {
  var q = ($("custSearch").value || "").toLowerCase();
  var list = state.customers.filter(function (c) {
    return !q || (c.name + " " + (c.company || "") + " " + c.meterNo + " " + (c.contact || "")).toLowerCase().includes(q);
  }).sort(function (a, b) { return a.name.localeCompare(b.name); });
  $("custList").innerHTML = list.length ? customersList(list) :
    '<p class="empty">No customers yet. Add your first customer above.</p>';
  fillCustomerSelects();
  labelTableCells();
}
function fillCustomerSelects() {
  var opts = state.customers.slice().sort(function (a, b) { return a.name.localeCompare(b.name); })
    .map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + " — " + esc(c.meterNo) + "</option>"; }).join("");
  ["wapdaCustomer", "billCustomer"].forEach(function (id) {
    var el = $(id); if (el) el.innerHTML = opts || '<option value="">(no customers yet)</option>';
  });
  var bf = $("billFilterCustomer");
  if (bf) bf.innerHTML = '<option value="">All customers</option>' + opts;
}

/* ---- WAPDA ---- */
/* WAPDA list: clean rows (month + cost on the right; customer · units @ rate
   below; readings + daily average + next-month estimate on a detail line —
   nothing from the old table is dropped). Rows are not tappable. */
function wapdaList(list) {
  return '<div class="rec-list">' + list.map(function (w) {
    var c = computeWapda(w.prevReading, w.currReading, w.rate, w.installDate, w.readingDate);
    var cust = customerById(w.customerId);
    var detail = ["Prev " + fmtNum(w.prevReading) + " → Curr " + fmtNum(w.currReading)];
    if (c.dailyAvg != null) detail.push(fmtNum(c.dailyAvg) + "/day");
    if (c.nextEstimate != null) detail.push("Next-mo est. " + fmtNum(c.nextEstimate) + " units");
    return '<div class="bill-item"><div class="bill-row static">' +
      '<div class="bill-main"><span class="bill-no">' + esc(monthLabel(w.month)) + '</span>' + (w.estimated ? ' <span class="badge grey">Est.</span>' : "") +
      '<div class="bill-sub wrap">' + esc(cust ? cust.name : "—") + ' · ' + fmtNum(c.units) + ' units @ ' + fmt(w.rate) + '</div>' +
      '<div class="bill-sub wrap">' + esc(detail.join(" · ")) + '</div></div>' +
      '<div class="bill-side"><span class="bill-amt">' + fmt(c.cost) + '</span></div></div>' +
      '<div class="bill-actions"><button class="btn small" data-edit-wapda="' + w.id + '" type="button">Edit</button> ' +
      '<button class="btn small danger" data-del-wapda="' + w.id + '" type="button">Delete</button></div></div>';
  }).join("") + "</div>";
}
function renderWapda() {
  var fm = $("wapdaFilterMonth").value;
  var list = state.wapda.filter(function (w) { return !fm || w.month === fm; })
    .sort(function (a, b) { return (b.month + (b.customerId || "")).localeCompare(a.month + (a.customerId || "")); });
  $("wapdaList").innerHTML = list.length ? wapdaList(list) :
    '<p class="empty">No WAPDA records yet.</p>';
  labelTableCells();
}

/* ---- Generator ---- */
/* Generator list: clean rows (month + cost/unit on the right; hours · kWh ·
   fuel · diesel cost below; note only when present). Rows are not tappable. */
function generatorList(list) {
  return '<div class="rec-list">' + list.map(function (g) {
    var cpu = generatorCostPerUnit(g.dieselCost, g.kwh);
    return '<div class="bill-item"><div class="bill-row static">' +
      '<div class="bill-main"><span class="bill-no">' + esc(monthLabel(g.month)) + '</span>' +
      '<div class="bill-sub wrap">' + fmtNum(g.hours, 1) + ' hrs · ' + fmtNum(g.kwh, 0) + ' kWh' + (g.fuelLiters != null ? ' · ' + fmtNum(g.fuelLiters, 0) + ' L' : "") + ' · Diesel ' + fmt(g.dieselCost) + '</div>' +
      (g.note ? '<div class="bill-sub wrap">' + esc(g.note) + '</div>' : "") + '</div>' +
      '<div class="bill-side"><span class="bill-amt">' + fmt(cpu) + '/unit</span></div></div>' +
      '<div class="bill-actions"><button class="btn small" data-edit-gen="' + g.id + '" type="button">Edit</button> ' +
      '<button class="btn small danger" data-del-gen="' + g.id + '" type="button">Delete</button></div></div>';
  }).join("") + "</div>";
}
function renderGenerator() {
  var list = state.generator.slice().sort(function (a, b) { return b.month.localeCompare(a.month); });
  $("genList").innerHTML = list.length ? generatorList(list) :
    '<p class="empty">No generator records yet. Add one per month.</p>';
  labelTableCells();
}

/* ---- Bills ---- */
function renderBills() {
  var fm = $("billFilterMonth").value, fc = $("billFilterCustomer").value;
  var list = state.bills.filter(function (b) { return (!fm || b.month === fm) && (!fc || b.customerId === fc); });
  $("billList").innerHTML = list.length ? billsList(list) : '<p class="empty">No bills yet. Create your first dynamic bill above.</p>';
  labelTableCells();
}

/* ================= BILL FORM LIVE CALCULATION ================= */
function readBillFormCalc() {
  var month = $("billMonth").value;
  if (!month) return null;
  var p = month.split("-");
  var custId = $("billCustomer").value;
  var cust = customerById(custId);
  var wapdaRate = Number($("billWapdaRate").value);
  if (!wapdaRate && cust && cust.customRate != null) wapdaRate = cust.customRate;
  var genRate = Number($("billGenRate").value);
  if (!genRate) {
    /* Inline generator figures win over the stored record: if the user
       typed this month's kWh + diesel cost here, the cost/unit comes
       from those numbers (and updates the live preview as they type). */
    var inlineKwh = $("billGenKwh").value, inlineCost = $("billGenCost").value;
    if (inlineKwh !== "" && inlineCost !== "") genRate = generatorCostPerUnit(Number(inlineCost), Number(inlineKwh));
    else { var g = genRecordFor(month); if (g) genRate = generatorCostPerUnit(g.dieselCost, g.kwh); }
  }
  var override = $("billOverride").checked ? Number($("billOverrideRate").value) : null;
  var prevBal = customerBalance(custId, $("billId").value || null);
  return computeBill({
    prevReading: $("billPrev").value, currReading: $("billCurr").value,
    periodStart: $("billPeriodStart").value, periodEnd: $("billPeriodEnd").value,
    year: Number(p[0]), month: Number(p[1]),
    genHours: $("billGenHours").value, genRate: genRate, wapdaRate: wapdaRate,
    overrideRate: override, otherCharges: $("billOther").value, prevBalance: prevBal
  });
}
function updateBillCalc() {
  var box = $("billCalc");
  if ($("billForm").hidden) { box.innerHTML = ""; return; }
  if (!$("billPeriodStart").value || !$("billPeriodEnd").value || $("billPrev").value === "" || $("billCurr").value === "" || !$("billMonth").value) {
    box.innerHTML = "<p>Fill in the billing month, reading period and readings to see the live projection.</p>"; return;
  }
  var c = readBillFormCalc();
  if (!c || c.periodDays <= 0 || Number($("billCurr").value) < Number($("billPrev").value)) {
    box.innerHTML = '<p class="msg err">Check the readings and period dates: current reading must be at least the previous reading, and the period end must be on/after the start.</p>'; return;
  }
  box.innerHTML = "<table><tbody>" +
    calcRow("Units in period (" + fmtNum(c.units, 1) + " over " + c.periodDays + " days)", fmtNum(c.dailyAvg, 2) + " / day") +
    calcRow("Projected full month (" + c.monthDays + " days)", fmtNum(c.totalUnits, 2) + " units") +
    calcRow("Generator share (" + fmtNum($("billGenHours").value || 0, 1) + " hrs of " + (c.monthDays * 24) + " hrs)", fmtNum(c.genSharePct, 2) + "%") +
    calcRow("Generator units × " + fmt(c.genRate), fmt(c.genAmount)) +
    calcRow("WAPDA units × " + fmt(c.wapdaRate), fmt(c.wapdaAmount)) +
    calcRow("Electricity charges", fmt(c.electricity)) +
    calcRow("Other charges", fmt(c.otherCharges)) +
    calcRow("Previous balance", fmt(c.prevBalance)) +
    '<tr class="total"><td>Total payable</td><td>' + fmt(c.total) + "</td></tr>" +
    calcRow("Blended rate", fmt(c.blendedRate) + " / unit") +
    (c.overrideRate ? calcRow("Manual combined-rate override applied", fmt(c.overrideRate) + " / unit") : "") +
    "</tbody></table>";
}
function calcRow(label, value) { return "<tr><td>" + esc(label) + "</td><td>" + esc(value) + "</td></tr>"; }

/* ================= BILL VIEW / PRINT / PDF ================= */
var currentBillId = null;
/* Blended rate for a bill: prefer the stored value, fall back to
   electricity / units (covers bills saved before the mapping existed). */
function billBlendedRate(b) {
  if (b.blendedRate != null && isFinite(Number(b.blendedRate))) return Number(b.blendedRate);
  var elec = (b.electricity != null && isFinite(Number(b.electricity))) ? Number(b.electricity) : Number(b.wapdaAmount) + Number(b.genAmount);
  var u = Number(b.totalUnits) || 0;
  return u > 0 ? round2(elec / u) : 0;
}
/* Amount in words (PKR). Callers pass a whole-rupee total (see billHtml /
   drawBillPdf), so the words never carry paise — e.g. "Rupees Nineteen
   Thousand Seven Hundred Eighty-Four Only". The paise branch below stays
   for completeness if a decimal is ever passed directly. */
function amountInWords(n) {
  var ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  var tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  function under1000(x) {
    var s = "", h = Math.floor(x / 100);
    if (h) s += ones[h] + " Hundred";
    var r = x % 100;
    if (r) { if (s) s += " "; s += r < 20 ? ones[r] : tens[Math.floor(r / 10)] + (r % 10 ? "-" + ones[r % 10] : ""); }
    return s;
  }
  function words(x) {
    if (x === 0) return "Zero";
    var parts = [], c = Math.floor(x / 10000000);
    if (c) { parts.push(under1000(c) + " Crore"); x %= 10000000; }
    var l = Math.floor(x / 100000);
    if (l) { parts.push(under1000(l) + " Lakh"); x %= 100000; }
    var t = Math.floor(x / 1000);
    if (t) { parts.push(under1000(t) + " Thousand"); x %= 1000; }
    if (x) parts.push(under1000(x));
    return parts.join(" ");
  }
  var num = Math.round(Number(n || 0) * 100) / 100;
  var rupees = Math.floor(num), paise = Math.round((num - rupees) * 100);
  var out = "Rupees " + words(rupees);
  if (paise) out += " and Paise " + words(paise);
  return out + " Only";
}
function billHtml(b) {
  var c = customerById(b.customerId) || { name: "—", meterNo: "—", address: "" };
  var due = round2(Number(b.total) - Number(b.amountPaid));
  var rows =
    billRow("Generator hours run", fmtNum(b.genHours, 1) + " hrs", "") +
    billRow("Generator units", fmtNum(b.genUnits, 2) + " units", fmtRs0(b.genAmount)) +
    billRow("Cost per generator unit", fmtRs0(b.genRate), "") +
    billRow("WAPDA units", fmtNum(b.wapdaUnits, 2) + " units", fmtRs0(b.wapdaAmount)) +
    billRow("WAPDA rate", fmtRs0(b.wapdaRate) + " / unit", "") +
    billRow("Total units", fmtNum(b.totalUnits, 2) + " units", "—") +
    billRow("Other charges", "", fmtRs0(b.otherCharges)) +
    billRow("Previous balance", "", fmtRs0(b.prevBalance)) +
    billRow("Amount paid", "", "− " + fmtRs0(b.amountPaid));
  var st = billStatus(b);
  return '<div class="bill-head"><div class="co">FUTURE FASHION PVT LTD</div><div class="city">Lahore</div>' +
    '<div class="title">ELECTRICITY BILL</div>' + (b.estimated ? '<div class="est">ESTIMATED BILL</div>' : "") + "</div>" +
    '<div class="bill-meta">' +
    "<div><b>Billing month:</b> " + esc(monthLabel(b.month)) + "</div>" +
    '<div class="r"><b>Bill No.:</b> ' + esc(b.billNo) + "</div>" +
    "<div><b>Customer:</b> " + esc(c.name) + "</div>" +
    '<div class="r"><b>Sub-meter No.:</b> ' + esc(c.meterNo) + "</div>" +
    "<div><b>Issue date:</b> " + esc(b.issueDate || "—") + "</div>" +
    '<div class="r"><b>Payment status:</b> ' + esc(st.toUpperCase()) + "</div>" +
    (c.address ? "<div><b>Address:</b> " + esc(c.address) + "</div>" : "") +
    "</div>" +
    '<table class="bill-table"><thead><tr><th>Description</th><th class="num">Detail</th><th class="num">Amount (Rs)</th></tr></thead><tbody>' +
    rows +
    '<tr class="grand"><td colspan="2">TOTAL PAYABLE</td><td class="num">' + fmtRs0(due) + "</td></tr>" +
    "</tbody></table>" +
    '<div class="bill-stamp-row"><span class="bill-stamp ' + esc(st) + '">' + esc(st.toUpperCase()) + "</span></div>" +
    '<div class="bill-words"><b>Amount in words:</b> ' + esc(amountInWords(Math.round(due))) + "</div>" +
    '<div class="bill-foot"><span>Previous reading: ' + fmtNum(b.prevReading, 1) + ' &nbsp;·&nbsp; Current reading: ' + fmtNum(b.currReading, 1) +
    '</span><span>Blended rate: ' + fmtRs0(billBlendedRate(b)) + " / unit</span></div>";
}
function billRow(desc, detail, amount) {
  return "<tr><td>" + esc(desc) + '</td><td class="num">' + esc(detail) + '</td><td class="num">' + esc(amount) + "</td></tr>";
}
function openBill(id) {
  var b = billById(id); if (!b) return;
  currentBillId = id;
  $("billPrint").innerHTML = billHtml(b);
  $("billModal").hidden = false;
}
function closeBill() { $("billModal").hidden = true; currentBillId = null; }
function downloadBillPdf() {
  var b = billById(currentBillId); if (!b) return;
  loadJsPdf().then(function () { drawBillPdf(b); }).catch(function () {
    alert("PDF library did not load (check internet). Use Print instead — save as PDF from the print dialog.");
  });
}
function drawBillPdf(b) {
  var c = customerById(b.customerId) || { name: "—", meterNo: "—", address: "" };
  if (!window.jspdf || !window.jspdf.jsPDF) { alert("PDF library did not load. Use Print instead (save as PDF from the print dialog)."); return; }
  var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
  var W = 210, x = 15, y = 16;
  doc.setFont("helvetica", "bold"); doc.setFontSize(17);
  doc.text("FUTURE FASHION PVT LTD", W / 2, y, { align: "center" });
  y += 6; doc.setFontSize(10); doc.setFont("helvetica", "normal");
  doc.text("Lahore", W / 2, y, { align: "center" });
  y += 8; doc.setFontSize(14); doc.setFont("helvetica", "bold");
  doc.text("ELECTRICITY BILL", W / 2, y, { align: "center" });
  y += 4; doc.setLineWidth(0.6); doc.line(x, y, W - x, y); y += 8;
  if (b.estimated) { doc.setFontSize(10); doc.setFont("helvetica", "bold"); doc.setTextColor(180, 83, 9); doc.text("ESTIMATED BILL", W / 2, y, { align: "center" }); doc.setTextColor(0, 0, 0); y += 7; }
  doc.setFontSize(10); doc.setFont("helvetica", "normal");
  var left = [["Billing month:", monthLabel(b.month)], ["Customer:", c.name], ["Issue date:", b.issueDate || "—"]];
  var right = [["Bill No.:", b.billNo], ["Sub-meter No.:", c.meterNo], ["Payment status:", billStatus(b).toUpperCase()]];
  left.forEach(function (r, i) { doc.text(r[0], x, y + i * 6); doc.setFont("helvetica", "bold"); doc.text(String(r[1]), x + 32, y + i * 6); doc.setFont("helvetica", "normal"); });
  right.forEach(function (r, i) { doc.text(r[0], 118, y + i * 6); doc.setFont("helvetica", "bold"); doc.text(String(r[1]), 150, y + i * 6); doc.setFont("helvetica", "normal"); });
  y += 22;
  var due = round2(Number(b.total) - Number(b.amountPaid));
  var lines = [
    ["Generator hours run", fmtNum(b.genHours, 1) + " hrs", ""],
    ["Generator units", fmtNum(b.genUnits, 2) + " units", fmtRs0(b.genAmount)],
    ["Cost per generator unit", fmtRs0(b.genRate), ""],
    ["WAPDA units", fmtNum(b.wapdaUnits, 2) + " units", fmtRs0(b.wapdaAmount)],
    ["WAPDA rate", fmtRs0(b.wapdaRate) + " / unit", ""],
    ["Total units", fmtNum(b.totalUnits, 2) + " units", "—"],
    ["Other charges", "", fmtRs0(b.otherCharges)],
    ["Previous balance", "", fmtRs0(b.prevBalance)],
    ["Amount paid", "", "- " + fmtRs0(b.amountPaid)],
    ["TOTAL PAYABLE", "", fmtRs0(due)]
  ];
  doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text("Description", x, y); doc.text("Detail", 128, y, { align: "right" }); doc.text("Amount (Rs)", W - x, y, { align: "right" });
  y += 2; doc.line(x, y, W - x, y); y += 6; doc.setFont("helvetica", "normal");
  lines.forEach(function (ln, i) {
    var bold = i === lines.length - 1;
    if (bold) doc.setFont("helvetica", "bold");
    doc.text(ln[0], x, y); doc.text(ln[1], 128, y, { align: "right" }); doc.text(ln[2], W - x, y, { align: "right" });
    y += 6; if (bold) doc.setFont("helvetica", "normal");
  });
  y += 4; doc.setFontSize(9); doc.setTextColor(100);
  doc.text("Previous reading: " + fmtNum(b.prevReading, 1) + "   |   Current reading: " + fmtNum(b.currReading, 1), x, y);
  y += 6; doc.text("Blended rate: " + fmtRs0(billBlendedRate(b)) + " / unit", x, y);
  y += 8; doc.setFontSize(9); doc.setTextColor(15, 23, 42);
  var wordsLines = doc.splitTextToSize("Amount in words: " + amountInWords(Math.round(due)), W - 2 * x);
  doc.text(wordsLines, x, y); y += 6 * wordsLines.length;
  var st = billStatus(b).toUpperCase();
  var stampColor = st === "PAID" ? [21, 128, 61] : (st === "PARTIAL" ? [180, 83, 9] : [185, 28, 28]);
  y += 4; doc.setDrawColor(stampColor[0], stampColor[1], stampColor[2]); doc.setTextColor(stampColor[0], stampColor[1], stampColor[2]);
  doc.setLineWidth(0.7); doc.roundedRect(W - x - 38, y, 38, 10, 2, 2);
  doc.setFont("helvetica", "bold"); doc.setFontSize(11);
  doc.text(st, W - x - 19, y + 7, { align: "center" });
  doc.save(b.billNo + ".pdf");
}

/* ================= REPORTS + CSV ================= */
var lastReport = { name: "report", headers: [], rows: [] };
function runReport() {
  fillMonthPicker("repMonth", "repYear");
  var kind = $("repKind").value, mk = pickerKey("repMonth", "repYear");
  var isAll = mk === "all", monthName = isAll ? "All months" : monthLabel(mk);
  var out = $("repOut"), headers = [], rows = [], title = "";
  if (kind === "customer") {
    title = "Customer-wise bills — " + monthName;
    headers = ["Customer", "Meter No.", "Bill No.", "Units", "WAPDA (Rs)", "Generator (Rs)", "Total (Rs)", "Paid (Rs)", "Status"];
    rows = (isAll ? state.bills.slice() : monthBills(mk)).map(function (b) { var c = customerById(b.customerId) || {}; return [c.name || "?", c.meterNo || "", b.billNo, fmtNum(b.totalUnits, 2), fmtNum(b.wapdaAmount), fmtNum(b.genAmount), fmtNum(b.total), fmtNum(b.amountPaid), b.status]; });
  } else if (kind === "monthly") {
    title = "Monthly consumption";
    headers = ["Month", "Bills", "Units", "WAPDA units", "Generator units", "Total cost (Rs)"];
    var months = Array.from(new Set(state.bills.map(function (b) { return b.month; }))).sort();
    rows = months.map(function (m) { var bs = monthBills(m); return [monthLabel(m), bs.length, fmtNum(bs.reduce(function (s, b) { return s + Number(b.totalUnits); }, 0), 2), fmtNum(bs.reduce(function (s, b) { return s + Number(b.wapdaUnits); }, 0), 2), fmtNum(bs.reduce(function (s, b) { return s + Number(b.genUnits); }, 0), 2), fmtNum(bs.reduce(function (s, b) { return s + Number(b.total); }, 0))]; });
  } else if (kind === "wapda") {
    title = "WAPDA cost — " + monthName;
    headers = ["Customer", "Month", "Units", "Rate (Rs)", "Cost (Rs)"];
    rows = state.wapda.filter(function (w) { return isAll || w.month === mk; }).map(function (w) { var c = computeWapda(w.prevReading, w.currReading, w.rate, w.installDate, w.readingDate); var cust = customerById(w.customerId) || {}; return [cust.name || "?", monthLabel(w.month), fmtNum(c.units), fmtNum(w.rate), fmtNum(c.cost)]; });
    (isAll ? state.bills.slice() : monthBills(mk)).forEach(function (b) { var cust = customerById(b.customerId) || {}; rows.push([cust.name || "?", monthLabel(b.month) + " (bill " + b.billNo + ")", fmtNum(b.wapdaUnits, 2), fmtNum(b.wapdaRate), fmtNum(b.wapdaAmount)]); });
  } else if (kind === "generator") {
    title = "Generator cost — " + monthName;
    headers = ["Month", "Hours", "kWh", "Fuel (L)", "Diesel cost (Rs)", "Cost/unit (Rs)"];
    rows = state.generator.filter(function (g) { return isAll || g.month === mk; }).map(function (g) { return [monthLabel(g.month), fmtNum(g.hours, 1), fmtNum(g.kwh, 0), g.fuelLiters != null ? fmtNum(g.fuelLiters, 0) : "", fmtNum(g.dieselCost), fmtNum(generatorCostPerUnit(g.dieselCost, g.kwh))]; });
  } else if (kind === "payments") {
    title = "Payment history";
    headers = ["Date", "Bill No.", "Customer", "Method", "Amount (Rs)", "Note"];
    rows = state.payments.slice().sort(function (a, b) { return (b.date || "").localeCompare(a.date || ""); }).map(function (p) { var b = billById(p.billId); var cust = b ? customerById(b.customerId) : null; return [p.date || "", b ? b.billNo : "?", cust ? cust.name : "?", p.method || "", fmtNum(p.amount), p.note || ""]; });
  } else if (kind === "outstanding") {
    title = "Outstanding bills";
    headers = ["Bill No.", "Month", "Customer", "Total (Rs)", "Paid (Rs)", "Outstanding (Rs)", "Status"];
    rows = state.bills.filter(function (b) { return b.status !== "paid"; }).map(function (b) { var cust = customerById(b.customerId) || {}; return [b.billNo, monthLabel(b.month), cust.name || "?", fmtNum(b.total), fmtNum(b.amountPaid), fmtNum(round2(Number(b.total) - Number(b.amountPaid))), b.status]; });
  } else if (kind === "comparison") {
    title = "Monthly cost comparison";
    headers = ["Month", "WAPDA cost (Rs)", "Generator cost (Rs)", "Electricity (Rs)", "Other (Rs)", "Total (Rs)", "Blended (Rs/unit)"];
    var months2 = Array.from(new Set(state.bills.map(function (b) { return b.month; }))).sort();
    rows = months2.map(function (m) { var bs = monthBills(m); var w = bs.reduce(function (s, b) { return s + Number(b.wapdaAmount); }, 0), g = bs.reduce(function (s, b) { return s + Number(b.genAmount); }, 0), e = bs.reduce(function (s, b) { return s + Number(b.electricity == null ? Number(b.wapdaAmount) + Number(b.genAmount) : b.electricity); }, 0), o = bs.reduce(function (s, b) { return s + Number(b.otherCharges); }, 0), t = bs.reduce(function (s, b) { return s + Number(b.total); }, 0), u = bs.reduce(function (s, b) { return s + Number(b.totalUnits); }, 0); return [monthLabel(m), fmtNum(w), fmtNum(g), fmtNum(e), fmtNum(o), fmtNum(t), u > 0 ? fmtNum(e / u) : "—"]; });
  }
  lastReport = { name: title.replace(/[^A-Za-z0-9]+/g, "_").toLowerCase(), headers: headers, rows: rows };
  /* Empty state: for month-scoped reports, point at the latest month that
     actually has bills, so an empty month never looks like missing data. */
  var monthScoped = (kind === "customer" || kind === "wapda" || kind === "generator");
  var monthsWithBills = Array.from(new Set(state.bills.map(function (b) { return b.month; }))).sort();
  var latest = monthsWithBills.length ? monthsWithBills[monthsWithBills.length - 1] : null;
  var emptyHtml = '<p class="empty">No data for this report yet.</p>';
  if (!rows.length && monthScoped && !isAll && latest && latest !== mk) {
    emptyHtml = '<p class="empty">No data for this report in ' + esc(monthLabel(mk)) + '.</p>' +
      '<p class="empty-hint">Tip: ' + esc(monthLabel(latest)) + ' has bills on record — try that month.</p>' +
      '<p class="empty-action"><button class="btn" data-goto-month="' + latest + '">View ' + esc(monthLabel(latest)) + '</button></p>';
  }
  out.innerHTML = "<h3>" + esc(title) + "</h3>" + (rows.length ?
    '<p class="rep-meta">' + rows.length + (rows.length === 1 ? " row" : " rows") + '</p>' +
    '<table class="data"><thead><tr>' + headers.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
    rows.map(function (r) { return "<tr>" + r.map(function (cell, i) { return '<td class="' + (i > 0 && /Rs|Units|Cost|Amount|Outstanding|Total|Blended|Hours|kWh|Fuel/.test(headers[i]) ? "num" : "") + '">' + esc(cell) + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table>" :
    emptyHtml);
  labelTableCells();
}
/* NOTE: CSV export, backup and restore live in export-utils.js, loaded
   lazily on first use (see loadExportUtils) — not in the initial bundle. */
function renderAll() { renderDashboard(); renderCustomers(); renderWapda(); renderGenerator(); renderBills(); runReport(); }

/* ================= EVENT WIRING + INIT (browser only) ================= */
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", init);

  /* ---- PWA: service worker (offline app shell) + install prompt ----
     The service worker only caches same-origin shell files; Supabase
     traffic and config.js are network-first, so cloud sync and a fresh
     config always win. Local data lives in localStorage (LS_KEY) and
     survives reloads with or without the worker. */
  var deferredInstallPrompt = null;
  function setupPwa() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", function () {
        navigator.serviceWorker.register("/sw.js").catch(function () { /* offline-first is best-effort */ });
      });
    }
    var btn = $("installBtn");
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault(); // show our own Install button instead of the mini-infobar
      deferredInstallPrompt = e;
      if (btn) btn.hidden = false;
    });
    window.addEventListener("appinstalled", function () {
      deferredInstallPrompt = null;
      if (btn) btn.hidden = true;
    });
    if (btn) btn.addEventListener("click", function () {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.then(function () {
        deferredInstallPrompt = null; btn.hidden = true;
      }).catch(function () { /* prompt dismissed; button stays for retry */ });
    });
  }

  function init() {
    loadLocal();
    setupPwa();
    var syncPending = false;
    /* Connection dot: empty config = local-only mode, never a crash. */
    if (!supabaseClient) {
      $("sbBanner").hidden = false;
      $("connDot").className = "conn-dot warn";
      $("connDot").title = "Supabase not connected yet";
    } else {
      syncPending = true;
      $("connDot").className = "conn-dot sync";
      $("connDot").title = "Supabase configured — syncing…";
      loadFromSupabase().then(function (ok) {
        syncPending = false;
        /* renderAll() clears the skeleton either way — on failure it shows
           the local snapshot instead of leaving shimmer blocks up. */
        if (ok) { saveLocal(); renderAll(); $("connDot").className = "conn-dot ok"; $("connDot").title = "Supabase connected"; }
        else { renderAll(); $("connDot").className = "conn-dot warn"; $("connDot").title = "Supabase configured — local mode (tables missing?)"; $("sbBanner").hidden = false; $("sbBanner").innerHTML = "<strong>Supabase is configured but the tables could not be read.</strong> Run the project SQL in Supabase first. Data is stored locally in this browser meanwhile."; }
      });
    }
    fillMonthPicker("dashMonth", "dashYear");
    fillMonthPicker("repMonth", "repYear");
    /* Dashboard month had no change listener (stale numbers until tab switch) — fixed. */
    $("dashMonth").addEventListener("change", renderDashboard);
    $("dashYear").addEventListener("change", renderDashboard);
    $("wapdaFilterMonth").value = ""; $("billFilterMonth").value = "";

    /* Tabs */
    $("tabs").addEventListener("click", function (e) {
      var b = e.target.closest(".tab"); if (b) showTab(b.dataset.tab);
    });

    /* ---- Customers ---- */
    $("addCustomerBtn").addEventListener("click", function () { openCustForm(null); });
    $("custCancel").addEventListener("click", function () { $("custForm").hidden = true; });
    $("custSearch").addEventListener("input", renderCustomers);
    $("custForm").addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        saveCustomer({
          id: $("custId").value || null, name: $("custName").value.trim(),
          company: $("custCompany").value.trim(), contact: $("custContact").value.trim(),
          meterNo: $("custMeter").value.trim(), installDate: $("custInstall").value,
          address: $("custAddress").value.trim(),
          customRate: $("custRate").value === "" ? null : Number($("custRate").value)
        });
        $("custMsg").textContent = "Customer saved."; $("custMsg").className = "msg ok";
        $("custForm").hidden = true; renderCustomers();
      } catch (err) { $("custMsg").textContent = err.message; $("custMsg").className = "msg err"; }
    });

    /* ---- WAPDA ---- */
    $("addWapdaBtn").addEventListener("click", function () { openWapdaForm(null); });
    $("wapdaCancel").addEventListener("click", function () { $("wapdaForm").hidden = true; });
    $("wapdaFilterMonth").addEventListener("change", renderWapda);
    $("wapdaClearFilter").addEventListener("click", function () { $("wapdaFilterMonth").value = ""; renderWapda(); });
    ["wapdaPrev", "wapdaCurr", "wapdaRate", "wapdaInstall", "wapdaReadingDate"].forEach(function (id) {
      $(id).addEventListener("input", updateWapdaCalc);
    });
    $("wapdaForm").addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        if (Number($("wapdaCurr").value) < Number($("wapdaPrev").value)) throw new Error("Current reading must be at least the previous reading.");
        saveWapda({
          id: $("wapdaId").value || null, customerId: $("wapdaCustomer").value, month: $("wapdaMonth").value,
          prevReading: Number($("wapdaPrev").value), currReading: Number($("wapdaCurr").value),
          rate: Number($("wapdaRate").value), installDate: $("wapdaInstall").value,
          readingDate: $("wapdaReadingDate").value, estimated: $("wapdaEstimated").checked
        });
        $("wapdaMsg").textContent = "WAPDA record saved."; $("wapdaMsg").className = "msg ok";
        $("wapdaForm").hidden = true; renderWapda();
      } catch (err) { $("wapdaMsg").textContent = err.message; $("wapdaMsg").className = "msg err"; }
    });

    /* ---- Generator ---- */
    $("addGenBtn").addEventListener("click", function () { openGenForm(null); });
    $("genCancel").addEventListener("click", function () { $("genForm").hidden = true; });
    ["genHours", "genKwh", "genCost"].forEach(function (id) { $(id).addEventListener("input", updateGenCalc); });
    $("genForm").addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        saveGenerator({
          id: $("genId").value || null, month: $("genMonth").value,
          hours: Number($("genHours").value), kwh: Number($("genKwh").value),
          fuelLiters: $("genFuel").value === "" ? null : Number($("genFuel").value),
          dieselCost: Number($("genCost").value),
          otherCosts: $("genOther").value === "" ? 0 : Number($("genOther").value),
          note: $("genNote").value.trim()
        });
        $("genMsg").textContent = "Generator record saved."; $("genMsg").className = "msg ok";
        $("genForm").hidden = true; renderGenerator();
      } catch (err) { $("genMsg").textContent = err.message; $("genMsg").className = "msg err"; }
    });

    /* ---- Bills ---- */
    $("newBillBtn").addEventListener("click", function () { openBillForm(null); });
    $("billCancel").addEventListener("click", function () { $("billForm").hidden = true; });
    $("billFilterMonth").addEventListener("change", renderBills);
    $("billFilterCustomer").addEventListener("change", renderBills);
    $("billClearFilter").addEventListener("click", function () { $("billFilterMonth").value = ""; $("billFilterCustomer").value = ""; renderBills(); });
    ["billCustomer", "billMonth", "billPeriodStart", "billPeriodEnd", "billPrev", "billCurr", "billWapdaRate", "billGenHours", "billGenRate", "billOther", "billOverride", "billOverrideRate", "billGenKwh", "billGenFuel", "billGenCost", "billGenOther", "billWapdaInstall", "billWapdaReadingDate"].forEach(function (id) {
      $(id).addEventListener("input", function () { if (id === "billCustomer" || id === "billMonth") prefillBillForm(); updateBillCalc(); });
      $(id).addEventListener("change", function () { if (id === "billCustomer" || id === "billMonth") prefillBillForm(); updateBillCalc(); });
    });
    $("billOverride").addEventListener("change", function () { $("billOverrideRate").disabled = !$("billOverride").checked; updateBillCalc(); });
    $("billForm").addEventListener("submit", function (e) {
      e.preventDefault();
      try {
        var custId = $("billCustomer").value;
        var newName = $("billNewCustomer").value.trim();
        if (!custId && !newName) throw new Error("Select a customer or enter a new customer name.");
        if (newName) {
          var meter = $("billNewMeter").value.trim();
          if (!meter) throw new Error("Enter the sub-meter number for the new customer.");
          custId = saveCustomer({ id: null, name: newName, company: "", contact: "", meterNo: meter, installDate: $("billPeriodStart").value, address: "", customRate: null }).id;
          fillCustomerSelects(); $("billCustomer").value = custId;
        }
        var calc = readBillFormCalc();
        if (!calc) throw new Error("Fill in the billing month first.");
        if (calc.periodDays <= 0) throw new Error("Reading period end must be on/after the start.");
        if (Number($("billCurr").value) < Number($("billPrev").value)) throw new Error("Current reading must be at least the previous reading.");
        /* Inline generator section: kWh and diesel cost go together —
           validate BEFORE saving the bill so a half-filled section
           never leaves a saved bill behind. */
        var genKwhV = $("billGenKwh").value, genCostV = $("billGenCost").value;
        if ((genKwhV === "") !== (genCostV === "")) throw new Error("Enter both total kWh and diesel cost for the generator, or leave both blank.");
        var month = $("billMonth").value;
        var b = saveBill({
          id: $("billId").value || null, customerId: custId, month: month,
          periodStart: $("billPeriodStart").value, periodEnd: $("billPeriodEnd").value,
          prevReading: Number($("billPrev").value), currReading: Number($("billCurr").value),
          totalUnits: calc.totalUnits, wapdaUnits: calc.wapdaUnits, genUnits: calc.genUnits,
          genHours: Number($("billGenHours").value) || 0,
          wapdaRate: calc.wapdaRate, genRate: calc.genRate,
          wapdaAmount: calc.wapdaAmount, genAmount: calc.genAmount,
          electricity: calc.electricity, blendedRate: calc.blendedRate, otherCharges: calc.otherCharges,
          prevBalance: calc.prevBalance, total: calc.total,
          estimated: $("billEstimated").checked
        }, calc);
        /* Inline WAPDA + generator records (optional sections): upsert
           only when the user filled something in that section — blank
           sections never touch the existing records. Existing ids are
           reused, so this updates rather than duplicating. */
        var savedExtra = [];
        var genTouched = ["billGenKwh", "billGenFuel", "billGenCost", "billGenOther"].some(function (id) { return $(id).value !== ""; });
        if (genTouched) {
          var g0 = genRecordFor(month);
          saveGenerator({
            id: g0 ? g0.id : null, month: month,
            hours: Number($("billGenHours").value) || 0,
            kwh: genKwhV === "" ? (g0 ? g0.kwh : 0) : Number(genKwhV),
            fuelLiters: $("billGenFuel").value === "" ? (g0 ? g0.fuelLiters : null) : Number($("billGenFuel").value),
            dieselCost: genCostV === "" ? (g0 ? g0.dieselCost : 0) : Number(genCostV),
            otherCosts: $("billGenOther").value === "" ? (g0 ? g0.otherCosts : 0) : Number($("billGenOther").value),
            note: g0 ? g0.note : ""
          });
          savedExtra.push("Generator record");
        }
        var wapTouched = $("billWapdaInstall").value !== "" || $("billWapdaReadingDate").value !== "";
        if (wapTouched) {
          var w0 = state.wapda.find(function (r) { return r.customerId === custId && r.month === month; });
          saveWapda({
            id: w0 ? w0.id : null, customerId: custId, month: month,
            prevReading: Number($("billPrev").value), currReading: Number($("billCurr").value),
            rate: calc.wapdaRate,
            installDate: $("billWapdaInstall").value === "" ? (w0 ? w0.installDate : "") : $("billWapdaInstall").value,
            readingDate: $("billWapdaReadingDate").value === "" ? (w0 ? w0.readingDate : "") : $("billWapdaReadingDate").value,
            estimated: $("billEstimated").checked
          });
          savedExtra.push("WAPDA record");
        }
        var savedMsg = "Bill " + b.billNo + " saved — " + fmt(b.total) + ".";
        if (savedExtra.length) savedMsg += " " + savedExtra.join(" and ") + " saved too.";
        $("billMsg").textContent = savedMsg; $("billMsg").className = "msg ok";
        $("billForm").hidden = true; renderBills(); renderDashboard(); renderGenerator(); renderWapda(); openBill(b.id);
      } catch (err) { $("billMsg").textContent = err.message; $("billMsg").className = "msg err"; }
    });

    /* ---- Payments ---- */
    $("paySave").addEventListener("click", function () {
      try {
        recordPayment($("payBillId").value, Number($("payAmount").value), $("payDate").value, $("payMethod").value, $("payNote").value.trim());
        $("payMsg").textContent = "Payment recorded."; $("payMsg").className = "msg ok";
        $("payBox").hidden = true; renderBills(); renderDashboard();
      } catch (err) { $("payMsg").textContent = err.message; $("payMsg").className = "msg err"; }
    });
    $("payCancel").addEventListener("click", function () { $("payBox").hidden = true; });

    /* ---- Bill modal ---- */
    $("billCloseBtn").addEventListener("click", closeBill);
    $("billModal").addEventListener("click", function (e) { if (e.target === $("billModal")) closeBill(); });
    $("billPrintBtn").addEventListener("click", function () { window.print(); });
    $("billPdfBtn").addEventListener("click", downloadBillPdf);

    /* ---- Reports / backup ---- */
    $("repRun").addEventListener("click", runReport);
    $("repKind").addEventListener("change", runReport);
    $("repMonth").addEventListener("change", runReport);
    $("repYear").addEventListener("change", runReport);
    /* Empty-state "View <month>" button: jump the picker to the latest
       month with data and re-run the report. */
    $("repOut").addEventListener("click", function (e) {
      var b = e.target.closest("[data-goto-month]");
      if (!b) return;
      setPicker("repMonth", "repYear", b.dataset.gotoMonth);
      runReport();
    });
    $("repCsv").addEventListener("click", function () {
      loadExportUtils().then(function (x) { x.exportCsv(); }).catch(function (e) { alert(e.message); });
    });
    $("backupBtn").addEventListener("click", function () {
      loadExportUtils().then(function (x) { x.backupJson(); }).catch(function (e) { alert(e.message); });
    });
    $("restoreFile").addEventListener("change", function (e) {
      if (e.target.files[0]) { var f = e.target.files[0]; loadExportUtils().then(function (x) { x.restoreJson(f); }).catch(function (err) { alert(err.message); }); }
      e.target.value = "";
    });

    /* ---- Delegated row actions ---- */
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-edit-cust],[data-del-cust],[data-edit-wapda],[data-del-wapda],[data-edit-gen],[data-del-gen],[data-view-bill],[data-edit-bill],[data-del-bill],[data-pay-bill]");
      if (!t) return;
      try {
        if (t.dataset.editCust) openCustForm(t.dataset.editCust);
        else if (t.dataset.delCust) { if (confirm("Delete this customer?")) { deleteCustomer(t.dataset.delCust); renderCustomers(); } }
        else if (t.dataset.editWapda) openWapdaForm(t.dataset.editWapda);
        else if (t.dataset.delWapda) { if (confirm("Delete this WAPDA record?")) { deleteWapda(t.dataset.delWapda); renderWapda(); } }
        else if (t.dataset.editGen) openGenForm(t.dataset.editGen);
        else if (t.dataset.delGen) { if (confirm("Delete this generator record?")) { deleteGenerator(t.dataset.delGen); renderGenerator(); } }
        else if (t.dataset.viewBill) openBill(t.dataset.viewBill);
        else if (t.dataset.editBill) openBillForm(t.dataset.editBill);
        else if (t.dataset.delBill) { if (confirm("Delete this bill and its payments?")) { deleteBill(t.dataset.delBill); renderBills(); renderDashboard(); } }
        else if (t.dataset.payBill) openPayBox(t.dataset.payBill);
      } catch (err) { alert(err.message); }
    });

    renderAll();
    /* While the first cloud sync runs, show skeleton shimmer on the
       Dashboard — but only when local storage has nothing to show yet.
       Cached data renders instantly instead; the sync callback's
       renderAll() clears the skeleton either way. */
    if (syncPending && !state.customers.length && !state.bills.length) showDashboardSkeleton();
  }

  function openCustForm(id) {
    var c = id ? customerById(id) : null;
    $("custFormTitle").textContent = c ? "Edit Customer" : "New Customer";
    $("custId").value = c ? c.id : "";
    $("custName").value = c ? c.name : ""; $("custCompany").value = c ? c.company || "" : "";
    $("custContact").value = c ? c.contact || "" : ""; $("custMeter").value = c ? c.meterNo : "";
    $("custInstall").value = c ? c.installDate || "" : ""; $("custAddress").value = c ? c.address || "" : "";
    $("custRate").value = c && c.customRate != null ? c.customRate : "";
    $("custMsg").textContent = ""; $("custForm").hidden = false; $("custForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function openWapdaForm(id) {
    fillCustomerSelects();
    var w = id ? state.wapda.find(function (r) { return r.id === id; }) : null;
    $("wapdaFormTitle").textContent = w ? "Edit WAPDA Record" : "New WAPDA Record";
    $("wapdaId").value = w ? w.id : "";
    $("wapdaCustomer").value = w ? w.customerId : ($("wapdaCustomer").value || "");
    $("wapdaMonth").value = w ? w.month : currentMonthKey();
    $("wapdaPrev").value = w ? w.prevReading : ""; $("wapdaCurr").value = w ? w.currReading : "";
    $("wapdaRate").value = w ? w.rate : 50;
    $("wapdaInstall").value = w ? w.installDate || "" : ""; $("wapdaReadingDate").value = w ? w.readingDate || "" : todayISO();
    $("wapdaEstimated").checked = w ? !!w.estimated : false;
    $("wapdaMsg").textContent = ""; $("wapdaForm").hidden = false; updateWapdaCalc();
    $("wapdaForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function updateWapdaCalc() {
    var box = $("wapdaCalc");
    var prev = Number($("wapdaPrev").value), curr = Number($("wapdaCurr").value), rate = Number($("wapdaRate").value);
    if (isNaN(prev) || isNaN(curr) || curr < prev) { box.innerHTML = ""; return; }
    var c = computeWapda(prev, curr, rate, $("wapdaInstall").value, $("wapdaReadingDate").value);
    box.innerHTML = "<table><tbody>" +
      calcRow("Units", fmtNum(c.units, 2)) + calcRow("Cost", fmt(c.cost)) +
      (c.dailyAvg != null ? calcRow("Daily average (" + c.periodDays + " days)", fmtNum(c.dailyAvg, 2) + " / day") + calcRow("Next-month estimate", fmtNum(c.nextEstimate, 2) + " units") : "") +
      "</tbody></table>";
  }
  function openGenForm(id) {
    var g = id ? state.generator.find(function (r) { return r.id === id; }) : null;
    $("genFormTitle").textContent = g ? "Edit Generator Record" : "New Generator Record";
    $("genId").value = g ? g.id : "";
    $("genMonth").value = g ? g.month : currentMonthKey();
    $("genHours").value = g ? g.hours : ""; $("genKwh").value = g ? g.kwh : "";
    $("genFuel").value = g && g.fuelLiters != null ? g.fuelLiters : ""; $("genCost").value = g ? g.dieselCost : "";
    $("genOther").value = g && g.otherCosts != null ? g.otherCosts : "";
    $("genNote").value = g ? g.note || "" : "";
    $("genMsg").textContent = ""; $("genForm").hidden = false; updateGenCalc();
    $("genForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function updateGenCalc() {
    var box = $("genCalc");
    var kwh = Number($("genKwh").value), cost = Number($("genCost").value);
    if (!kwh || !cost) { box.innerHTML = ""; return; }
    box.innerHTML = "<table><tbody>" + calcRow("Cost per unit", fmt(generatorCostPerUnit(cost, kwh))) + "</tbody></table>";
  }
  function openBillForm(id) {
    fillCustomerSelects();
    var b = id ? billById(id) : null;
    $("billFormTitle").textContent = b ? "Edit Bill " + b.billNo : "New Bill — dynamic projection";
    $("billId").value = b ? b.id : "";
    $("billCustomer").value = b ? b.customerId : ($("billCustomer").value || "");
    $("billNewCustomer").value = ""; $("billNewMeter").value = "";
    $("billMonth").value = b ? b.month : currentMonthKey();
    $("billPeriodStart").value = b ? b.periodStart || "" : "";
    $("billPeriodEnd").value = b ? b.periodEnd || "" : todayISO();
    $("billPrev").value = b ? b.prevReading : "";
    $("billCurr").value = b ? b.currReading : "";
    $("billWapdaRate").value = b ? b.wapdaRate : 50;
    $("billGenHours").value = b ? b.genHours : "";
    $("billGenRate").value = b ? b.genRate : "";
    $("billOther").value = b ? b.otherCharges : 0;
    /* Inline WAPDA + generator sections: for an edit, show the month's
       existing records; for a new bill leave blank — prefillBillForm
       fills them from the stored records (only-if-empty). */
    var ge = b ? genRecordFor(b.month) : null;
    $("billGenKwh").value = ge ? ge.kwh : "";
    $("billGenFuel").value = ge && ge.fuelLiters != null ? ge.fuelLiters : "";
    $("billGenCost").value = ge ? ge.dieselCost : "";
    $("billGenOther").value = ge && ge.otherCosts != null ? ge.otherCosts : "";
    var we = b ? state.wapda.find(function (r) { return r.customerId === b.customerId && r.month === b.month; }) : null;
    $("billWapdaInstall").value = we ? we.installDate || "" : "";
    $("billWapdaReadingDate").value = we ? we.readingDate || "" : "";
    $("billEstimated").checked = b ? !!b.estimated : false;
    $("billOverride").checked = false; $("billOverrideRate").value = ""; $("billOverrideRate").disabled = true;
    $("billMsg").textContent = ""; $("billForm").hidden = false;
    prefillBillForm(); updateBillCalc();
    $("billForm").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function prefillBillForm() {
    if ($("billId").value) return; // never overwrite an edit in progress
    var cust = customerById($("billCustomer").value);
    var month = $("billMonth").value || currentMonthKey();
    if (cust) {
      if ($("billPrev").value === "") $("billPrev").value = lastReadingFor(cust.id) || 0;
      if (cust.customRate != null && !$("billWapdaRate").dataset.touched) $("billWapdaRate").value = cust.customRate;
      /* WAPDA dates for this customer + month, if a record exists. */
      var w = state.wapda.find(function (r) { return r.customerId === cust.id && r.month === month; });
      if (w) {
        if ($("billWapdaInstall").value === "") $("billWapdaInstall").value = w.installDate || "";
        if ($("billWapdaReadingDate").value === "") $("billWapdaReadingDate").value = w.readingDate || "";
      }
    }
    var g = genRecordFor(month);
    if (g) {
      if ($("billGenHours").value === "") $("billGenHours").value = g.hours;
      if ($("billGenRate").value === "") $("billGenRate").value = round2(generatorCostPerUnit(g.dieselCost, g.kwh));
      if ($("billGenKwh").value === "") $("billGenKwh").value = g.kwh;
      if ($("billGenFuel").value === "" && g.fuelLiters != null) $("billGenFuel").value = g.fuelLiters;
      if ($("billGenCost").value === "") $("billGenCost").value = g.dieselCost;
      if ($("billGenOther").value === "" && g.otherCosts != null) $("billGenOther").value = g.otherCosts;
    }
    if (!$("billPeriodStart").value) {
      var d = new Date(month + "-01T00:00:00");
      $("billPeriodStart").value = d.toISOString().slice(0, 10);
    }
  }
  function openPayBox(billId) {
    var b = billById(billId); if (!b) return;
    $("payBillId").value = b.id;
    $("payBillNo").value = b.billNo + " — outstanding " + fmt(round2(Number(b.total) - Number(b.amountPaid)));
    $("payAmount").value = round2(Number(b.total) - Number(b.amountPaid));
    $("payDate").value = todayISO(); $("payNote").value = "";
    $("payMsg").textContent = ""; $("payBox").hidden = false;
    $("payBox").scrollIntoView({ behavior: "smooth", block: "start" });
  }
}
