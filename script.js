const APP_VERSION = '2.2.2';
const CTO_MULTI_MIN = 2;

const SUPABASE_URL = 'https://kearixdyypnujpmxpimt.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_cofuf63hvrFs-ZIPpp5fMA_uTjPz1-z';
const SUPABASE_TABLE = 'ticket_obs';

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

let memoryUser = null;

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

function norm(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}
function cleanSection(s) {
  return String(s || '').replace(/\r/g, ' ').replace(/[\t ]+/g, ' ').replace(/\s*[-=]{5,}\s*/g, ' ').replace(/\s{2,}/g, ' ').trim().replace(/^[：:>\-=\s]+|[：:>\-=\s]+$/g, '');
}
function extractSection(message, start, ends) {
  const text = String(message ?? '').replace(/\r\n?/g, '\n');
  const reStart = new RegExp(start + '\s*:', 'i');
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
  const relato = extractSection(message, 'RELATO\s+DO\s+CLIENTE', ['STATUS\s+DO\s+FINANCEIRO', 'STATUS\s+DO\s+ACESSO', 'SINAL\s+DA\s+FIBRA', 'A[CÇ][ÕO]ES\s+TOMADAS?', 'RESULTADO\s+FINAL']);
  const sinal = extractSection(message, 'SINAL\s+DA\s+FIBRA', ['CLIENTE\s+DOCUMENTADO\s+NA\s+CAIXA', 'QUAL\s+O\s+MELHOR\s+SINAL', 'STATUS\s+DA\s+CAIXA', 'EXTRATO\s+DE\s+CONEXÕES', 'ACS\s+CONFIGURADO', 'A[CÇ][ÕO]ES\s+TOMADAS?', 'RESULTADO\s+FINAL']);
  const acoes = extractSection(message, 'A[CÇ][ÕO]ES\s+TOMADAS?', ['RESULTADO\s+FINAL\s*/?\s*ENCAMINHAMENTO', 'RESULTADO\s+FINAL']);
  return { Relato: relato, Sinal: sinal, Acoes: acoes };
}
function getCaixa(sinal) {
  const m = String(sinal || '').match(/(?:^|\n|\s)CAIXA\s*:\s*([^\n]+)/i);
  return m ? m[1].trim() : 'Não identificada';
}
function getOnuStatus(message) {
  const s = extractSection(message, 'SINAL\s+DA\s+FIBRA', ['CLIENTE\s+DOCUMENTADO\s+NA\s+CAIXA', 'AÇÕES\s+TOMADAS', 'RESULTADO\s+FINAL']);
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
  const brMatch = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})(?:\s|$)/);
  if (brMatch) {
    const day = brMatch[1].padStart(2, '0');
    const month = brMatch[2].padStart(2, '0');
    let year = brMatch[3];
    if (year.length === 2) year = (Number(year) >= 70 ? '19' : '20') + year;
    return `${year}-${month}-${day}`;
  }
  const isoMatch = raw.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:\s|T|$)/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  return '';
}
function csvCell(v) {
  let s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  return '"' + s.replace(/"/g, '""') + '"';
}
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getTicketKey(r) {
  return [norm(r.Abertura), norm(r.Login), norm(r.Cidade), norm(r.Caixa)].filter(Boolean).join('|') || norm(r.Mensagem).slice(0, 80);
}

function loadLocalObs() {
  try {
    const raw = localStorage.getItem(LOCAL_OBS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object') obsStore = parsed;
  } catch (_) {}
}
function saveLocalObs() {
  try {
    localStorage.setItem(LOCAL_OBS_KEY, JSON.stringify(obsStore));
  } catch (_) {}
}

function loadSavedUser() {
  try {
    const raw = sessionStorage.getItem(LOCAL_USER_KEY) || localStorage.getItem(LOCAL_USER_KEY);
    return raw ? JSON.parse(raw) : memoryUser;
  } catch (_) {
    return memoryUser;
  }
}
function setSavedUser(u) {
  currentUser = u;
  memoryUser = u;
  try {
    if (u) {
      sessionStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
    } else {
      sessionStorage.removeItem(LOCAL_USER_KEY);
      localStorage.removeItem(LOCAL_USER_KEY);
    }
  } catch (_) {}
  updateAuthUI();
  if (!currentUser) {
    openLoginModal();
    forceOpenLoginModal();
  }
}
function updateAuthUI() {
  const status = $('authStatus');
  const btn = $('authBtn');
  if (status) {
    status.textContent = currentUser ? `Analista: ${currentUser.name}` : 'Não autenticado';
  }
  if (btn) {
    btn.textContent = currentUser ? 'Sair' : 'Entrar';
  }
}

function supabaseHeaders(extra = {}) {
  return {
    'apikey': SUPABASE_PUBLISHABLE_KEY,
    'Authorization': `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    'Content-Type': 'application/json',
    ...extra
  };
}

async function syncSharedObs() {
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return;
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?select=id,ticket_key,author,time,text&order=id.asc`;
    const res = await fetch(endpoint, { method: 'GET', headers: supabaseHeaders(), cache: 'no-store' });
    if (!res.ok) {
      console.warn('Falha ao sincronizar obs no Supabase:', res.status);
      return;
    }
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
      render();
      if (activeObsRow) renderObsModal(activeObsRow);
    }
  } catch (err) {
    console.warn('Erro de rede ao sincronizar obs:', err);
  }
}

async function pushSharedObs(key, entry) {
  const safeKey = String(key || '').trim();
  if (!safeKey || !entry || !entry.text) return;

  obsStore[safeKey] = Array.isArray(obsStore[safeKey]) ? obsStore[safeKey] : [];
  obsStore[safeKey].push(entry);
  saveLocalObs();
  render();
  if (activeObsRow) renderObsModal(activeObsRow);

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) return;
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: supabaseHeaders({ 'Prefer': 'return=minimal' }),
      body: JSON.stringify([{
        ticket_key: safeKey,
        author: String(entry.author || 'Analista'),
        time: String(entry.time || ''),
        text: String(entry.text || '')
      }])
    });
    if (!res.ok) {
      const errText = await res.text();
      console.warn('Falha ao salvar obs no Supabase:', res.status, errText);
      return;
    }
    await syncSharedObs();
  } catch (err) {
    console.warn('Erro de rede ao salvar obs:', err);
  }
}

