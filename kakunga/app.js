"use strict";
/* Kakunga PWA — stessi dati Supabase dell'app Android.
   Solo chiave publishable: RLS consente ai client la sola lettura
   delle giornate pubblicate, nessuna scrittura. */
const SUPABASE_URL = "https://jetnzpqdtyxeewswrscq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_TYFVdnC1EG02I_6wYQI5cA_51Ytra_S";

const CATEGORIES = [
  { api: "prudente", label: "Prudente" },
  { api: "equilibrata", label: "Equilibrata" },
  { api: "aggressiva", label: "Aggressiva" },
  { api: "quota_10_plus", label: "Quota 10+" }
];
const catLabel = api => (CATEGORIES.find(c => c.api === api) || {}).label || api;
const catIndex = api => CATEGORIES.findIndex(c => c.api === api);

let state = { tab: "today", data: null, selectedId: null, error: null, loading: true };

const appEl = document.getElementById("app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtOdds = v => v == null ? "" : Number(v).toLocaleString("it-IT", {minimumFractionDigits:2, maximumFractionDigits:2});

function todayRome() {
  return new Intl.DateTimeFormat("en-CA", {timeZone:"Europe/Rome", year:"numeric", month:"2-digit", day:"2-digit"}).format(new Date());
}
function formatDateLabel(isoDate) {
  const d = new Date(isoDate + "T12:00:00Z");
  const s = new Intl.DateTimeFormat("it-IT", {timeZone:"Europe/Rome", weekday:"long", day:"numeric", month:"long", year:"numeric"}).format(d);
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat("it-IT", {timeZone:"Europe/Rome", hour:"2-digit", minute:"2-digit", hour12:false}).format(d);
}
function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  return new Intl.DateTimeFormat("it-IT", {timeZone:"Europe/Rome", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit", hour12:false}).format(d).replace(",", "");
}

async function fetchJson(path) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
        headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" },
        cache: "no-store"
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      lastError = e;
      if (attempt === 0) await new Promise(r => setTimeout(r, 700));
    }
  }
  throw lastError;
}

function parseSelection(sel) {
  const sourceLabels = (sel.sources || []).map(s => s && s.label).filter(Boolean);
  const sources = [...new Set([sel.odds_source, ...sourceLabels].filter(Boolean))];
  const result = [sel.final_score, sel.result_label].filter(Boolean).join(" · ") || null;
  return {
    id: String(sel.position ?? 999).padStart(3, "0") + "-" + (sel.id || ""),
    match: sel.match_label || "",
    competition: sel.competition || "",
    kickoff: formatTime(sel.kickoff_at),
    market: sel.selection_label || sel.market_label || "",
    odds: sel.odds,
    probability: sel.estimated_probability_percent == null ? null : Math.trunc(sel.estimated_probability_percent),
    reasoning: sel.reasoning || "",
    risk: sel.risk_notes || "",
    result,
    correct: sel.result_status === "won" ? true : sel.result_status === "lost" ? false : null,
    sources
  };
}

function parseSlip(acc, dateIso, todayIso) {
  const selections = (acc.selections || []).map(parseSelection).sort((a,b) => a.id < b.id ? -1 : 1);
  let status;
  if (acc.status === "not_proposed") status = "not_proposed";
  else if (["won","lost","void"].includes(acc.result_status)) status = acc.result_status;
  else if (dateIso < todayIso) status = "pending";
  else status = "proposed";
  const variantNumber = Math.min(3, Math.max(1, acc.variant_number || 1));
  return {
    id: acc.id || (dateIso + "-" + acc.category + "-" + variantNumber),
    dateIso, dateLabel: formatDateLabel(dateIso),
    category: acc.category, variantNumber,
    variantLabel: acc.variant_label || (catLabel(acc.category) + " " + variantNumber),
    showVariantNumber: false, status,
    totalOdds: acc.total_odds ?? null,
    probability: acc.estimated_probability_percent == null ? null : Math.trunc(acc.estimated_probability_percent),
    summary: acc.summary || "", selections,
    notProposedReason: acc.not_proposed_reason || null,
    correctSelections: acc.correct_selections ?? selections.filter(s => s.correct === true).length,
    totalSelections: acc.total_selections ?? selections.length
  };
}
const displayTitle = slip => (slip.showVariantNumber || slip.variantNumber > 1) ? slip.variantLabel : catLabel(slip.category);

