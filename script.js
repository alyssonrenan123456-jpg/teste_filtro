const APP_VERSION = '2.4.0';
const CTO_MULTI_MIN = 2;

const SUPABASE_URL = 'https://kearixdyypnujpmxpimt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_cofuf63hvrFs-ZIPpp5fMA_uTjPz1-z';
const SUPABASE_TABLE = 'ticket_obs';
const SNAPSHOT_TABLE = 'upload_snapshots';
const LAST_UPLOAD_ID = 'last_upload';

const NOC_USERS = [
  { user: 'alysson@ultra', pass: 'Ultr@Net01', name: 'Alysson Cordeiro' },
  { user: 'joao@ultra', pass: '123456', name: 'João Fretes' },
  { user: 'gustavo@ultra', pass: 'Ultr@Net03', name: 'Gustavo Menegatt' },
  { user: 'adriel@ultra', pass: 'Ultr@Net04', name: 'Adriel Barbosa' },
  { user: 'luydi@ultra', pass: 'Ultr@Net05', name: 'Luydi Moraes' },
  { user: 'suporte@ultra', pass: 'Ultr@Net00', name: 'Suporte Técnico' },
];

const LOCAL_OBS_KEY = 'noc_ordens_sem_acesso_obs_v1';
const LOCAL_USER_KEY = 'noc_ordens_sem_acesso_user_v1';
const LOCAL_LAST_UPLOAD_KEY = 'noc_ordens_last_upload_v1';

let memoryUser = null;
let isSyncingObs = false;
let dailyChart = null;
let dailyChartType = 'bar';
let quickOfflineOnly = false;

const $ = id => document.getElementById(id);
if ($('appVersion')) $('appVersion').textContent = 'v' + APP_VERSION;
if ($('footerVersion')) $('footerVersion').textContent = 'Ordens sem acesso · v' + APP_VERSION;

let allRows = [], visibleRows = [];
let searchExpanded = true, filtersExpanded = false, cornerMinimized = false;
let obsStore = {};
let activeObsKey = '';
let activeObsRow = null;
let pendingAfterLogin = null;
let currentUser = loadSavedUser();

function setSyncStatus(label) {
  if ($('syncStatus')) $('syncStatus').textContent = `Sync: ${label}`;
}