async function deleteSharedObs(key, index, entry) {
  const safeKey = String(key || '').trim();
  if (!safeKey || !Array.isArray(obsStore[safeKey])) return;

  const target = entry || obsStore[safeKey][index];
  obsStore[safeKey].splice(index, 1);
  if (!obsStore[safeKey].length) {
    delete obsStore[safeKey];
  }
  saveLocalObs();
  render();
  if (activeObsRow) renderObsModal(activeObsRow);

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !target) return;
  try {
    let endpoint = '';
    if (target.id !== undefined && target.id !== null) {
      endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?id=eq.${encodeURIComponent(target.id)}`;
    } else {
      const params = new URLSearchParams({
        ticket_key: `eq.${safeKey}`,
        text: `eq.${target.text || ''}`
      });
      endpoint = `${SUPABASE_URL}/rest/v1/${SUPABASE_TABLE}?${params.toString()}`;
    }

    const res = await fetch(endpoint, {
      method: 'DELETE',
      headers: supabaseHeaders({ 'Prefer': 'return=minimal' })
    });
    if (!res.ok) {
      const errText = await res.text();
      console.warn('Falha ao apagar obs no Supabase:', res.status, errText);
    }
  } catch (err) {
    console.warn('Erro de rede ao apagar obs:', err);
  }
}

function openLoginModal(afterAction = null) {
  pendingAfterLogin = afterAction;
  if ($('loginError')) $('loginError').textContent = '';
  if ($('loginUser')) $('loginUser').value = '';
  if ($('loginPass')) $('loginPass').value = '';
  if ($('loginModal')) $('loginModal').classList.remove('hidden');
  if ($('loginUser')) $('loginUser').focus();
}

function forceCloseLoginModal() {
  const modal = $('loginModal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.setProperty('display', 'none', 'important');
  }
}

function forceOpenLoginModal() {
  const modal = $('loginModal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.setProperty('display', 'flex', 'important');
  }
}

function openObsModal(row) {
  if (!currentUser) {
    openLoginModal(() => openObsModal(row));
    forceOpenLoginModal();
    return;
  }
  activeObsRow = row;
  activeObsKey = getTicketKey(row);
  if ($('obsModalTitle')) $('obsModalTitle').textContent = `Observações · ${row.Login || 'Sem login'}`;
  if ($('obsModalMeta')) $('obsModalMeta').textContent = `${row.Cidade || ''} ${row.Caixa ? '· ' + row.Caixa : ''} ${row.Abertura ? '· ' + row.Abertura : ''}`;
  renderObsModal(row);
  if ($('obsModal')) $('obsModal').classList.remove('hidden');
  if ($('obsInput')) $('obsInput').focus();
}

function closeObsModal() {
  activeObsKey = '';
  activeObsRow = null;
  if ($('obsModal')) $('obsModal').classList.add('hidden');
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
      if (!currentUser) {
        openLoginModal(() => renderObsModal(row));
        forceOpenLoginModal();
        return;
      }
      const idx = Number(btn.getAttribute('data-idx'));
      const targetItem = items[idx];
      if (Number.isNaN(idx) || !targetItem) return;
      await deleteSharedObs(key, idx, targetItem);
    });
  });
}

function formatObsCell(r) {
  const items = Array.isArray(obsStore[r._key]) ? obsStore[r._key] : [];
  if (!items.length) {
    return `<button type="button" class="obs-btn" data-key="${esc(r._key)}"><span class="muted">+ Descrever obs</span></button>`;
  }
  const lines = items.map(it =>
    `<span class="obs-preview-line"><b>${esc(it.author || 'Analista')}:</b> ${esc(it.text || '')}</span>`
  ).join('');
  return `<button type="button" class="obs-btn" data-key="${esc(r._key)}"><div class="obs-preview-list">${lines}</div></button>`;
}

function initDraggableAlerts() {
  const box = $('cornerAlerts');
  if (!box) return;

  let dragging = false;
  let moved = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;

  function beginDrag(clientX, clientY) {
    const rect = box.getBoundingClientRect();
    dragging = true;
    moved = false;
    startX = clientX;
    startY = clientY;
    origLeft = rect.left;
    origTop = rect.top;
    box.classList.add('dragging');
    box.dataset.dragged = '1';
    box.style.setProperty('left', origLeft + 'px', 'important');
    box.style.setProperty('top', origTop + 'px', 'important');
    box.style.setProperty('right', 'auto', 'important');
    box.style.setProperty('bottom', 'auto', 'important');
  }

  function stepDrag(clientX, clientY) {
    if (!dragging) return;
    const dx = clientX - startX;
    const dy = clientY - startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
    const maxX = Math.max(8, window.innerWidth - box.offsetWidth - 8);
    const maxY = Math.max(8, window.innerHeight - box.offsetHeight - 8);
    const nextLeft = Math.min(Math.max(8, origLeft + dx), maxX);
    const nextTop = Math.min(Math.max(8, origTop + dy), maxY);
    box.style.setProperty('left', nextLeft + 'px', 'important');
    box.style.setProperty('top', nextTop + 'px', 'important');
  }

  function endDrag() {
    if (!dragging) return;
    dragging = false;
    box.classList.remove('dragging');
  }

  box.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    if (e.target.closest('button, .corner-item')) return;
    e.preventDefault();
    beginDrag(e.clientX, e.clientY);
  });

  document.addEventListener('mousemove', e => {
    if (!dragging) return;
    stepDrag(e.clientX, e.clientY);
  });

  document.addEventListener('mouseup', () => {
    if (!dragging) return;
    endDrag();
    if (moved) {
      const suppressClick = ev => {
        ev.stopPropagation();
        ev.preventDefault();
        document.removeEventListener('click', suppressClick, true);
      };
      document.addEventListener('click', suppressClick, true);
      setTimeout(() => document.removeEventListener('click', suppressClick, true), 50);
    }
  });

  box.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    if (e.target.closest('button, .corner-item')) return;
    const t = e.touches[0];
    beginDrag(t.clientX, t.clientY);
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!dragging || e.touches.length !== 1) return;
    const t = e.touches[0];
    stepDrag(t.clientX, t.clientY);
  }, { passive: true });

  document.addEventListener('touchend', endDrag);
  document.addEventListener('touchcancel', endDrag);
}

function setSearchOpen(open) {
  searchExpanded = Boolean(open);
  if ($('searchBox')) $('searchBox').classList.toggle('open', searchExpanded);
  if (searchExpanded && $('search') && !$('search').disabled) $('search').focus();
}
function setFiltersOpen(open) {
  filtersExpanded = Boolean(open);
  if ($('filterPanel')) $('filterPanel').classList.toggle('hidden', !filtersExpanded);
  if ($('toggleFilters')) $('toggleFilters').textContent = filtersExpanded ? 'Menos filtros' : 'Mais filtros';
}
function renderCornerAlerts(rows) {
  const box = $('cornerAlerts'), body = $('cornerBody');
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
  if (!box.dataset.dragged) {
    const h = box.offsetHeight || 220;
    const nextTop = Math.max(8, window.innerHeight - h - 16);
    box.style.setProperty('left', '16px', 'important');
    box.style.setProperty('top', nextTop + 'px', 'important');
    box.style.setProperty('right', 'auto', 'important');
    box.style.setProperty('bottom', 'auto', 'important');
  }
  const activeCaixa = norm($('fCaixa').value);
  body.innerHTML = `<div class="corner-group"><div class="corner-title">Caixas com múltiplos chamados</div>${multiCtos.map(g => {
    const active = activeCaixa && activeCaixa === norm(g.caixa);
    return `<button type="button" class="corner-item warn ${active ? 'active' : ''}" data-caixa="${esc(g.caixa)}"><b>${g.calls.length} chamados</b><span>${esc(g.caixa)}</span></button>`;
  }).join('')}</div>`;
  body.querySelectorAll('.corner-item').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-caixa') || '';
      if (!target) return;
      $('fCaixa').value = norm($('fCaixa').value) === norm(target) ? '' : target;
      render();
    });
  });
}
function render() {
  const q = norm($('search')?.value || '');
  const f = {
    conexao: $('fConexao')?.value || '',
    onu: $('fOnu')?.value || '',
    de: $('fAberturaDe')?.value || '',
    ate: $('fAberturaAte')?.value || '',
    cidade: norm($('fCidade')?.value || ''),
    caixa: norm($('fCaixa')?.value || '')
  };
  const rows = allRows.filter(r => {
    const dateOk = (!f.de || (r.AberturaIso && r.AberturaIso >= f.de)) && (!f.ate || (r.AberturaIso && r.AberturaIso <= f.ate));
    const checks = (!f.conexao || norm(r['Status conexão']) === norm(f.conexao)) && (!f.onu || r.Onu === f.onu) && dateOk && (!f.cidade || norm(r.Cidade).includes(f.cidade)) && (!f.caixa || norm(r.Caixa).includes(f.caixa));
    const obsText = (obsStore[r._key] || []).map(x => `${x.author} ${x.text}`).join(' ');
    const search = !q || [r.Cidade, r.Login, r.Colaborador, r.Relato, r.Sinal, r.Acoes, r.Caixa, r.Abertura, obsText].some(v => norm(v).includes(q));
    return checks && search;
  });
  visibleRows = rows;
  renderCornerAlerts(rows);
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
  ['fConexao', 'fOnu', 'fAberturaDe', 'fAberturaAte', 'fCidade', 'fCaixa', 'search', 'toggleSearch', 'toggleFilters'].forEach(id => {
    if ($(id)) $(id).disabled = false;
  });
}

function processRows(matrix) {
  if (!matrix.length) throw Error('A planilha está vazia.');
  const first = (matrix[0] || []).map(v => String(v ?? '').trim());
  const headerNorm = first.map(norm);
  const hasHeader = headerNorm.some(v => ['abertura', 'status', 'cidade', 'colaborador', 'login', 'mensagem', 'mensagens', 'status conexao', 'status de conexao'].includes(v));
  let rows = hasHeader ? matrix.slice(1) : matrix;
  let idx;
  if (hasHeader) {
    const find = (names) => { for (const n of names) { const i = headerNorm.indexOf(norm(n)); if (i >= 0) return i; } return -1; };
    idx = { Abertura: find(['Abertura']), Cliente: find(['Cliente']), Cidade: find(['Cidade']), Colaborador: find(['Colaborador']), Conexao: find(['Status conexão', 'Status de conexão']), Mensagem: find(['Mensagem', 'Mensagens']), Login: find(['Login']) };
    if (idx.Conexao < 0 || idx.Mensagem < 0) throw Error('Não localizei as colunas nas posições esperadas. Confira se a coluna Status conexão e Mensagem existem.');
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
  const connected = allRows.filter(r => norm(r['Status conexão']) === 'sim').length;
  const offlineOnu = allRows.filter(r => r.Onu === 'Offline').length;
  $('total').textContent = allRows.length;
  $('sim').textContent = connected;
  $('onuOffline').textContent = offlineOnu;
  setupFilters();
  render();
  syncSharedObs();
}

function parseCSV(text) {
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (quoted) {
      if (c === '"' && n === '"') { field += '"'; i++; }
      else if (c === '"') { quoted = false; }
      else { field += c; }
    } else if (c === '"') { quoted = true; }
    else if (c === ';') { row.push(field); field = ''; }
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
    if (!window.XLSX) throw Error('A biblioteca de leitura não carregou. Verifique a conexão com a internet e atualize a página.');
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
  } catch (e) {
    alert('Não foi possível ler a planilha: ' + e.message);
  }
}

if ($('file')) $('file').addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });
const drop = $('drop');
if (drop) {
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('drag'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag'); if (e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });
}
if ($('toggleSearch')) $('toggleSearch').addEventListener('click', () => setSearchOpen(!searchExpanded));
if ($('toggleFilters')) $('toggleFilters').addEventListener('click', () => setFiltersOpen(!filtersExpanded));
if ($('toggleCorner')) $('toggleCorner').addEventListener('click', () => {
  cornerMinimized = !cornerMinimized;
  $('cornerBody').classList.toggle('hidden', cornerMinimized);
  $('toggleCorner').textContent = cornerMinimized ? 'Expandir' : 'Minimizar';
});
if ($('search')) $('search').addEventListener('input', render);
['fConexao', 'fOnu', 'fAberturaDe', 'fAberturaAte'].forEach(id => { if ($(id)) $(id).addEventListener('change', render); });
['fCidade', 'fCaixa'].forEach(id => { if ($(id)) $(id).addEventListener('input', render); });
if ($('clearFilters')) $('clearFilters').addEventListener('click', () => {
  ['fConexao', 'fOnu', 'fAberturaDe', 'fAberturaAte', 'fCidade', 'fCaixa'].forEach(id => { if ($(id)) $(id).value = ''; });
  if ($('search')) $('search').value = '';
  render();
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
  if (currentUser) {
    setSavedUser(null);
  } else {
    openLoginModal();
    forceOpenLoginModal();
  }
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
  forceCloseLoginModal();

  syncSharedObs().catch(() => {});
  if (typeof next === 'function') next();
});

if ($('obsClose')) $('obsClose').addEventListener('click', closeObsModal);
if ($('obsForm')) $('obsForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!activeObsKey || !activeObsRow) return;
  if (!currentUser) {
    openLoginModal(() => { $('obsInput')?.focus(); });
    forceOpenLoginModal();
    return;
  }
  const txt = String($('obsInput')?.value || '').trim();
  if (!txt) return;
  const now = new Date();
  const time = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ' · ' + now.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const entry = { author: currentUser.name, time, text: txt };
  if ($('obsInput')) $('obsInput').value = '';
  await pushSharedObs(activeObsKey, entry);
});

loadLocalObs();
initDraggableAlerts();
updateAuthUI();
if (!currentUser) {
  openLoginModal();
  forceOpenLoginModal();
} else {
  forceCloseLoginModal();
  syncSharedObs().catch(() => {});
}
setInterval(() => {
  syncSharedObs().catch(() => {});
}, 15000);