async function loadData() {
  const select = "prediction_date,status,methodology,published_at," +
    "accumulators(id,category,variant_number,variant_label,status,total_odds,estimated_probability_percent,summary," +
    "not_proposed_reason,result_status,correct_selections,total_selections," +
    "selections(id,position,match_label,competition,kickoff_at,market_label,selection_label," +
    "odds,bookmaker,odds_source,odds_captured_at,estimated_probability_percent,reasoning," +
    "risk_notes,sources,result_status,result_label,final_score))";
  const days = await fetchJson("prediction_days?select=" + encodeURIComponent(select) + "&status=eq.published&order=prediction_date.desc&limit=120");
  const todayIso = todayRome();
  const parsed = days.map(day => ({
    dateIso: day.prediction_date,
    methodology: day.methodology || null,
    publishedAtLabel: day.published_at ? formatDateTime(day.published_at) : null,
    slips: (day.accumulators || []).map(a => parseSlip(a, day.prediction_date, todayIso))
      .sort((a,b) => catIndex(a.category) - catIndex(b.category) || a.variantNumber - b.variantNumber)
  }));
  const todayDay = parsed.find(d => d.dateIso === todayIso) || null;
  const todaySlips = CATEGORIES.flatMap(cat => {
    const variants = (todayDay ? todayDay.slips.filter(s => s.category === cat.api) : [])
      .sort((a,b) => a.variantNumber - b.variantNumber);
    if (variants.length) return variants.map(s => ({...s, showVariantNumber: variants.length > 1}));
    return [{
      id: "not-proposed-" + todayIso + "-" + cat.api, dateIso: todayIso,
      dateLabel: formatDateLabel(todayIso), category: cat.api, variantNumber: 1,
      variantLabel: cat.label + " 1", showVariantNumber: false, status: "not_proposed",
      totalOdds: null, probability: null, summary: "Non proposta oggi.", selections: [],
      notProposedReason: todayDay ? "Non proposta oggi: nessuna selezione sufficientemente giustificata per questa categoria."
                                   : "Le schedine di oggi non sono ancora state pubblicate.",
      correctSelections: 0, totalSelections: 0
    }];
  });
  const history = parsed.filter(d => d.dateIso <= todayIso)
    .flatMap(day => day.slips.map(s => ({...s, showVariantNumber: day.slips.filter(x => x.category === s.category).length > 1})))
    .filter(s => ["won","lost","void"].includes(s.status))
    .sort((a,b) => b.dateIso.localeCompare(a.dateIso) || catIndex(a.category) - catIndex(b.category) || a.variantNumber - b.variantNumber);
  let categoryStatistics = [];
  try {
    const rows = await fetchJson("accumulator_statistics?select=*");
    categoryStatistics = rows.filter(r => catIndex(r.category) >= 0).map(r => ({
      category: r.category, won: r.won_accumulators || 0, lost: r.lost_accumulators || 0,
      pending: r.pending_accumulators || 0, correctSelections: r.correct_selections || 0,
      totalSelections: r.settled_selections ?? r.total_selections ?? 0
    })).sort((a,b) => catIndex(a.category) - catIndex(b.category));
  } catch (_) { /* statistiche facoltative, come su Android */ }
  return {
    todayLabel: formatDateLabel(todayIso), todaySlips, history, categoryStatistics,
    methodology: todayDay ? todayDay.methodology : null,
    publishedAtLabel: todayDay ? todayDay.publishedAtLabel : null
  };
}