function notify(msg, isError = false) {
  let toast = $('nocToast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'nocToast';
    toast.className = 'noc-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.classList.toggle('is-error', Boolean(isError));
  toast.classList.add('is-visible');
  clearTimeout(notify._t);
  notify._t = setTimeout(() => toast.classList.remove('is-visible'), 3500);
}

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}
function cleanSection(s) {
  return String(s || '').replace(/\r/g, ' ').replace(/[\t ]+/g, ' ').replace(/\s*[-=]{5,}\s*/g, ' ').replace(/\s{2,}/g, ' ').trim().replace(/^[：:>\-=\s]+|[：:>\-=\s]+$/g, '');
}
function extractSection(message, start, ends) {
  const text = String(message ?? '').replace(/\r\n?/g, '\n');
  const reStart = new RegExp(start + '\\s*:', 'i');
  const m = reStart.exec(text);
  if (!m) return '';
  const from = m.index + m[0].length;
  const rest = text.slice(from);
  let stop = rest.length;
  for (const end of ends) {
    const re = new RegExp(end, 'i');
    const hit = re.exec(rest);
    if (hit && hit.index < stop) stop = hit.index;
  }
  return cleanSection(rest.slice(0, stop));
}
function parseMessage(message) {
  const relato = extractSection(message, 'RELATO\\s+DO\\s+CLIENTE', ['STATUS\\s+DO\\s+FINANCEIRO', 'STATUS\\s+DO\\s+ACESSO', 'SINAL\\s+DA\\s+FIBRA', 'A[CÇ][ÕO]ES\\s+TOMADAS?', 'RESULTADO\\s+FINAL']);
  const sinal = extractSection(message, 'SINAL\\s+DA\\s+FIBRA', ['CLIENTE\\s+DOCUMENTADO\\s+NA\\s+CAIXA', 'QUAL\\s+O\\s+MELHOR\\s+SINAL', 'STATUS\\s+DA\\s+CAIXA', 'EXTRATO\\s+DE\\s+CONEXÕES', 'ACS\\s+CONFIGURADO', 'A[CÇ][ÕO]ES\\s+TOMADAS?', 'RESULTADO\\s+FINAL']);
  const acoes = extractSection(message, 'A[CÇ][ÕO]ES\\s+TOMADAS?', ['RESULTADO\\s+FINAL\\s*/?\\s*ENCAMINHAMENTO', 'RESULTADO\\s+FINAL']);
  return { Relato: relato, Sinal: sinal, Acoes: acoes };
}
function getCaixa(sinal) {
  const m = String(sinal || '').match(/(?:^|\n|\s)CAIXA\s*:\s*([^\n]+)/i);
  return m ? m[1].trim() : 'Não identificada';
}
function getOnuStatus(message) {
  const s = extractSection(message, 'SINAL\\s+DA\\s+FIBRA', ['CLIENTE\\s+DOCUMENTADO\\s+NA\\s+CAIXA', 'AÇÕES\\s+TOMADAS', 'RESULTADO\\s+FINAL']);
  const match = s.match(/(?:^|\s)STATUS\s*:\s*([^\n\r]+)/i);
  if (!match) return 'Não identificado';
  const v = norm(match[1]).replace(/[\s_]/g, '-');
  if (/\bon-?line\b|\bonline\b/.test(v)) return 'Online';
  if (/\boff-?line\b|\boffline\b/.test(v)) return 'Offline';
  return match[1].trim();
}
function toIsoDate(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const brMatch = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s|$)/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    let year = brMatch[3];
    if (year.length === 2) year = (Number(year) >= 70 ? '19' : '20') + year;
    return `${year}-${month}-${day}`;
  }
  const isoMatch = raw.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s|T|$)/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  return '';
}
function csvCell(v) {
  const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return '"' + s.replace(/"/g, '""') + '"';
}
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getTicketKey(r) {
  return [norm(r.AberturaIso || r.Abertura), norm(r.Login), norm(r.Cidade), norm(r.Caixa)].filter(Boolean).join('|') || norm(r.Mensagem).slice(0, 80);
}
function getUploadCompareKey(r) {
  return [norm(r.Login ?? r.login), norm(r.Cidade ?? r.cidade), norm(r.Caixa ?? r.caixa)]
    .filter(Boolean)
    .join('|') || norm(r.Mensagem ?? '').slice(0, 80);
}

/* ---------------- Supabase Headers ---------------- */
function supabaseHeaders(extra = {}) {
  return {
    'apikey': SUPABASE_PUBLISHABLE_KEY,
    'Authorization': `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

/* ---------------- Shared Last Upload Snapshot ---------------- */
function compactUploadRows(rows) {
  return rows.map(r => ({
    key: getUploadCompareKey(r),
    login: r.Login || '',
    cidade: r.Cidade || '',
    caixa: r.Caixa || '',
    onu: r.Onu || ''
  }));
}

function saveLocalLastUpload(payload) {
  try { localStorage.setItem(LOCAL_LAST_UPLOAD_KEY, JSON.stringify(payload)); } catch (_) {}
}
function loadLocalLastUpload() {
  try {
    const raw = localStorage.getItem(LOCAL_LAST_UPLOAD_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}
function clearLocalLastUpload() {
  try { localStorage.removeItem(LOCAL_LAST_UPLOAD_KEY); } catch (_) {}
}

async function fetchSharedLastUpload() {
  if (SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY) {
    try {
      const url = `${SUPABASE_URL}/rest/v1/${SNAPSHOT_TABLE}?id=eq.${encodeURIComponent(LAST_UPLOAD_ID)}&select=id,saved_at,author,total,rows_json`;
      const res = await fetch(url, { headers: supabaseHeaders(), cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data[0]) {
          const snap = {
            id: data[0].id,
            savedAt: data[0].saved_at,
            author: data[0].author || 'Analista',
            total: data[0].total ?? (data[0].rows_json?.length || 0),
            rows: Array.isArray(data[0].rows_json) ? data[0].rows_json : []
          };
          saveLocalLastUpload(snap);
          return snap;
        }
      }
    } catch (_) {}
  }
  return loadLocalLastUpload();
}

async function upsertSharedLastUpload(rows) {
  const payload = {
    id: LAST_UPLOAD_ID,
    saved_at: new Date().toISOString(),
    author: currentUser?.name || 'Analista',
    total: rows.length,
    rows_json: compactUploadRows(rows)
  };
  saveLocalLastUpload({
    id: payload.id,
    savedAt: payload.saved_at,
    author: payload.author,
    total: payload.total,
    rows: payload.rows_json
  });

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return false;
  try {
    const url = `${SUPABASE_URL}/rest/v1/${SNAPSHOT_TABLE}?on_conflict=id`;
    const res = await fetch(url, {
      method: 'POST',
      headers: supabaseHeaders({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([payload])
    });
    return res.ok;
  } catch (_) {
    return false;
  }
}

async function deleteSharedLastUpload() {
  clearLocalLastUpload();
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return false;
  try {
    const url = `${SUPABASE_URL}/rest/v1/${SNAPSHOT_TABLE}?id=eq.${encodeURIComponent(LAST_UPLOAD_ID)}`;
    const res = await fetch(url, { method: 'DELETE', headers: supabaseHeaders({ 'Prefer': 'return=minimal' }) });
    return res.ok;
  } catch (_) {
    return false;
  }
}

function diffUploadRows(prevRows = [], currRows = []) {
  const prevMap = new Map(prevRows.map(r => [r.key, r]));
  const currMap = new Map(currRows.map(r => [r.key, r]));
  let added = 0, removed = 0, kept = 0, toOnline = 0, toOffline = 0;

  for (const [k, curr] of currMap.entries()) {
    if (!prevMap.has(k)) added += 1;
    else {
      kept += 1;
      const prev = prevMap.get(k);
      if (prev.onu !== 'Online' && curr.onu === 'Online') toOnline += 1;
      if (prev.onu !== 'Offline' && curr.onu === 'Offline') toOffline += 1;
    }
  }
  for (const k of prevMap.keys()) {
    if (!currMap.has(k)) removed += 1;
  }
  return { prevTotal: prevRows.length, currTotal: currRows.length, added, removed, kept, toOnline, toOffline };
}

function renderUploadCompareUI(text, diff, canClear = false) {
  if ($('compareSummary')) $('compareSummary').textContent = text;
  if ($('cmpAdded')) $('cmpAdded').textContent = diff ? diff.added : 0;
  if ($('cmpRemoved')) $('cmpRemoved').textContent = diff ? diff.removed : 0;
  if ($('cmpKept')) $('cmpKept').textContent = diff ? diff.kept : 0;
  if ($('cmpToOnline')) $('cmpToOnline').textContent = diff ? diff.toOnline : 0;
  if ($('cmpToOffline')) $('cmpToOffline').textContent = diff ? diff.toOffline : 0;
  if ($('clearLastUpload')) $('clearLastUpload').disabled = !canClear;
}

async function compareAndUpdateSharedUpload(rows) {
  const prev = await fetchSharedLastUpload();
  const currCompact = compactUploadRows(rows);

  if (prev && Array.isArray(prev.rows) && prev.rows.length) {
    const diff = diffUploadRows(prev.rows, currCompact);
    const delta = diff.currTotal - diff.prevTotal;
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    const when = prev.savedAt
      ? new Date(prev.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : 'anterior';
    renderUploadCompareUI(
      `Último envio de ${prev.author || 'Analista'} (${when}, ${diff.prevTotal}) → Agora (${diff.currTotal}) · Saldo ${sign}`,
      diff,
      true
    );
  } else {
    renderUploadCompareUI(`Base salva com ${rows.length} chamados. Próximo envio da equipe compara com este.`, null, true);
  }

  const synced = await upsertSharedLastUpload(rows);
  if (!synced) notify('Base salva localmente; verifique upload_snapshots no Supabase.', true);
}

/* ---------------- Auth & Obs ---------------- */
function loadLocalObs() {
  try {
    const raw = localStorage.getItem(LOCAL_OBS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') obsStore = parsed;
  } catch (_) {}
}
function saveLocalObs() {
  try { localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(obsStore)); } catch (_) {}
}

function loadSavedUser() {
  try {
    const raw = sessionStorage.getItem(LOCAL_USER_KEY) || localStorage.getItem(LOCAL_USER_KEY);
    return raw ? JSON.parse(raw) : memoryUser;
  } catch (_) { return memoryUser; }
}
function setSavedUser(u) {
  currentUser = u;
  memoryUser = u;
  try {
    if (u) sessionStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
    else {
      sessionStorage.removeItem(LOCAL_USER_KEY);
      localStorage.removeItem(LOCAL_USER_KEY);
    }
  } catch (_) {}
  updateAuthUI();
  if (!currentUser) openLoginModal();
}
function updateAuthUI() {
  const status = $('authStatus');
  const btn = $('authBtn');
  if (status) status.textContent = currentUser ? `Analista: ${currentUser.name}` : 'Não autenticado';
  if (btn) btn.textContent = currentUser ? 'Sair' : 'Entrar';
}

async function syncSharedObs() {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || isSyncingObs) return;
  isSyncingObs = true;
  setSyncStatus('atualizando...');
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?select=id,ticket_key,author,time,text&order=id.asc`;
    const res = await fetch(endpoint, { method: 'GET', headers: supabaseHeaders(), cache: 'no-store' });
    if (!res.ok) { setSyncStatus(`erro ${res.status}`); return; }
    const rows = await res.json();
    if (Array.isArray(rows)) {
      const grouped = {};
      for (const r of rows) {
        if (!r || !r.ticket_key || !r.text) continue;
        const k = String(r.ticket_key);
        if (!grouped[k]) grouped[k] = [];
        grouped[k].push({
          id: r.id ?? null,
          author: String(r.author || 'Analista'),
          time: String(r.time || ''),
          text: String(r.text || '')
        });
      }
      obsStore = grouped;
      saveLocalObs();
      setSyncStatus('ok');
      if (activeObsRow) renderObsModal(activeObsRow);
      else render();
    }
  } catch (_) {
    setSyncStatus('offline');
  } finally {
    isSyncingObs = false;
  }
}

async function pushSharedObs(key, entry) {
  const safeKey = String(key || '').trim();
  if (!safeKey || !entry || !entry.text) return;
  obsStore[safeKey] = Array.isArray(obsStore[safeKey]) ? obsStore[safeKey] : [];
  obsStore[safeKey].push(entry);
  saveLocalObs();
  if (activeObsRow) renderObsModal(activeObsRow);

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return;
  setSyncStatus('salvando...');
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}`, {
      method: 'POST',
      headers: supabaseHeaders({ 'Prefer': 'return=representation' }),
      body: JSON.stringify([{
        ticket_key: safeKey,
        author: String(entry.author || 'Analista'),
        time: String(entry.time || ''),
        text: String(entry.text || '')
      }])
    });
    if (!res.ok) { setSyncStatus('falha'); notify('Salvo localmente; falha ao sincronizar.', true); return; }
    const inserted = await res.json();
    if (Array.isArray(inserted) && inserted[0]?.id != null) { entry.id = inserted[0].id; saveLocalObs(); }
    setSyncStatus('ok');
    notify('Observação salva.');
  } catch (_) {
    setSyncStatus('offline');
    notify('Salvo localmente; sem conexão com o Supabase.', true);
  }
}

async function deleteSharedObs(key, index, entry) {
  const safeKey = String(key || '').trim();
  if (!safeKey || !Array.isArray(obsStore[safeKey])) return;
  const backup = [...obsStore[safeKey]];
  const target = entry || obsStore[safeKey][index];
  obsStore[safeKey].splice(index, 1);
  if (!obsStore[safeKey].length) delete obsStore[safeKey];
  saveLocalObs();
  if (activeObsRow) renderObsModal(activeObsRow);

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !target) return;
  setSyncStatus('apagando...');
  try {
    let endpoint = '';
    if (target.id !== undefined && target.id !== null) {
      endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?id=eq.${encodeURIComponent(target.id)}`;
    } else {
      const params = new URLSearchParams({
        ticket_key: `eq.${safeKey}`,
        author: `eq.${target.author || ''}`,
        time: `eq.${target.time || ''}`,
        text: `eq.${target.text || ''}`
      });
      endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?${params.toString()}`;
    }
    const res = await fetch(endpoint, { method: 'DELETE', headers: supabaseHeaders({ 'Prefer': 'return=minimal' }) });
    if (!res.ok) {
      obsStore[safeKey] = backup; saveLocalObs();
      if (activeObsRow) renderObsModal(activeObsRow);
      setSyncStatus('falha'); notify('Não foi possível apagar no Supabase.', true); return;
    }
    setSyncStatus('ok'); notify('Observação apagada.');
  } catch (_) {
    obsStore[safeKey] = backup; saveLocalObs();
    if (activeObsRow) renderObsModal(activeObsRow);
    setSyncStatus('offline'); notify('Erro de rede ao apagar observação.', true);
  }
}

/* ---------------- Modals ---------------- */
function openLoginModal(afterAction = null) {
  pendingAfterLogin = afterAction;
  if ($('loginError')) $('loginError').textContent = '';
  if ($('loginUser')) $('loginUser').value = '';
  if ($('loginPass')) $('loginPass').value = '';
  $('loginModal')?.classList.remove('hidden');
  $('loginUser')?.focus();
}
function closeLoginModal() { $('loginModal')?.classList.add('hidden'); }

function openObsModal(row) {
  if (!currentUser) { openLoginModal(() => openObsModal(row)); return; }
  activeObsRow = row;
  activeObsKey = getTicketKey(row);
  if ($('obsModalTitle')) $('obsModalTitle').textContent = `Observações · ${row.Login || 'Sem login'}`;
  if ($('obsModalMeta')) $('obsModalMeta').textContent = `${row.Cidade || ''} ${row.Caixa ? '· ' + row.Caixa : ''} ${row.Abertura ? '· ' + row.Abertura : ''}`;
  renderObsModal(row);
  $('obsModal')?.classList.remove('hidden');
  $('obsInput')?.focus();
}
function closeObsModal() {
  activeObsKey = ''; activeObsRow = null;
  $('obsModal')?.classList.add('hidden');
  render();
}

function renderObsModal(row) {
  const listEl = $('obsList');
  if (!listEl) return;
  const key = getTicketKey(row);
  const items = Array.isArray(obsStore[key]) ? obsStore[key] : [];
  if (!items.length) {
    listEl.innerHTML = '<div class="muted">Nenhuma observação registrada para este chamado.</div>';
    return;
  }
  listEl.innerHTML = items.map((it, idx) => `
    <div class="obs-item">
      <div class="obs-head">
        <b>${esc(it.author || 'Analista')}</b>
        <div class="obs-actions">
          <span>${esc(it.time || '')}</span>
          <button type="button" class="btn-del-obs" data-idx="${idx}" title="Apagar observação">Apagar</button>
        </div>
      </div>
      <div class="obs-body">${esc(it.text || '')}</div>
    </div>
  `).join('');
  listEl.querySelectorAll('.btn-del-obs').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!currentUser) { openLoginModal(() => renderObsModal(row)); return; }
      const idx = Number(btn.getAttribute('data-idx'));
      const targetItem = items[idx];
      if (Number.isNaN(idx) || !targetItem) return;
      await deleteSharedObs(key, idx, targetItem);
    });
  });
}

function formatObsCell(r) {
  const items = Array.isArray(obsStore[r._key]) ? obsStore[r._key] : [];
  const last = items.length ? items[items.length - 1] : null;
  const summary = last ? `${esc(last.author)}: ${esc(last.text)} (${items.length})` : '<span class="muted">+ Descrever obs</span>';
  return `<button type="button" class="obs-btn" data-key="${esc(r._key)}">${summary}</button>`;
}

/* ---------------- Rendering & Chart ---------------- */
function setSearchOpen(open) {
  searchExpanded = Boolean(open);
  $('searchBox')?.classList.toggle('open', searchExpanded);
  if (searchExpanded) $('search')?.focus();
}
function setFiltersOpen(open) {
  filtersExpanded = Boolean(open);
  $('filterPanel')?.classList.toggle('hidden', !filtersExpanded);
  if ($('toggleFilters')) $('toggleFilters').textContent = filtersExpanded ? 'Ocultar avançados' : 'Filtros avançados';
}

function renderCornerAlerts(rows) {
  const box = $('cornerAlerts'), body = $('cornerBody');
  if (!box || !body) return;
  if (!rows.length) { box.classList.add('hidden'); body.innerHTML = ''; return; }
  const groups = new Map();
  rows.forEach(r => {
    const c = String(r.Caixa || '').trim();
    if (!c || norm(c) === 'nao identificada') return;
    const key = norm(c);
    if (!groups.has(key)) groups.set(key, { caixa: c, calls: [] });
    groups.get(key).calls.push(r);
  });
  const multiCtos = [...groups.values()].filter(g => g.calls.length >= CTO_MULTI_MIN).sort((a, b) => b.calls.length - a.calls.length);
  if (!multiCtos.length) { box.classList.add('hidden'); body.innerHTML = ''; return; }
  box.classList.remove('hidden');
  const activeCaixa = norm($('fCaixa')?.value || '');
  body.innerHTML = `<div class="corner-group"><div class="corner-title">Caixas com múltiplos chamados</div>${multiCtos.map(g => {
    const active = activeCaixa && activeCaixa === norm(g.caixa);
    return `<button type="button" class="corner-item warn ${active ? 'active' : ''}" data-caixa="${esc(g.caixa)}"><b>${g.calls.length} chamados</b><span>${esc(g.caixa)}</span></button>`;
  }).join('')}</div>`;
  body.querySelectorAll('.corner-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-caixa') || '';
      if (!target || !$('fCaixa')) return;
      $('fCaixa').value = norm($('fCaixa').value) === norm(target) ? '' : target;
      render();
    });
  });
}

function renderDailyChart(rows) {
  const canvas = $('dailyOnuChart');
  if (!canvas || !window.Chart) return;
  const byDay = new Map();
  for (const r of rows) {
    const day = r.AberturaIso || (r.Abertura ? String(r.Abertura).slice(0, 10) : 'Sem data');
    if (!byDay.has(day)) byDay.set(day, { total: 0, online: 0, offline: 0 });
    const entry = byDay.get(day);
    entry.total += 1;
    if (r.Onu === 'Online') entry.online += 1;
    if (r.Onu === 'Offline') entry.offline += 1;
  }
  const labels = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
  const series = {
    total: labels.map(d => byDay.get(d).total),
    online: labels.map(d => byDay.get(d).online),
    offline: labels.map(d => byDay.get(d).offline)
  };

  if (!dailyChart) {
    dailyChart = new Chart(canvas, {
      type: dailyChartType,
      data: {
        labels,
        datasets: [
          { label: 'Total de chamados', data: series.total, borderColor: '#818cf8', backgroundColor: 'rgba(99,102,241,0.35)', tension: 0.3 },
          { label: 'ONU Online', data: series.online, borderColor: '#34d399', backgroundColor: 'rgba(52,211,153,0.45)', tension: 0.3 },
          { label: 'ONU Offline', data: series.offline, borderColor: '#f87171', backgroundColor: 'rgba(248,113,113,0.45)', tension: 0.3 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#eef2ff' } } },
        scales: {
          x: { ticks: { color: '#9aa6c7' }, grid: { color: 'rgba(148,163,255,0.1)' } },
          y: { beginAtZero: true, ticks: { color: '#9aa6c7', precision: 0 }, grid: { color: 'rgba(148,163,255,0.1)' } }
        }
      }
    });
    return;
  }

  dailyChart.config.type = dailyChartType;
  dailyChart.data.labels = labels;
  dailyChart.data.datasets[0].data = series.total;
  dailyChart.data.datasets[1].data = series.online;
  dailyChart.data.datasets[2].data = series.offline;
  dailyChart.update();
}

function render() {
  const q = norm($('search')?.value || '');
  const f = {
    conexao: $('fConexao')?.value || '',
    onu: quickOfflineOnly ? 'Offline' : ($('fOnu')?.value || ''),
    colaborador: norm($('fColaborador')?.value || ''),
    de: $('fAberturaDe')?.value || '',
    ate: $('fAberturaAte')?.value || '',
    cidade: norm($('fCidade')?.value || ''),
    caixa: norm($('fCaixa')?.value || '')
  };

  const chartBaseRows = allRows.filter(r => {
    const dateOk = (!f.de || (r.AberturaIso && r.AberturaIso >= f.de)) && (!f.ate || (r.AberturaIso && r.AberturaIso <= f.ate));
    const checks = (!f.conexao || norm(r['Status conexão']) === norm(f.conexao)) && dateOk && (!f.colaborador || norm(r.Colaborador).includes(f.colaborador)) && (!f.cidade || norm(r.Cidade).includes(f.cidade)) && (!f.caixa || norm(r.Caixa).includes(f.caixa));
    const obsText = (obsStore[r._key] || []).map(x => `${x.author} ${x.text}`).join(' ');
    const search = !q || [r.Cidade, r.Login, r.Colaborador, r.Relato, r.Sinal, r.Acoes, r.Caixa, r.Abertura, obsText].some(v => norm(v).includes(q));
    return checks && search;
  });

  const rows = chartBaseRows.filter(r => !f.onu || r.Onu === f.onu);

  visibleRows = rows;
  renderCornerAlerts(rows);
  renderDailyChart(chartBaseRows);
  if ($('shown')) $('shown').textContent = `${rows.length} de ${allRows.length} chamados`;
  if ($('matches')) $('matches').textContent = rows.length;
  if ($('export')) $('export').disabled = !rows.length;
  const body = $('tbody');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty">Nenhum chamado corresponde aos filtros.</td></tr>';
    return;
  }
  body.innerHTML = rows.map(r => `<tr><td class="muted">${esc(r.Abertura)}</td><td class="city">${esc(r.Cidade)}</td><td class="muted">${esc(r.Colaborador)}</td><td class="mono">${esc(r.Login)}</td><td class="sectioncell"><div class="sectiontext">${esc(r.Relato)}</div></td><td class="sectioncell"><div class="sectiontext">${esc(r.Sinal)}</div></td><td class="sectioncell"><div class="sectiontext">${esc(r.Acoes)}</div></td><td class="obscell">${formatObsCell(r)}</td></tr>`).join('');
  body.querySelectorAll('.obs-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.getAttribute('data-key') || '';
      const row = allRows.find(item => item._key === k);
      if (row) openObsModal(row);
    });
  });
}

function setupFilters() {
  ['fConexao', 'fOnu', 'fColaborador', 'fAberturaDe', 'fAberturaAte', 'fCidade', 'fCaixa', 'search', 'toggleSearch', 'toggleFilters', 'quickOffline'].forEach(id => {
    if ($(id)) $(id).disabled = false;
  });
}

function processRows(matrix) {
  if (!matrix.length) throw Error('A planilha está vazia.');
  const first = (matrix[0] || []).map(v => String(v ?? '').trim());
  const headerNorm = first.map(norm);
  const hasHeader = headerNorm.some(v => ['abertura', 'status', 'cidade', 'colaborador', 'login', 'mensagem', 'mensagens', 'status conexao', 'status de conexao'].includes(v));
  const rows = hasHeader ? matrix.slice(1) : matrix;
  let idx;
  if (hasHeader) {
    const find = (names) => { for (const n of names) { const i = headerNorm.indexOf(norm(n)); if (i >= 0) return i; } return -1; };
    idx = { Abertura: find(['Abertura']), Cliente: find(['Cliente']), Cidade: find(['Cidade']), Colaborador: find(['Colaborador']), Conexao: find(['Status conexão', 'Status de conexão']), Mensagem: find(['Mensagem', 'Mensagens']), Login: find(['Login']) };
    if (idx.Conexao < 0 || idx.Mensagem < 0) throw Error('Não localizei as colunas Status conexão e Mensagem.');
  } else if (first.length >= 8) {
    idx = { Abertura: 0, Cliente: 2, Cidade: 3, Colaborador: 4, Conexao: 5, Mensagem: 6, Login: 7 };
  } else {
    idx = { Abertura: 0, Cidade: 2, Colaborador: 3, Conexao: 4, Mensagem: 5, Login: 6 };
  }
  const val = (row, i) => i >= 0 ? String(row[i] ?? '') : '';
  allRows = rows.filter(row => row.some(v => String(v ?? '').trim() !== '')).map(row => {
    const o = { Abertura: val(row, idx.Abertura), Cidade: val(row, idx.Cidade), Colaborador: val(row, idx.Colaborador), 'Status conexão': val(row, idx.Conexao), Mensagem: val(row, idx.Mensagem), Login: val(row, idx.Login) };
    const parts = parseMessage(o.Mensagem);
    o.Relato = parts.Relato; o.Sinal = parts.Sinal; o.Acoes = parts.Acoes;
    o.AberturaIso = toIsoDate(o.Abertura);
    o.Onu = getOnuStatus(o.Mensagem);
    o.Caixa = getCaixa(o.Sinal);
    o._key = getTicketKey(o);
    return o;
  });
  $('total').textContent = allRows.length;
  $('sim').textContent = allRows.filter(r => norm(r['Status conexão']) === 'sim').length;
  $('onuOffline').textContent = allRows.filter(r => r.Onu === 'Offline').length;
  setupFilters();
  render();
  syncSharedObs();
  compareAndUpdateSharedUpload(allRows).catch(() => {});
}

function parseCSV(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const delim = (firstLine.match(/;/g)?.length || 0) >= (firstLine.match(/,/g)?.length || 0) ? ';' : ',';
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (quoted) {
      if (c === '"' && n === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; }
      else { field += c; }
    } else if (c === '"') { quoted = true; }
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && n === '\n') i++;
      row.push(field); field = '';
      if (row.some(v => String(v).trim() !== '')) rows.push(row);
      row = [];
    } else { field += c; }
  }
  row.push(field);
  if (row.some(v => String(v).trim() !== '')) rows.push(row);
  return rows;
}

async function loadFile(file) {
  try {
    if (!window.XLSX) throw Error('A biblioteca XLSX não carregou.');
    let matrix;
    if (file.name.toLowerCase().endsWith('.csv')) {
      const text = await file.text();
      matrix = parseCSV(text.replace(/^\uFEFF/, ''));
    } else {
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data, { type: 'array', raw: false, cellDates: false });
      const ws = wb.Sheets[wb.SheetNames[0]];
      matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: false });
    }
    processRows(matrix);
    notify(`Planilha carregada: ${allRows.length} chamados.`);
  } catch (e) {
    notify('Não foi possível ler a planilha: ' + e.message, true);
  }
}

/* ---------------- Events ---------------- */
if ($('file')) $('file').addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
if (drop) {
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag'); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });
}
$('quickOffline')?.addEventListener('click', () => {
  quickOfflineOnly = !quickOfflineOnly;
  $('quickOffline')?.classList.toggle('active', quickOfflineOnly);
  if ($('fOnu')) $('fOnu').value = quickOfflineOnly ? 'Offline' : '';
  render();
});
if ($('toggleSearch')) $('toggleSearch').addEventListener('click', () => setSearchOpen(!searchExpanded));
if ($('toggleFilters')) $('toggleFilters').addEventListener('click', () => setFiltersOpen(!filtersExpanded));
if ($('toggleCorner')) $('toggleCorner').addEventListener('click', () => {
  cornerMinimized = !cornerMinimized;
  $('cornerBody')?.classList.toggle('hidden', cornerMinimized);
  $('toggleCorner').textContent = cornerMinimized ? 'Expandir' : 'Minimizar';
});
if ($('search')) $('search').addEventListener('input', render);
['fConexao', 'fOnu', 'fAberturaDe', 'fAberturaAte'].forEach(id => { if ($(id)) $(id).addEventListener('change', render); });
['fCidade', 'fCaixa', 'fColaborador'].forEach(id => { if ($(id)) $(id).addEventListener('input', render); });
if ($('clearFilters')) $('clearFilters').addEventListener('click', () => {
  quickOfflineOnly = false;
  $('quickOffline')?.classList.remove('active');
  ['fConexao', 'fOnu', 'fColaborador', 'fAberturaDe', 'fAberturaAte', 'fCidade', 'fCaixa'].forEach(id => { if ($(id)) $(id).value = ''; });
  if ($('search')) $('search').value = '';
  render();
});

$('refreshLastUpload')?.addEventListener('click', async () => {
  const snap = await fetchSharedLastUpload();
  if (!snap || !snap.total) {
    renderUploadCompareUI('Nenhuma base salva na equipe ainda.', null, false);
    return;
  }
  const when = snap.savedAt ? new Date(snap.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  if (allRows.length) {
    const diff = diffUploadRows(snap.rows, compactUploadRows(allRows));
    const delta = diff.currTotal - diff.prevTotal;
    const sign = delta >= 0 ? `+${delta}` : `${delta}`;
    renderUploadCompareUI(
      `Último envio de ${snap.author} (${when}, ${diff.prevTotal}) → Agora (${diff.currTotal}) · Saldo ${sign}`,
      diff,
      true
    );
  } else {
    renderUploadCompareUI(
      `Última base da equipe: ${snap.author} (${when}, ${snap.total} chamados). Carregue uma planilha para comparar.`,
      null,
      true
    );
  }
  notify('Base da equipe atualizada.');
});

$('clearLastUpload')?.addEventListener('click', async () => {
  const ok = await deleteSharedLastUpload();
  renderUploadCompareUI('Base limpa. Carregue uma planilha para iniciar uma nova comparação.', null, false);
  notify(ok ? 'Base compartilhada removida.' : 'Base local removida.', !ok);
});

$('chartModeBar')?.addEventListener('click', () => {
  dailyChartType = 'bar';
  $('chartModeBar')?.classList.add('active');
  $('chartModeLine')?.classList.remove('active');
  renderDailyChart(visibleRows);
});
$('chartModeLine')?.addEventListener('click', () => {
  dailyChartType = 'line';
  $('chartModeLine')?.classList.add('active');
  $('chartModeBar')?.classList.remove('active');
  renderDailyChart(visibleRows);
});

if ($('export')) $('export').addEventListener('click', () => {
  if (!visibleRows.length) return;
  const lines = [
    ['Abertura', 'Cidade', 'Colaborador', 'Login', 'Relato do cliente', 'Sinal da fibra', 'Ações tomadas', 'Observações'].map(csvCell).join(';'),
    ...visibleRows.map(r => {
      const obsText = (obsStore[r._key] || []).map(o => `[${o.time || ''}] ${o.author || ''}: ${o.text || ''}`).join(' | ');
      return [r.Abertura, r.Cidade, r.Colaborador, r.Login, r.Relato, r.Sinal, r.Acoes, obsText].map(csvCell).join(';');
    })
  ];
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ordens_sem_acesso_filtradas.csv';
  a.click();
  URL.revokeObjectURL(url);
});

if ($('authBtn')) $('authBtn').addEventListener('click', () => {
  if (currentUser) setSavedUser(null);
  else openLoginModal();
});

if ($('loginForm')) $('loginForm').addEventListener('submit', e => {
  e.preventDefault();
  const u = String($('loginUser')?.value || '').trim().toLowerCase();
  const p = String($('loginPass')?.value || '').trim();
  const found = NOC_USERS.find(item => String(item.user || '').trim().toLowerCase() === u && String(item.pass || '') === p);
  if (!found) {
    if ($('loginError')) $('loginError').textContent = 'Usuário ou senha inválidos.';
    return;
  }
  if ($('loginError')) $('loginError').textContent = '';
  const next = pendingAfterLogin;
  pendingAfterLogin = null;
  setSavedUser({ user: found.user, name: found.name });
  closeLoginModal();
  syncSharedObs().catch(() => {});
  if (typeof next === 'function') next();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && activeObsRow) closeObsModal();
});

if ($('obsClose')) $('obsClose').addEventListener('click', closeObsModal);
if ($('obsForm')) $('obsForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeObsKey || !activeObsRow) return;
  if (!currentUser) { openLoginModal(() => $('obsInput')?.focus()); return; }
  const txt = String($('obsInput')?.value || '').trim();
  if (!txt) return;
  const now = new Date();
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · ' + now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if ($('obsInput')) $('obsInput').value = '';
  await pushSharedObs(activeObsKey, { author: currentUser.name, time, text: txt });
});

loadLocalObs();
updateAuthUI();
fetchSharedLastUpload().then(snap => {
  if (snap && snap.total) {
    const when = snap.savedAt ? new Date(snap.savedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    renderUploadCompareUI(
      `Última base da equipe: ${snap.author} (${when}, ${snap.total} chamados). Carregue uma planilha para comparar.`,
      null,
      true
    );
  }
}).catch(() => {});
if (!currentUser) openLoginModal();
else {
  closeLoginModal();
  syncSharedObs().catch(() => {});
}
setInterval(() => {
  if (!document.hidden) syncSharedObs().catch(() => {});
}, 15000);
