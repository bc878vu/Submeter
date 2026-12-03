/* Sub-Meter Billing — lazily loaded helpers (export / backup / restore).
   Loaded on demand only (first Backup / Restore / CSV click), never on
   initial page load. Classic script: top-level names become globals.
   Depends on globals from app.js: state, persist, renderAll, lastReport,
   todayISO. */
"use strict";

function exportCsv() {
  if (!lastReport.headers.length) { alert("Run a report first."); return; }
  var q = function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; };
  var csv = [lastReport.headers.map(q).join(",")].concat(lastReport.rows.map(function (r) { return r.map(q).join(","); })).join("\r\n");
  var blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, lastReport.name + ".csv");
}
function backupJson() {
  var blob = new Blob([JSON.stringify({ app: "submeter-billing", exportedAt: new Date().toISOString(), data: state }, null, 2)], { type: "application/json" });
  downloadBlob(blob, "submeter-billing-backup-" + todayISO() + ".json");
}
function downloadBlob(blob, filename) {
  var a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
}
function restoreJson(file) {
  var reader = new FileReader();
  reader.onload = function () {
    try {
      var d = JSON.parse(reader.result);
      var data = d.data || d;
      var restored = [];
      ["customers", "wapda", "generator", "bills", "payments"].forEach(function (k) {
        if (Array.isArray(data[k])) { state[k] = data[k]; restored.push(k); }
      });
      restored.forEach(function (k) { persist(k); });
      renderAll();
      alert("Restore complete: " + state.customers.length + " customers, " + state.bills.length + " bills loaded.");
    } catch (e) { alert("Restore failed: not a valid backup file (" + e.message + ")."); }
  };
  reader.readAsText(file);
}

window.SubMeterExport = { exportCsv: exportCsv, backupJson: backupJson, restoreJson: restoreJson };