function noticeHtml(data, withRefresh) {
  const head = data.publishedAtLabel
    ? "Schedine pubblicate · " + esc(data.publishedAtLabel)
    : "Pronostici aggiornati automaticamente. Le varianti aggiuntive compaiono solo nelle giornate con molte partite e selezioni di qualità.";
  return `<div class="card muted"><div class="notice">${head}</div>` +
    (data.methodology ? `<div class="methodology">${esc(data.methodology)}</div>` : "") +
    (withRefresh ? `<button class="refresh-btn" data-action="refresh">Aggiorna</button>` : "") + `</div>`;
}
function headerHtml(title, subtitle) {
  return `<h1>${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p>`;
}
function slipCardHtml(slip) {
  const clickable = slip.status !== "not_proposed";
  const meta = slip.status === "not_proposed"
    ? `<div class="slip-reason">${esc(slip.notProposedReason || "Non proposta oggi.")}</div>`
    : `<div class="slip-meta">${slip.selections.length} selezioni${slip.probability != null ? " · probabilità stimata " + slip.probability + "%" : ""}</div>`;
  return `<button class="card slip-card" data-slip="${esc(slip.id)}" ${clickable ? "" : "disabled"}>
    <div class="slip-top"><span class="dot bg-${slip.category}"></span>
    <span class="slip-title">${esc(displayTitle(slip))}</span>
    ${slip.totalOdds != null ? `<span class="slip-odds cat-${slip.category}">${fmtOdds(slip.totalOdds)}</span>` : ""}</div>${meta}</button>`;
}
function installHintHtml() {
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  if (!isIos || standalone) return "";
  return `<div class="card muted"><div class="notice"><strong style="color:var(--text)">Installa Kakunga sull'iPhone:</strong> tocca Condividi, poi "Aggiungi alla schermata Home". Da lì si apre come un'app, a schermo intero.</div></div>`;
}
function todayHtml(data) {
  let html = headerHtml("Kakunga", data.todayLabel) + installHintHtml() + noticeHtml(data, true);
  for (const cat of CATEGORIES) {
    const variants = data.todaySlips.filter(s => s.category === cat.api).sort((a,b) => a.variantNumber - b.variantNumber);
    if (!variants.length) continue;
    html += `<div class="section-head"><span class="dot bg-${cat.api}"></span><h2>${cat.label}</h2>` +
      (variants.length > 1 ? `<span class="variants-count">${variants.length} varianti</span>` : "") + `</div>`;
    html += variants.map(slipCardHtml).join("");
  }
  html += `<p class="disclaimer">Pronostici informativi: nessuna vincita è garantita. Gioca responsabilmente.</p>`;
  return html;
}
function selectionHtml(sel) {
  const meta = [sel.competition, sel.kickoff].filter(Boolean).join(" · ");
  let html = `<div class="card"><div class="sel-top"><div style="flex:1">
    <div class="sel-match">${esc(sel.match)}</div>
    ${meta ? `<div class="sel-meta">${esc(meta)}</div>` : ""}</div>
    <div class="sel-odds">${fmtOdds(sel.odds)}</div></div>
    <div class="sel-market">${esc(sel.market)}</div>`;
  if (sel.probability != null) html += `<div class="sel-prob">Probabilità stimata: ${sel.probability}%</div>`;
  html += `<div class="sel-quota">Quota: indicativa di mercato</div>`;
  if (sel.reasoning) html += `<div class="block-label accent">Perché</div><p class="block-text">${esc(sel.reasoning)}</p>`;
  if (sel.risk) html += `<div class="block-label warning">Rischio</div><p class="block-text">${esc(sel.risk)}</p>`;
  if (sel.sources.length) html += `<div class="block-label accent">Fonti controllate</div><ul class="sources">` +
    sel.sources.map(s => `<li>${esc(s)}</li>`).join("") + `</ul>`;
  if (sel.result) html += `<div class="result ${sel.correct ? "ok" : "bad"}">Risultato: ${esc(sel.result)} · ${sel.correct ? "corretta" : "sbagliata"}</div>`;
  return html + `</div>`;
}
function detailHtml(slip) {
  const subtitle = slip.dateLabel +
    (slip.totalOdds != null ? " · quota totale " + fmtOdds(slip.totalOdds) : "") +
    (slip.probability != null ? " · probabilità stimata " + slip.probability + "%" : "");
  let html = `<button class="back-btn" data-action="back">‹ Indietro</button>` +
    headerHtml(displayTitle(slip), subtitle) +
    (slip.summary ? `<p class="summary">${esc(slip.summary)}</p>` : "");
  html += slip.selections.map(selectionHtml).join("");
  html += `<div class="card muted"><div style="font-weight:700;font-size:17px;margin-bottom:6px">Lettura della schedina</div>
    <div class="notice">Le quote sono indicative e vanno verificate prima di giocare. La probabilità stimata non è una garanzia: basta una selezione sbagliata per perdere l'intera schedina.</div></div>
    <button class="primary-btn" data-action="back">Torna alle schedine</button>`;
  return html;
}
function historyHtml(data) {
  let html = headerHtml("Storico", "Risultati precedenti, vittorie e sconfitte") + noticeHtml(data, true);
  if (!data.history.length) {
    html += `<p class="empty">Nessuna schedina conclusa nello storico. I risultati verranno mostrati qui senza nascondere le sconfitte.</p>`;
  }
  const statusLabel = {won:"VINTA", lost:"PERSA", void:"ANNULLATA"};
  html += data.history.map(slip => `<button class="card slip-card" data-slip="${esc(slip.id)}">
    <div class="history-row"><div class="history-main">
    <div class="history-title">${esc(slip.dateLabel)} · ${esc(displayTitle(slip))}</div>
    <div class="history-sub">${slip.correctSelections} selezioni corrette su ${slip.totalSelections}</div></div>
    <div class="history-side">${slip.totalOdds != null ? `<div class="history-odds">${fmtOdds(slip.totalOdds)}</div>` : ""}
    <div class="history-status" style="color:${slip.status === "won" ? "var(--accent)" : "var(--danger)"}">${statusLabel[slip.status] || "IN ATTESA"}</div></div></div></button>`).join("");
  return html;
}
function statsHtml(data) {
  const history = data.history;
  const won = history.filter(s => s.status === "won").length;
  const lost = history.filter(s => s.status === "lost").length;
  const selections = history.flatMap(s => s.selections);
  const correct = selections.filter(s => s.correct === true).length;
  const selRate = selections.length ? Math.trunc(correct * 100 / selections.length) + "%" : "–";
  const slipRate = history.length ? Math.trunc(won * 100 / history.length) + "%" : "–";
  let html = headerHtml("Statistiche", "Dati essenziali dello storico") + noticeHtml(data, true);
  if (!history.length) html += `<p class="empty">Statistiche ancora vuote: nessuna schedina conclusa pubblicata.</p>`;
  html += `<div class="stat-row">
    <div class="stat-card"><div class="stat-value" style="color:var(--accent)">${won}</div><div class="stat-label">Schedine vinte</div></div>
    <div class="stat-card"><div class="stat-value" style="color:var(--danger)">${lost}</div><div class="stat-label">Schedine perse</div></div></div>
    <div class="stat-row">
    <div class="stat-card"><div class="stat-value">${slipRate}</div><div class="stat-label">Schedine corrette</div></div>
    <div class="stat-card"><div class="stat-value">${selRate}</div><div class="stat-label">Selezioni corrette</div></div></div>`;
  html += `<div class="card cat-stats"><h3>Per categoria</h3>`;
  if (!data.categoryStatistics.length) html += `<div class="empty">Nessun dato per categoria.</div>`;
  else html += [...data.categoryStatistics].sort((a,b) => ["prudente","equilibrata","aggressiva","quota_10_plus"].indexOf(a.category) - ["prudente","equilibrata","aggressiva","quota_10_plus"].indexOf(b.category)).map(st => {
    const settled = st.won + st.lost;
    const rate = settled === 0 ? "–" : Math.trunc(st.won * 100 / settled) + "%";
    return `<div class="cat-stat-row"><span class="name">${catLabel(st.category)}</span>
      <span class="val">${st.won}/${settled} vinte (${rate}) · ${st.correctSelections}/${st.totalSelections} selezioni</span></div>`;
  }).join("");
  html += `</div><p class="disclaimer">Le statistiche servono a valutare il metodo nel tempo, non a garantire risultati futuri.</p>`;
  return html;
}

function render() {
  document.querySelectorAll("#bottombar button").forEach(b =>
    b.classList.toggle("active", b.dataset.tab === state.tab));
  if (state.loading && !state.data) {
    appEl.innerHTML = `<div class="center-state"><div class="spinner"></div><p>Caricamento schedine…</p></div>`;
    return;
  }
  if (state.error && !state.data) {
    appEl.innerHTML = `<div class="center-state"><h2>Schedine non disponibili</h2>
      <p>${esc(state.error)}</p><p>Non mostro dati di esempio come se fossero reali.</p>
      <button class="primary-btn" data-action="refresh" style="max-width:260px;margin-top:12px">Riprova</button></div>`;
    return;
  }
  const data = state.data;
  const all = [...data.todaySlips, ...data.history];
  const selected = state.selectedId ? all.find(s => s.id === state.selectedId) : null;
  if (selected) { appEl.innerHTML = detailHtml(selected); return; }
  appEl.innerHTML = state.tab === "history" ? historyHtml(data)
                  : state.tab === "stats" ? statsHtml(data) : todayHtml(data);
}

async function refresh() {
  state.loading = true; state.error = null; render();
  try {
    state.data = await loadData();
  } catch (_) {
    state.error = navigator.onLine
      ? "Impossibile leggere le schedine. Controlla la connessione e riprova."
      : "Sei offline: impossibile leggere le schedine. Riconnettiti e riprova.";
  } finally {
    state.loading = false; render();
  }
}

document.getElementById("bottombar").addEventListener("click", e => {
  const btn = e.target.closest("button[data-tab]");
  if (!btn) return;
  const changed = state.tab !== btn.dataset.tab;
  state.tab = btn.dataset.tab; state.selectedId = null;
  window.scrollTo(0, 0); render();
  if (changed && state.data) refresh();
});
appEl.addEventListener("click", e => {
  const action = e.target.closest("[data-action]");
  if (action) {
    if (action.dataset.action === "back") { state.selectedId = null; window.scrollTo(0,0); render(); }
    if (action.dataset.action === "refresh") refresh();
    return;
  }
  const card = e.target.closest("[data-slip]");
  if (card && !card.disabled) { state.selectedId = card.dataset.slip; window.scrollTo(0,0); render(); }
});

function updateOnline() {
  document.getElementById("offline-banner").hidden = navigator.onLine;
}
window.addEventListener("online", () => { updateOnline(); refresh(); });
window.addEventListener("offline", updateOnline);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.data) refresh();
});

window.addEventListener("load", () => {
  setTimeout(() => document.getElementById("splash").classList.add("hide"), 3800);
});
updateOnline();
refresh();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
