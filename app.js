// ── CONFIG ──
const DEFAULT_CONFIG_VERBAS = [
  { id:'he50',   cod:'150', desc:'HORAS EXTRAS - 50%',      tipo:'venc', refLabel:'horas', formulaVenc:'ref * salHora * 1.5', formulaDesc:'', compoeHE:true, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'he100',  cod:'200', desc:'HORAS EXTRAS 100%',       tipo:'venc', refLabel:'horas', formulaVenc:'ref * salHora * 2',   formulaDesc:'', compoeHE:true, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'dsrhe', cod:'9999', desc:'DSR SOBRE HORAS EXTRAS', tipo:'venc', refLabel:'auto', formulaVenc:'diasTrab > 0 ? (totalHE / diasTrab) * diasDSR : 0', formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'adicfunc',cod:'348',desc:'ADICIONAL DE FUNÇÃO',     tipo:'venc', refLabel:'%',     formulaVenc:'sal * ref / 100',     formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'premiotempo',cod:'576',desc:'PRÊMIO TEMPO SERVIÇO', tipo:'venc', refLabel:'%',     formulaVenc:'sal * ref / 100',     formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'ajudacusto',cod:'583',desc:'AJUDA DE CUSTO',        tipo:'venc', refLabel:'valor', formulaVenc:'ref',                 formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'adiant',  cod:'231', desc:'DESC. ADIANT. SALARIAL', tipo:'desc', refLabel:'valor', formulaVenc:'',                   formulaDesc:'ref', compoeHE:false, compoeIRRF:false, compoeINSS:false, compoeFGTS:false },
  { id:'pernoite',cod:'256', desc:'PERNOITE',               tipo:'venc', refLabel:'qtd',   formulaVenc:'ref',                 formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'gratviagem',cod:'588',desc:'GRATIFICAÇÃO VIAGEM',   tipo:'venc', refLabel:'valor', formulaVenc:'ref',                 formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
  { id:'almoco',  cod:'448', desc:'ALMOÇO MOTORISTA',       tipo:'venc', refLabel:'valor', formulaVenc:'ref',                 formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true },
];
const ALIQUOTA_FGTS = 8;
const CAMPOS_RECIBO_MENSAL = {
  codigo: 'f-rec-codigo', cbo: 'f-rec-cbo', departamento: 'f-rec-departamento',
  filial: 'f-rec-filial', centroCusto: 'f-rec-centro-custo'
};
const jsPDF = (window.jspdf && window.jspdf.jsPDF) ? window.jspdf.jsPDF : null;
const LOGIN_REMEMBER_KEY = 'login_remember';
const LOGIN_REMEMBER_EMAIL_KEY = 'login_remember_email';
const LOGIN_REMEMBER_SENHA_KEY = 'login_remember_senha';
const HOLIDAYS_KEY = 'cfg_feriados_v1';
const SHARED_SETTINGS_KEY = 'shared_settings_v1';
const FALLBACK_ADMIN_EMAIL = 'gustavo@jaguarcontabilidade.com.br';

function safeParseJSON(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function hasAdminRole(user) {
  if (!user || typeof user !== 'object') return false;

  const appMeta = user.app_metadata && typeof user.app_metadata === 'object'
    ? user.app_metadata
    : {};
  const userMeta = user.user_metadata && typeof user.user_metadata === 'object'
    ? user.user_metadata
    : {};

  const roles = [];
  if (Array.isArray(appMeta.roles)) roles.push(...appMeta.roles);
  if (Array.isArray(userMeta.roles)) roles.push(...userMeta.roles);
  if (appMeta.role) roles.push(appMeta.role);
  if (userMeta.role) roles.push(userMeta.role);

  return roles.map(r => String(r || '').toLowerCase()).includes('admin');
}

async function isAdminByTable(user) {
  if (!user?.id) return false;
  try {
    const rows = await sbFetch(`admins?select=user_id&user_id=eq.${user.id}&limit=1`);
    return Array.isArray(rows) && rows.length > 0;
  } catch (e) {
    console.warn('Não foi possível consultar tabela admins:', e?.message || e);
    return false;
  }
}

async function resolveIsAdmin(user) {
  if (!user) return false;
  if (hasAdminRole(user)) return true;
  if (await isAdminByTable(user)) return true;
  return normalizeEmail(user.email) === FALLBACK_ADMIN_EMAIL;
}

function parseN(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const s = String(raw ?? '').trim().replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  const normalized = s.includes(',')
    ? s.replace(/\./g, '').replace(',', '.')
    : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function sanitizeHoraRefInput(raw) {
  let s = String(raw ?? '').replace(/[^\d:]/g, '');
  const idx = s.indexOf(':');
  if (idx !== -1) {
    s = s.slice(0, idx + 1) + s.slice(idx + 1).replace(/:/g, '');
  }
  return s;
}

function parseRefHoras(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const s = sanitizeHoraRefInput(String(raw ?? '').trim());
  if (!s) return 0;
  if (!s.includes(':')) {
    if (/^\d+$/.test(s)) {
      if (s.length <= 2) return parseInt(s, 10) || 0;
      const horasDigits = s.slice(0, -2);
      const minutosDigits = s.slice(-2);
      const horas = parseInt(horasDigits, 10) || 0;
      const minutos = Math.min(parseInt(minutosDigits, 10) || 0, 59);
      return horas + (minutos / 60);
    }
    return parseN(s);
  }
  const [hRaw, mRaw = '0'] = s.split(':');
  let horas = parseInt(hRaw, 10);
  let minutos = parseInt(String(mRaw).slice(0, 2), 10);
  if (!Number.isFinite(horas)) horas = 0;
  if (!Number.isFinite(minutos)) minutos = 0;
  minutos = Math.min(minutos, 59);
  return horas + (minutos / 60);
}

function isVerbaHoraExtra(v) {
  if (!v) return false;
  if (v.autoType === 'he50' || v.autoType === 'he100') return true;
  const cfg = configVerbas.find(c => c.id === v.autoType);
  if (!cfg) return false;
  const refLabel = String(cfg.refLabel || '').trim().toLowerCase();
  if (!cfg.compoeHE) return false;
  return refLabel.includes('hora');
}

function getRefNumerica(v) {
  if (!v) return 0;
  return isVerbaHoraExtra(v) ? parseRefHoras(v.ref) : (parseN(v.ref) || 0);
}

function formatHoraRefDisplay(raw) {
  const s = sanitizeHoraRefInput(raw);
  if (!s) return '';
  if (s.includes(':')) {
    const [hRaw = '', mRaw = ''] = s.split(':');
    const horas = hRaw.replace(/\D/g, '');
    const minutosDigits = mRaw.replace(/\D/g, '').slice(0, 2);
    if (!minutosDigits) return `${horas}:`;
    const minutos = Math.min(parseInt(minutosDigits, 10) || 0, 59);
    return `${horas}:${String(minutos).padStart(2, '0')}`;
  }
  if (/^\d{3,}$/.test(s)) {
    const horas = s.slice(0, -2);
    const minutos = Math.min(parseInt(s.slice(-2), 10) || 0, 59);
    return `${horas}:${String(minutos).padStart(2, '0')}`;
  }
  return s;
}

function formatCurrencyField(input) {
  if (!input) return;
  const value = parseN(input.value);
  input.value = value
    ? value.toLocaleString('pt-BR', { style:'currency', currency:'BRL' })
    : '';
}

function prepareCurrencyField(input) {
  if (!input) return;
  const value = parseN(input.value);
  input.value = value ? String(value).replace('.', ',') : '';
}

function normalizeConfigVerba(v) {
  return {
    ...v,
    compoeHE: !!v.compoeHE,
    compoeIRRF: typeof v.compoeIRRF === 'boolean' ? v.compoeIRRF : v.tipo !== 'desc',
    compoeINSS: typeof v.compoeINSS === 'boolean' ? v.compoeINSS : v.tipo !== 'desc',
    compoeFGTS: typeof v.compoeFGTS === 'boolean' ? v.compoeFGTS : v.tipo !== 'desc',
  };
}

function normalizeConfigParams(cfg) {
  const safe = cfg && typeof cfg === 'object' ? cfg : {};
  return {
    horasMes: parseFloat(safe.horasMes) || 220,
    he50Mult: parseFloat(safe.he50Mult) || 1.5,
    he100Mult: parseFloat(safe.he100Mult) || 2.0,
    fgtsAliq: parseFloat(safe.fgtsAliq) || 8,
  };
}

function normalizeSharedSettings(raw) {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const verbasRaw = Array.isArray(safe.configVerbas) ? safe.configVerbas : [];
  const configVerbasSafe = verbasRaw.length
    ? verbasRaw.map(v => normalizeConfigVerba(v))
    : DEFAULT_CONFIG_VERBAS.map(v => normalizeConfigVerba({ ...v }));
  const cfgParamsSafe = normalizeConfigParams(safe.configParams);
  const cfgSenhaSafe = String(safe.cfgSenha || '').trim();
  return {
    configVerbas: configVerbasSafe,
    configParams: cfgParamsSafe,
    cfgSenha: cfgSenhaSafe || '1234',
  };
}

let configVerbas = safeParseJSON(localStorage.getItem('cfg_verbas'), null);
if (!Array.isArray(configVerbas) || !configVerbas.length) {
  configVerbas = DEFAULT_CONFIG_VERBAS.map(v => normalizeConfigVerba({ ...v }));
} else {
  configVerbas = configVerbas.map(v => normalizeConfigVerba(v));
}

let configParams = normalizeConfigParams(safeParseJSON(localStorage.getItem('cfg_params'), null));

let feriadosConfig = safeParseJSON(localStorage.getItem(HOLIDAYS_KEY), null);
if (!feriadosConfig || typeof feriadosConfig !== 'object') {
  feriadosConfig = { global: [], byCity: {}, byEmpresa: {} };
}
function normalizeHolidayEntry(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') return { date: entry, desc: '' };
  if (typeof entry === 'object' && entry.date) return { date: String(entry.date), desc: String(entry.desc || '') };
  return null;
}

function normalizeHolidayArray(arr) {
  if (!Array.isArray(arr)) return [];
  const map = new Map();
  arr.forEach(item => {
    const h = normalizeHolidayEntry(item);
    if (!h || !h.date) return;
    map.set(h.date, h);
  });
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
}

feriadosConfig.global = normalizeHolidayArray(feriadosConfig.global);
feriadosConfig.byCity = feriadosConfig.byCity && typeof feriadosConfig.byCity === 'object' ? feriadosConfig.byCity : {};
feriadosConfig.byEmpresa = feriadosConfig.byEmpresa && typeof feriadosConfig.byEmpresa === 'object' ? feriadosConfig.byEmpresa : {};
Object.keys(feriadosConfig.byCity).forEach(k => feriadosConfig.byCity[k] = normalizeHolidayArray(feriadosConfig.byCity[k]));
Object.keys(feriadosConfig.byEmpresa).forEach(k => feriadosConfig.byEmpresa[k] = normalizeHolidayArray(feriadosConfig.byEmpresa[k]));

function normalizeFeriadosConfig(cfg) {
  const safe = cfg && typeof cfg === 'object' ? cfg : { global: [], byCity: {}, byEmpresa: {} };
  safe.global = normalizeHolidayArray(safe.global);
  safe.byCity = safe.byCity && typeof safe.byCity === 'object' ? safe.byCity : {};
  safe.byEmpresa = safe.byEmpresa && typeof safe.byEmpresa === 'object' ? safe.byEmpresa : {};
  safe[SHARED_SETTINGS_KEY] = normalizeSharedSettings(safe[SHARED_SETTINGS_KEY]);
  Object.keys(safe.byCity).forEach(k => safe.byCity[k] = normalizeHolidayArray(safe.byCity[k]));
  Object.keys(safe.byEmpresa).forEach(k => safe.byEmpresa[k] = normalizeHolidayArray(safe.byEmpresa[k]));
  return safe;
}

function applySharedSettings(sharedRaw) {
  const shared = normalizeSharedSettings(sharedRaw);
  configVerbas = shared.configVerbas.map(v => normalizeConfigVerba(v));
  configParams = normalizeConfigParams(shared.configParams);
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  localStorage.setItem('cfg_params', JSON.stringify(configParams));
  localStorage.setItem('cfg_senha', shared.cfgSenha);
}

function updateSharedSettings(partial = {}) {
  feriadosConfig = normalizeFeriadosConfig(feriadosConfig);
  const atual = normalizeSharedSettings(feriadosConfig[SHARED_SETTINGS_KEY]);
  const proximo = normalizeSharedSettings({
    ...atual,
    ...partial,
  });
  feriadosConfig[SHARED_SETTINGS_KEY] = proximo;
  applySharedSettings(proximo);
  saveFeriadosConfig();
}

feriadosConfig = normalizeFeriadosConfig(feriadosConfig);

// ── STATE ──
let verbas = [];
let encs = { inss: false, fgts: false, irrf: false };
let encsDecimo = { inss: false, fgts: false, irrf: false };
let feriasPreviewIndex = 0;
let feriasPreviewDocs = [];
let hist = JSON.parse(localStorage.getItem('rec_hist_v2') || '[]');
let editId = null;
let historicoTipoFiltro = 'todos';
let currentUser = null;
let empresasList = [];
let grupoId = null;
let gruposDisponiveis = [];
let empresaEditando = null;
let empresaVerbasEditando = null;
let verbasPadraoTemp = [];
let feriadoEditando = null;
let feriadosSyncReady = false;
let feriadosRemoteUnsupported = false;
let configVerbaDragState = { from: null, over: null, position: null };
const calculoVerbas = new WeakMap();

function getConfigVerbaById(id) {
  return configVerbas.find(c => c.id === id);
}

function getConfigCod(autoType, fallback = '') {
  const cod = String(getConfigVerbaById(autoType)?.cod || '').trim();
  return cod || fallback;
}

function getConfigDesc(autoType, fallback = '') {
  const desc = String(getConfigVerbaById(autoType)?.desc || '').trim();
  return desc || fallback;
}

function iniciarAnimacaoLogin() {
  const tela = document.getElementById('pg-login');
  const svg = document.getElementById('login-scene-svg');
  if (!svg || typeof svg.createSVGPoint !== 'function') return;

  const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)');
  const senha = document.getElementById('login-senha');
  const email = document.getElementById('login-email');
  const pupilas = [...svg.querySelectorAll('circle[id*="Pupil"]')].map(el => ({
    el, personagemPreto: Boolean(el.closest('#gBlack')),
    x: Number(el.getAttribute('cx')), y: Number(el.getAttribute('cy')), dx: 0, dy: 0
  }));
  const personagens = ['gOrange', 'gPurple', 'gBlack', 'gYellow'].map((id, i) => ({
    el: document.getElementById(id), intensidade: [.8, 1, .65, .85][i], inclinacao: 0, altura: 0
  }));
  let ponteiro = null;
  let quadro = null;
  let anterior = 0;
  let proximaOlhada = 0;

  function pontoNaCena(x, y) {
    const matriz = svg.getScreenCTM();
    if (!matriz) return null;
    const ponto = svg.createSVGPoint();
    ponto.x = x;
    ponto.y = y;
    return ponto.matrixTransform(matriz.inverse());
  }

  function olharCampo(campo) {
    const box = campo.getBoundingClientRect();
    const progresso = Math.min(campo.value.length, 32) / 32;
    return pontoNaCena(box.left + box.width * (.12 + .65 * progresso), box.top + box.height / 2);
  }

  function animar(agora) {
    const dt = anterior ? Math.min(agora - anterior, 50) : 16;
    anterior = agora;
    const ajuste = 1 - Math.exp(-dt / 100);
    const emSenha = document.activeElement === senha;
    const senhaOculta = emSenha && senha.type === 'password';
    if (!senhaOculta) {
      proximaOlhada = 0;
    } else if (proximaOlhada === 0 || agora >= proximaOlhada + 380) {
      proximaOlhada = agora + 1400 + Math.random() * 1800;
    }
    const olhandoDireita = senhaOculta && agora >= proximaOlhada;
    const digitando = document.activeElement === email;
    const repouso = { x: 285 + Math.sin(agora / 1200) * 122, y: 210 + Math.sin(agora / 1750) * 76 };
    const olhar = senhaOculta ? { x: -100, y: 90 }
      : emSenha ? olharCampo(senha)
      : digitando ? olharCampo(email)
      : ponteiro ?? repouso;
    const alvo = olhar ?? repouso;

    for (const p of pupilas) {
      const olharDireita = olhandoDireita && p.personagemPreto;
      const dx = olharDireita ? 100 : alvo.x - p.x;
      const dy = olharDireita ? 10 : alvo.y - p.y;
      const escala = Math.min(1, 7 / (Math.hypot(dx, dy) || 1));
      p.dx += (dx * escala - p.dx) * ajuste;
      p.dy += (dy * escala - p.dy) * ajuste;
      p.el.setAttribute('cx', p.x + p.dx);
      p.el.setAttribute('cy', p.y + p.dy);
    }

    const giro = Math.max(-5, Math.min(5, (alvo.x - 280) / 56));
    const salto = senhaOculta ? -3 : digitando ? -9 : 0;
    for (const p of personagens) {
      p.inclinacao += (giro * p.intensidade - p.inclinacao) * ajuste;
      p.altura += (salto * p.intensidade - p.altura) * ajuste;
      p.el.style.transform = `translateY(${p.altura}px) rotate(${p.inclinacao}deg)`;
    }

    quadro = requestAnimationFrame(animar);
  }

  function atualizarAnimacao() {
    const ativa = !reduzirMovimento.matches && !document.hidden && tela.style.display !== 'none';
    if (ativa && quadro === null) {
      anterior = 0;
      quadro = requestAnimationFrame(animar);
    } else if (!ativa && quadro !== null) {
      cancelAnimationFrame(quadro);
      quadro = null;
      ponteiro = null;
      proximaOlhada = 0;
      for (const p of pupilas) {
        p.dx = 0;
        p.dy = 0;
        p.el.setAttribute('cx', p.x);
        p.el.setAttribute('cy', p.y);
      }
      for (const p of personagens) {
        p.inclinacao = 0;
        p.altura = 0;
        p.el.style.removeProperty('transform');
      }
    }
  }

  tela.addEventListener('pointermove', event => {
    if (!reduzirMovimento.matches && event.pointerType === 'mouse') {
      ponteiro = pontoNaCena(event.clientX, event.clientY);
    }
  });
  tela.addEventListener('pointerleave', () => { ponteiro = null; });
  reduzirMovimento.addEventListener('change', atualizarAnimacao);
  document.addEventListener('visibilitychange', atualizarAnimacao);
  const visibilidadeLogin = new MutationObserver(atualizarAnimacao);
  visibilidadeLogin.observe(tela, { attributeFilter: ['style'] });
  atualizarAnimacao();
}

function alternarSenhaLogin() {
  const senha = document.getElementById('login-senha');
  const botao = document.getElementById('login-mostrar-senha');
  const mostrar = senha.type === 'password';
  senha.type = mostrar ? 'text' : 'password';
  botao.classList.toggle('mostrando-senha', mostrar);
  botao.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
  senha.focus();
}

function limparSessaoRecibos() {
  window.adiantamentosEmLote?.encerrarSessao();
  window.recibosPrebenda?.encerrarSessao();
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem('sb_token');
    storage.removeItem('sb_user');
  }
}

function obterSessaoRecibos() {
  for (const storage of [sessionStorage, localStorage]) {
    const token = storage.getItem('sb_token');
    const user = safeParseJSON(storage.getItem('sb_user'), null);
    if (token && user?.id) return { token, user };
  }
  return null;
}

// ── AUTH ──
async function fazerLogin() {
  const email = document.getElementById('login-email').value.trim();
  const senhaEl = document.getElementById('login-senha');
  const senha = senhaEl.value;
  const lembrar = document.getElementById('login-remember').checked;
  const errEl = document.getElementById('login-err');
  const botao = document.getElementById('login-submit');
  if (botao.disabled) return;
  errEl.hidden = true;
  if (!email || !senha) {
    errEl.textContent = 'Preencha o e-mail e a senha.';
    errEl.hidden = false;
    return;
  }

  botao.disabled = true;
  botao.textContent = 'Entrando…';
  try {
    const res = await fetch(SB_URL + '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'apikey': SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: senha })
    });
    const data = await res.json();
    if (!res.ok) {
      const mensagem = data.code === 'invalid_credentials' || data.error_code === 'invalid_credentials'
        ? 'E-mail ou senha inválidos.'
        : (data.error_description || data.msg || 'Não foi possível entrar.');
      throw new Error(mensagem);
    }

    limparSessaoRecibos();
    const storage = lembrar ? localStorage : sessionStorage;
    storage.setItem('sb_token', data.access_token);
    storage.setItem('sb_user', JSON.stringify(data.user));
    if (lembrar) {
      localStorage.setItem(LOGIN_REMEMBER_KEY, '1');
      localStorage.setItem(LOGIN_REMEMBER_EMAIL_KEY, email);
    } else {
      localStorage.removeItem(LOGIN_REMEMBER_KEY);
      localStorage.removeItem(LOGIN_REMEMBER_EMAIL_KEY);
    }
    localStorage.removeItem(LOGIN_REMEMBER_SENHA_KEY);
    senhaEl.value = '';
    senhaEl.type = 'password';
    const mostrarSenha = document.getElementById('login-mostrar-senha');
    mostrarSenha.classList.remove('mostrando-senha');
    mostrarSenha.setAttribute('aria-label', 'Mostrar senha');
    currentUser = data.user;
    await initApp();
  } catch(e) {
    errEl.textContent = e.message;
    errEl.hidden = false;
  } finally {
    botao.disabled = false;
    botao.textContent = 'Entrar';
  }
}

function carregarLoginLembrado() {
  const lembrar = localStorage.getItem(LOGIN_REMEMBER_KEY) === '1';
  const email = localStorage.getItem(LOGIN_REMEMBER_EMAIL_KEY) || '';
  localStorage.removeItem(LOGIN_REMEMBER_SENHA_KEY);
  document.getElementById('login-email').value = lembrar ? email : '';
  document.getElementById('login-remember').checked = lembrar;
}

async function fazerLogout() {
  fecharTourRecibos();
  limparSessaoRecibos();
  currentUser = null;
  feriadosSyncReady = false;
  feriadosRemoteUnsupported = false;

  document.getElementById('pg-login').style.display = 'flex';
  document.getElementById('pg-main').style.display = 'none';
  document.getElementById('pg-feriados').style.display = 'none';
  document.getElementById('user-badge').style.display = 'none';

  document.getElementById('btn-recibo').style.display = 'none';
  document.getElementById('btn-logout').style.display = 'none';
  document.getElementById('btn-change-pass').style.display = 'none';
  document.getElementById('btn-empresas').style.display = 'none';
  document.getElementById('btn-formulas').style.display = 'none';

  document.getElementById('header-menu-wrap').style.display = 'none';

  const btnAdmin = document.getElementById('btn-admin');
  if (btnAdmin) btnAdmin.style.display = 'none';
}
async function initApp() {
  if (!currentUser) {
    document.getElementById('pg-login').style.display = 'flex';
    document.getElementById('pg-main').style.display = 'none';
    return;
  }

  document.getElementById('pg-login').style.display = 'none';
  document.getElementById('pg-main').style.display = 'block';
  document.getElementById('btn-recibo').style.display = 'block';
  window.adiantamentosEmLote?.ativarSessao();
  window.recibosPrebenda?.ativarSessao();
  document.getElementById('user-badge').style.display = 'flex';
  document.getElementById('user-email-badge').textContent = currentUser.email;
  document.getElementById('btn-logout').style.display = 'block';
  
  
  document.getElementById('header-menu-wrap').style.display = 'inline-flex';
  document.getElementById('btn-empresas').style.display = 'flex';
  document.getElementById('btn-change-pass').style.display = 'flex';

  // verifica se é admin
  currentUser.isAdmin = await resolveIsAdmin(currentUser);
  if (!currentUser) {
    return;
  }

  const btnAdmin = document.getElementById('btn-admin');
  const btnFormulas = document.getElementById('btn-formulas');

  if (currentUser.isAdmin) {
    document.getElementById('user-email-badge').textContent = currentUser.email + ' (Admin)';
    if (btnAdmin) btnAdmin.style.display = 'block';
    if (btnFormulas) btnFormulas.style.display = 'block';
  } else {
    if (btnAdmin) btnAdmin.style.display = 'none';
    if (btnFormulas) btnFormulas.style.display = 'none';
    document.getElementById('pg-config').style.display = 'none';
  }

  // 🔥 ESSENCIAL PRA FUNCIONAR TUDO
  await carregarEmpresas();
  renderQuickAddButtons();
  addVerbaDiasNormais();
  calc();

  setTimeout(() => {
  initFeriasAquisitivoPicker();
  initFeriasRangePicker();
  initFeriasAbonoPicker();
  iniciarTourRecibos(true);
}, 0);
}
// ── EMPRESAS ──
async function carregarEmpresas() {
  try {
    if (currentUser.isAdmin) {
      // admin carrega todas as empresas de todos os grupos
      const todosGrupos = await sbFetch('grupos?select=*&order=nome.asc') || [];
      gruposDisponiveis = todosGrupos;
      empresasList = [];
      for (const g of todosGrupos) {
        const emps = await sbFetch('empresas?grupo_id=eq.' + g.id + '&order=nome.asc') || [];
        emps.forEach(e => e._grupoEmail = g.nome);
        empresasList = empresasList.concat(emps);
      }
      grupoId = todosGrupos[0]?.id || null;
    } else {
      gruposDisponiveis = [];
      // usuário normal — busca ou cria seu grupo
      let grupos = await sbFetch('grupos?user_id=eq.' + currentUser.id);
      if (!grupos || grupos.length === 0) {
        const novoGrupo = await sbFetch('grupos', {
          method: 'POST',
          prefer: 'return=representation',
          body: JSON.stringify({ nome: currentUser.email, user_id: currentUser.id })
        });
        grupoId = novoGrupo[0].id;
      } else {
        grupoId = grupos[0].id;
      }
      empresasList = await sbFetch('empresas?grupo_id=eq.' + grupoId + '&order=nome.asc') || [];
    }
    await loadFeriadosConfigRemoto();
    renderEmpresasSelect();
    renderCidadeSuggestions();
    renderEmpresaUsuarioSelect();
    if (document.getElementById('pg-feriados')?.style.display === 'block') {
      renderFeriadosPage();
    }
  } catch(e) {
    console.error('Erro ao carregar empresas:', e);
    empresasList = [];
  }
}

function renderEmpresasSelect() {
  const sel = document.getElementById('f-emp-select');
  const selectedValue = sel.value;
  sel.innerHTML = '<option value="">— Selecione ou preencha abaixo —</option>';
  empresasList.forEach(e => {
    const label = `${e.nome}${e.cnpj?' — '+e.cnpj:''}`;
    sel.innerHTML += `<option value="${e.id}" data-nome="${e.nome}" data-cnpj="${e.cnpj||''}">${label}</option>`;
  });
  if (selectedValue) sel.value = selectedValue;
  renderQuickAddButtons();
}

function selecionarEmpresa(id) {
  renderQuickAddButtons();
  if (!id) return;

  const emp = empresasList.find(e => e.id == id);
  if (!emp) return;

  document.getElementById('f-emp').value = emp.nome || '';
  document.getElementById('f-cnpj').value = emp.cnpj || '';
  document.getElementById('f-cidade').value = emp.cidade || '';
  verbas = [];

  const verbasPadraoEmpresaRaw = emp.verbas_padrao;
  const verbasPadraoEmpresa = Array.isArray(verbasPadraoEmpresaRaw)
    ? verbasPadraoEmpresaRaw
    : (typeof verbasPadraoEmpresaRaw === 'string' ? safeParseJSON(verbasPadraoEmpresaRaw, []) : []);

  if (verbasPadraoEmpresa && verbasPadraoEmpresa.length) {
    verbasPadraoEmpresa
      .filter(v => v.autoType === 'diasnormais' || v.autoType === 'dsrhe')
      .forEach(v => {
        const cfg = configVerbas.find(c => c.id === v.autoType);
        verbas.push({
          id: Date.now() + Math.random(),
          cod: v.cod,
          desc: v.desc,
          ref: '',
          venc: 0,
          desc2: 0,
          incideIRRF: typeof v.incideIRRF === 'boolean'
            ? v.incideIRRF
            : (cfg && typeof cfg.compoeIRRF === 'boolean' ? cfg.compoeIRRF : v.tipo !== 'desc'),
          incideINSS: typeof v.incideINSS === 'boolean'
            ? v.incideINSS
            : (cfg && typeof cfg.compoeINSS === 'boolean' ? cfg.compoeINSS : v.tipo !== 'desc'),
          incideFGTS: typeof v.incideFGTS === 'boolean'
            ? v.incideFGTS
            : (cfg && typeof cfg.compoeFGTS === 'boolean' ? cfg.compoeFGTS : v.tipo !== 'desc'),
          auto: !!v.autoType,
          autoType: v.autoType,
          tipo: v.tipo
        });
      });
  }
  
if (getTipoFolhaKey() !== 'ferias') {
  // DIAS NORMAIS (fixo)
  if (!verbas.find(v => v.autoType === 'diasnormais')) {
    addVerbaDiasNormais();
  }

  // DSR FIXO
  if (!verbas.find(v => v.autoType === 'dsrhe')) {
    verbas.push({
      id: Date.now() + Math.random(),
      cod: getConfigCod('dsrhe', '9999'),
      desc: getConfigDesc('dsrhe', 'DSR SOBRE HORAS EXTRAS'),
      ref: '',
      venc: 0,
      desc2: 0,
      incideIRRF: true,
      incideINSS: true,
      incideFGTS: true,
      auto: true,
      autoType: 'dsrhe',
      tipo: 'venc'
    });
  }
}
  calc();
}

async function showEmpresas() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  document.getElementById('pg-main').style.display = 'none';
  document.getElementById('pg-hist').style.display = 'none';
  document.getElementById('pg-config').style.display = 'none';
  document.getElementById('pg-feriados').style.display = 'none';
  document.getElementById('pg-senha').style.display = 'none';
  document.getElementById('pg-empresas').style.display = 'block';
  renderEmpresasList();
}

function renderEmpresaUsuarioSelect(selectedGrupoId = '') {
  const wrap = document.getElementById('new-emp-user-wrap');
  const sel = document.getElementById('new-emp-user');
  if (!wrap || !sel) return;

  if (!currentUser?.isAdmin) {
    wrap.style.display = 'none';
    sel.innerHTML = '';
    return;
  }

  wrap.style.display = 'block';
  if (!gruposDisponiveis.length) {
    sel.innerHTML = '<option value="">Nenhum usuário disponível</option>';
    return;
  }

  sel.innerHTML = gruposDisponiveis
    .map(g => `<option value="${g.id}">${g.nome || g.user_id}</option>`)
    .join('');
  sel.value = selectedGrupoId || grupoId || gruposDisponiveis[0].id;
}

function editarEmpresa(id) {
  const emp = empresasList.find(e => e.id == id);
  if (!emp) return;

  document.getElementById('add-empresa-modal').style.display = 'flex';
  document.getElementById('emp-verbas-config-modal').style.display = 'none';

  document.getElementById('new-emp-nome').value = emp.nome || '';
  document.getElementById('new-emp-cnpj').value = emp.cnpj || '';
  document.getElementById('new-emp-cidade').value = normalizeCidadeUF(emp.cidade || '') || '';
  renderCidadeSuggestions();
  renderEmpresaUsuarioSelect(emp.grupo_id || '');

  empresaEditando = emp;
}
  
function renderEmpresasList() {
  const list = document.getElementById('empresas-list');

  if (!empresasList.length) {
    list.innerHTML = '<div style="text-align:center;padding:2rem;color:var(--ink3)">Nenhuma empresa cadastrada.</div>';
    return;
  }

  list.innerHTML = empresasList.map(e => `
    <div class="emp-card">

      <div class="emp-card-info">
        <div class="emp-card-nome">${e.nome}</div>
        <div class="emp-card-cnpj">
          ${e.cnpj ? 'CNPJ: '+e.cnpj : ''}${e.cidade ? ' · '+e.cidade : ''}
          ${currentUser.isAdmin && e._grupoEmail ? ' <span style="color:var(--accent);font-size:.7rem">Usuário: '+e._grupoEmail+'</span>' : ''}
        </div>
      </div>

      <div style="display:flex;gap:.4rem;">
        ${currentUser.isAdmin ? `<button class="hcbtn" onclick="configVerbasEmpresa('${e.id}')">Verbas</button>` : ''}

        <button class="hcbtn" onclick="editarEmpresa('${e.id}')">Editar</button>

        <button class="hcbtn d" onclick="deletarEmpresa('${e.id}')">Excluir</button>
      </div>

    </div>
  `).join('');
}

function showAddEmpresa() {
  document.getElementById('add-empresa-modal').style.display = 'flex';
  document.getElementById('emp-verbas-config-modal').style.display = 'none';

  document.getElementById('new-emp-nome').value = '';
  document.getElementById('new-emp-cnpj').value = '';
  document.getElementById('new-emp-cidade').value = '';
  renderCidadeSuggestions();
  renderEmpresaUsuarioSelect(grupoId || '');

  empresaEditando = null;

  document.getElementById('new-emp-nome').focus();
}

function closeEmpresaModal(preserveEmpresaEditando = false) {
  document.getElementById('add-empresa-modal').style.display = 'none';
  if (!preserveEmpresaEditando) {
    empresaEditando = null;
  }
}

function formatCNPJ(v) {
  v = v.replace(/\D/g, '');

  v = v.replace(/^(\d{2})(\d)/, '$1.$2');
  v = v.replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3');
  v = v.replace(/\.(\d{3})(\d)/, '.$1/$2');
  v = v.replace(/(\d{4})(\d)/, '$1-$2');

  return v.substring(0, 18);
}

function toTitleCaseWords(value) {
  return String(value || '')
    .toLocaleLowerCase('pt-BR')
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1))
    .join(' ');
}

function toUpperCaseWords(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleUpperCase('pt-BR');
}

function normalizeCidadeUF(rawCidade) {
  const raw = String(rawCidade || '').trim().replace(/\s+/g, ' ');
  if (!raw) return '';

  const match = raw.match(/^(.*?)[\s\-\/]*([a-zA-Z]{2})$/);
  if (!match) return '';

  const cidadeNome = match[1].replace(/[-,\/]+$/g, '').trim();
  const uf = match[2].toUpperCase();
  if (!cidadeNome) return '';

  return `${toTitleCaseWords(cidadeNome)} - ${uf}`;
}

function getCidadesPadrao() {
  const cidades = (empresasList || [])
    .map(e => normalizeCidadeUF(e?.cidade || ''))
    .filter(Boolean);
  return [...new Set(cidades)].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function renderCidadeSuggestions() {
  const datalist = document.getElementById('cidades-sugestoes');
  if (!datalist) return;
  datalist.innerHTML = getCidadesPadrao()
    .map(cidade => `<option value="${cidade}"></option>`)
    .join('');
}

async function salvar() {
  const d = getData();

  if (!d.emp || !d.func) {
    toast('Preencha empresa e funcionário!', 'err');
    return;
  }

  const isFerias = getTipoFolhaKey(d.folha) === 'ferias';
  
  const liqSalvar = isFerias
    ? roundFiscal(d.ferias?.liquido || 0)
    : roundFiscal(d.liq || 0);

  const totVencSalvar = isFerias
    ? roundFiscal(d.ferias?.totalProventos || 0)
    : roundFiscal(d.totVenc || 0);

  const totDescSalvar = isFerias
    ? roundFiscal(d.ferias?.totalDescontos || 0)
    : roundFiscal(d.totDesc || 0);

  d.liq = liqSalvar;
  d.totVenc = totVencSalvar;
  d.totDesc = totDescSalvar;

  toast('Salvando...');

  const row = {
    id: editId || Date.now(),
    emp: d.emp,
    func: d.func,
    cargo: d.cargo,
    comp: d.comp,
    folha: d.folha,
    liq: liqSalvar,
    tot_venc: totVencSalvar,
    tot_desc: totDescSalvar,
    grupo_id: grupoId,
    user_id: currentUser.id,
    dados: d
  };

  try {
    await sbFetch('recibos', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify(row)
    });

    editId = row.id;
    toast('Recibo salvo! ✅');
  } catch (e) {
    console.error('Erro ao salvar:', e);
    toast('Erro ao salvar: ' + e.message, 'err');
  }
}

async function salvarEmpresa() {
  const nomeInput = document.getElementById('new-emp-nome');
  const nome = toUpperCaseWords(nomeInput.value.trim());
  nomeInput.value = nome;

  const cnpj = document.getElementById('new-emp-cnpj').value.trim();

  const cidadeInput = document.getElementById('new-emp-cidade');
  const cidade = normalizeCidadeUF(cidadeInput.value);

  const grupoSelecionado = currentUser.isAdmin
    ? (document.getElementById('new-emp-user')?.value || '')
    : grupoId;

  if (!nome) {
    toast('Informe o nome da empresa!', 'err');
    return;
  }

  if (!cidade) {
    toast('Informe a cidade no formato: Cidade - UF.', 'err');
    return;
  }

  if (!grupoSelecionado) {
    toast('Selecione o usuário da empresa!', 'err');
    return;
  }

  cidadeInput.value = cidade;

  try {
    if (empresaEditando) {
      await sbFetch('empresas?id=eq.' + empresaEditando.id, {
        method: 'PATCH',
        body: JSON.stringify({
          nome,
          cnpj,
          cidade,
          grupo_id: grupoSelecionado
        })
      });

      empresaEditando.nome = nome;
      empresaEditando.cnpj = cnpj;
      empresaEditando.cidade = cidade;
      empresaEditando.grupo_id = grupoSelecionado;

      if (currentUser.isAdmin) {
        const grupo = gruposDisponiveis.find(g => String(g.id) === String(grupoSelecionado));
        empresaEditando._grupoEmail = grupo?.nome || '';
      }

      toast('Empresa atualizada!');
    } else {
      const nova = await sbFetch('empresas', {
        method: 'POST',
        prefer: 'return=representation',
        body: JSON.stringify({
          grupo_id: grupoSelecionado,
          nome,
          cnpj,
          cidade,
          verbas_padrao: [
            {
              cod: '8781',
              desc: 'DIAS NORMAIS',
              autoType: 'diasnormais',
              tipo: 'venc',
              incideIRRF: true,
              incideINSS: true,
              incideFGTS: true
            }
          ]
        })
      });

      if (currentUser.isAdmin) {
        const grupo = gruposDisponiveis.find(g => String(g.id) === String(grupoSelecionado));
        if (nova?.[0]) nova[0]._grupoEmail = grupo?.nome || '';
      }

      if (nova?.[0]) {
        empresasList.push(nova[0]);
      }

      toast('Empresa cadastrada!');
    }

    empresasList.sort((a, b) => a.nome.localeCompare(b.nome));
    renderEmpresasList();
    renderEmpresasSelect();
    renderCidadeSuggestions();

    closeEmpresaModal();

  } catch (e) {
    console.error('Erro ao salvar empresa:', e);
    toast('Erro ao salvar empresa!', 'err');
  }
}

async function deletarEmpresa(id) {
  if (!confirm('Tem certeza que quer excluir?')) return;
  try {
    await sbFetch('empresas?id=eq.' + id, { method: 'DELETE' });
    empresasList = empresasList.filter(e => e.id !== id);
    renderEmpresasList();
    renderEmpresasSelect();
    toast('Empresa removida!');
  } catch(e) {
    toast('Erro ao remover!', 'err');
  }
}

window.configVerbasEmpresa = function(id) {
  if (!currentUser?.isAdmin) {
    toast('Apenas admin pode configurar verbas padrão.', 'err');
    return;
  }
  console.log('CLICOU VERBAS', id);

  const emp = empresasList.find(e => e.id == id);
  if (!emp) return;

  empresaVerbasEditando = emp;

  verbasPadraoTemp = emp.verbas_padrao
    ? JSON.parse(JSON.stringify(emp.verbas_padrao))
    : [];

  renderVerbasPadrao();

  closeEmpresaModal(true);
  const modal = document.getElementById('emp-verbas-config-modal');
  if (modal) modal.dataset.empId = String(emp.id);
  const nomeEl = document.getElementById('emp-verbas-empresa-nome');
  if (nomeEl) nomeEl.textContent = `Empresa: ${emp.nome || 'Sem nome'}`;
  document.getElementById('emp-verbas-config-modal').style.display = 'flex';
};


function renderVerbasPadrao() {
  const el = document.getElementById('emp-verbas-list');

  if (!verbasPadraoTemp.length) {
    el.innerHTML = '<div class="emp-vp-empty">Nenhuma verba definida</div>';
    return;
  }

  el.innerHTML = verbasPadraoTemp.map((v,i) => `
    <div class="emp-vp-row">
      <input class="emp-vp-input emp-vp-cod" value="${v.cod}" placeholder="Cód" oninput="updVP(${i},'cod',this.value)">
      <input class="emp-vp-input emp-vp-desc" value="${v.desc}" placeholder="Descrição" oninput="updVP(${i},'desc',this.value)">

      <select class="emp-vp-input emp-vp-select" onchange="updVP(${i},'tipo',this.value)">
        <option value="venc" ${v.tipo==='venc'?'selected':''}>Venc</option>
        <option value="desc" ${v.tipo==='desc'?'selected':''}>Desc</option>
      </select>
      <label class="emp-vp-check">
        <input type="checkbox" ${typeof v.incideIRRF === 'boolean' ? (v.incideIRRF ? 'checked' : '') : (v.tipo !== 'desc' ? 'checked' : '')}
          onchange="updVP(${i},'incideIRRF',this.checked)">
        IRRF
      </label>

      <button class="btn-rm emp-vp-remove" onclick="delVP(${i})">×</button>
    </div>
  `).join('');
}

  function updVP(i, field, val) {
  verbasPadraoTemp[i][field] = val;
}

function delVP(i) {
  verbasPadraoTemp.splice(i,1);
  renderVerbasPadrao();
}

function addVerbaPadrao() {
  openVerbaSelectorModal();
}

function openVerbaSelectorModal() {
  if (!configVerbas.length) {
    alert('Cadastre verbas na aba Fórmulas primeiro!');
    return;
  }
  renderVerbaSelectorList();
  document.getElementById('emp-verba-selector-modal').style.display = 'flex';
}

function closeVerbaSelectorModal() {
  const modal = document.getElementById('emp-verba-selector-modal');
  if (modal) modal.style.display = 'none';
}

function toggleVerbaPadraoConfig(id) {
  const idx = verbasPadraoTemp.findIndex(v => v.autoType === id);
  if (idx >= 0) {
    verbasPadraoTemp.splice(idx, 1);
    renderVerbasPadrao();
    renderVerbaSelectorList();
    return;
  }
  const cfg = configVerbas.find(v => v.id === id);
  if (!cfg) return;
  verbasPadraoTemp.push({
    cod: cfg.cod,
    desc: cfg.desc,
    tipo: cfg.tipo,
    autoType: cfg.id,
    incideIRRF: typeof cfg.compoeIRRF === 'boolean' ? cfg.compoeIRRF : cfg.tipo !== 'desc',
    incideINSS: typeof cfg.compoeINSS === 'boolean' ? cfg.compoeINSS : cfg.tipo !== 'desc',
    incideFGTS: typeof cfg.compoeFGTS === 'boolean' ? cfg.compoeFGTS : cfg.tipo !== 'desc'
  });
  renderVerbasPadrao();
  renderVerbaSelectorList();
}

function renderVerbaSelectorList() {
  const wrap = document.getElementById('emp-verba-selector-list');
  if (!wrap) return;
  wrap.innerHTML = configVerbas.map(cfg => {
    const ativo = verbasPadraoTemp.some(v => v.autoType === cfg.id);
    return `
      <button type="button" class="emp-verba-selector-btn ${ativo ? 'active' : ''}" onclick="toggleVerbaPadraoConfig('${cfg.id}')">
        <strong>${escHtml(cfg.desc || 'Sem descrição')}</strong>
        <small>Cód. ${escHtml(cfg.cod || '—')} · ${cfg.tipo === 'desc' ? 'Desconto' : 'Vencimento'}</small>
      </button>
    `;
  }).join('');
}

window.salvarVerbasPadrao = async function() {
  const modal = document.getElementById('emp-verbas-config-modal');
  const empId = String(empresaVerbasEditando?.id || modal?.dataset?.empId || '').trim();
  if (!empId) {
    toast('Selecione uma empresa para salvar as verbas padrão.', 'err');
    return;
  }

  try {
    const updated = await sbFetch('empresas?id=eq.' + encodeURIComponent(empId), {
      method: 'PATCH',
      prefer: 'return=representation',
      body: JSON.stringify({
        verbas_padrao: verbasPadraoTemp
      })
    });
    if (!Array.isArray(updated) || !updated.length) {
      throw new Error('Nenhuma empresa foi atualizada. Verifique permissões de acesso (RLS).');
    }

    const emp = empresasList.find(e => String(e.id) === empId);
    if (emp) emp.verbas_padrao = JSON.parse(JSON.stringify(verbasPadraoTemp));
    if (empresaVerbasEditando) {
      empresaVerbasEditando.verbas_padrao = JSON.parse(JSON.stringify(verbasPadraoTemp));
    }

    fecharConfigVerbas();
    toast('Verbas padrão salvas!');
  } catch(e) {
    const msg = String(e?.message || 'Erro ao salvar!');
    console.error('Erro ao salvar verbas padrão:', msg);
    toast(msg, 'err');
  }
};

function fecharConfigVerbas() {
  closeVerbaSelectorModal();
  const modal = document.getElementById('emp-verbas-config-modal');
  if (modal) {
    modal.style.display = 'none';
    delete modal.dataset.empId;
  }
  const nomeEl = document.getElementById('emp-verbas-empresa-nome');
  if (nomeEl) nomeEl.textContent = '';
  empresaVerbasEditando = null;
}

function bindEmpresaVerbasModalActions() {
  const saveBtn = document.getElementById('btnSalvarVerba') || document.getElementById('btn-salvar-verbas-padrao');
  if (saveBtn && saveBtn.dataset.bound !== '1') {
    saveBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      window.salvarVerbasPadrao();
    });
    saveBtn.dataset.bound = '1';
  }

  const cancelBtn = document.getElementById('btnCancelarVerba') || document.getElementById('btn-cancelar-verbas-padrao');
  if (cancelBtn && cancelBtn.dataset.bound !== '1') {
    cancelBtn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      fecharConfigVerbas();
    });
    cancelBtn.dataset.bound = '1';
  }
}

// ── INIT ──
window.onload = async () => {
  iniciarAnimacaoLogin();
  carregarLoginLembrado();
  bindEmpresaVerbasModalActions();

  const now = new Date();
  const y = now.getFullYear(), m = String(now.getMonth()+1).padStart(2,'0');
  document.getElementById('f-comp').value = `${y}-${m}`;
  const dias = new Date(y, now.getMonth()+1, 0).getDate();
  const inicioMes = `${y}-${m}-01`;
  const fimMes = `${y}-${m}-${String(dias).padStart(2,'0')}`;
  document.getElementById('f-periodo-parcial').checked = false;
  document.getElementById('f-periodo-inicio').value = inicioMes;
  document.getElementById('f-periodo-fim').value = fimMes;
  togglePeriodoParcial();
  document.getElementById('f-diasmes').value = dias;
  document.getElementById('f-dias').value = dias;
  applyAutoDiasHE();

  // verifica se já tem sessão salva
  const sessao = obterSessaoRecibos();
  if (sessao) {
    currentUser = sessao.user;
    await initApp();
  }
  // se não tem sessão, mostra login (já visível por padrão)
};

function renderQuickAddButtons() {
  const container = document.querySelector('.hcbtns-quick');
  if(!container) return;
  const selectedEmpresaId = document.getElementById('f-emp-select')?.value || '';
  const empresaSelecionada = empresasList.find(e => String(e.id) === String(selectedEmpresaId));
  const verbasPadraoEmpresaRaw = empresaSelecionada?.verbas_padrao;
  const verbasPadraoEmpresa = Array.isArray(verbasPadraoEmpresaRaw)
    ? verbasPadraoEmpresaRaw
    : (typeof verbasPadraoEmpresaRaw === 'string' ? safeParseJSON(verbasPadraoEmpresaRaw, []) : []);
  const autoTypesEmpresa = new Set(
    (verbasPadraoEmpresa || [])
      .map(v => {
        if (!v) return null;
        if (v.autoType) return v.autoType;
        if (v.id) return v.id;
        const byCod = configVerbas.find(cfg => String(cfg.cod || '').trim() === String(v.cod || '').trim());
        if (byCod?.id) return byCod.id;
        const byDesc = configVerbas.find(cfg => String(cfg.desc || '').trim().toLowerCase() === String(v.desc || '').trim().toLowerCase());
        return byDesc?.id || null;
      })
      .filter(Boolean)
  );
  const usarFiltroEmpresa = !!selectedEmpresaId && autoTypesEmpresa.size > 0;

  const quickVerbas = (usarFiltroEmpresa ? configVerbas.filter(v => autoTypesEmpresa.has(v.id)) : configVerbas)
    .filter(v => v.id !== 'diasnormais' && v.id !== 'dsrhe');

  let html = '';
  quickVerbas.forEach(v => {
    const action = (v.id === 'he50' || v.id === 'he100') ? `quickAdd('${v.id}')` : `quickAddConfig('${v.id}')`;
    const tipoCls = v.tipo === 'desc' ? 'quick-rubrica-btn-desc' : 'quick-rubrica-btn-venc';
    html += `<button class="hcbtn quick-rubrica-btn ${tipoCls}" onclick="${action}">${v.desc}</button>`;
  });

  if (!html) {
    html = '<div style="font-size:.78rem;color:var(--ink3);padding:.25rem 0;">Nenhuma rubrica rápida configurada para esta empresa.</div>';
  }
  container.innerHTML = html;
}

function getTipoFolhaSelecionado() {
  return document.getElementById('f-folha')?.value || 'Folha Mensal';
}

function usaModeloReciboVetorial(tipoFolha) {
  return ['Folha Mensal', 'Adiantamento', '13º Salário', 'Pro Labore'].includes(tipoFolha);
}

function getTipoFolhaKey(tipoFolha = getTipoFolhaSelecionado()) {
  const s = String(tipoFolha || '').trim().toLowerCase();
  if (s === '13º salário') return 'decimo';

  if (s.includes('pro labore') || s.includes('pró labore') || s.includes('pro-labore')) {
    return 'prolabore';
  }

  if (s.includes('férias') || s.includes('ferias')) {
    return 'ferias';
  }

if (s.includes('rescisao') || s.includes('rescisão')) {
  return 'rescisao';
}
  
  return 'mensal';
}

function makeFolhaAutoVerba(def) {
  return {
    id: Date.now() + Math.random(),
    cod: def.cod || '',
    desc: def.desc || '',
    ref: def.ref || '',
    venc: 0,
    desc2: 0,
    auto: true,
    autoType: def.autoType,
    tipo: def.tipo || 'venc',
    incideIRRF: def.incideIRRF !== false,
    incideINSS: def.incideINSS !== false,
    incideFGTS: def.incideFGTS !== false,
    exibirNoRecibo: true
  };
}

function getFolhaModelDefs(tipoFolha = getTipoFolhaSelecionado()) {
  switch (getTipoFolhaKey(tipoFolha)) {
    case 'prolabore':
      return [
        {
          autoType: 'proLabore',
          cod: '9380',
          desc: 'PRO LABORE',
          ref: '',
          tipo: 'venc',
          incideIRRF: true,
          incideINSS: true,
          incideFGTS: false
        }
      ];

    default:
      return [];
  }
}

function syncFolhaModelVerbas() {
  const tipoFolha = getTipoFolhaSelecionado();
  const tipoKey = getTipoFolhaKey(tipoFolha);

  const autoTypesControlados = new Set([
    'diasnormais',
    'dsrhe',
    'proLabore'
  ]);

  if (tipoKey === 'decimo') return;

  if (tipoKey === 'ferias') {
    verbas = verbas.filter(v => !autoTypesControlados.has(v.autoType));
    return;
  }

  if (tipoKey === 'prolabore') {
    verbas = verbas.filter(v => {
      if (!autoTypesControlados.has(v.autoType)) return true;
      return v.autoType === 'proLabore';
    });

    const defs = getFolhaModelDefs(tipoFolha);
    defs.forEach(def => {
      if (!verbas.find(v => v.autoType === def.autoType)) {
        verbas.push(makeFolhaAutoVerba(def));
      }
    });

    const cargoEl = document.getElementById('f-cargo');
    if (cargoEl && !cargoEl.value.trim()) {
      cargoEl.value = 'Sócio(a)';
    }

    return;
  }

  // Folha Mensal padrão
  verbas = verbas.filter(v => {
    if (!autoTypesControlados.has(v.autoType)) return true;
    return v.autoType === 'diasnormais' || v.autoType === 'dsrhe';
  });
}

function applyTipoFolha() {
  const tipoKey = getTipoFolhaKey();
  document.getElementById('dados-recibo-mensal').hidden = !usaModeloReciboVetorial(getTipoFolhaSelecionado());
  document.getElementById('dados-decimo').hidden = tipoKey !== 'decimo';
  document.getElementById('sec-encargos').classList.toggle('encargos-decimo', tipoKey === 'decimo');
  document.querySelectorAll('.ocultar-no-decimo').forEach(el => {
    el.classList.toggle('modo-decimo-oculto', tipoKey === 'decimo');
  });

  document.querySelectorAll('.ferias-extra-fields').forEach(el => {
  el.style.display = tipoKey === 'ferias' ? '' : 'none';
});

document.querySelectorAll('.rescisao-extra-fields').forEach(el => {
  el.style.display = tipoKey === 'rescisao' ? '' : 'none';
});
  
document.querySelectorAll('.pdf-ferias-extra-options').forEach(el => {
  el.style.display = tipoKey === 'ferias' ? 'flex' : 'none';
});

  syncFolhaModelVerbas();

  if (tipoKey === 'ferias') {
    preencherDatasPadraoFerias();
  }
  
  toggleFeriasAbono();
  feriasPreviewIndex = 0;
  calc();
}

function ensureFixedVerbas() {
  const dedupeByAutoType = (autoType) => {
    const itens = verbas.filter(v => v.autoType === autoType);
    if (itens.length <= 1) return;

    let first = true;
    verbas = verbas.filter(v => {
      if (v.autoType !== autoType) return true;
      if (first) {
        first = false;
        return true;
      }
      return false;
    });
  };

  ['diasnormais', 'dsrhe', 'proLabore'].forEach(dedupeByAutoType);

  const tipoKey = getTipoFolhaKey();

  if (tipoKey === 'decimo') return;

  if (tipoKey === 'ferias') {
    syncFolhaModelVerbas();
    return;
  }

  if (tipoKey === 'prolabore') {
    syncFolhaModelVerbas();
    return;
  }

  if (!verbas.find(v => v.autoType === 'diasnormais')) {
    addVerbaDiasNormais();
  }

  if (!verbas.find(v => v.autoType === 'dsrhe')) {
    verbas.push({
      id: Date.now() + Math.random(),
      cod: getConfigCod('dsrhe', '9999'),
      desc: getConfigDesc('dsrhe', 'DSR SOBRE HORAS EXTRAS'),
      ref: '',
      venc: 0,
      desc2: 0,
      incideIRRF: true,
      incideINSS: true,
      incideFGTS: true,
      auto: true,
      autoType: 'dsrhe',
      tipo: 'venc',
      exibirNoRecibo: true
    });
  }
}
  
// ── TOGGLE ENCS ──
function primeiraParcelaDecimoAtiva() {
  return getTipoFolhaKey() === 'decimo' && document.getElementById('f-decimo-primeira').checked;
}

function selecaoEncargos() {
  return getTipoFolhaKey() === 'decimo' ? encsDecimo : encs;
}

function renderSelecaoEncargos() {
  const selecao = selecaoEncargos();
  const primeira = primeiraParcelaDecimoAtiva();
  for (const chave of ['inss', 'fgts', 'irrf']) {
    const indisponivel = primeira && chave !== 'fgts';
    const aberto = Boolean(selecao[chave]) && !indisponivel;
    const botao = document.getElementById('toggle-' + chave);
    botao.disabled = indisponivel;
    botao.setAttribute('aria-expanded', String(aberto));
    document.getElementById('tc-' + chave).classList.toggle('open', aberto);
    const badge = document.getElementById('badge-' + chave);
    badge.textContent = indisponivel ? 'Na quitação' : (aberto ? 'Ativado' : 'Desativado');
    badge.className = 'toggle-badge ' + (aberto ? 'on' : 'off');
  }
}

function toggleEnc(key) {
  if (primeiraParcelaDecimoAtiva() && key !== 'fgts') return;
  const selecao = selecaoEncargos();
  selecao[key] = !selecao[key];
  calc();
}

function roundFiscal(v) {
  return Math.round((Number(v) || 0) * 100) / 100;
}

function verbaIncideIRRF(v) {
  if (!v || v.tipo === 'desc') return false;
  if (typeof v.incideIRRF === 'boolean') return v.incideIRRF;
  const cfg = configVerbas.find(c => c.id === v.autoType);
  if (cfg && typeof cfg.compoeIRRF === 'boolean') return cfg.compoeIRRF;
  return true;
}

function verbaIncideINSS(v) {
  if (!v || v.tipo === 'desc') return false;
  if (typeof v.incideINSS === 'boolean') return v.incideINSS;
  const cfg = configVerbas.find(c => c.id === v.autoType);
  if (cfg && typeof cfg.compoeINSS === 'boolean') return cfg.compoeINSS;
  return true;
}

function verbaIncideFGTS(v) {
  if (!v || v.tipo === 'desc') return false;
  if (typeof v.incideFGTS === 'boolean') return v.incideFGTS;
  const cfg = configVerbas.find(c => c.id === v.autoType);
  if (cfg && typeof cfg.compoeFGTS === 'boolean') return cfg.compoeFGTS;
  return true;
}

function verbaContaNosTotais(v) {
  return v?.exibirNoRecibo !== false;
}

function getVerbasParaTotais(lista = verbas) {
  return (Array.isArray(lista) ? lista : []).filter(verbaContaNosTotais);
}

function calcBaseIRRFAutomatica(deducaoBaseIRRF) {
  const baseComVerbas = getVerbasParaTotais().reduce((s, v) => s + (verbaIncideIRRF(v) ? (parseFloat(v.venc) || 0) : 0), 0);
  return Math.max(roundFiscal(baseComVerbas - (deducaoBaseIRRF || 0)), 0);
}

function calcBaseIRRFBruta() {
  return roundFiscal(getVerbasParaTotais().reduce((s, v) => s + (verbaIncideIRRF(v) ? (parseFloat(v.venc) || 0) : 0), 0));
}

function calcBaseINSSAutomatica() {
  return roundFiscal(getVerbasParaTotais().reduce((s, v) => s + (verbaIncideINSS(v) ? (parseFloat(v.venc) || 0) : 0), 0));
}

function calcBaseFGTSAutomatica() {
  return roundFiscal(getVerbasParaTotais().reduce((s, v) => s + (verbaIncideFGTS(v) ? (parseFloat(v.venc) || 0) : 0), 0));
}

function calcDeducaoBaseIRRF(inssVal, dependentes = parseInt(document.getElementById('f-irrf-dependentes')?.value, 10) || 0) {
  const valorPorDependente = 189.59;
  const deducaoDependentes = roundFiscal(dependentes * valorPorDependente);
  const deducaoLegal = roundFiscal((inssVal || 0) + deducaoDependentes);
  const simplificado = 607.20;
  return {
    dependentes, valorPorDependente, deducaoDependentes, deducaoLegal, simplificado,
    valor: roundFiscal(Math.max(simplificado, deducaoLegal))
  };
}

function calcINSSPorTipoFolha(base) {
  const baseCalc = Math.max(parseN(base), 0);

  if (getTipoFolhaKey() === 'prolabore') {
    const baseLimitada = Math.min(baseCalc, 8475.55);
    return {
      aliq: 11,
      valor: roundFiscal(baseLimitada * 0.11),
      baseLimitada,
      faixas: [{ base: baseLimitada, aliq: 11, valor: baseLimitada * 0.11 }]
    };
  }

  return calcINSSProgressivo(baseCalc);
}

function calcINSSProgressivo(base) {
  const [faixa1, faixa2, faixa3, teto] = [1621.00, 2902.84, 4354.27, 8475.55];
  const baseLimitada = Math.min(Math.max(parseN(base), 0), teto);
  const faixas = [
    { inicio: 0, fim: faixa1, aliq: 7.5 },
    { inicio: faixa1, fim: faixa2, aliq: 9 },
    { inicio: faixa2, fim: faixa3, aliq: 12 },
    { inicio: faixa3, fim: teto, aliq: 14 }
  ].filter(faixa => baseLimitada > faixa.inicio)
    .map(({ inicio, fim, aliq }) => {
      const baseFaixa = Math.min(baseLimitada, fim) - inicio;
      return { base: baseFaixa, aliq, valor: baseFaixa * (aliq / 100) };
    });

  // As parcelas entram na soma sem arredondamento intermediário.
  const valor = roundFiscal(faixas.reduce((total, faixa) => total + faixa.valor, 0));
  const aliq = baseLimitada > 0 ? roundFiscal((valor / baseLimitada) * 100) : 0;

  return { aliq, valor, baseLimitada, faixas };
}

function saveFeriadosConfigLocal() {
  localStorage.setItem(HOLIDAYS_KEY, JSON.stringify(feriadosConfig));
}

async function loadFeriadosConfigRemoto() {
  if (!currentUser || !grupoId || feriadosRemoteUnsupported) return;
  try {
    const rows = await sbFetch(`grupos?id=eq.${grupoId}&select=feriados_config&limit=1`);
    const remoto = rows?.[0]?.feriados_config;
    if (remoto && typeof remoto === 'object') {
      feriadosConfig = normalizeFeriadosConfig(remoto);
      applySharedSettings(feriadosConfig[SHARED_SETTINGS_KEY]);
      saveFeriadosConfigLocal();
    }
    feriadosSyncReady = true;
  } catch (e) {
    if (String(e?.message || '').includes('feriados_config')) {
      feriadosRemoteUnsupported = true;
    }
    feriadosSyncReady = true;
    console.warn('Não foi possível carregar feriados remotos:', e?.message || e);
  }
}

async function saveFeriadosConfigRemoto() {
  if (!currentUser || !grupoId || feriadosRemoteUnsupported || !feriadosSyncReady) return;
  try {
    await sbFetch(`grupos?id=eq.${grupoId}`, {
      method: 'PATCH',
      body: JSON.stringify({ feriados_config: feriadosConfig })
    });
  } catch (e) {
    if (String(e?.message || '').includes('feriados_config')) {
      feriadosRemoteUnsupported = true;
    }
    console.warn('Não foi possível salvar feriados remotos:', e?.message || e);
  }
}

function saveFeriadosConfig() {
  saveFeriadosConfigLocal();
  saveFeriadosConfigRemoto();
}

function normalizeCityKey(city) {
  return String(city || '').trim().toLowerCase();
}

function uniqueSortedHolidays(arr) {
  return normalizeHolidayArray(arr);
}

function calcPascoa(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, mes - 1, dia);
}

function toISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDias(date, qtd) {
  const d = new Date(date);
  d.setDate(d.getDate() + qtd);
  return d;
}

function getFeriadosNacionaisBR(y) {
  const fixos = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']
    .map(md => `${y}-${md}`);
  const pascoa = calcPascoa(y);
  const moveis = [
    toISODate(addDias(pascoa, -48)), // carnaval segunda
    toISODate(addDias(pascoa, -47)), // carnaval terça
    toISODate(addDias(pascoa, -2)),  // sexta santa
    toISODate(addDias(pascoa, 60)),  // corpus christi
  ];
  return [...new Set([...fixos, ...moveis])].sort();
}

function getFeriadosDoContexto() {
  const empresaId = document.getElementById('f-emp-select')?.value || '';
  const cityKey = normalizeCityKey(document.getElementById('f-cidade')?.value || '');
  const globalDates = (feriadosConfig.global || []).map(h => h.date);
  const cityDates = cityKey ? (feriadosConfig.byCity[cityKey] || []).map(h => h.date) : [];
  const empresaDates = empresaId ? (feriadosConfig.byEmpresa[empresaId] || []).map(h => h.date) : [];
  const comp = document.getElementById('f-comp')?.value || '';
  const [compY] = comp.split('-').map(Number);
  const y = compY || new Date().getFullYear();
  const nacionais = getFeriadosNacionaisBR(y);
  return [...new Set([...nacionais, ...globalDates, ...cityDates, ...empresaDates])].sort();
}

function calcDiasUteisEDSR(y, m) {
  const diasMes = new Date(y, m, 0).getDate();
  const { inicio, fim } = getPeriodoCompetencia(y, m, diasMes);
  const feriadosSet = new Set(getFeriadosDoContexto().filter(d => d.startsWith(`${y}-${String(m).padStart(2,'0')}-`)));
  let domingos = 0;
  let feriadosEmDiaUtil = 0;
  let diasPeriodo = 0;

  for (let dia = inicio; dia <= fim; dia++) {
    diasPeriodo++;
    const data = new Date(y, m - 1, dia);
    const iso = `${y}-${String(m).padStart(2,'0')}-${String(dia).padStart(2,'0')}`;
    const dow = data.getDay();
    if (dow === 0) {
      domingos++;
      continue;
    }
    if (feriadosSet.has(iso)) {
      feriadosEmDiaUtil++;
    }
  }

  const diasDSR = domingos + feriadosEmDiaUtil;
  const diasUteis = Math.max(diasPeriodo - diasDSR, 0);
  return { diasMes, diasUteis, diasDSR, diasPeriodo };
}

function getPeriodoCompetenciaSelecionada(diasMes) {
  const comp = document.getElementById('f-comp')?.value || '';
  const [compY, compM] = comp.split('-').map(Number);
  const y = compY || new Date().getFullYear();
  const m = compM || (new Date().getMonth() + 1);
  return getPeriodoCompetencia(y, m, diasMes);
}

function getPeriodoCompetencia(y, m, diasMes = new Date(y, m, 0).getDate()) {
  const parcial = !!document.getElementById('f-periodo-parcial')?.checked;
  const inicioEl = document.getElementById('f-periodo-inicio');
  const fimEl = document.getElementById('f-periodo-fim');
  const inicioMes = `${y}-${String(m).padStart(2,'0')}-01`;
  const fimMes = `${y}-${String(m).padStart(2,'0')}-${String(diasMes).padStart(2,'0')}`;

  if (inicioEl) {
    inicioEl.min = inicioMes;
    inicioEl.max = fimMes;
  }
  if (fimEl) {
    fimEl.min = inicioMes;
    fimEl.max = fimMes;
  }

  if (!parcial) {
    if (inicioEl) inicioEl.value = inicioMes;
    if (fimEl) fimEl.value = fimMes;
    return { inicio: 1, fim: diasMes };
  }

  const clampDate = (raw) => {
    if (!raw) return null;
    if (raw < inicioMes) return inicioMes;
    if (raw > fimMes) return fimMes;
    return raw;
  };

  let inicioDate = clampDate(inicioEl?.value) || inicioMes;
  let fimDate = clampDate(fimEl?.value) || fimMes;
  if (fimDate < inicioDate) fimDate = inicioDate;

  let inicio = parseInt(inicioDate.split('-')[2], 10);
  let fim = parseInt(fimDate.split('-')[2], 10);
  if (fim < inicio) fim = inicio;
  if (inicioEl) inicioEl.value = inicioDate;
  if (fimEl) fimEl.value = fimDate;
  return { inicio, fim };
}

function togglePeriodoParcial() {
  const wrap = document.getElementById('f-periodo-parcial-wrap');
  const ativo = !!document.getElementById('f-periodo-parcial')?.checked;
  if (wrap) wrap.style.display = ativo ? 'grid' : 'none';
  getPeriodoCompetenciaSelecionada();
  applyAutoDiasHE();
  calc();
}

function applyAutoDiasHE() {
  const comp = document.getElementById('f-comp')?.value;
  if (!comp) return;
  const [y, m] = comp.split('-').map(Number);
  if (!y || !m) return;
  const parcial = !!document.getElementById('f-periodo-parcial')?.checked;
  const { diasMes, diasUteis, diasDSR, diasPeriodo } = calcDiasUteisEDSR(y, m);
  document.getElementById('f-diasmes').value = diasMes;
  document.getElementById('f-diasuteis').value = diasUteis;
  document.getElementById('f-diasdsr').value = diasDSR;
  if (parcial) {
    document.getElementById('f-dias').value = diasPeriodo;
  } else {
    document.getElementById('f-dias').value = diasMes;
  }
}

// ── CALC ──
function calc() {
  if (getTipoFolhaKey() === 'decimo') {
    renderPreview();
    return;
  }

  ensureFixedVerbas();
  
  const sal = parseN(document.getElementById('f-sal').value) || 0;
  const dias = parseFloat(document.getElementById('f-dias').value) || 0;

  const diasMes = parseFloat(document.getElementById('f-diasmes').value) || 30;
  const diasLimitados = Math.max(0, Math.min(dias, diasMes));
  if (dias !== diasLimitados) {
    document.getElementById('f-dias').value = diasLimitados;
  }

  const salDia = diasMes > 0 ? sal / diasMes : 0;
  const salHora = sal / (configParams.horasMes || 220);
  const valDias = salDia * diasLimitados;

  document.getElementById('f-saldia').value = fmtN(salDia);
  document.getElementById('f-salhora').value = fmtN(salHora);
  document.getElementById('f-valdias').value = fmtN(valDias);

  // O DSR usa os valores das horas extras já calculados na primeira passagem.
  const automaticas = verbas.filter(v => v.auto);
  const recalcular = v => {
    const resultado = calcVerba(v, sal, salDia, valDias);
    v.venc = roundFiscal(resultado.venc);
    v.desc2 = roundFiscal(resultado.desc || 0);
    calculoVerbas.set(v, resultado.detalhes);
  };
  automaticas.filter(v => v.autoType !== 'dsrhe').forEach(recalcular);
  automaticas.filter(v => v.autoType === 'dsrhe').forEach(recalcular);

  renderVerbasList();
  renderPreview();
}

function calcIRRF(base, baseReducao = base) {
  const baseCalc = Math.max(roundFiscal(base), 0);
  const baseReducaoCalc = Math.max(roundFiscal(baseReducao), 0);
  let aliq = 0;
  let parcelaDeduzir = 0;

  if (baseCalc > 4664.68) {
    aliq = 27.5;
    parcelaDeduzir = 908.73;
  } else if (baseCalc > 3751.05) {
    aliq = 22.5;
    parcelaDeduzir = 675.49;
  } else if (baseCalc > 2826.65) {
    aliq = 15;
    parcelaDeduzir = 394.16;
  } else if (baseCalc > 2428.80) {
    aliq = 7.5;
    parcelaDeduzir = 182.16;
  }

  const valBase = Math.max(roundFiscal(baseCalc * (aliq / 100) - parcelaDeduzir), 0);
  const resultado = { aliq, parcelaDeduzir, valBase, baseCalc, baseReducaoCalc };

  if (baseReducaoCalc <= 5000) return { ...resultado, reducao: valBase, val: 0 };
  if (baseReducaoCalc > 7350) return { ...resultado, reducao: 0, val: valBase };

  const reducao = Math.max(roundFiscal(978.62 - (0.133145 * baseReducaoCalc)), 0);
  return { ...resultado, reducao, val: Math.max(roundFiscal(valBase - reducao), 0) };
}

// ── VERBAS ──
function addVerbaDiasNormais() {
  const dias = parseFloat(document.getElementById('f-dias').value) || 28;
  verbas.push({
    id: Date.now(),
    cod:getConfigCod('diasnormais', '8781'),
    desc:getConfigDesc('diasnormais', 'DIAS NORMAIS'),
    ref: String(dias),
    venc: 0, desc2: 0, auto: true, autoType:'diasnormais', tipo:'venc', incideIRRF: true, incideINSS:true, incideFGTS:true, exibirNoRecibo:true
  });
  renderVerbasList();
}

function quickAdd(type) {
  let v = { id: Date.now(), auto: false, tipo:'venc', venc:0, desc2:0, ref:'', incideIRRF:true, incideINSS:true, incideFGTS:true, exibirNoRecibo:true };
  switch(type) {
    case 'he50':
      v = {...v, cod:'150', desc:'HORAS EXTRAS - 50%', ref:'', auto:true, autoType:'he50', tipo:'venc'};
      break;
    case 'he100':
      v = {...v, cod:'200', desc:'HORAS EXTRAS 100%', ref:'', auto:true, autoType:'he100', tipo:'venc'};
      break;
    case 'adicfunc':
      v = {...v, cod:'348', desc:'ADICIONAL DE FUNÇÃO', ref:'6', auto:true, autoType:'adicfunc', tipo:'venc'};
      break;
    case 'ajudacusto':
      v = {...v, cod:'583', desc:'AJUDA DE CUSTO', ref:'', tipo:'venc'};
      break;
    case 'adiant':
      v = {...v, cod:'231', desc:'DESC. ADIANT. SALARIAL', ref:'', auto:true, autoType:'adiant', tipo:'desc', incideIRRF:false, incideINSS:false, incideFGTS:false};
      break;
    case 'pernoite':
      v = {...v, cod:'256', desc:'PERNOITE', ref:'', tipo:'venc'};
      break;
    case 'gratviagem':
      v = {...v, cod:'588', desc:'GRATIFICAÇÃO VIAGEM', ref:'', tipo:'venc'};
      break;
    case 'almoco':
      v = {...v, cod:'448', desc:'ALMOÇO MOTORISTA', ref:'', tipo:'venc'};
      break;
  }
  const cfgTipo = configVerbas.find(c => c.id === type || c.id === v.autoType);
  if (cfgTipo) {
    v.cod = cfgTipo.cod ?? v.cod;
    v.desc = cfgTipo.desc ?? v.desc;
  }
  if (cfgTipo && typeof cfgTipo.compoeIRRF === 'boolean') {
    v.incideIRRF = cfgTipo.compoeIRRF;
  } else if (v.tipo === 'desc') v.incideIRRF = false;
  if (cfgTipo && typeof cfgTipo.compoeINSS === 'boolean') v.incideINSS = cfgTipo.compoeINSS;
  else if (v.tipo === 'desc') v.incideINSS = false;
  if (cfgTipo && typeof cfgTipo.compoeFGTS === 'boolean') v.incideFGTS = cfgTipo.compoeFGTS;
  else if (v.tipo === 'desc') v.incideFGTS = false;
  verbas.push(v);
  calc();
}

function addVerba(tipo) {
  verbas.push({ id: Date.now(), cod:'', desc:'', ref:'', venc:0, desc2:0, auto:false, tipo, incideIRRF: tipo !== 'desc', incideINSS: tipo !== 'desc', incideFGTS: tipo !== 'desc', exibirNoRecibo:true });
  renderVerbasList();
}

function removeVerba(id) {
  verbas = verbas.filter(v => v.id !== id);
  calc();
}

function updateVerba(id, field, val) {
  const v = verbas.find(v => v.id === id);
  if (!v) return;
  if (field === 'venc' && v.tipo === 'desc') return;
  if (field === 'desc2' && v.tipo === 'venc') return;

  if (field === 'venc') {
    v.venc = parseN(val);
    v.auto = false;
    calc();
    return;

  } else if (field === 'desc2') {
    v.desc2 = parseN(val);
    v.auto = false;
    calc();
    return;

  } else if (field === 'ref') {
    if (isVerbaHoraExtra(v)) v.ref = sanitizeHoraRefInput(val);
    else v.ref = val;
    calc();
    return;
  } else if (field === 'incideIRRF') {
    v.incideIRRF = !!val;
    renderPreview();

  } else if (field === 'exibirNoRecibo') {
    v.exibirNoRecibo = !!val;
    calc();
    return;

  } else {
    v[field] = val;
    renderPreview();
  }
}

function finalizeVerbaRef(id, val) {
  const v = verbas.find(item => item.id === id);
  if (!v) return;
  if (isVerbaHoraExtra(v)) v.ref = formatHoraRefDisplay(val);
  else v.ref = val;
  calc();
}

function renderVerbasList() {
  const list = document.getElementById('verbas-list');
  const activeEl = document.activeElement;
  const activeRow = activeEl ? activeEl.closest('.verba-row') : null;
  const activeVerbaId = activeRow ? activeRow.dataset.id : null;
  const activeField = activeEl?.dataset?.field || null;
  const activeSelectionStart = typeof activeEl?.selectionStart === 'number' ? activeEl.selectionStart : null;
  const activeSelectionEnd = typeof activeEl?.selectionEnd === 'number' ? activeEl.selectionEnd : null;

  if (!verbas.length) {
    list.innerHTML = '<div style="text-align:center;padding:.75rem;color:var(--ink3);font-size:.8rem">Nenhuma verba adicionada</div>';
    return;
  }
  list.innerHTML = getVerbasOrdenadasParaExibicao(verbas).map(v => {
    const vencCls = v.tipo === 'venc' ? 'auto' : '';
    const descCls = v.tipo === 'desc' ? 'desc-auto' : '';
    const lockVenc = v.tipo === 'desc' || (v.auto && v.autoType!=='adiant');
    const lockDesc = v.tipo === 'venc' || (v.auto && v.autoType==='adiant');
    const cfgV = configVerbas.find(c=>c.id===v.autoType);
    const refLabel = v.autoType==='he50'||v.autoType==='he100' ? 'horas' :
                     v.autoType==='adicfunc'||v.autoType==='premiotempo' ? '%' :
                     cfgV ? cfgV.refLabel : '';
    const refPlaceholder = isVerbaHoraExtra(v) ? 'hh:mm' : (refLabel || 'ref');
    return `<div class="verba-row" data-id="${v.id}">
      <input value="${escHtml(v.cod||'')}" placeholder="Cód" data-field="cod" style="text-align:left" oninput="updateVerba(${v.id},'cod',this.value)">
      <textarea placeholder="Descrição do lançamento" data-field="desc" class="desc-input" style="text-align:left;font-size:.82rem" oninput="updateVerba(${v.id},'desc',this.value)">${escHtml(v.desc||'')}</textarea>
      <input value="${escHtml(v.ref||'')}" placeholder="${refPlaceholder}" data-field="ref" oninput="updateVerba(${v.id},'ref',this.value)" onblur="finalizeVerbaRef(${v.id},this.value)">
      <input value="${v.venc > 0 ? fmtN(v.venc) : ''}" placeholder="0,00" class="${vencCls}" ${lockVenc ? 'readonly' : ''} oninput="updateVerba(${v.id},'venc',this.value)" data-field="venc">
      <input value="${v.desc2 > 0 ? fmtN(v.desc2) : v.tipo==='desc'&&v.ref ? fmtN(parseN(v.ref)||0) : ''}" placeholder="0,00" class="${descCls}" ${lockDesc ? 'readonly' : ''} oninput="updateVerba(${v.id},'desc2',this.value)" data-field="desc2">
      <button class="btn-toggle-recibo ${v.exibirNoRecibo === false ? 'off' : 'on'}" title="${v.exibirNoRecibo === false ? 'Mostrar no recibo' : 'Ocultar no recibo'}" onclick="updateVerba(${v.id},'exibirNoRecibo',${v.exibirNoRecibo === false ? 'true' : 'false'})">${getReciboVisibilidadeIcon(v.exibirNoRecibo === false)}</button>
      <button class="btn-rm" onclick="removeVerba(${v.id})">×</button>
    </div>`;
  }).join('');

  if (!activeVerbaId || !activeField) return;
  const nextInput = list.querySelector(`.verba-row[data-id="${activeVerbaId}"] [data-field="${activeField}"]`);
  if (!nextInput) return;
  nextInput.focus();
  if (typeof activeSelectionStart === 'number' && typeof activeSelectionEnd === 'number' && typeof nextInput.setSelectionRange === 'function') {
    nextInput.setSelectionRange(activeSelectionStart, activeSelectionEnd);
  }
}

function getReciboVisibilidadeIcon(oculto) {
  return oculto
    ? `<svg viewBox="0 0 24 24" aria-hidden="true">
         <path d="M3 3l18 18"></path>
         <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"></path>
         <path d="M9.9 5.2A10.9 10.9 0 0 1 12 5c5.1 0 8.9 3.8 11 7.5a16.8 16.8 0 0 1-3.2 3.9"></path>
         <path d="M6.3 6.3A16.8 16.8 0 0 0 1 12.5C3.1 16.2 6.9 20 12 20a11 11 0 0 0 5.2-1.3"></path>
       </svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true">
         <path d="M1 12.5C3.1 8.8 6.9 5 12 5s8.9 3.8 11 7.5C20.9 16.2 17.1 20 12 20S3.1 16.2 1 12.5z"></path>
         <path d="M9.5 12.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0"></path>
       </svg>`;
}

function getValorDescontoVerba(v) {
  return roundFiscal(v.desc2 > 0 ? v.desc2 : (v.tipo === 'desc' && v.ref ? (parseN(v.ref) || 0) : 0));
}

function verbaTemLancamento(v) {
  const venc = roundFiscal(parseFloat(v.venc) || 0);
  const desc = getValorDescontoVerba(v);
  return venc > 0 || desc > 0;
}

function getVerbasOrdenadasParaExibicao(lista) {
  return [...lista]
    .map((v, i) => ({ v, i }))
    .sort((a, b) => {
      const aPreenchida = verbaTemLancamento(a.v) ? 0 : 1;
      const bPreenchida = verbaTemLancamento(b.v) ? 0 : 1;
      if (aPreenchida !== bPreenchida) return aPreenchida - bPreenchida;

      const aTipo = a.v.tipo === 'desc' ? 1 : 0;
      const bTipo = b.v.tipo === 'desc' ? 1 : 0;
      if (aTipo !== bTipo) return aTipo - bTipo;

      return a.i - b.i;
    })
    .map(item => item.v);
}

function escHtml(s){
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── DATA ──
function lerValorOpcional(id) {
  const valor = parseFloat(document.getElementById(id)?.value);
  return Number.isFinite(valor) ? valor : null;
}

function calcularAvosDecimo(inicio, competencia) {
  if (!inicio || !competencia) return null;

  const [ano, mes] = competencia.split('-').map(Number);
  const [anoInicio, mesInicio, diaInicio] = inicio.split('-').map(Number);
  if (anoInicio < ano) return mes;
  if (anoInicio > ano || mesInicio > mes) return 0;

  const ultimoDia = new Date(ano, mesInicio, 0).getDate();
  const diasNoPrimeiroMes = ultimoDia - diaInicio + 1;
  return mes - mesInicio + (diasNoPrimeiroMes >= 15 ? 1 : 0);
}

function definirModoAvosDecimo(manual) {
  document.getElementById('f-decimo-avos').dataset.manual = String(manual);
  calc();
}

function lerDadosDecimo(sal, competencia) {
  const primeira = document.getElementById('f-decimo-primeira').checked;
  const calcularMetade = document.getElementById('f-decimo-metade').checked;
  const inicio = document.getElementById('f-decimo-inicio').value;
  const avosSugeridos = calcularAvosDecimo(inicio, competencia);
  const avosManual = document.getElementById('f-decimo-avos').dataset.manual === 'true';
  const avos = avosManual ? lerValorOpcional('f-decimo-avos') : avosSugeridos;
  const medias = lerValorOpcional('f-decimo-medias') ?? 0;
  const recebido = lerValorOpcional('f-decimo-adiantamento');
  const dependentes = lerValorOpcional('f-decimo-dependentes') ?? 0;
  const taxaFGTS = Number(document.getElementById('f-decimo-fgts').value) === 2 ? 2 : 8;
  const remuneracao = roundFiscal(sal + medias);
  const avosValidos = Number.isInteger(avos) && avos >= 1 && avos <= 12;
  const valorProporcional = avosValidos ? remuneracao * avos / 12 : 0;
  const bruto = roundFiscal(primeira && calcularMetade ? valorProporcional / 2 : valorProporcional);
  const abatimento = primeira ? 0 : roundFiscal(recebido ?? 0);
  const baseFGTS = Math.max(roundFiscal(bruto - abatimento), 0);
  const anoTabelaValido = competencia.startsWith('2026-');
  let erro = '';

  if (!avosValidos) {
    erro = !avosManual && avosSugeridos === 0
      ? 'O período informado não tem mês com 15 dias de vínculo para gerar um avo de 13º.'
      : 'Informe de 1 a 12 avos do 13º.';
  } else if (sal < 0 || medias < 0 || remuneracao <= 0) erro = 'Informe uma remuneração válida para o 13º.';
  else if (!competencia) erro = 'Informe a competência do recibo de 13º.';
  else if (!primeira && (recebido === null || recebido < 0)) {
    erro = 'Informe o adiantamento já pago. Use 0,00 se não houve adiantamento.';
  } else if (!primeira && abatimento > bruto) {
    erro = 'O adiantamento informado supera o 13º bruto. Confira os valores.';
  } else if (!primeira && encsDecimo.irrf && (!Number.isInteger(dependentes) || dependentes < 0)) {
    erro = 'Informe um número inteiro de dependentes, igual ou maior que zero.';
  } else if (!primeira && (encsDecimo.inss || encsDecimo.irrf) && !anoTabelaValido) {
    erro = 'O cálculo automático do INSS e do IRRF do 13º está disponível para 2026.';
  }

  const rubricas = [{
    cod: primeira ? '5504' : '5001',
    desc: primeira ? '13º SALÁRIO - ADIANTAMENTO' : '13º SALÁRIO INTEGRAL',
    ref: avosValidos ? `${avos}/12` : '',
    tipo: 'venc',
    venc: bruto, desc2: 0,
    incideINSS: !primeira, incideIRRF: !primeira, incideFGTS: true
  }];
  if (abatimento > 0) {
    rubricas.push({
      cod: '9214', desc: 'DESCONTO DO ADIANTAMENTO DO 13º', tipo: 'desc',
      venc: 0, desc2: abatimento, incideINSS: false, incideIRRF: false, incideFGTS: true
    });
  }

  return {
    primeira, calcularMetade, inicio, avos, avosManual, avosSugeridos, medias, recebido, dependentes,
    taxaFGTS, remuneracao, bruto, abatimento, baseFGTS, anoTabelaValido, erro, rubricas,
    titulo: primeira ? '13º Salário - Adiantamento' : '13º Salário - Integral'
  };
}

function restaurarCamposDecimo(dados = {}) {
  document.getElementById('f-decimo-primeira').checked = dados.primeira === true;
  document.getElementById('f-decimo-metade').checked = dados.calcularMetade !== false;
  const avosManual = dados.avosManual ?? (dados.avos != null);
  document.getElementById('f-decimo-avos').dataset.manual = String(avosManual);
  const campos = {
    'f-decimo-inicio': dados.inicio,
    'f-decimo-avos': dados.avos,
    'f-decimo-medias': dados.medias,
    'f-decimo-adiantamento': dados.recebido,
    'f-decimo-dependentes': dados.dependentes,
    'f-decimo-fgts': dados.taxaFGTS ?? ALIQUOTA_FGTS
  };
  for (const [id, valor] of Object.entries(campos)) {
    document.getElementById(id).value = valor ?? '';
  }
}

function validarEmissaoDecimo(d) {
  if (!d.decimo) return true;
  const erro = d.decimo.erro || ((!d.emp || !d.func) ? 'Preencha empresa e funcionário!' : '');
  if (erro) toast(erro, 'err');
  return !erro;
}

function getData() {
  const sal = parseN(document.getElementById('f-sal').value)||0;
  const diasMes = parseFloat(document.getElementById('f-diasmes').value)||30;
  const dias = parseFloat(document.getElementById('f-dias').value)||0;
  const diasUteis = parseFloat(document.getElementById('f-diasuteis').value)||0;
  const diasDSR = parseFloat(document.getElementById('f-diasdsr').value)||0;
  const salDia = sal / diasMes, salHora = sal / (configParams.horasMes || 220), valDias = salDia * dias;

  const comp = document.getElementById('f-comp').value;
  const decimo = getTipoFolhaKey() === 'decimo' ? lerDadosDecimo(sal, comp) : null;
  const encargos = decimo
    ? {
        inss: encsDecimo.inss && !decimo.primeira && decimo.anoTabelaValido,
        fgts: encsDecimo.fgts,
        irrf: encsDecimo.irrf && !decimo.primeira && decimo.anoTabelaValido
      }
    : encs;
  const lancamentos = decimo?.rubricas ?? verbas;
  const verbasTotais = getVerbasParaTotais(lancamentos);
  let totVenc = verbasTotais.reduce((s,v)=>s+(v.venc||0),0);
  let totDesc = verbasTotais.reduce((s, v) => s + getValorDescontoVerba(v), 0);

  const inssBase = decimo ? (encargos.inss ? decimo.bruto : 0) : calcBaseINSSAutomatica();
  const inssAuto = calcINSSPorTipoFolha(inssBase);
  const inssManual = decimo ? null : lerValorOpcional('f-inss-manual');
  const inssVal = encargos.inss ? roundFiscal(inssManual ?? inssAuto.valor) : 0;
  totDesc += inssVal;

  const fgtsBaseManual = decimo ? null : lerValorOpcional('f-fgts-base');
  const fgtsBase = decimo ? (encargos.fgts ? decimo.baseFGTS : 0)
    : (encargos.fgts && fgtsBaseManual !== null ? fgtsBaseManual : calcBaseFGTSAutomatica());
  const taxaFGTS = decimo?.taxaFGTS ?? ALIQUOTA_FGTS;
  const fgtsVal = encargos.fgts ? roundFiscal(fgtsBase * (taxaFGTS / 100)) : 0;

  const deducaoIRRF = calcDeducaoBaseIRRF(inssVal, decimo?.dependentes);
  const irrfBaseManual = decimo ? null : lerValorOpcional('f-irrf-base');
  const irrfBaseBruta = decimo ? (decimo.primeira ? 0 : decimo.bruto) : calcBaseIRRFBruta();
  const irrfBaseAuto = decimo
    ? Math.max(roundFiscal(irrfBaseBruta - deducaoIRRF.valor), 0)
    : calcBaseIRRFAutomatica(deducaoIRRF.valor);
  const irrfBase = encargos.irrf ? irrfBaseManual ?? irrfBaseAuto : 0;
  const irrf = encargos.irrf ? { ...calcIRRF(irrfBase, irrfBaseBruta), baseBruta: irrfBaseBruta } : null;
  const irrfVal = irrf?.val ?? 0;
  totDesc += irrfVal;
  const liq = decimo ? roundFiscal(totVenc - totDesc) : totVenc - totDesc;
  if (decimo && !decimo.erro && liq < 0) {
    decimo.erro = 'Os descontos superam o 13º bruto. Confira o adiantamento e os descontos.';
  }

  const compFmt = comp ? (() => { const [y,m]=comp.split('-'); const meses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']; return meses[parseInt(m)-1]+' de '+y; })() : '';

  const admissao = document.getElementById('f-admissao').value;
  const admFmt = admissao ? (() => { const [y,m,d]=admissao.split('-'); return `${d}/${m}/${y}`; })() : '';
  
  const feriasData = getFeriasData();
  
  return {
    emp: toUpperCaseWords(document.getElementById('f-emp').value),
    cnpj: document.getElementById('f-cnpj').value,
    cidade: toTitleCaseWords(document.getElementById('f-cidade')?.value || ''),
    func: toTitleCaseWords(document.getElementById('f-func').value),
    cargo: toTitleCaseWords(document.getElementById('f-cargo').value),
    tipo: document.getElementById('f-tipo').value,
    folha: document.getElementById('f-folha').value,
    identificacaoMensal: Object.fromEntries(Object.entries(CAMPOS_RECIBO_MENSAL).map(
      ([nome, id]) => [nome, document.getElementById(id).value.trim()]
    )),
    ferias: feriasData,
    periodoParcial: !!document.getElementById('f-periodo-parcial')?.checked,
    periodoInicio: document.getElementById('f-periodo-inicio')?.value || '',
    periodoFim: document.getElementById('f-periodo-fim')?.value || '',
    comp: compFmt,
    admissao: admFmt,
    sal, dias, diasMes, diasUteis, diasDSR, salDia, salHora, valDias,
    verbas: lancamentos.map(v=>({...v})),
    decimo,
    totVenc, totDesc, liq,
    inssBase, inssAliq: inssAuto.aliq, inssVal, fgtsBase, fgtsVal, irrfBase, irrfVal,
    irrfFaixa: irrf?.aliq ?? 0,
    calculo: { inssManual, inssAuto, fgtsBaseManual, deducaoIRRF, irrfBaseManual, irrfBaseAuto, irrf },
    encs: {...encargos},
    savedAt: new Date().toISOString()
  };
}

let feriasRangePicker = null;
let feriasAquisitivoPicker = null;
let feriasAbonoPicker = null;

function formatDateBRFromInput(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  if (!y || !m || !d) return '';
  return `${d}/${m}/${y}`;
}

function inputDateToDate(dateStr) {
  if (!dateStr) return null;
  const dt = new Date(dateStr + 'T00:00:00');
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function dateToInputValue(dt) {
  if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDiasDateInput(dateStr, dias) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';
  dt.setDate(dt.getDate() + dias);
  return dateToInputValue(dt);
}

function getPeriodoConcessivoPorAquisitivo(aqFimStr) {
  if (!aqFimStr) {
    return { ini: '', fim: '' };
  }

  const aqFim = inputDateToDate(aqFimStr);
  if (!aqFim) {
    return { ini: '', fim: '' };
  }

  const ini = new Date(aqFim.getFullYear(), aqFim.getMonth(), aqFim.getDate());
  ini.setDate(ini.getDate() + 1);

  const fim = new Date(ini.getFullYear(), ini.getMonth(), ini.getDate());
  fim.setFullYear(fim.getFullYear() + 1);
  fim.setDate(fim.getDate() - 1);

  return {
    ini: dateToInputValue(ini),
    fim: dateToInputValue(fim)
  };
}

function subtractDiasCorridosInput(dateStr, qtdDias) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';

  dt.setDate(dt.getDate() - (Number(qtdDias) || 0));

  return dateToInputValue(dt);
}

function atualizarPeriodoConcessivoFerias() {
  const aqFimEl = document.getElementById('f-ferias-aq-fim');
  const concIniEl = document.getElementById('f-ferias-concessivo-ini');
  const concFimEl = document.getElementById('f-ferias-concessivo-fim');
  const concRangeEl = document.getElementById('f-ferias-concessivo-range');

  if (!aqFimEl || !concIniEl || !concFimEl || !concRangeEl) return;

  const periodo = getPeriodoConcessivoPorAquisitivo(aqFimEl.value);

  concIniEl.value = periodo.ini;
  concFimEl.value = periodo.fim;

  concRangeEl.value = periodo.ini && periodo.fim
    ? `${formatDateBRFromInput(periodo.ini)} até ${formatDateBRFromInput(periodo.fim)}`
    : '';

  calc();
}

function getFeriasMaxDateByFaltas(startDateStr) {
  const faltas = parseInt(document.getElementById('f-ferias-faltas')?.value, 10) || 0;
  const diasDireito = getDiasFeriasPorFaltas(faltas);

  if (!startDateStr || diasDireito <= 0) return null;

  return inputDateToDate(addDiasDateInput(startDateStr, diasDireito - 1));
}

function initFeriasRangePicker() {
  const rangeEl = document.getElementById('f-ferias-range');
  const iniEl = document.getElementById('f-ferias-gozo-ini');
  const fimEl = document.getElementById('f-ferias-gozo-fim');

  if (!rangeEl || !iniEl || !fimEl || typeof flatpickr === 'undefined') return;

  if (feriasRangePicker) {
    feriasRangePicker.destroy();
  }

  feriasRangePicker = flatpickr(rangeEl, {
    mode: 'range',
    locale: 'pt',
    dateFormat: 'd/m/Y',
    showMonths: 2,
    disableMobile: true,
    allowInput: false,

    onChange: function(selectedDates) {
      if (!selectedDates.length) {
        iniEl.value = '';
        fimEl.value = '';

        if (feriasAbonoPicker) {
          feriasAbonoPicker.redraw();
        }

        calc();
        return;
      }

      const start = selectedDates[0];
      const startStr = dateToInputValue(start);
      const maxDate = getFeriasMaxDateByFaltas(startStr);

      iniEl.value = startStr;
      feriasRangePicker.set('minDate', start);

      preencherDatasPadraoFerias();

      if (maxDate) {
        feriasRangePicker.set('maxDate', maxDate);
      } else {
        feriasRangePicker.set('maxDate', null);
      }

      if (selectedDates.length === 2) {
        const end = selectedDates[1];

        if (end < start) {
          fimEl.value = '';
          feriasRangePicker.setDate([start], false);
          toast('A data fim das férias não pode ser anterior à data de início.', 'err');
          calc();
          return;
        }

        if (maxDate && end > maxDate) {
          fimEl.value = '';
          feriasRangePicker.setDate([start], false);
          toast(`O período selecionado ultrapassa o limite de dias de férias. Escolha até ${formatDateBRFromInput(dateToInputValue(maxDate))}.`, 'err');
          calc();
          return;
        }

               fimEl.value = dateToInputValue(end);

        preencherDatasPadraoFerias(true);

        if (feriasAbonoPicker) {
          feriasAbonoPicker.redraw();
        }
      } else {
        fimEl.value = '';

        if (feriasAbonoPicker) {
          feriasAbonoPicker.redraw();
        }
      }

      calc();
    },

    onOpen: function(selectedDates) {
      const startStr = iniEl.value || (selectedDates[0] ? dateToInputValue(selectedDates[0]) : '');
      const maxDate = getFeriasMaxDateByFaltas(startStr);

      if (startStr) {
        feriasRangePicker.set('minDate', inputDateToDate(startStr));
      } else {
        feriasRangePicker.set('minDate', null);
      }

      if (maxDate) {
        feriasRangePicker.set('maxDate', maxDate);
      } else {
        feriasRangePicker.set('maxDate', null);
      }
    }
  });
}

function addAnosMenosUmDiaInput(dateStr, anos = 1) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';

  dt.setFullYear(dt.getFullYear() + anos);
  dt.setDate(dt.getDate() - 1);

  return dateToInputValue(dt);
}

function initFeriasAquisitivoPicker() {
  const rangeEl = document.getElementById('f-ferias-aq-range');
  const iniEl = document.getElementById('f-ferias-aq-ini');
  const fimEl = document.getElementById('f-ferias-aq-fim');

  if (!rangeEl || !iniEl || !fimEl || typeof flatpickr === 'undefined') return;

  if (feriasAquisitivoPicker) {
    feriasAquisitivoPicker.destroy();
  }

  feriasAquisitivoPicker = flatpickr(rangeEl, {
    locale: 'pt',
    dateFormat: 'd/m/Y',
    showMonths: 2,
    disableMobile: true,
    allowInput: false,

    onChange: function(selectedDates) {
      if (!selectedDates.length) {
        iniEl.value = '';
        fimEl.value = '';
        rangeEl.value = '';
        calc();
        return;
      }

      const inicio = selectedDates[0];
      const inicioStr = dateToInputValue(inicio);
      const fimStr = addAnosMenosUmDiaInput(inicioStr, 1);

      iniEl.value = inicioStr;
      fimEl.value = fimStr;
      
      rangeEl.value = `${formatDateBRFromInput(inicioStr)} até ${formatDateBRFromInput(fimStr)}`;
      
      atualizarPeriodoConcessivoFerias();
      calc();
    }
  });
}

function toggleFeriasAbono() {
  const check = document.getElementById('f-ferias-tem-abono');
  const wrap = document.getElementById('ferias-abono-range-wrap');
  const rangeEl = document.getElementById('f-ferias-abono-range');
  const iniEl = document.getElementById('f-ferias-abono-ini');
  const fimEl = document.getElementById('f-ferias-abono-fim');

  const ativo = !!check?.checked;

  if (wrap) wrap.style.display = ativo ? 'block' : 'none';

  if (!ativo) {
    if (rangeEl) rangeEl.value = '';
    if (iniEl) iniEl.value = '';
    if (fimEl) fimEl.value = '';

    if (feriasAbonoPicker) {
      feriasAbonoPicker.clear();
      feriasAbonoPicker.set('minDate', null);
      feriasAbonoPicker.set('maxDate', null);
    }
  } else {
    initFeriasAbonoPicker();
  }

  calc();
}

function periodosSeSobrepoem(iniA, fimA, iniB, fimB) {
  if (!iniA || !fimA || !iniB || !fimB) return false;

  const aIni = inputDateToDate(iniA);
  const aFim = inputDateToDate(fimA);
  const bIni = inputDateToDate(iniB);
  const bFim = inputDateToDate(fimB);

  if (!aIni || !aFim || !bIni || !bFim) return false;

  return aIni <= bFim && bIni <= aFim;
}

function abonoEhValidoForaDoGozo(abonoIni, abonoFim) {
  const gozoIni = document.getElementById('f-ferias-gozo-ini')?.value || '';
  const gozoFim = document.getElementById('f-ferias-gozo-fim')?.value || '';

  if (!abonoIni || !abonoFim || !gozoIni || !gozoFim) return true;

  return !periodosSeSobrepoem(abonoIni, abonoFim, gozoIni, gozoFim);
}

function sameOrAfter(dateA, dateB) {
  if (!dateA || !dateB) return false;
  return dateA.getTime() >= dateB.getTime();
}

function sameOrBefore(dateA, dateB) {
  if (!dateA || !dateB) return false;
  return dateA.getTime() <= dateB.getTime();
}

function dateEstaEntre(date, iniStr, fimStr) {
  const ini = inputDateToDate(iniStr);
  const fim = inputDateToDate(fimStr);
  if (!date || !ini || !fim) return false;

  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return sameOrAfter(d, ini) && sameOrBefore(d, fim);
}

function getAbonoStartDate() {
  const ini = document.getElementById('f-ferias-abono-ini')?.value || '';
  return inputDateToDate(ini);
}

function getAbonoMaxDateByStart() {
  const ini = document.getElementById('f-ferias-abono-ini')?.value || '';
  if (!ini) return null;
  return inputDateToDate(addDiasDateInput(ini, 9)); // 10 dias contando o início
}

function initFeriasAbonoPicker() {
  const rangeEl = document.getElementById('f-ferias-abono-range');
  const iniEl = document.getElementById('f-ferias-abono-ini');
  const fimEl = document.getElementById('f-ferias-abono-fim');

  if (!rangeEl || !iniEl || !fimEl || typeof flatpickr === 'undefined') return;

  if (feriasAbonoPicker) {
    feriasAbonoPicker.destroy();
  }

  feriasAbonoPicker = flatpickr(rangeEl, {
    mode: 'range',
    locale: 'pt',
    dateFormat: 'd/m/Y',
    showMonths: 2,
    disableMobile: true,
    allowInput: false,

    disable: [
      function(date) {
        const gozoIni = document.getElementById('f-ferias-gozo-ini')?.value || '';
        const gozoFim = document.getElementById('f-ferias-gozo-fim')?.value || '';

        // bloqueia visualmente qualquer dia dentro do período de gozo
        return dateEstaEntre(date, gozoIni, gozoFim);
      }
    ],

    onOpen: function() {
      const startDate = getAbonoStartDate();
      const maxDate = getAbonoMaxDateByStart();

      if (startDate && maxDate) {
        feriasAbonoPicker.set('minDate', startDate);
        feriasAbonoPicker.set('maxDate', maxDate);
      } else {
        feriasAbonoPicker.set('minDate', null);
        feriasAbonoPicker.set('maxDate', null);
      }

      feriasAbonoPicker.redraw();
    },

    onChange: function(selectedDates) {
      if (!selectedDates.length) {
      iniEl.value = '';
      fimEl.value = '';
      rangeEl.value = '';
      atualizarPeriodoConcessivoFerias();
      calc();
      return;
    }

      const start = selectedDates[0];
      const startStr = dateToInputValue(start);
      const maxDate = inputDateToDate(addDiasDateInput(startStr, 9)); // máximo 10 dias contando o início

      iniEl.value = startStr;

      if (!abonoEhValidoForaDoGozo(startStr, startStr)) {
        iniEl.value = '';
        fimEl.value = '';
        feriasAbonoPicker.clear();
        feriasAbonoPicker.set('minDate', null);
        feriasAbonoPicker.set('maxDate', null);
        feriasAbonoPicker.redraw();
        toast('O período de abono não pode cair dentro do período de gozo das férias.', 'err');
        calc();
        return;
      }

      // após escolher o início, mostra visualmente o limite de 10 dias
      feriasAbonoPicker.set('minDate', start);
      feriasAbonoPicker.set('maxDate', maxDate);
      feriasAbonoPicker.redraw();

      if (selectedDates.length === 2) {
        const end = selectedDates[1];
        const endStr = dateToInputValue(end);

        if (end < start) {
          fimEl.value = '';
          feriasAbonoPicker.setDate([start], false);
          toast('A data fim do abono não pode ser anterior à data de início.', 'err');
          calc();
          return;
        }

        if (end > maxDate) {
          fimEl.value = '';
          feriasAbonoPicker.setDate([start], false);
          toast(`O abono pode ter no máximo 10 dias. Escolha até ${formatDateBRFromInput(dateToInputValue(maxDate))}.`, 'err');
          calc();
          return;
        }

        if (!abonoEhValidoForaDoGozo(startStr, endStr)) {
          fimEl.value = '';
          feriasAbonoPicker.setDate([start], false);
          toast('O período de abono deve ficar totalmente antes ou totalmente depois do período de gozo das férias.', 'err');
          calc();
          return;
        }

        fimEl.value = endStr;
      } else {
        fimEl.value = '';
      }

      calc();
    },

    onDayCreate: function(dObj, dStr, fp, dayElem) {
      const date = dayElem.dateObj;

      const gozoIni = document.getElementById('f-ferias-gozo-ini')?.value || '';
      const gozoFim = document.getElementById('f-ferias-gozo-fim')?.value || '';

      if (dateEstaEntre(date, gozoIni, gozoFim)) {
        dayElem.classList.add('abono-dia-gozo-bloqueado');
        dayElem.title = 'Indisponível: período de gozo das férias';
      }

      const startDate = getAbonoStartDate();
      const maxDate = getAbonoMaxDateByStart();

      if (startDate && maxDate) {
        const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());

        if (d >= startDate && d <= maxDate && !dateEstaEntre(d, gozoIni, gozoFim)) {
          dayElem.classList.add('abono-dia-permitido');
          dayElem.title = 'Disponível dentro do limite de 10 dias';
        }

        if (d > maxDate) {
          dayElem.classList.add('abono-dia-fora-limite');
          dayElem.title = 'Fora do limite de 10 dias de abono';
        }
      }
    }
  });
}

function hojeInputDate() {
  return dateToInputValue(new Date());
}

function isFimDeSemana(dateObj) {
  const dia = dateObj.getDay();
  return dia === 0 || dia === 6; // domingo ou sábado
}

function subtractDiasUteisInput(dateStr, qtdDiasUteis) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';

  let diasRestantes = Number(qtdDiasUteis) || 0;
  const cursor = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());

  while (diasRestantes > 0) {
    cursor.setDate(cursor.getDate() - 1);

    if (!isFimDeSemana(cursor)) {
      diasRestantes--;
    }
  }

  return dateToInputValue(cursor);
}

function preencherDatasPadraoFerias(forcar = false) {
  const avisoEl = document.getElementById('f-ferias-aviso');
  const reciboEl = document.getElementById('f-ferias-recibo');
  const gozoIniEl = document.getElementById('f-ferias-gozo-ini');

 if (avisoEl && gozoIniEl?.value && (forcar || !avisoEl.value)) {
  avisoEl.value = subtractDiasCorridosInput(gozoIniEl.value, 30);
}

  if (reciboEl && gozoIniEl?.value && (forcar || !reciboEl.value)) {
    reciboEl.value = subtractDiasUteisInput(gozoIniEl.value, 2);
  }
}

function resetFeriasRangePickerLimit() {
  const iniEl = document.getElementById('f-ferias-gozo-ini');
  const fimEl = document.getElementById('f-ferias-gozo-fim');

  if (!feriasRangePicker || !iniEl || !fimEl) {
    calc();
    return;
  }

  const faltas = parseInt(document.getElementById('f-ferias-faltas')?.value, 10) || 0;
  const diasDireito = getDiasFeriasPorFaltas(faltas);

  if (diasDireito <= 0) {
    iniEl.value = '';
    fimEl.value = '';
    feriasRangePicker.clear();
    feriasRangePicker.set('minDate', null);
    feriasRangePicker.set('maxDate', null);
    toast('Com mais de 32 faltas injustificadas, há perda do direito às férias.', 'err');
    calc();
    return;
  }

  if (iniEl.value) {
  const maxDate = getFeriasMaxDateByFaltas(iniEl.value);
  feriasRangePicker.set('minDate', inputDateToDate(iniEl.value));
  feriasRangePicker.set('maxDate', maxDate);

    if (fimEl.value && maxDate && inputDateToDate(fimEl.value) > maxDate) {
      fimEl.value = '';
      feriasRangePicker.setDate([inputDateToDate(iniEl.value)], false);
      toast(`Com ${faltas} faltas, o limite é ${diasDireito} dias. Selecione uma data fim até ${formatDateBRFromInput(dateToInputValue(maxDate))}.`, 'err');
    }
  }

  calc();
}
// ── PREVIEW ──
function getFeriasPreviewDocs(d) {
  const docs = [
    {
      key: 'recibo',
      title: 'Aviso/Recibo de Férias',
      html: buildFeriasHTML(d)
    }
  ];

  const incluirAviso = !!document.getElementById('f-ferias-pdf-aviso')?.checked;
  const incluirAbono = !!document.getElementById('f-ferias-pdf-solicitacao-abono')?.checked;

  if (incluirAviso) {
    docs.push({
      key: 'aviso',
      title: 'Aviso de Férias',
      html: buildAvisoFeriasHTML(d)
    });
  }

  if (incluirAbono) {
    docs.push({
      key: 'abono',
      title: 'Solicitação de Abono de Férias',
      html: buildSolicitacaoAbonoFeriasHTML(d)
    });
  }

  return docs;
}

function atualizarPreviewFeriasPager() {
  const pager = document.getElementById('ferias-preview-pager');
  const countEl = document.getElementById('ferias-preview-count');
  const titleEl = document.getElementById('ferias-preview-title');

  if (!pager || !countEl || !titleEl) return;

  if (getTipoFolhaKey() !== 'ferias' || !feriasPreviewDocs.length) {
    pager.style.display = 'none';
    return;
  }

  pager.style.display = 'flex';

  if (feriasPreviewIndex < 0) feriasPreviewIndex = 0;
  if (feriasPreviewIndex >= feriasPreviewDocs.length) {
    feriasPreviewIndex = feriasPreviewDocs.length - 1;
  }

  const atual = feriasPreviewDocs[feriasPreviewIndex];

  countEl.textContent = `${feriasPreviewIndex + 1}/${feriasPreviewDocs.length}`;
  titleEl.textContent = atual?.title || '';
}

function mudarPreviewFerias(direction) {
  if (!feriasPreviewDocs.length) return;

  feriasPreviewIndex += direction;

  if (feriasPreviewIndex < 0) {
    feriasPreviewIndex = feriasPreviewDocs.length - 1;
  }

  if (feriasPreviewIndex >= feriasPreviewDocs.length) {
    feriasPreviewIndex = 0;
  }

  const reciboDoc = document.getElementById('recibo-doc');
  if (!reciboDoc) return;

  reciboDoc.classList.add('ferias-preview-changing');

setTimeout(() => {
  const atual = feriasPreviewDocs[feriasPreviewIndex];
  if (!atual) return;

  reciboDoc.innerHTML = atual?.html || '';

  reciboDoc.classList.toggle('recibo-ferias-doc', atual?.key === 'recibo');
  reciboDoc.classList.toggle('preview-extra-ferias-doc', atual?.key !== 'recibo');

  atualizarPreviewFeriasPager();

  requestAnimationFrame(() => {
    reciboDoc.classList.remove('ferias-preview-changing');
  });
}, 160);
}

function renderPreview() {
  syncDOMtoVerbas();
  const d = getData();

  renderSelecaoEncargos();
  atualizarTotaisCalculo(d);
  renderMemoriaCalculo(d);
  const reciboDoc = document.getElementById('recibo-doc');
  const vetorial = usaModeloReciboVetorial(d.folha) && !!jsPDF;
  if (d.decimo) {
    document.getElementById('decimo-integral-campos').hidden = d.decimo.primeira;
    document.getElementById('decimo-metade-campo').hidden = !d.decimo.primeira;
    if (!d.decimo.avosManual) document.getElementById('f-decimo-avos').value = d.decimo.avos ?? '';
    document.getElementById('decimo-avos-auto').hidden = !d.decimo.avosManual;
    document.getElementById('decimo-avos-fonte').textContent = d.decimo.avosManual
      ? 'Ajuste manual'
      : (d.decimo.avosSugeridos === null
        ? 'Selecione a data de início e a competência para preencher automaticamente.'
        : 'Cálculo automático até o fim da competência.');
    document.getElementById('decimo-modo').textContent = d.decimo.primeira
      ? 'Adiantamento. Use o salário do mês anterior ao pagamento.'
      : 'Integral (quitação). Use o salário de dezembro e informe o adiantamento já pago.';
    document.getElementById('decimo-status').textContent = d.decimo.erro;
  }
  clearTimeout(previaVetorialTimer);
  if (!vetorial) {
    liberarPDFReciboVetorial();
    delete reciboDoc.dataset.pdfUrl;
    reciboDoc.classList.remove('preview-pdf-vetorial');
  }

  if (getTipoFolhaKey(d.folha) === 'ferias') {
    feriasPreviewDocs = getFeriasPreviewDocs(d);
  
    if (feriasPreviewIndex >= feriasPreviewDocs.length) {
      feriasPreviewIndex = feriasPreviewDocs.length - 1;
    }
  
    if (feriasPreviewIndex < 0) {
      feriasPreviewIndex = 0;
    }
  
    const atual = feriasPreviewDocs[feriasPreviewIndex];
  
    reciboDoc.innerHTML = atual?.html || '';
    reciboDoc.classList.toggle('recibo-ferias-doc', atual?.key === 'recibo');
    reciboDoc.classList.toggle('preview-extra-ferias-doc', atual?.key !== 'recibo');
  
    atualizarPreviewFeriasPager();
    return;
  }

  feriasPreviewDocs = [];
  feriasPreviewIndex = 0;
  atualizarPreviewFeriasPager();
  
  reciboDoc.classList.remove('recibo-ferias-doc', 'preview-extra-ferias-doc', 'ferias-preview-changing');
  if (d.decimo?.erro) {
    liberarPDFReciboVetorial();
    delete reciboDoc.dataset.pdfUrl;
    reciboDoc.classList.remove('preview-pdf-vetorial');
    reciboDoc.textContent = d.decimo.erro;
  } else if (vetorial) renderPreviewVetorial(reciboDoc, d);
  else reciboDoc.innerHTML = buildViaHTML(d) + buildViaHTML(d);
}

function syncDOMtoVerbas() {
  const list = document.getElementById('verbas-list');
  if (!list) return;
  list.querySelectorAll('.verba-row').forEach(row => {
    const id = Number(row.dataset.id);
    const v = verbas.find(x => x.id === id);
    if (!v) return;
    const codEl = row.querySelector('input[data-field="cod"]');
    const descEl = row.querySelector('textarea[data-field="desc"]');
    const refEl = row.querySelector('input[data-field="ref"]');
    if (codEl) v.cod  = codEl.value;
    if (descEl) v.desc = descEl.value;
    if (refEl && !v.auto) v.ref = refEl.value;
  });
}

function obterRubricasRecibo(d, vetorial = false) {
  const rowsData = [];
  const verbasRecibo = d.verbas.filter(v => v.exibirNoRecibo !== false);

  const dn = verbasRecibo.find(v=>v.autoType==='diasnormais');
  const mostrarSalarioBase = !!(dn && verbaTemLancamento(dn));
  if(dn && verbaTemLancamento(dn)) rowsData.push({
    cod: dn.cod || getConfigCod('diasnormais', '8781'),
    desc: dn.desc || getConfigDesc('diasnormais', 'DIAS NORMAIS'),
    ref:fmtRef(dn,'d',d.dias),
    venc:fmtN2(dn.venc),
    descv:''
  });

  const outrasVerbas = getVerbasOrdenadasParaExibicao(
    verbasRecibo.filter(v => v.autoType !== 'diasnormais' && v.autoType !== 'dsrhe')
  )
    .filter(v => verbaTemLancamento(v));

  const proventos = outrasVerbas.filter(v => v.tipo !== 'desc');
  const descontos = outrasVerbas.filter(v => v.tipo === 'desc');

  proventos.forEach(v => {
    const vencVal = v.venc > 0 ? fmtN2(v.venc) : '';
    const dv = getValorDescontoVerba(v);
    const descVal = dv > 0 ? fmtN2(dv) : '';
    rowsData.push({
      cod: (v.cod || getConfigCod(v.autoType, '')),
      desc: v.desc || getConfigDesc(v.autoType, ''),
      ref: fmtRef(v, '', null),
      venc: vencVal,
      descv: descVal
    });
  });

  // 🔥 DSR FIXO (como provento)
  const dsrVerba = verbasRecibo.find(v => v.autoType === 'dsrhe');
  if (dsrVerba && verbaTemLancamento(dsrVerba)) rowsData.push({
    cod: dsrVerba.cod || getConfigCod('dsrhe', '9999'),
    desc: dsrVerba.desc || getConfigDesc('dsrhe', 'DSR SOBRE HORAS EXTRAS'),
    ref: '',
    venc: fmtN2(dsrVerba.venc),
    descv: ''
  });

  descontos.forEach(v => {
    const vencVal = v.venc > 0 ? fmtN2(v.venc) : '';
    const dv = getValorDescontoVerba(v);
    const descVal = dv > 0 ? fmtN2(dv) : '';
    rowsData.push({
      cod: (v.cod || getConfigCod(v.autoType, '')),
      desc: v.desc || getConfigDesc(v.autoType, ''),
      ref: fmtRef(v, '', null),
      venc: vencVal,
      descv: descVal
    });
  });

// 🔥 ENCARGOS COMO LINHAS DE DESCONTO/INFORMATIVO NO RECIBO
if (d.encs.inss && d.inssVal > 0) {
  rowsData.push({
    cod: vetorial ? '998' : '9981',
    desc: vetorial ? 'I.N.S.S.' : 'DESCONTO INSS',
    ref: d.inssAliq > 0 ? fmtN2(d.inssAliq) + (vetorial ? '' : '%') : '',
    venc:'',
    descv:fmtN2(d.inssVal)
  });
}

if (d.encs.irrf && d.irrfVal > 0) {
  rowsData.push({
    cod:'9982',
    desc:'DESCONTO IRRF',
    ref:d.irrfFaixa ? `${String(d.irrfFaixa).replace('.',',')}%` : '',
    venc:'',
    descv:fmtN2(d.irrfVal)
  });
}

if (!vetorial && d.encs.fgts && d.fgtsVal > 0) {
  rowsData.push({
    cod:'9983',
    desc:'FGTS (INFORMATIVO)',
    ref:`R$ ${fmtN2(d.fgtsVal)}`,
    venc:'',
    descv:''
  });
}
  
  return { rowsData, mostrarSalarioBase };
}

function buildViaHTML(d) {
  const isProLabore = getTipoFolhaKey(d.folha) === 'prolabore';
  const TOTAL_ROWS = 17;
  const { rowsData, mostrarSalarioBase } = obterRubricasRecibo(d);

  // preencher com linhas vazias até TOTAL_ROWS
  let rows = '';
  rowsData.forEach((r,i) => {
    rows += `<tr><td class="cod">${r.cod}</td><td>${r.desc}</td><td class="r">${r.ref}</td><td class="r">${r.venc ? 'R$ '+r.venc : ''}</td><td class="r">${r.descv ? 'R$ '+r.descv : ''}</td></tr>`;
  });
  const empty = TOTAL_ROWS - rowsData.length;
  for(let i=0; i<empty; i++){
    rows += `<tr><td class="cod">&nbsp;</td><td></td><td class="r"></td><td class="r"></td><td class="r"></td></tr>`;
  }

  return `<div class="via">
    <!-- CONTEÚDO PRINCIPAL + LATERAL numa linha -->
    <div class="via-inner">
      <div class="via-main">

        <!-- CABEÇALHO -->
        <div class="rec-header">
          <div>
            <div class="rec-empresa">${d.emp||'Nome da Empresa'}</div>
            <div class="rec-cnpj">
              ${d.cnpj ? 'CNPJ: ' + d.cnpj : ''}
              ${d.cidade ? ' • ' + d.cidade : ''}
            </div>
          </div>
          <div class="rec-header-right">
            <div class="rec-folha">${d.decimo?.titulo || d.folha || 'Folha Mensal'}</div>
            <div class="rec-comp">${d.comp||'—'}</div>
          </div>
        </div>

        <!-- LINHA 1: Nome do Funcionário | Tipo -->
        <div class="rec-row1">
          <div class="rc" style="flex:1;white-space:normal"><span class="rc-lbl">Nome do Funcionário</span><span class="rc-val">${d.func||'—'}</span></div>
          <div class="rc" style="border-right:none"><span class="rc-lbl">Tipo</span><span class="rc-val">${d.tipo||'Mensalista'}</span></div>
        </div>

        <!-- LINHA 2: Cargo | Admissão | Sal Base -->
        <div class="rec-row2">
          <div class="rc grow">
            <span class="rc-lbl">Cargo / Função</span>
            <span class="rc-val">${d.cargo || (isProLabore ? 'Sócio(a)' : '—')}</span>
          </div>
        
          ${isProLabore ? '' : `
            <div class="rc">
              <span class="rc-lbl">Admissão</span>
              <span class="rc-val">${d.admissao || '—'}</span>
            </div>
          `}
        
          <div class="rc" style="border-right:none;min-width:170px">
            <span class="rc-lbl">${isProLabore ? 'Valor Pro Labore' : 'Salário Base'}</span>
            <span class="rc-val">R$ ${fmtN2(d.sal)}</span>
          </div>
        </div>

        <!-- TABELA DE VERBAS -->
        <table class="rec-table">
          <thead><tr>
            <th style="width:46px">Código</th>
            <th>Descrição</th>
            <th class="r" style="width:60px">Referência</th>
            <th class="r" style="width:88px">Vencimentos</th>
            <th class="r" style="width:88px">Descontos</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>

        <!-- TOTAIS -->
        <div class="rec-totais-wrap">
          <div class="rec-tot-row">
            <div class="rtc span-all"></div>
            <div class="rtc"><span class="rtc-lbl">Total de Vencimentos</span><span class="rtc-val">R$ ${fmtN2(d.totVenc)}</span></div>
            <div class="rtc"><span class="rtc-lbl">Total de Descontos</span><span class="rtc-val">R$ ${fmtN2(d.totDesc)}</span></div>
          </div>
          <div class="rec-tot-row rec-tot-liq">
            <div class="rtc" style="grid-column:1/3"><span class="rtc-lbl">&nbsp;</span></div>
            <div class="rtc" style="grid-column:3/6;border-right:none;text-align:right">
              <div class="rec-tot-liq-inline">
                <span class="rtc-lbl" style="font-size:7pt;">Valor Líquido ⇒</span>
                <span class="rtc-val" style="font-size:8pt;">R$ ${fmtN2(d.liq)}</span>
              </div>
            </div>
          </div>
          ${(d.encs.inss || d.encs.fgts || d.encs.irrf) ? `
          <div class="rec-tot-row rec-tot-encargos">
            <div class="rtc"><span class="rtc-lbl">Salário Base</span><span class="rtc-val" style="text-align:left">${mostrarSalarioBase ? `R$ ${fmtN2(d.sal)}` : '—'}</span></div>
            ${d.encs.inss ? `<div class="rtc"><span class="rtc-lbl">Sal. Contr. INSS</span><span class="rtc-val" style="text-align:left">R$ ${fmtN2(d.inssBase || 0)}</span></div>` : '<div class="rtc"></div>'}
            ${d.encs.fgts ? `<div class="rtc"><span class="rtc-lbl">Base Cálc. FGTS</span><span class="rtc-val" style="text-align:left">R$ ${fmtN2(d.fgtsBase)}</span></div>` : '<div class="rtc"></div>'}
            ${d.encs.fgts ? `<div class="rtc"><span class="rtc-lbl">F.G.T.S do Mês</span><span class="rtc-val">R$ ${fmtN2(d.fgtsVal)}</span></div>` : '<div class="rtc"></div>'}
            ${d.encs.irrf ? `<div class="rtc"><span class="rtc-lbl">Base Cálc. IRRF</span><span class="rtc-val">R$ ${fmtN2(d.irrfBase)}</span></div>` : '<div class="rtc"></div>'}
          </div>` : ''}
        </div>

      </div><!-- /via-main -->

      <!-- LATERAL DIREITA -->
      <div class="via-lateral">
        <div class="rec-rodape">
          <div class="rec-rodape-top">
            <span>Declaro ter recebido a importância líquida discriminada neste recibo.</span>
          </div>
          <div class="rec-rodape-bottom">
            <div class="rec-rodape-data">
              <div class="rec-rodape-linha"></div>
              <span>Data</span>
            </div>
            <div class="rec-rodape-sig">
              <div class="rec-rodape-linha"></div>
              <span>Assinatura do Funcionário</span>
            </div>
          </div>
        </div>
      </div>

    </div><!-- /via-inner -->
  <div class="via-sep"></div>
</div>`;
}

function criarPDFReciboVetorial(d, rubricas, documento) {
  const doc = documento ?? new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
  doc.setProperties({ title: 'Recibo de Pagamento' });
  doc.setLineWidth(0.23);

  // Coordenadas em milímetros, medidas no recibo mensal de referência.
  const colunas = [0.47, 11.92, 94.38, 123.23, 152.08, 180.29];
  const centros = colunas.slice(1).map((x, i) => (x + colunas[i]) / 2);
  const linhasPorPagina = 18;
  const paginas = Math.max(1, Math.ceil(rubricas.length / linhasPorPagina));
  const cab = d.identificacaoMensal || {};

  for (let pagina = 0; pagina < paginas; pagina++) {
    if (pagina > 0) doc.addPage();
    const inicio = pagina * linhasPorPagina;
    const linhas = rubricas.slice(inicio, inicio + linhasPorPagina);
    const ultima = pagina === paginas - 1;

    for (const topo of [0.25, 145.4]) {
      const texto = (valor, x, y, { fonte = 'courier', tamanho = 9, alinhar = 'left', largura, angulo = 0 } = {}) => {
        const conteudo = String(valor ?? '').replace(/\s+/g, ' ').trim();
        if (!conteudo) return;
        doc.setFont(fonte, 'normal');
        doc.setFontSize(tamanho);
        const medida = doc.getTextWidth(conteudo);
        if (largura && medida > largura) doc.setFontSize(tamanho * largura / medida);
        doc.text(conteudo, x, topo + y, { align: alinhar, angle: angulo });
      };
      const rotulo = (valor, x, y, tamanho, alinhar = 'center', angulo = 0) =>
        texto(valor, x, y, { fonte: 'helvetica', tamanho, alinhar, angulo });
      const linha = (x1, y1, x2, y2) => doc.line(x1, topo + y1, x2, topo + y2);
      const retangulo = (x, y, largura, altura) => doc.rect(x, topo + y, largura, altura);

      retangulo(0.47, 0, 179.82, 25.53);
      linha(0.47, 13.39, 180.29, 13.39);
      texto(d.emp, 2.37, 3.45, { largura: 176 });
      texto(d.cnpj ? `CNPJ:   ${d.cnpj}` : '', 2.37, 7.25, { largura: 82 });
      texto(cab.centroCusto ? `CC: ${cab.centroCusto}` : '', 88.18, 7.25, { largura: 44 });
      texto(d.tipo, 110.3, 11.06, { alinhar: 'center', largura: 35 });
      texto(d.decimo?.titulo ?? d.folha, 178.92, 7.25, { alinhar: 'right', largura: 45 });
      texto(d.comp, 178.92, 11.06, { alinhar: 'right', largura: 50 });

      rotulo('Código', 9, 14.97, 4.5);
      rotulo('Nome do Funcionário', 18.12, 14.97, 4.5, 'left');
      rotulo('CBO', 134.8, 14.97, 4.5);
      rotulo('Departamento', 157.1, 14.97, 4.5);
      rotulo('Filial', 174.55, 14.97, 4.5);
      texto(cab.codigo, 11.7, 18.70, { alinhar: 'right', largura: 10 });
      texto(d.func?.toLocaleUpperCase('pt-BR'), 18.12, 18.70, { largura: 108 });
      texto(cab.cbo, 134.8, 18.70, { alinhar: 'center', largura: 18 });
      texto(cab.departamento, 157.1, 18.70, { alinhar: 'center', largura: 18 });
      texto(cab.filial, 174.55, 18.58, { alinhar: 'center', largura: 9 });
      texto(d.cargo?.toLocaleUpperCase('pt-BR'), 18.12, 22.76, { largura: 108 });
      texto('Admissão:', 130.13, 22.51);
      texto(d.admissao, 178.92, 22.51, { alinhar: 'right', largura: 24 });

      retangulo(0.47, 26.47, 179.82, 70.98);
      linha(0.47, 30.03, 180.29, 30.03);
      colunas.slice(1, -1).forEach(x => linha(x, 26.47, x, 97.45));
      ['Código', 'Descrição', 'Referência', 'Vencimentos', 'Descontos'].forEach((nome, i) =>
        rotulo(nome, centros[i], 29.10, 7.2)
      );
      linhas.forEach((r, i) => {
        const y = 33.24 + i * 3.81;
        texto(r.cod, colunas[1] - 0.95, y, { alinhar: 'right', largura: 9.5 });
        texto(r.desc, colunas[1] + 1.44, y, { largura: 80 });
        [r.ref, r.venc, r.descv].forEach((valor, j) => {
          texto(valor, colunas[j + 3] - 1.05, y, { alinhar: 'right', largura: 26 });
        });
      });

      retangulo(0.47, 97.45, 179.82, 18.64);
      linha(123.23, 97.45, 123.23, 116.09);
      linha(152.08, 97.45, 152.08, 116.09);
      linha(123.23, 108.71, 180.29, 108.71);
      retangulo(0.47, 116.09, 179.82, 8.82);

      if (ultima) {
        rotulo('Total de Vencimentos', centros[3], 99.58, 4.5);
        rotulo('Total de Descontos', centros[4], 99.58, 4.5);
        texto(fmtN2(d.totVenc), 150.69, 105.47, { alinhar: 'right', largura: 26 });
        texto(fmtN2(d.totDesc), 179.01, 105.47, { alinhar: 'right', largura: 26 });
        rotulo('Valor Líquido', 125.01, 112.68, 4.5, 'left');
        doc.lines([[2.1, 0], [0, -0.9], [1.75, 1.5], [-1.75, 1.5], [0, -0.9], [-2.1, 0], [0, -1.2]], 140.15, topo + 111.35);
        texto(fmtN2(d.liq), 179.01, 113.11, { alinhar: 'right', largura: 26 });

        const rodape = [
          ['Salário Base', fmtN2(d.sal)],
          ['Sal. Contr. INSS', d.encs.inss ? fmtN2(d.inssBase) : ''],
          ['Base Cálc. FGTS', d.encs.fgts ? fmtN2(d.fgtsBase) : ''],
          ['F.G.T.S do Mês', d.encs.fgts ? fmtN2(d.fgtsVal) : ''],
          ['Base Cálc. IRRF', d.encs.irrf ? fmtN2(d.irrfBase) : ''],
          ['Faixa IRRF', d.encs.irrf ? fmtN2(d.irrfFaixa) : '']
        ];
        rodape.forEach(([nome, valor], i) => {
          const x = [16.7, 48.4, 80.1, 111.8, 143.5, 169.3][i];
          rotulo(nome, x, 118.19, 4.5);
          texto(valor, x, 121.91, { alinhar: 'center', largura: 21 });
        });
      }

      retangulo(181.9, 0, 15.95, 124.67);
      rotulo('Declaro ter recebido a importância líquida discriminada neste recibo.', 186.73, 88.64, 5.4, 'left', 90);
      linha(194.26, 22.0, 194.26, 71.6);
      rotulo('Assinatura do Funcionário', 196.26, 60.19, 5.4, 'left', 90);
      rotulo('____/____/_______', 191.24, 114.57, 7.2, 'left', 90);
      rotulo('Data', 196.51, 106.65, 5.4, 'left', 90);
    }

    if (paginas > 1) {
      doc.setFont('helvetica', 'normal').setFontSize(7);
      doc.text(`Página ${pagina + 1} de ${paginas}`, 180.29, 279, { align: 'right' });
    }
  }

  return doc;
}

let previaVetorialTimer;
let pdfVetorialAtual = null;

function obterPDFReciboVetorial(d) {
  const { rowsData } = obterRubricasRecibo(d, true);
  const chave = JSON.stringify([
    rowsData, d.identificacaoMensal, d.emp, d.cnpj, d.func, d.cargo, d.tipo, d.decimo?.titulo ?? d.folha, d.comp, d.admissao,
    d.totVenc, d.totDesc, d.liq, d.sal, d.encs, d.inssBase, d.fgtsBase, d.fgtsVal, d.irrfBase, d.irrfFaixa
  ]);
  if (pdfVetorialAtual?.chave !== chave) {
    const doc = criarPDFReciboVetorial(d, rowsData);
    const url = URL.createObjectURL(doc.output('blob'));
    liberarPDFReciboVetorial();
    pdfVetorialAtual = { chave, url };
  }
  return pdfVetorialAtual;
}

function liberarPDFReciboVetorial() {
  if (pdfVetorialAtual) URL.revokeObjectURL(pdfVetorialAtual.url);
  pdfVetorialAtual = null;
}

function renderPreviewVetorial(container, d) {
  if (!container.classList.contains('preview-pdf-vetorial')) {
    container.classList.add('preview-pdf-vetorial');
    container.innerHTML = '<p class="preview-pdf-status">Preparando prévia do recibo…</p>';
  }

  previaVetorialTimer = setTimeout(() => {
    try {
      const { url } = obterPDFReciboVetorial(d);
      if (container.dataset.pdfUrl === url) return;

      if (navigator.pdfViewerEnabled === false) {
        const link = document.createElement('a');
        link.className = 'preview-pdf-status';
        link.textContent = 'Abrir prévia do recibo em PDF';
        link.href = url;
        link.target = '_blank';
        link.rel = 'noopener';
        container.replaceChildren(link);
      } else {
        let frame = container.querySelector('iframe');
        if (!frame) {
          frame = document.createElement('iframe');
          frame.title = 'Pré-visualização do recibo em PDF';
          container.replaceChildren(frame);
        }
        frame.src = `${url}#toolbar=0&navpanes=0&view=FitH`;
      }

      container.dataset.pdfUrl = url;
    } catch (erro) {
      console.error('Erro ao preparar a prévia do recibo:', erro);
      container.textContent = 'Não foi possível carregar a prévia do recibo.';
    }
  }, 180);
}

function buildFeriasHTML(d) {
  const f = d.ferias || {};

  const empresa = d.emp || 'Nome da Empresa';
  const cnpj = d.cnpj || '';
  const empregado = d.func || '—';
  const cidade = d.cidade || '';

  const periodoAquisitivo = (f.aqIniFmt && f.aqFimFmt)
    ? `${f.aqIniFmt} A ${f.aqFimFmt}`
    : '';

  const periodoGozo = (f.gozoIniFmt && f.gozoFimFmt)
  ? `${f.gozoIniFmt} A ${f.gozoFimFmt}${f.diasFeriasCalc ? ` = ${f.diasFeriasCalc} Dias` : ''}`
  : '';

  const periodoAbono = (f.abonoIniFmt && f.abonoFimFmt)
  ? `${f.abonoIniFmt} A ${f.abonoFimFmt}${f.diasAbono ? ` = ${f.diasAbono} Dias` : ''}`
  : '';

  const valorLiquido = fmtN2(f.liquido || 0);

  return `
    <div class="ferias-doc">
      <div class="ferias-header-top">
        <div class="ferias-empresa">${escHtml(empresa)}</div>
        <div class="ferias-cnpj"><strong>CNPJ: ${escHtml(cnpj)}</strong></div>
      </div>

      <div class="ferias-main-title">AVISO E RECIBO DE FÉRIAS</div>

      <div class="ferias-bar">AVISO PRÉVIO DE FÉRIAS</div>
      <div class="ferias-bar ferias-bar-sub">NOTIFICAÇÃO</div>

      <table class="ferias-table ferias-table-head">
        <tr>
          <th>Nome do empregado</th>
          <th style="width:175px">Número Carteira Profissional</th>
          <th style="width:80px">Série</th>
        </tr>
        <tr>
          <td>${escHtml(empregado)}</td>
          <td>${escHtml(f.carteira || '')}</td>
          <td>${escHtml(f.serie || '')}</td>
        </tr>
      </table>

      <div class="ferias-bar">PERÍODOS</div>

      <table class="ferias-table ferias-table-periodos">
        <tr>
          <th>De Aquisição</th>
          <th>De Gozo das Férias</th>
          <th>De Gozo da Licença Remunerada</th>
          <th>De Abono</th>
        </tr>
        <tr>
          <td>${escHtml(periodoAquisitivo)}</td>
          <td>${escHtml(periodoGozo)}</td>
          <td></td>
          <td>${escHtml(periodoAbono)}</td>
        </tr>
      </table>

      <div class="ferias-grid-title">
        <div>BASE PARA CÁLCULO</div>
        <div>PROVENTOS E DESCONTOS</div>
      </div>

      <div class="ferias-grid-body">
        <div class="ferias-col-base">
          <div class="ferias-base-line"><span>Faltas não justificadas:</span><b>${String(f.faltas || 0).padStart(2, '0')}</b></div>
          <div class="ferias-base-line"><span>Salário Base:</span><b>${fmtN2(f.salarioBase || 0)}</b></div>
          <div class="ferias-base-line"><span>Média Horas:</span><b>${fmtN2(f.mediaHoras || 0)}</b></div>
          <div class="ferias-base-line"><span>Média Valores:</span><b>${fmtN2(f.mediaValores || 0)}</b></div>
          <div class="ferias-base-line"><span>Outras Vantagens:</span><b>${fmtN2(f.outras || 0)}</b></div>
          <div class="ferias-base-line ferias-base-total"><span>TOTAL BASE CALCULO:</span><b>${fmtN2(f.totalBase || 0)}</b></div>
        </div>

        <div class="ferias-col-proventos">
          ${feriasLinha('Férias:', f.ferias, 'P')}
          ${feriasLinha('1/3 das Férias:', f.tercoFerias, 'P')}
          ${feriasLinha('Abono de Férias:', f.abono, '')}
          ${feriasLinha('1/3 do Abono de Férias:', f.tercoAbono, '')}
          ${feriasLinha('Adicional do Dobro das Férias:', 0, '')}
          ${feriasLinha('1/3 do Dobro das Férias:', 0, '')}
          ${feriasLinha('Salário Família:', f.salarioFamilia, '')}
          ${feriasLinha('1ª Parcela 13º Salário:', 0, '')}
          ${feriasLinha('Desconto da Previdência:', f.inssVal, 'D')}
          ${feriasLinha('Desconto do imposto de Renda:', f.irrfVal, 'D')}

          <div class="ferias-proventos-gap"></div>

          ${feriasLinha('TOTAL DOS PROVENTOS:', f.totalProventos, 'P', true)}
          ${feriasLinha('TOTAL DOS DESCONTOS:', f.totalDescontos, 'D', true)}
          ${feriasLinha('TOTAL LIQUIDO:', f.liquido, 'P', true)}
        </div>
      </div>


      <div class="ferias-text-block">
  Pelo presente comunicamos-lhe que, de acordo com a Lei, ser-lhe-ão concedidas férias relativas ao período acima descrito e a sua disposição fica a importância líquida de R$ ${valorLiquido} a ser paga adiantadamente.
</div>

<div class="ferias-sign-box">
  <div class="ferias-sign-left">
    <div class="ferias-sign-label-top">CIENTE,</div>
    <div class="ferias-sign-line"></div>
    <div class="ferias-sign-name">${escHtml(empregado)}</div>
  </div>

  <div class="ferias-sign-right">
    <div class="ferias-sign-date">Data: ${escHtml(f.dataAvisoFmt || '')}</div>
    <div class="ferias-sign-line"></div>
    <div class="ferias-sign-name">${escHtml(empresa)}</div>
  </div>
</div>

<div class="ferias-recibo-wrap">
  <div class="ferias-bar ferias-recibo-title">RECIBO DE FÉRIAS</div>

        <div class="ferias-recibo-text">
          Recebi da firma ${escHtml(empresa)}, estabelecida em ${escHtml(cidade)}, a importância de R$ ${valorLiquido} que me é paga adiantadamente por motivo das minhas férias regulares, ora concedidas e que vou gozar de acordo com a descrição acima, tudo conforme o aviso que recebi em tempo, ao qual dei meu ciente. Para clareza e documento firmo o presente recibo dando plena e geral quitação.
        </div>

        <div class="ferias-recibo-signatures">
          <div class="ferias-recibo-sign-left">
            <div>Data: ${escHtml(f.dataReciboFmt || '')}</div>
            <div>${escHtml(cidade)}</div>
          </div>

          <div class="ferias-recibo-sign-right">
            <div class="ferias-sign-line"></div>
            <div>CNPJ: ${escHtml(cnpj)}</div>
            <div class="ferias-recibo-employee">${escHtml(empregado)}</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function feriasLinha(label, valor, tipo = '', strong = false) {
  return `
    <div class="ferias-prov-line${strong ? ' strong' : ''}">
      <span>${escHtml(label)}</span>
      <b>${fmtN2(valor || 0)}</b>
      <em>${escHtml(tipo || '')}</em>
    </div>
  `;
}

function fmtRef(v, tipo, dias) {
  if(tipo==='d') return String(dias)+',00';
  if (v.autoType === 'proLabore') return '';
  if(isVerbaHoraExtra(v)) return formatHoraRefDisplay(v.ref);
  if(v.autoType==='adicfunc'||v.autoType==='premiotempo') return v.ref ? v.ref+',00' : '';
  return v.ref||'';
}

function fmtN2(v) {
  return (v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
}

function trRow(cod, desc, ref, venc, descVal) {
  return `<tr>
    <td class="cod">${cod}</td>
    <td>${desc}</td>
    <td class="r">${ref}</td>
    <td class="r">${venc}</td>
    <td class="r">${descVal}</td>
  </tr>`;
}

function addDiasCorridosInput(dateStr, qtdDias) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';

  dt.setDate(dt.getDate() + (Number(qtdDias) || 0));

  return dateToInputValue(dt);
}

function formatDateLongaBRFromInput(dateStr) {
  const dt = inputDateToDate(dateStr);
  if (!dt) return '';

  const meses = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  return `${dt.getDate()} de ${meses[dt.getMonth()]} de ${dt.getFullYear()}`;
}

function getCidadeEmpresaDocumento(d) {
  const cidadeDireta = String(d?.cidade || '').trim();
  if (cidadeDireta) return cidadeDireta;

  const cidadeCampo = String(document.getElementById('f-cidade')?.value || '').trim();
  if (cidadeCampo) return toTitleCaseWords(cidadeCampo);

  const empresaId = document.getElementById('f-emp-select')?.value || '';
  const empresaSelecionada = empresasList.find(e => String(e.id) === String(empresaId));

  if (empresaSelecionada?.cidade) {
    return toTitleCaseWords(empresaSelecionada.cidade);
  }

  const nomeEmpresa = String(d?.emp || document.getElementById('f-emp')?.value || '').trim().toLowerCase();
  const cnpjEmpresa = String(d?.cnpj || document.getElementById('f-cnpj')?.value || '').trim();

  const empresaPorDados = empresasList.find(e => {
    const nome = String(e.nome || '').trim().toLowerCase();
    const cnpj = String(e.cnpj || '').trim();

    return (cnpjEmpresa && cnpj === cnpjEmpresa) || (nomeEmpresa && nome === nomeEmpresa);
  });

  if (empresaPorDados?.cidade) {
    return toTitleCaseWords(empresaPorDados.cidade);
  }

  return '';
}

function buildAvisoFeriasHTML(d) {
  const f = d.ferias || {};

  const empresa = d.emp || 'Nome da Empresa';
  const cnpj = d.cnpj || '';
  const empregado = d.func || '—';
  const cidade = getCidadeEmpresaDocumento(d);
  
  const dataAvisoLonga = formatDateLongaBRFromInput(f.dataAviso || hojeInputDate());
  const cidadeData = cidade
    ? `${cidade.toUpperCase()}, ${dataAvisoLonga}`
    : dataAvisoLonga;
    const retornoInput = f.gozoFim
      ? addDiasCorridosInput(f.gozoFim, 1)
      : '';

  const retornoFmt = formatDateBRFromInput(retornoInput);

  return `
    <div class="aviso-ferias-doc">
      <div class="aviso-ferias-top">
        <div>${escHtml(empresa)}</div>
        <div>CNPJ: ${escHtml(cnpj)}</div>
      </div>

      <div class="aviso-ferias-title">AVISO DE FÉRIAS</div>

      <div class="aviso-ferias-data">
        ${escHtml(cidadeData)}
      </div>

      <div class="aviso-ferias-destinatario">
        Sr.: ${escHtml(empregado)}
      </div>

      <div class="aviso-ferias-texto">
        Nos termos das disposições legais vigentes, suas férias serão concedidas conforme o demonstrativo abaixo:
      </div>

      <div class="aviso-ferias-periodos">
        <div>
          <span>Período Aquisitivo................:</span>
          <b>${escHtml(f.aqIniFmt || '')} - ${escHtml(f.aqFimFmt || '')}</b>
        </div>

        <div>
          <span>Período de Gozo................:</span>
          <b>${escHtml(f.gozoIniFmt || '')} - ${escHtml(f.gozoFimFmt || '')}</b>
        </div>

        <div>
          <span>Retorno ao trabalho............:</span>
          <b>${escHtml(retornoFmt)}</b>
        </div>
      </div>

      <div class="aviso-ferias-texto aviso-ferias-texto-final">
        A remuneração correspondente às férias, e se for o caso, ao abono pecuniário e ao adiantamento da gratificação de natal encontra-se no caixa e poderá ser recebida em ${escHtml(f.dataReciboFmt || '')}.
        <br>
        Favor apresentar a sua Carteira de Trabalho e Previdência Social ao Departamento de Pessoal para as anotações necessárias.
      </div>

      <div class="aviso-ferias-assinaturas">
        <div>
          <div class="aviso-ferias-linha"></div>
          <span>${escHtml(empresa)}</span>
        </div>

        <div>
          <div class="aviso-ferias-linha"></div>
          <span>${escHtml(empregado)}</span>
        </div>
      </div>
    </div>
  `;
}

function buildSolicitacaoAbonoFeriasHTML(d) {
  const f = d.ferias || {};

  const empresa = d.emp || 'Nome da Empresa';
  const cnpj = d.cnpj || '';
  const empregado = d.func || '—';
  const cidade = getCidadeEmpresaDocumento(d);
  const cpf = '';
  const dataAvisoLonga = formatDateLongaBRFromInput(f.dataAviso || hojeInputDate()).toUpperCase();
  const cidadeData = cidade
    ? `${cidade.toUpperCase()}, ${dataAvisoLonga}`
    : dataAvisoLonga;
  
  return `
    <div class="abono-ferias-doc">
      <div class="abono-ferias-title">SOLICITAÇÃO DE ABONO DE FÉRIAS</div>

      <div class="abono-ferias-dados">
        <div><span>Empresa:</span> <span class="abono-ferias-valor">${escHtml(empresa)}</span></div>
        <div><span>CNPJ:</span> <span class="abono-ferias-valor">${escHtml(cnpj)}</span></div>
        <div><span>Cadastro:</span> <span class="abono-ferias-valor">${escHtml(empregado)}</span></div>
        <div><span>CPF:</span> <span class="abono-ferias-valor">${escHtml(cpf)}</span></div>
      </div>

      <div class="abono-ferias-data">
        ${escHtml(cidadeData)}
      </div>

      <div class="abono-ferias-texto">
        Em cumprimento ao disposto no parágrafo 1º do Artigo 143 do Decreto-Lei Nº 1.535 de 13 de Abril de 1977, venho pela presente requerer a ABONO PECUNIÁRIO de 1/3 das férias, referente ao período aquisitivo de ${escHtml(f.aqIniFmt || '')} a ${escHtml(f.aqFimFmt || '')}.
      </div>

      <div class="abono-ferias-assinaturas">
        <div class="abono-ferias-assinatura">
          <div class="abono-ferias-linha"></div>
          <span>${escHtml(empresa)}</span>
        </div>
      
        <div class="abono-ferias-assinatura">
          <div class="abono-ferias-linha"></div>
          <span>${escHtml(empregado)}</span>
        </div>
      </div>
    </div>
  `;
}

async function adicionarPaginaHTMLNoPDF(doc, html, scale = 2.6) {
  const wrap = document.createElement('div');

  wrap.className = 'pdf-extra-page-render';
  wrap.innerHTML = html;

  Object.assign(wrap.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '794px',
    maxWidth: '794px',
    minWidth: '794px',
    height: '1123px',
    maxHeight: '1123px',
    minHeight: '1123px',
    background: '#ffffff',
    padding: '0',
    margin: '0',
    boxSizing: 'border-box',
    fontFamily: 'Arial, Helvetica, sans-serif',
    color: '#000',
    border: 'none',
    boxShadow: 'none',
    overflow: 'hidden',
    transform: 'none',
    zoom: '1'
  });

  document.body.appendChild(wrap);

  try {
    const canvas = await html2canvas(wrap, {
      scale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: 794,
      height: 1123,
      windowWidth: 794,
      windowHeight: 1123,
      scrollX: 0,
      scrollY: 0
    });

    const imgData = canvas.toDataURL('image/png');

    doc.addPage();
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297);
  } finally {
    wrap.remove();
  }
}

// ── PDF ──
async function gerarPDF() {
  const original = document.getElementById('recibo-doc');
  if (!original) {
    toast('Nada para gerar!', 'err');
    return;
  }

  toast('Gerando PDF...');

  syncDOMtoVerbas();
  const d = getData();
  if (!validarEmissaoDecimo(d)) return;
  const sufixo = d.decimo ? (d.decimo.primeira ? '-13o-adiantamento' : '-13o-integral') : '';
  const fname = `recibo-${(d.func || 'funcionario').replace(/ /g, '-').toLowerCase()}-${(d.comp || '').replace(/ /g, '-')}${sufixo}.pdf`;
  if (usaModeloReciboVetorial(d.folha) && jsPDF) {
    try {
      const { url } = obterPDFReciboVetorial(d);
      const link = document.createElement('a');
      link.href = url;
      link.download = fname;
      document.body.appendChild(link);
      link.click();
      link.remove();
      toast('PDF gerado!');
    } catch (erro) {
      console.error('Erro ao gerar o PDF:', erro);
      toast('Erro ao gerar o PDF!', 'err');
    }
    return;
  }

  const isFerias = getTipoFolhaKey(d.folha) === 'ferias';

  const incluirAvisoFerias = isFerias && !!document.getElementById('f-ferias-pdf-aviso')?.checked;

  const incluirSolicitacaoAbono = isFerias
  && !!document.getElementById('f-ferias-pdf-solicitacao-abono')?.checked;
  
  const printWrap = document.createElement('div');
  printWrap.className = isFerias
    ? 'recibo-doc pdf-render-fixed recibo-ferias-doc'
    : 'recibo-doc pdf-render-fixed';

  if (isFerias) {
    printWrap.innerHTML = buildFeriasHTML(d);
  } else {
    printWrap.innerHTML = buildViaHTML(d) + buildViaHTML(d);
  }

 const renderWidth = isFerias ? 794 : 700;
const renderHeight = isFerias ? 1123 : null;

Object.assign(printWrap.style, {
  position: 'fixed',
  left: '-10000px',
  top: '0',
  width: `${renderWidth}px`,
  maxWidth: `${renderWidth}px`,
  minWidth: `${renderWidth}px`,
  height: isFerias ? `${renderHeight}px` : 'auto',
  maxHeight: isFerias ? `${renderHeight}px` : 'none',
  minHeight: isFerias ? `${renderHeight}px` : 'auto',
  background: '#ffffff',
  padding: '0',
  margin: '0',
  boxSizing: 'border-box',
  fontFamily: 'Arial, Helvetica, sans-serif',
  color: '#000',
  border: 'none',
  boxShadow: 'none',
  overflow: isFerias ? 'hidden' : 'visible',
  transform: 'none',
  zoom: '1'
});

try{
  document.body.appendChild(printWrap);

  const canvas = await html2canvas(printWrap, {
  scale: 3,
  useCORS: true,
  backgroundColor: '#ffffff',
  logging: false,
  width: renderWidth,
  height: isFerias ? renderHeight : undefined,
  windowWidth: renderWidth,
  windowHeight: isFerias ? renderHeight : undefined,
  scrollX: 0,
  scrollY: 0
});

    const imgData = canvas.toDataURL('image/png');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait',
      compress: true
    });

    const pageW = 210;
    const pageH = 297;

   if (isFerias) {
  doc.addImage(imgData, 'PNG', 0, 0, 210, 297);
} else {
  const marginX = 5;
  const marginY = 5;
  const imgW = pageW - marginX * 2;
  const imgH = canvas.height * imgW / canvas.width;

  if (imgH <= pageH - marginY * 2) {
    doc.addImage(imgData, 'PNG', marginX, marginY, imgW, imgH);
  } else {
    let yPos = 0;
    const printableH = pageH - marginY * 2;

    while (yPos < imgH) {
      if (yPos > 0) doc.addPage();
      doc.addImage(imgData, 'PNG', marginX, marginY - yPos, imgW, imgH);
      yPos += printableH;
    }
  }
}

     if (incluirAvisoFerias) {
      await adicionarPaginaHTMLNoPDF(doc, buildAvisoFeriasHTML(d), 2.6);
    }
    
    if (incluirSolicitacaoAbono) {
      await adicionarPaginaHTMLNoPDF(doc, buildSolicitacaoAbonoFeriasHTML(d), 2.6);
    }
  
    doc.save(fname);

    toast('PDF gerado!');
  } catch (e) {
    console.error('Erro ao gerar PDF:', e);
    toast('Erro ao gerar PDF!', 'err');
  } finally {
    printWrap.remove();
  }
}

// ── SUPABASE ──
const SB_URL = 'https://vexaeculstthppbqmxqj.supabase.co';
const SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZleGFlY3Vsc3R0aHBwYnFteHFqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQwMzM0NzIsImV4cCI6MjA4OTYwOTQ3Mn0.u-FLKKFarm_oqQeLhdOxx_zVDvDey2cQT209jdU1oQs';

async function sbFetch(path, options={}) {
  const token = sessionStorage.getItem('sb_token') || localStorage.getItem('sb_token') || SB_KEY;
  const headers = {
    'apikey': SB_KEY,
    'Authorization': 'Bearer ' + token,
    'Content-Type': 'application/json',
  };
  if (options.prefer) headers['Prefer'] = options.prefer;
  const { prefer, ...rest } = options;
  const res = await fetch(SB_URL + '/rest/v1/' + path, { headers, ...rest });
  if (!res.ok) {
    const err = await res.text();
    // JWT expirado — limpa sessão e volta para o login
    if (res.status === 401) {
      fecharTourRecibos();
      limparSessaoRecibos();
      document.getElementById('pg-login').style.display = 'flex';
      document.getElementById('pg-main').style.display = 'none';
      document.getElementById('pg-hist').style.display = 'none';
      document.getElementById('pg-config').style.display = 'none';
      document.getElementById('pg-empresas').style.display = 'none';
      document.getElementById('pg-senha').style.display = 'none';
      document.getElementById('user-badge').style.display = 'none';
      document.getElementById('btn-logout').style.display = 'none';
      document.getElementById('btn-change-pass').style.display = 'none';
      document.getElementById('btn-empresas').style.display = 'none';
      currentUser = null;
      return null;
    }
    console.error('Supabase error:', err);
    throw new Error(err);
  }
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
  
// ── SAVE / HIST ──
async function salvar() {
  const d = getData();
  if (!validarEmissaoDecimo(d)) return;

  if (!d.emp || !d.func) {
    toast('Preencha empresa e funcionário!', 'err');
    return;
  }

  const isFerias = getTipoFolhaKey(d.folha) === 'ferias';

  const liqSalvar = isFerias
    ? roundFiscal(d.ferias?.liquido || 0)
    : roundFiscal(d.liq || 0);

  const totVencSalvar = isFerias
    ? roundFiscal(d.ferias?.totalProventos || 0)
    : roundFiscal(d.totVenc || 0);

  const totDescSalvar = isFerias
    ? roundFiscal(d.ferias?.totalDescontos || 0)
    : roundFiscal(d.totDesc || 0);

  d.liq = liqSalvar;
  d.totVenc = totVencSalvar;
  d.totDesc = totDescSalvar;

  toast('Salvando...');

  const row = {
    id: editId || Date.now(),
    emp: d.emp,
    func: d.func,
    cargo: d.cargo,
    comp: d.comp,
    folha: d.folha,
    liq: liqSalvar,
    tot_venc: totVencSalvar,
    tot_desc: totDescSalvar,
    grupo_id: grupoId,
    user_id: currentUser.id,
    dados: d
  };

  try {
    await sbFetch('recibos', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: JSON.stringify(row)
    });

    editId = row.id;
    toast('Recibo salvo! ✅');
  } catch (e) {
    console.error('Erro ao salvar:', e);
    toast('Erro ao salvar: ' + e.message, 'err');
  }
}
async function showHist() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  window.adiantamentosEmLote?.mostrarHistorico();
  document.getElementById('pg-main').style.display='none';
  document.getElementById('pg-hist').style.display='block';
  document.getElementById('pg-config').style.display='none';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-senha').style.display='none';

  document.getElementById('hist-grid').innerHTML =
    '<div style="grid-column:1/-1;text-align:center;padding:2rem;color:var(--ink3)">Carregando...</div>';

  try {

    let data;

    if (currentUser.isAdmin) {
      data = await sbFetch('recibos?select=*&order=saved_at.desc');
    } else {
      data = await sbFetch('recibos?grupo_id=eq.' + grupoId + '&order=saved_at.desc');
    }

    hist = data.map(r => {
  const dados = r.dados || {};
  const isFerias = getTipoFolhaKey(dados.folha || r.folha) === 'ferias';

  return {
    ...dados,
    id: r.id,
    liq: isFerias
      ? roundFiscal(dados.ferias?.liquido || r.liq || 0)
      : roundFiscal(r.liq || dados.liq || 0),

    totVenc: isFerias
      ? roundFiscal(dados.ferias?.totalProventos || r.tot_venc || 0)
      : roundFiscal(r.tot_venc || dados.totVenc || 0),

    totDesc: isFerias
      ? roundFiscal(dados.ferias?.totalDescontos || r.tot_desc || 0)
      : roundFiscal(r.tot_desc || dados.totDesc || 0)
  };
});

    renderHist();

  } catch(e) {
    hist = JSON.parse(localStorage.getItem('rec_hist_v2')||'[]');
    renderHist();
    toast('Usando histórico local (sem conexão)', 'err');
  }
}

function toggleHeaderMenu(event) {
  event.stopPropagation();
  const menu = document.getElementById('header-menu');
  if (!menu) return;
  menu.classList.toggle('open');
}

function closeHeaderMenu() {
  const menu = document.getElementById('header-menu');
  if (menu) menu.classList.remove('open');
}

document.addEventListener('click', (event) => {
  const wrap = document.getElementById('header-menu-wrap');
  if (!wrap) return;
  if (!wrap.contains(event.target)) {
    closeHeaderMenu();
  }
});

function showMain() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  document.getElementById('pg-main').style.display='block';
  document.getElementById('pg-hist').style.display='none';
  document.getElementById('pg-config').style.display='none';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-senha').style.display='none';
  document.getElementById('pg-admin').style.display='none';
  syncQuickAddButtons();
}

const ETAPAS_TOUR_RECIBOS = [
  {
    alvo: '.section-empresa .sec-title',
    titulo: 'Empresa e funcionário',
    texto: 'Selecione a empresa cadastrada ou preencha os dados da empresa pagadora. Na seção seguinte, informe o funcionário, o cargo e a admissão.'
  },
  {
    alvo: '.section-competencia .sec-title',
    titulo: 'Competência e tipo de folha',
    texto: 'Selecione o mês e o tipo de recibo. Em 13º Salário, informe a data de início para calcular os avos e escolha entre adiantamento e quitação. Em Férias, informe os períodos do recibo.'
  },
  {
    alvo: '.section-base .sec-title',
    titulo: 'Base de cálculo',
    texto: 'Informe o salário base e confira os campos aplicáveis ao tipo de folha. No 13º, o campo de avos aceita ajuste manual.'
  },
  {
    alvo: '.section-verbas .sec-title',
    titulo: 'Verbas e lançamentos',
    texto: 'Inclua vencimentos e descontos manualmente ou use os atalhos das rubricas. Esta seção aparece nos tipos de recibo com lançamentos editáveis.'
  },
  {
    alvo: '#sec-encargos .sec-title',
    titulo: 'Encargos',
    texto: 'Ative INSS, FGTS ou IRRF conforme o recibo que estiver preparando. As opções disponíveis dependem do tipo de folha e da parcela.'
  },
  {
    alvo: '.section-memoria .sec-title',
    titulo: 'Totais e memória de cálculo',
    texto: 'Confira os valores de vencimentos, descontos e líquido no quadro Totais. Logo abaixo, a Memória de Cálculo detalha como os valores foram apurados.'
  },
  {
    alvo: '.preview-toolbar .preview-label',
    titulo: 'Prévia, PDF e histórico',
    texto: 'Confira a prévia antes de baixar o PDF. Use Salvar para guardar o recibo e Histórico para encontrá-lo depois. No menu da engrenagem, escolha Tour do sistema para rever este guia.'
  }
];

const toursExibidosNaPagina = new Set();
let tourRecibos = null;

function iniciarTourRecibos(automatico = false) {
  const dialogo = document.getElementById('tour-recibos');
  if (!currentUser || dialogo.open) return;
  const chave = `recibos.tour.v1.${currentUser.id ?? currentUser.email}`;

  if (automatico) {
    if (toursExibidosNaPagina.has(chave)) return;
    try {
      if (localStorage.getItem(chave) === '1') return;
    } catch {
      // A visualização manual continua disponível sem armazenamento local.
    }
  }

  const focoAnterior = document.activeElement;
  const main = document.getElementById('pg-main');
  if (!automatico && !main.getClientRects().length) showMain();
  if (!main.getClientRects().length) return;
  closeHeaderMenu();

  const etapas = ETAPAS_TOUR_RECIBOS
    .map(etapa => ({ ...etapa, elemento: document.querySelector(etapa.alvo) }))
    .filter(etapa => etapa.elemento?.getClientRects().length);
  if (!etapas.length) return;

  tourRecibos = { chave, etapas, indice: 0, focoAnterior };
  toursExibidosNaPagina.add(chave);
  dialogo.showModal();
  window.addEventListener('resize', posicionarTourRecibos);
  window.addEventListener('scroll', posicionarTourRecibos, true);
  renderTourRecibos();
}

function renderTourRecibos() {
  const { etapas, indice } = tourRecibos;
  const etapa = etapas[indice];
  const titulo = document.getElementById('tour-recibos-titulo');
  titulo.textContent = etapa.titulo;
  document.getElementById('tour-recibos-passo').textContent = `Etapa ${indice + 1} de ${etapas.length}`;
  document.getElementById('tour-recibos-texto').textContent = etapa.texto;
  document.getElementById('tour-recibos-voltar').disabled = indice === 0;
  document.getElementById('tour-recibos-avancar').textContent = indice === etapas.length - 1 ? 'Concluir' : 'Próximo';

  etapa.elemento.scrollIntoView({ block: 'center', behavior: 'instant' });
  posicionarTourRecibos();
  titulo.focus({ preventScroll: true });
}

function posicionarTourRecibos() {
  if (!tourRecibos) return;
  const alvo = tourRecibos.etapas[tourRecibos.indice].elemento.getBoundingClientRect();
  const destaque = document.getElementById('tour-recibos-destaque');
  const painel = document.getElementById('tour-recibos-painel');
  const largura = document.documentElement.clientWidth;
  const altura = document.documentElement.clientHeight;
  const margem = 12;
  const espaco = 16;
  const limitar = (valor, maximo) => Math.max(margem, Math.min(valor, maximo - margem));
  const inicioX = Math.max(0, alvo.left - 6);
  const fimX = Math.min(largura, alvo.right + 6);
  const inicioY = Math.max(0, alvo.top - 6);
  const fimY = Math.min(altura, alvo.bottom + 6);
  const { offsetWidth, offsetHeight } = painel;

  destaque.style.left = `${inicioX}px`;
  destaque.style.top = `${inicioY}px`;
  destaque.style.width = `${Math.max(0, fimX - inicioX)}px`;
  destaque.style.height = `${Math.max(0, fimY - inicioY)}px`;

  let x;
  let y;
  if (largura - fimX >= offsetWidth + espaco + margem) {
    x = fimX + espaco;
    y = inicioY;
  } else if (inicioX >= offsetWidth + espaco + margem) {
    x = inicioX - espaco - offsetWidth;
    y = inicioY;
  } else {
    x = (largura - offsetWidth) / 2;
    const cabeEmbaixo = altura - fimY >= offsetHeight + espaco + margem;
    y = cabeEmbaixo || altura - fimY > inicioY ? fimY + espaco : inicioY - espaco - offsetHeight;
  }
  painel.style.left = `${limitar(x, largura - offsetWidth)}px`;
  painel.style.top = `${limitar(y, altura - offsetHeight)}px`;
}

function moverTourRecibos(direcao) {
  if (!tourRecibos) return;
  const proxima = tourRecibos.indice + direcao;
  if (proxima >= tourRecibos.etapas.length) {
    fecharTourRecibos(true);
  } else if (proxima >= 0) {
    tourRecibos.indice = proxima;
    renderTourRecibos();
  }
}

function fecharTourRecibos(lembrar = false) {
  if (!tourRecibos) return;
  if (lembrar) {
    try {
      localStorage.setItem(tourRecibos.chave, '1');
    } catch {
      // A preferência permanece válida nesta página se a gravação estiver bloqueada.
    }
  }
  const { focoAnterior } = tourRecibos;
  tourRecibos = null;
  window.removeEventListener('resize', posicionarTourRecibos);
  window.removeEventListener('scroll', posicionarTourRecibos, true);
  document.getElementById('tour-recibos').close();
  const foco = focoAnterior?.getClientRects().length ? focoAnterior : document.querySelector('.header-menu-trigger');
  foco?.focus({ preventScroll: true });
}

function showHist_wrapper() {
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-senha').style.display='none';
  showHist();
}

function getFeriadosScope() {
  const scope = document.getElementById('fer-scope')?.value || 'global';
  if (scope === 'empresa') {
    const empresaEl = document.getElementById('fer-empresa');
    const empresaId = empresaEl?.value || '';
    const empresaNome = empresaEl?.selectedOptions?.[0]?.textContent || empresaId;
    return { scope, key: empresaId, label: empresaId ? `Empresa: ${empresaNome}` : 'Empresa' };
  }
  if (scope === 'cidade') {
    const cityEl = document.getElementById('fer-cidade');
    const cityKey = normalizeCityKey(cityEl?.value || '');
    const cityNome = cityEl?.selectedOptions?.[0]?.textContent || cityKey;
    return { scope, key: cityKey, label: cityKey ? `Cidade: ${cityNome}` : 'Cidade' };
  }
  return { scope: 'global', key: 'global', label: 'Geral' };
}

function getCidadesCadastradas() {
  const map = new Map();
  (empresasList || []).forEach(emp => {
    const cidade = String(emp?.cidade || '').trim();
    if (!cidade) return;
    const key = normalizeCityKey(cidade);
    if (!map.has(key)) map.set(key, cidade);
  });
  return [...map.entries()]
    .map(([key, nome]) => ({ key, nome }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function getFeriadosArrayByScope(scope, key) {
  if (scope === 'empresa') return feriadosConfig.byEmpresa[key] || [];
  if (scope === 'cidade') return feriadosConfig.byCity[key] || [];
  return feriadosConfig.global || [];
}

function setFeriadosArrayByScope(scope, key, arr) {
  const clean = uniqueSortedHolidays(arr);
  if (scope === 'empresa') {
    if (!key) return;
    feriadosConfig.byEmpresa[key] = clean;
    return;
  }
  if (scope === 'cidade') {
    if (!key) return;
    feriadosConfig.byCity[key] = clean;
    return;
  }
  feriadosConfig.global = clean;
}

function renderFeriadosPage() {
  const empresaSel = document.getElementById('fer-empresa');
  if (empresaSel) {
    const selectedEmpresa = empresaSel.value;
    empresaSel.innerHTML = '<option value="">Selecione a empresa</option>' + empresasList.map(e => `<option value="${e.id}">${e.nome}${e.cnpj ? ' — '+e.cnpj : ''}</option>`).join('');
    if (selectedEmpresa) empresaSel.value = selectedEmpresa;
  }

  const citySel = document.getElementById('fer-cidade');
  if (citySel) {
    const selectedCity = citySel.value;
    const cidades = getCidadesCadastradas();
    citySel.innerHTML = '<option value="">Selecione a cidade</option>' + cidades.map(c => `<option value="${c.key}">${c.nome}</option>`).join('');
    if (selectedCity && cidades.some(c => c.key === selectedCity)) {
      citySel.value = selectedCity;
    }
  }

  const { scope, key, label } = getFeriadosScope();
  const cityWrap = document.getElementById('fer-cidade-wrap');
  const empWrap = document.getElementById('fer-empresa-wrap');
  if (cityWrap) cityWrap.style.display = scope === 'cidade' ? 'block' : 'none';
  if (empWrap) empWrap.style.display = scope === 'empresa' ? 'block' : 'none';

  const list = document.getElementById('feriados-list');
  if (!list) return;
  const badge = document.getElementById('fer-count-badge');
  if ((scope === 'cidade' || scope === 'empresa') && !key) {
    list.innerHTML = '<div style="color:#b8b8b8">Selecione o contexto para listar os feriados.</div>';
    if (badge) badge.textContent = '0 feriados';
    return;
  }
  const datas = getFeriadosArrayByScope(scope, key);
  if (!datas.length) {
    list.innerHTML = '<div style="color:#b8b8b8">Nenhum feriado cadastrado neste contexto.</div>';
    if (badge) badge.textContent = '0 feriados';
    atualizarEstadoEdicaoFeriado();
    return;
  }
  list.innerHTML = datas.map(h => `<div class="fer-item">
    <div class="fer-item-left">
      <div class="fer-daybox">
        <small>${getWeekdayShort(h.date)}</small>
        <b>${String(new Date(h.date + 'T00:00:00').getDate()).padStart(2,'0')}</b>
      </div>
      <div class="fer-text">
        <strong>${h.desc || 'Sem descrição'}</strong>
        <span>${formatDateLongBR(h.date)}</span>
      </div>
    </div>
    <div class="fer-item-actions">
      <button class="fer-icon-btn fer-icon-btn-edit" onclick="editarFeriado('${h.date}')" title="Editar">
        <svg class="ico"><use href="#i-edit"/></svg><span>Editar</span>
      </button>
      <button class="fer-icon-btn fer-icon-btn-remove" onclick="removerFeriado('${h.date}')" title="Excluir">
        <svg class="ico"><use href="#i-trash"/></svg><span>Excluir</span>
      </button>
    </div>
  </div>`).join('');
  const ctx = document.getElementById('fer-context-label');
  if (ctx) ctx.textContent = label;
  if (badge) badge.textContent = `${datas.length} feriado${datas.length > 1 ? 's' : ''}`;
  atualizarEstadoEdicaoFeriado();
}

function formatDateBR(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function formatDateLongBR(isoDate) {
  if (!isoDate || !isoDate.includes('-')) return isoDate || '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${String(d).padStart(2,'0')} ${meses[m-1]} ${y}`;
}

function getWeekdayShort(isoDate) {
  const dt = new Date(isoDate + 'T00:00:00');
  const dias = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  return dias[dt.getDay()] || '';
}

function atualizarEstadoEdicaoFeriado() {
  const editModal = document.getElementById('fer-edit-modal');
  if (editModal) editModal.style.display = feriadoEditando ? 'flex' : 'none';
}

function editarFeriado(data) {
  const { scope, key } = getFeriadosScope();
  const feriado = getFeriadosArrayByScope(scope, key).find(h => h.date === data);
  if (!feriado) return;

  feriadoEditando = { scope, key, date: data };
  const dataEl = document.getElementById('fer-edit-data');
  const descEl = document.getElementById('fer-edit-desc');
  if (dataEl) dataEl.value = feriado.date;
  if (descEl) descEl.value = feriado.desc || '';
  atualizarEstadoEdicaoFeriado();
}

function cancelarEdicaoFeriado() {
  feriadoEditando = null;
  const dataEl = document.getElementById('fer-edit-data');
  const descEl = document.getElementById('fer-edit-desc');
  if (dataEl) dataEl.value = '';
  if (descEl) descEl.value = '';
  atualizarEstadoEdicaoFeriado();
}

function addFeriado() {
  const data = document.getElementById('fer-data')?.value;
  const desc = (document.getElementById('fer-desc')?.value || '').trim();
  if (!data) return toast('Selecione a data do feriado.', 'err');
  const { scope, key } = getFeriadosScope();
  if ((scope === 'cidade' || scope === 'empresa') && !key) {
    return toast('Selecione cidade/empresa para cadastrar o feriado.', 'err');
  }
  const arr = getFeriadosArrayByScope(scope, key);
  let atualizado = [...arr, { date: data, desc }];

  if (feriadoEditando) {
    if (feriadoEditando.scope !== scope || feriadoEditando.key !== key) {
      return toast('Finalize a edição no mesmo contexto do feriado.', 'err');
    }
    atualizado = arr
      .filter(h => h.date !== feriadoEditando.date)
      .concat({ date: data, desc });
    feriadoEditando = null;
  }

  setFeriadosArrayByScope(scope, key, atualizado);
  saveFeriadosConfig();
  if (document.getElementById('fer-desc')) document.getElementById('fer-desc').value = '';
  if (document.getElementById('fer-data')) document.getElementById('fer-data').value = '';
  renderFeriadosPage();
  calc();
}

function salvarEdicaoFeriado() {
  if (!feriadoEditando) return;
  const data = document.getElementById('fer-edit-data')?.value;
  const desc = (document.getElementById('fer-edit-desc')?.value || '').trim();
  if (!data) return toast('Selecione a data do feriado.', 'err');

  const { scope, key } = getFeriadosScope();
  if (scope !== feriadoEditando.scope || key !== feriadoEditando.key) {
    return toast('Volte ao mesmo contexto para salvar a edição.', 'err');
  }

  const arr = getFeriadosArrayByScope(scope, key);
  const atualizado = arr
    .filter(h => h.date !== feriadoEditando.date)
    .concat({ date: data, desc });
  setFeriadosArrayByScope(scope, key, atualizado);
  saveFeriadosConfig();
  cancelarEdicaoFeriado();
  renderFeriadosPage();
  calc();
}

function removerFeriado(data) {
  const { scope, key } = getFeriadosScope();
  const arr = getFeriadosArrayByScope(scope, key).filter(h => h.date !== data);
  setFeriadosArrayByScope(scope, key, arr);
  if (feriadoEditando && feriadoEditando.scope === scope && feriadoEditando.key === key && feriadoEditando.date === data) {
    cancelarEdicaoFeriado();
  }
  saveFeriadosConfig();
  renderFeriadosPage();
  calc();
}

function showFeriados() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  document.getElementById('pg-main').style.display='none';
  document.getElementById('pg-hist').style.display='none';
  document.getElementById('pg-config').style.display='none';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-admin').style.display='none';
  document.getElementById('pg-senha').style.display='none';
  document.getElementById('pg-feriados').style.display='block';
  renderFeriadosPage();
}

function getHistoricoTipoInfo(folha) {
  const tipoKey = getTipoFolhaKey(folha);

  if (tipoKey === 'ferias') {
    return {
      key: 'ferias',
      label: 'Férias',
      badge: 'FÉRIAS',
      cls: 'hist-badge-ferias'
    };
  }

  if (tipoKey === 'prolabore') {
    return {
      key: 'prolabore',
      label: 'Pró-labore',
      badge: 'PRÓ-LABORE',
      cls: 'hist-badge-prolabore'
    };
  }

  if (tipoKey === 'decimo') {
    return { key: 'decimo', label: '13º Salário', badge: '13º SALÁRIO', cls: 'hist-badge-mensal' };
  }

  return {
    key: 'mensal',
    label: 'Folha Mensal',
    badge: 'FOLHA',
    cls: 'hist-badge-mensal'
  };
}

function setHistoricoTipoFiltro(tipo) {
  historicoTipoFiltro = tipo || 'todos';
  renderHist();
}

function renderHist() {
  const g = document.getElementById('hist-grid');

  if (!hist.length) {
    g.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:3rem;color:var(--ink3)"><b>Nenhum recibo salvo ainda.</b></div>';
    return;
  }

  const totaisPorTipo = hist.reduce((acc, h) => {
    const info = getHistoricoTipoInfo(h.folha);
    acc[info.key] = (acc[info.key] || 0) + 1;
    return acc;
  }, {});

  const listaFiltrada = historicoTipoFiltro === 'todos'
    ? hist
    : hist.filter(h => getHistoricoTipoInfo(h.folha).key === historicoTipoFiltro);

  const filtrosHTML = `
    <div class="hist-filter-bar">
      <button class="hist-filter-btn ${historicoTipoFiltro === 'todos' ? 'active' : ''}" onclick="setHistoricoTipoFiltro('todos')">
        Todos <span>${hist.length}</span>
      </button>

      <button class="hist-filter-btn ${historicoTipoFiltro === 'mensal' ? 'active' : ''}" onclick="setHistoricoTipoFiltro('mensal')">
        Folha Mensal <span>${totaisPorTipo.mensal || 0}</span>
      </button>

      <button class="hist-filter-btn ${historicoTipoFiltro === 'decimo' ? 'active' : ''}" onclick="setHistoricoTipoFiltro('decimo')">
        13º Salário <span>${totaisPorTipo.decimo || 0}</span>
      </button>

      <button class="hist-filter-btn ${historicoTipoFiltro === 'ferias' ? 'active' : ''}" onclick="setHistoricoTipoFiltro('ferias')">
        Férias <span>${totaisPorTipo.ferias || 0}</span>
      </button>

      <button class="hist-filter-btn ${historicoTipoFiltro === 'prolabore' ? 'active' : ''}" onclick="setHistoricoTipoFiltro('prolabore')">
        Pró-labore <span>${totaisPorTipo.prolabore || 0}</span>
      </button>
    </div>
  `;

  if (!listaFiltrada.length) {
    g.innerHTML = filtrosHTML + `
      <div style="grid-column:1/-1;text-align:center;padding:3rem;color:var(--ink3)">
        <b>Nenhum recibo encontrado para este filtro.</b>
      </div>
    `;
    return;
  }

  g.innerHTML = filtrosHTML + listaFiltrada.map(h => {
    const info = getHistoricoTipoInfo(h.folha);
    const isFerias = info.key === 'ferias';

    const gozoLinha = isFerias && h.ferias?.gozoIniFmt && h.ferias?.gozoFimFmt
      ? `<div class="hc-extra-line">Gozo: ${h.ferias.gozoIniFmt} a ${h.ferias.gozoFimFmt}</div>`
      : '';

    const liqCard = isFerias
      ? roundFiscal(h.ferias?.liquido || h.liq || 0)
      : roundFiscal(h.liq || 0);
    
    const brutoCard = isFerias
      ? roundFiscal(h.ferias?.totalProventos || h.totVenc || 0)
      : roundFiscal(h.totVenc || 0);
    
    return `
      <div class="hcard hist-card-${info.key}">
        <div class="hist-card-top">
          <span class="hist-badge ${info.cls}">${info.badge}</span>
          <span class="hist-card-comp">${h.comp || '—'}</span>
        </div>

        <div class="hc-emp">${h.emp || '—'}</div>
        <div class="hc-func">${h.func || '—'} · ${h.cargo || '—'}</div>
        <div class="hc-comp">${h.comp || '—'} · ${h.decimo?.titulo || h.folha || '—'}</div>

        ${gozoLinha}

        <div class="hc-foot">
          <span class="hc-liq">${fmtBRL(liqCard)}</span>
          <span style="font-size:.7rem;color:var(--ink3)">${fmtBRL(brutoCard)} bruto</span>
        </div>

        <div class="hc-acts">
          <button class="hcbtn" onclick="loadRec('${h.id}')">Editar</button>
          <button class="hcbtn" onclick="pdfRec('${h.id}')">PDF</button>
          <button class="hcbtn d" onclick="delRec('${h.id}')">Excluir</button>
        </div>
      </div>
    `;
  }).join('');
}

function loadRec(id) {
  const h = hist.find(x=>x.id==id); if(!h) return;
  editId = h.id;
  const setV = (el,v) => { const e=document.getElementById(el); if(e) e.value=v??''; };
  setV('f-emp',h.emp); setV('f-cnpj',h.cnpj);
  setV('f-func',h.func); setV('f-cargo',h.cargo);
  for (const [nome, campo] of Object.entries(CAMPOS_RECIBO_MENSAL)) {
    setV(campo, h.identificacaoMensal?.[nome]);
  }
  setV('f-cidade', h.cidade);
  setV('f-admissao', '');
  setV('f-inss-manual', h.calculo?.inssManual);
  setV('f-fgts-base', h.calculo?.fgtsBaseManual);
  setV('f-irrf-base', h.calculo?.irrfBaseManual);
  const deducao = getTipoFolhaKey(h.folha) === 'ferias' ? h.ferias?.calculo?.deducaoIRRF : h.calculo?.deducaoIRRF;
  setV('f-irrf-dependentes', deducao?.dependentes);
  setV('f-sal',h.sal); setV('f-dias',h.dias); setV('f-diasmes',h.diasMes);
  formatCurrencyField(document.getElementById('f-sal'));
  setV('f-diasuteis',h.diasUteis);
  setV('f-diasdsr',h.diasDSR);

  if(h.comp) {
    const meses=['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    const parts = h.comp.split(' de ');
    if(parts.length===2){
      const mi = meses.indexOf(parts[0]);
      if(mi>=0) document.getElementById('f-comp').value = parts[1]+'-'+String(mi+1).padStart(2,'0');
    }
  }
  if(h.admissao){
    const [d2,m2,y2]=h.admissao.split('/');
    if(d2&&m2&&y2) document.getElementById('f-admissao').value=`${y2}-${m2}-${d2}`;
  }

  const compAtual = document.getElementById('f-comp').value || '';
  const [cy, cm] = compAtual.split('-').map(Number);
  const diasMesAtual = (cy && cm) ? new Date(cy, cm, 0).getDate() : 31;
  const inicioMes = (cy && cm) ? `${cy}-${String(cm).padStart(2,'0')}-01` : '';
  const fimMes = (cy && cm) ? `${cy}-${String(cm).padStart(2,'0')}-${String(diasMesAtual).padStart(2,'0')}` : '';

  const inicioCompat = typeof h.periodoInicio === 'string' && h.periodoInicio.includes('-')
    ? h.periodoInicio
    : (inicioMes ? `${cy}-${String(cm).padStart(2,'0')}-${String(h.periodoInicio || 1).padStart(2,'0')}` : '');
  const fimCompat = typeof h.periodoFim === 'string' && h.periodoFim.includes('-')
    ? h.periodoFim
    : (fimMes ? `${cy}-${String(cm).padStart(2,'0')}-${String(h.periodoFim || diasMesAtual).padStart(2,'0')}` : '');

  document.getElementById('f-periodo-parcial').checked = !!h.periodoParcial;
  setV('f-periodo-inicio', inicioCompat || inicioMes);
  setV('f-periodo-fim', fimCompat || fimMes);
  document.getElementById('f-periodo-parcial-wrap').style.display = h.periodoParcial ? 'grid' : 'none';
  getPeriodoCompetenciaSelecionada();

  document.getElementById('f-tipo').value = h.tipo||'Mensalista';
  document.getElementById('f-folha').value = h.folha||'Folha Mensal';
  restaurarCamposDecimo(h.decimo ?? undefined);

  const ehDecimo = getTipoFolhaKey(h.folha) === 'decimo';
  verbas = ehDecimo ? [] : (h.verbas||[]).map(v=>({...v, id:Date.now()+Math.random()}));
  encs = !ehDecimo && h.encs ? {...h.encs} : {inss:false,fgts:false,irrf:false};
  encsDecimo = ehDecimo && h.decimo && h.encs ? {...h.encs} : {inss:false,fgts:false,irrf:false};

  applyTipoFolha();
  if (getTipoFolhaKey(h.folha) === 'ferias') {
    carregarCamposFeriasDoHistorico(h.ferias || {});
  }
  showMain();
}

function carregarCamposFeriasDoHistorico(f) {
  const valores = {
    'aq-ini': f.aqIni, 'aq-fim': f.aqFim, 'gozo-ini': f.gozoIni, 'gozo-fim': f.gozoFim,
    'abono-ini': f.abonoIni, 'abono-fim': f.abonoFim, aviso: f.dataAviso, recibo: f.dataRecibo,
    carteira: f.carteira, serie: f.serie, faltas: f.faltas, 'media-horas': f.mediaHoras,
    'media-valores': f.mediaValores, outras: f.outras, 'sal-familia': f.salarioFamilia
  };
  const campo = nome => document.getElementById(`f-ferias-${nome}`);
  for (const [nome, valor] of Object.entries(valores)) {
    campo(nome).value = valor ?? '';
  }
  ['media-horas', 'media-valores', 'outras', 'sal-familia'].forEach(nome => formatCurrencyField(campo(nome)));
  campo('descontar-inss').checked = f.descontarINSSFerias !== false;
  campo('descontar-irrf').checked = f.descontarIRRFFerias !== false;
  campo('tem-abono').checked = !!f.temAbono;
  toggleFeriasAbono();

  const restaurarPeriodo = (picker, nome, inicio, fim, datas) => {
    picker?.setDate(datas.map(inputDateToDate).filter(Boolean), false);
    campo(nome).value = [inicio, fim].filter(Boolean).map(formatDateBRFromInput).join(' até ');
  };
  feriasRangePicker?.set('minDate', null);
  feriasRangePicker?.set('maxDate', null);
  restaurarPeriodo(feriasAquisitivoPicker, 'aq-range', f.aqIni, f.aqFim, [f.aqIni]);
  restaurarPeriodo(feriasRangePicker, 'range', f.gozoIni, f.gozoFim, [f.gozoIni, f.gozoFim]);
  if (f.temAbono) {
    restaurarPeriodo(feriasAbonoPicker, 'abono-range', f.abonoIni, f.abonoFim, [f.abonoIni, f.abonoFim]);
  }
  atualizarPeriodoConcessivoFerias();
}

function pdfRec(id) {
  loadRec(id);
  setTimeout(gerarPDF, 200);
}

async function delRec(id){
  if(!confirm('Excluir este recibo?')) return;
  try {
    await sbFetch(`recibos?id=eq.${id}`, { method:'DELETE' });
    hist = hist.filter(x=>x.id!=id);
    renderHist();
    toast('Recibo excluído!');
  } catch(e) {
    hist = hist.filter(x=>x.id!=id);
    localStorage.setItem('rec_hist_v2',JSON.stringify(hist));
    renderHist();
  }
}

function novoRecibo() {
  editId=null;
  restaurarCamposDecimo();
  Object.values(CAMPOS_RECIBO_MENSAL).forEach(id => { document.getElementById(id).value = ''; });
  ['f-emp','f-cnpj','f-func','f-cargo','f-sal','f-dias','f-admissao','f-inss-aliq','f-inss-manual','f-inss-val','f-fgts-base','f-fgts-val','f-irrf-base','f-irrf-faixa','f-irrf-val','f-irrf-dependentes','f-irrf-deducao','f-periodo-inicio','f-periodo-fim'].forEach(id=>{
    const e=document.getElementById(id); if(e) e.value='';
  });
  const now=new Date();
  const y=now.getFullYear(),m=String(now.getMonth()+1).padStart(2,'0');
  document.getElementById('f-comp').value=`${y}-${m}`;
  const dias=new Date(y,now.getMonth()+1,0).getDate();
  const inicioMes = `${y}-${m}-01`;
  const fimMes = `${y}-${m}-${String(dias).padStart(2,'0')}`;
  document.getElementById('f-diasmes').value=dias;
  document.getElementById('f-dias').value=dias;
  document.getElementById('f-periodo-parcial').checked = false;
  document.getElementById('f-periodo-inicio').value = inicioMes;
  document.getElementById('f-periodo-fim').value = fimMes;
  togglePeriodoParcial();
  applyAutoDiasHE();
  verbas=[];
  encs={inss:false,fgts:false,irrf:false};
  encsDecimo={inss:false,fgts:false,irrf:false};
  ensureFixedVerbas();
  if (getTipoFolhaKey() === 'ferias') carregarCamposFeriasDoHistorico({});
  else calc();
  showMain();
}

// ── HELPERS ──
function fmtBRL(v){ return (v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}); }
function fmtN(v){ return (v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}); }

function toast(msg, type='') {
  const t=document.getElementById('toast');
  t.textContent=msg; t.className='toast '+(type==='err'?'err':'')+' show';
  setTimeout(()=>t.classList.remove('show'),2800);
}

function fmtMemoriaNumero(valor) {
  return valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

function atualizarTotaisCalculo(d) {
  const f = getTipoFolhaKey(d.folha) === 'ferias' ? d.ferias : null;
  const irrf = f ? f.calculo.irrf : d.calculo.irrf;
  const deducaoIRRF = f ? f.calculo.deducaoIRRF : d.calculo.deducaoIRRF;
  const totais = {
    't-venc': fmtBRL(f?.totalProventos ?? d.totVenc),
    't-desc': fmtBRL(f?.totalDescontos ?? d.totDesc),
    't-liq': fmtBRL(f?.liquido ?? d.liq),
    't-salbase': fmtBRL(d.sal),
    't-salinss': d.decimo && !d.encs.inss ? '—' : fmtBRL(f?.totalProventos ?? d.inssBase),
    't-basefgts': f || (d.decimo && !d.encs.fgts) ? '—' : fmtBRL(d.encs.fgts ? d.fgtsBase : d.totVenc),
    't-fgts': f || (d.decimo && !d.encs.fgts) ? '—' : fmtBRL(d.fgtsVal),
    't-baseirrf': d.decimo && !d.encs.irrf ? '—' : fmtBRL(irrf?.baseCalc ?? (f ? 0 : d.calculo.irrfBaseAuto)),
    't-faixairrf': irrf ? `${irrf.aliq}%` : '—'
  };
  for (const [id, valor] of Object.entries(totais)) {
    document.getElementById(id).textContent = valor;
  }

  const campos = {
    'f-inss-aliq': d.encs.inss ? fmtN(d.inssAliq) : '',
    'f-inss-val': d.encs.inss ? fmtN(d.inssVal) : '',
    'f-fgts-val': d.encs.fgts ? fmtN(d.fgtsVal) : '',
    'f-irrf-faixa': irrf ? `${irrf.aliq}%` : '',
    'f-irrf-val': irrf ? fmtN(irrf.val) : '',
    'f-irrf-deducao': fmtN(deducaoIRRF.valor)
  };
  for (const [id, valor] of Object.entries(campos)) {
    document.getElementById(id).value = valor;
  }
}

function detalharINSS(base, calculo, manual = null) {
  if (!calculo) return ['Desativado.'];
  if (manual !== null) return [`Base do INSS: ${fmtBRL(base)}`, `Desconto informado manualmente: ${fmtBRL(roundFiscal(manual))}`];

  return [
    `Base do INSS: ${fmtBRL(base)}`,
    `Base aplicada após o teto e o limite mínimo de zero: ${fmtBRL(calculo.baseLimitada)}`,
    ...calculo.faixas.map(faixa => `${fmtBRL(faixa.base)} × ${fmtN(faixa.aliq)}% = ${fmtMemoriaNumero(faixa.valor)}`),
    `Desconto de INSS (arredondado após somar as parcelas): ${fmtBRL(calculo.valor)}`
  ];
}

function detalharIRRF({ baseBruta, baseReducao, inssVal, deducao, manual, calculo }) {
  if (!calculo) return ['Desativado.'];

  const linhas = [`Base tributável antes das deduções: ${fmtBRL(baseBruta)}`];
  if (manual !== null && manual !== undefined) {
    linhas.push(`Base informada manualmente: ${fmtBRL(manual)}`);
  } else {
    linhas.push(
      `Dedução por dependentes: ${deducao.dependentes} × ${fmtBRL(deducao.valorPorDependente)} = ${fmtBRL(deducao.deducaoDependentes)}`,
      `Deduções legais: ${fmtBRL(inssVal)} de INSS + ${fmtBRL(deducao.deducaoDependentes)} de dependentes = ${fmtBRL(deducao.deducaoLegal)}`,
      `Desconto simplificado: ${fmtBRL(deducao.simplificado)}`,
      `Dedução aplicada (maior valor): ${fmtBRL(deducao.valor)}`,
      `Base automática: ${fmtBRL(baseBruta)} − ${fmtBRL(deducao.valor)}, com mínimo de zero`
    );
  }

  linhas.push(
    `Base usada na tabela: ${fmtBRL(calculo.baseCalc)}`,
    `Imposto pela tabela: ${fmtBRL(calculo.baseCalc)} × ${fmtN(calculo.aliq)}% − ${fmtBRL(calculo.parcelaDeduzir)} = ${fmtBRL(calculo.valBase)}`,
    `Base da redução de 2026: ${fmtBRL(baseReducao)}`
  );
  if (calculo.baseReducaoCalc <= 5000) {
    linhas.push(`Redução integral do imposto pela tabela: ${fmtBRL(calculo.reducao)}`);
  } else if (calculo.baseReducaoCalc <= 7350) {
    linhas.push(`Redução: 978,62 − (0,133145 × ${fmtBRL(calculo.baseReducaoCalc)}) = ${fmtBRL(calculo.reducao)}`);
  } else {
    linhas.push('Redução: R$ 0,00 para base acima de R$ 7.350,00.');
  }
  linhas.push(`Desconto de IRRF: ${fmtBRL(calculo.valBase)} − ${fmtBRL(calculo.reducao)}, com mínimo de zero = ${fmtBRL(calculo.val)}`);
  return linhas;
}

function detalharFechamento(bruto, descontos, liquido) {
  return [
    `Total de proventos: ${fmtBRL(bruto)}`,
    `Total de descontos: ${fmtBRL(descontos)}`,
    `Líquido: ${fmtBRL(bruto)} − ${fmtBRL(descontos)} = ${fmtBRL(liquido)}`
  ];
}

function detalharFerias(f) {
  const { gozo, venda, abonoValido, inss, deducaoIRRF, irrf } = f.calculo;
  const proporcional = parcelas => parcelas.map(p =>
    `${formatDateBRFromInput(p.inicio)} a ${formatDateBRFromInput(p.fim)}: ${fmtBRL(f.totalBase)} ÷ ${p.diasNoMes} × ${p.diasTrecho} dia(s) = ${fmtMemoriaNumero(p.valor)}`
  );
  const abono = [];
  if (f.temAbono) {
    abono.push(['Abono pecuniário', venda.parcelas.length ? [
      ...proporcional(venda.parcelas),
      `Abono (arredondado após somar os meses): ${fmtBRL(f.abono)}`,
      `Terço do abono: ${fmtBRL(f.abono)} ÷ 3 = ${fmtBRL(f.tercoAbono)}`
    ] : [abonoValido ? 'Selecione as datas do abono.' : 'O período de abono se sobrepõe ao gozo.']]);
  }

  return [
    ['Base de férias', [
      `Faltas injustificadas: ${f.faltas} · Dias de direito: ${f.diasDireitoFerias}`,
      `Salário base (${fmtBRL(f.salarioBase)}) + média de horas (${fmtBRL(f.mediaHoras)}) + média de valores (${fmtBRL(f.mediaValores)}) + outras vantagens (${fmtBRL(f.outras)}) = ${fmtBRL(f.totalBase)}`
    ]],
    ['Gozo de férias', gozo.parcelas.length ? [
      ...proporcional(gozo.parcelas),
      `Férias (arredondadas após somar os meses): ${fmtBRL(f.ferias)}`,
      `Terço de férias: ${fmtBRL(f.ferias)} ÷ 3 = ${fmtBRL(f.tercoFerias)}`
    ] : ['Selecione as datas de início e fim do gozo.']],
    ...abono,
    ['INSS', detalharINSS(f.totalProventos, inss)],
    ['IRRF', detalharIRRF({
      baseBruta: f.totalProventos - f.salarioFamilia, baseReducao: f.totalProventos,
      inssVal: f.inssVal, deducao: deducaoIRRF, calculo: irrf
    })],
    ['Fechamento', [
      `Férias (${fmtBRL(f.ferias)}) + terço (${fmtBRL(f.tercoFerias)}) + abono (${fmtBRL(f.abono)}) + terço do abono (${fmtBRL(f.tercoAbono)}) + salário-família (${fmtBRL(f.salarioFamilia)})`,
      ...detalharFechamento(f.totalProventos, f.totalDescontos, f.liquido)
    ]]
  ];
}

function detalharFolha(d) {
  const { inssManual, inssAuto, fgtsBaseManual, deducaoIRRF, irrfBaseManual, irrf } = d.calculo;
  const lancamentos = getVerbasOrdenadasParaExibicao(verbas)
    .filter(v => v.venc || getValorDescontoVerba(v))
    .map(v => {
      const titulo = [v.cod, v.desc].filter(Boolean).join(' · ') || 'Rubrica sem descrição';
      const detalhes = v.auto ? calculoVerbas.get(v) || [] : ['Lançamento manual'];
      const desconto = getValorDescontoVerba(v);
      const incidencias = [
        ['INSS', verbaIncideINSS(v)], ['FGTS', verbaIncideFGTS(v)], ['IRRF', verbaIncideIRRF(v)]
      ].filter(([, incide]) => incide).map(([encargo]) => encargo);

      return [titulo, [
        ...detalhes,
        ...(v.venc ? [`Vencimento: ${fmtBRL(v.venc)}`] : []),
        ...(desconto ? [`Desconto: ${fmtBRL(desconto)}`] : []),
        ...(verbaContaNosTotais(v)
          ? [`Compõe a base de: ${v.venc && incidencias.length ? incidencias.join(', ') : 'nenhum encargo'}`]
          : ['Oculta no recibo e excluída dos totais e das bases.'])
      ]];
    });

  return [
    ['Base de cálculo', [
      `Salário base: ${fmtBRL(d.sal)}`,
      `Salário-dia: ${fmtBRL(d.sal)} ÷ ${d.diasMes} = ${fmtMemoriaNumero(d.salDia)}`,
      `Salário-hora: ${fmtBRL(d.sal)} ÷ ${configParams.horasMes || 220} = ${fmtMemoriaNumero(d.salHora)}`,
      `Dias trabalhados: ${d.dias} · Dias úteis para HE: ${d.diasUteis} · Dias de DSR: ${d.diasDSR}`,
      ...(d.periodoInicio && d.periodoFim ? [`Período: ${formatDateBRFromInput(d.periodoInicio)} a ${formatDateBRFromInput(d.periodoFim)}`] : [])
    ]],
    ...lancamentos,
    ['INSS', detalharINSS(d.inssBase, d.encs.inss ? inssAuto : null, inssManual)],
    ['FGTS', d.encs.fgts ? [
      `Base ${fgtsBaseManual === null ? 'das rubricas com incidência' : 'informada manualmente'}: ${fmtBRL(d.fgtsBase)}`,
      `FGTS: ${fmtBRL(d.fgtsBase)} × ${ALIQUOTA_FGTS}% = ${fmtBRL(d.fgtsVal)} (sem desconto no líquido)`
    ] : ['Desativado.']],
    ['IRRF', detalharIRRF({
      baseBruta: irrf?.baseBruta, baseReducao: irrf?.baseBruta,
      inssVal: d.inssVal, deducao: deducaoIRRF, manual: irrfBaseManual, calculo: irrf
    })],
    ['Fechamento', detalharFechamento(d.totVenc, d.totDesc, d.liq)]
  ];
}

function detalharDecimo(d) {
  const f = d.decimo;
  if (f.erro) return [[f.titulo, [f.erro]]];

  return [
    [f.titulo, [
      ...(f.inicio ? [`Data de início: ${formatDateBRFromInput(f.inicio)}`] : []),
      `Salário (${fmtBRL(d.sal)}) + médias e adicionais (${fmtBRL(f.medias)}) = ${fmtBRL(f.remuneracao)}`,
      f.avosManual
        ? `Avos informados manualmente: ${f.avos}/12.`
        : `Avos calculados até o fim da competência: ${f.avos}/12 (mínimo de 15 dias de vínculo no mês).`,
      `${fmtBRL(f.remuneracao)} × ${f.avos}/12${f.primeira ? (f.calcularMetade ? ' × 50%' : ' × 100%') : ''} = ${fmtBRL(f.bruto)}`,
      ...(f.primeira ? [] : [`Adiantamento já pago: ${fmtBRL(f.abatimento)}`])
    ]],
    ['INSS', f.primeira
      ? ['Apurado na quitação do 13º.']
      : detalharINSS(d.inssBase, d.encs.inss ? d.calculo.inssAuto : null)],
    ['FGTS', d.encs.fgts ? [
      `Base do FGTS: ${fmtBRL(f.bruto)} − ${fmtBRL(f.abatimento)} = ${fmtBRL(d.fgtsBase)}`,
      `${fmtBRL(d.fgtsBase)} × ${f.taxaFGTS}% = ${fmtBRL(d.fgtsVal)} (sem desconto no líquido)`
    ] : ['Desativado.']],
    ['IRRF', f.primeira ? ['Apurado na quitação do 13º.'] : detalharIRRF({
      baseBruta: f.bruto, baseReducao: f.bruto, inssVal: d.inssVal,
      deducao: d.calculo.deducaoIRRF, calculo: d.calculo.irrf
    })],
    ['Fechamento', detalharFechamento(d.totVenc, d.totDesc, d.liq)]
  ];
}

function renderMemoriaCalculo(d) {
  const box = document.getElementById('memoria-calculo-log');
  const secoes = d.decimo ? detalharDecimo(d)
    : (getTipoFolhaKey(d.folha) === 'ferias' ? detalharFerias(d.ferias) : detalharFolha(d));
  box.innerHTML = secoes.map(([titulo, linhas]) => `
    <section class="memoria-etapa">
      <h3>${escHtml(titulo)}</h3>
      <ul>${linhas.map(linha => `<li>${escHtml(linha)}</li>`).join('')}</ul>
    </section>
  `).join('');
}

function toggleSection(btnEl) {
  const section = btnEl?.closest('.form-section');
  if (!section) return;
  section.classList.toggle('collapsed');
  const aberto = !section.classList.contains('collapsed');
  btnEl.textContent = aberto ? 'Recolher' : 'Expandir';
  if (btnEl.hasAttribute('aria-expanded')) btnEl.setAttribute('aria-expanded', String(aberto));
}


function saveConfig() {
  configParams.horasMes  = parseFloat(document.getElementById('cfg-horas-mes').value)||220;
  configParams.he50Mult  = parseFloat(document.getElementById('cfg-he50-mult').value)||1.5;
  configParams.he100Mult = parseFloat(document.getElementById('cfg-he100-mult').value)||2.0;
  configParams.fgtsAliq  = parseFloat(document.getElementById('cfg-fgts-aliq').value)||8;
  localStorage.setItem('cfg_params', JSON.stringify(configParams));
  updateSharedSettings({ configParams });
  calc();
  toast('Configurações salvas!');
}

function showConfig() {
  if (!currentUser?.isAdmin) {
    toast('Acesso às fórmulas liberado apenas para admin.', 'err');
    return;
  }
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  const CONFIG_PASS = normalizeSharedSettings(feriadosConfig?.[SHARED_SETTINGS_KEY]).cfgSenha;
  const input = prompt('Digite a senha para acessar as Fórmulas:');
  if (input === null) return;
  if (input !== CONFIG_PASS) { toast('Senha incorreta!', 'err'); return; }
  document.getElementById('pg-main').style.display='none';
  document.getElementById('pg-hist').style.display='none';
  document.getElementById('pg-config').style.display='block';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-senha').style.display='none';
  renderConfigVerbas();
  renderQuickList();
  document.getElementById('cfg-horas-mes').value = configParams.horasMes;
  document.getElementById('cfg-he50-mult').value = configParams.he50Mult;
  document.getElementById('cfg-he100-mult').value = configParams.he100Mult;
  document.getElementById('cfg-fgts-aliq').value = configParams.fgtsAliq;
}

function showMain_config() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  document.getElementById('pg-main').style.display='block';
  document.getElementById('pg-hist').style.display='none';
  document.getElementById('pg-config').style.display='none';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-senha').style.display='none';
  // sync quickAdd buttons com configVerbas
  syncQuickAddButtons();
}

function renderConfigVerbas() {
  const tbody = document.getElementById('config-verbas-body');
  tbody.innerHTML = configVerbas.map((v,i) => `
    <tr class="config-verba-row" data-idx="${i}" ondragover="onConfigVerbaDragOver(event,${i})" ondragleave="onConfigVerbaDragLeave(event)" ondrop="onConfigVerbaDrop(event,${i})">
      <td style="text-align:center">
        <button type="button" class="cfg-drag-handle" draggable="true" title="Arraste para reordenar" ondragstart="onConfigVerbaDragStart(event,${i})" ondragend="onConfigVerbaDragEnd(event)">⋮⋮</button>
      </td>
      <td><input value="${v.cod}" oninput="updateConfigVerba(${i},'cod',this.value)" placeholder="Cód"></td>
      <td><input value="${v.desc}" oninput="updateConfigVerba(${i},'desc',this.value)" placeholder="Descrição"></td>
      <td>
        <select onchange="updateConfigVerba(${i},'tipo',this.value)">
          <option value="venc" ${v.tipo==='venc'?'selected':''}>Vencimento</option>
          <option value="desc" ${v.tipo==='desc'?'selected':''}>Desconto</option>
        </select>
      </td>
      <td><input value="${v.refLabel}" oninput="updateConfigVerba(${i},'refLabel',this.value)" placeholder="ex: horas"></td>
      <td style="text-align:center"><button class="cfg-flag-btn ${v.compoeHE ? 'on' : 'off'}" onclick="toggleConfigFlag(${i},'compoeHE')">${v.compoeHE ? 'Sim' : 'Não'}</button></td>
      <td style="text-align:center"><button class="cfg-flag-btn ${v.compoeIRRF ? 'on' : 'off'}" onclick="toggleConfigFlag(${i},'compoeIRRF')">${v.compoeIRRF ? 'Sim' : 'Não'}</button></td>
      <td style="text-align:center"><button class="cfg-flag-btn ${v.compoeINSS ? 'on' : 'off'}" onclick="toggleConfigFlag(${i},'compoeINSS')">${v.compoeINSS ? 'Sim' : 'Não'}</button></td>
      <td style="text-align:center"><button class="cfg-flag-btn ${v.compoeFGTS ? 'on' : 'off'}" onclick="toggleConfigFlag(${i},'compoeFGTS')">${v.compoeFGTS ? 'Sim' : 'Não'}</button></td>
      <td><input value="${v.formulaVenc}" oninput="updateConfigVerba(${i},'formulaVenc',this.value)" placeholder="ex: ref * salHora * 1.5" style="font-family:'Inconsolata',monospace;font-size:.78rem"></td>
      <td><input value="${v.formulaDesc}" oninput="updateConfigVerba(${i},'formulaDesc',this.value)" placeholder="ex: ref" style="font-family:'Inconsolata',monospace;font-size:.78rem"></td>
      <td><button class="btn-del-config" onclick="delConfigVerba(${i})">×</button></td>
    </tr>
  `).join('');
}

function clearConfigVerbaDragMarkers() {
  document.querySelectorAll('#config-verbas-body .config-verba-row').forEach(row => {
    row.classList.remove('drag-source', 'drag-over-top', 'drag-over-bottom');
  });
}

function onConfigVerbaDragStart(event, index) {
  configVerbaDragState.from = index;
  configVerbaDragState.over = null;
  configVerbaDragState.position = null;
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(index));
  const row = event.target.closest('tr');
  if (row) row.classList.add('drag-source');
}

function onConfigVerbaDragOver(event, index) {
  event.preventDefault();
  const row = event.currentTarget;
  if (!row || index === configVerbaDragState.from) return;
  const rect = row.getBoundingClientRect();
  const middle = rect.top + rect.height / 2;
  const position = event.clientY < middle ? 'top' : 'bottom';
  configVerbaDragState.over = index;
  configVerbaDragState.position = position;
  row.classList.remove('drag-over-top', 'drag-over-bottom');
  row.classList.add(position === 'top' ? 'drag-over-top' : 'drag-over-bottom');
}

function onConfigVerbaDragLeave(event) {
  const row = event.currentTarget;
  if (row) row.classList.remove('drag-over-top', 'drag-over-bottom');
}

function onConfigVerbaDrop(event, targetIndex) {
  event.preventDefault();
  const fromIndex = Number(event.dataTransfer.getData('text/plain'));
  const position = configVerbaDragState.position === 'bottom' ? 'bottom' : 'top';
  if (!Number.isInteger(fromIndex) || fromIndex < 0 || fromIndex >= configVerbas.length) {
    clearConfigVerbaDragMarkers();
    return;
  }
  let insertAt = targetIndex + (position === 'bottom' ? 1 : 0);
  if (insertAt > fromIndex) insertAt--;
  if (insertAt === fromIndex) {
    clearConfigVerbaDragMarkers();
    return;
  }
  const [item] = configVerbas.splice(fromIndex, 1);
  configVerbas.splice(insertAt, 0, item);
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  updateSharedSettings({ configVerbas });
  clearConfigVerbaDragMarkers();
  renderConfigVerbas();
  renderQuickList();
  renderQuickAddButtons();
  syncVerbasFromConfig();
  calc();
}

function onConfigVerbaDragEnd() {
  clearConfigVerbaDragMarkers();
  configVerbaDragState = { from: null, over: null, position: null };
}

function toggleConfigFlag(i, field) {
  configVerbas[i][field] = !configVerbas[i][field];
  renderConfigVerbas();
  saveConfigVerbas();
}

function saveConfigVerbas() {
  configVerbas = configVerbas.map(v => normalizeConfigVerba(v));
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  updateSharedSettings({ configVerbas });
  syncVerbasFromConfig();
  renderQuickList();
  renderQuickAddButtons();
  calc();
}

function renderQuickList() {
  const el = document.getElementById('config-quick-list');
  el.innerHTML = configVerbas.map((v,i) => `
    <div style="display:flex;align-items:center;gap:.5rem;padding:.3rem .5rem;background:#fafaf9;border:1px solid var(--border);border-radius:5px;">
      <span style="font-family:'Inconsolata',monospace;font-size:.72rem;color:var(--ink3);width:40px">${v.cod}</span>
      <span style="flex:1;font-size:.8rem">${v.desc}</span>
      <span class="config-badge ${v.tipo}">${v.tipo==='venc'?'Venc.':'Desc.'}</span>
    </div>
  `).join('');
}

function updateConfigVerba(i, field, val) {
  configVerbas[i][field] = val;
  if (field === 'tipo' && val === 'desc') {
    configVerbas[i].compoeIRRF = false;
    configVerbas[i].compoeINSS = false;
    configVerbas[i].compoeFGTS = false;
  }
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  updateSharedSettings({ configVerbas });
  syncVerbasFromConfig();
  renderQuickList();
  renderQuickAddButtons();
  calc();
}

function syncVerbasFromConfig() {
  verbas = verbas.map(v => {
    if (!v.autoType) return v;
    const cfg = configVerbas.find(c => c.id === v.autoType);
    if (!cfg) return v;
    return {
      ...v,
      cod: cfg.cod,
      desc: cfg.desc,
      tipo: cfg.tipo,
      formulaVenc: cfg.formulaVenc,
      formulaDesc: cfg.formulaDesc,
      refLabel: cfg.refLabel,
      incideIRRF: typeof cfg.compoeIRRF === 'boolean' ? cfg.compoeIRRF : cfg.tipo !== 'desc',
      incideINSS: typeof cfg.compoeINSS === 'boolean' ? cfg.compoeINSS : cfg.tipo !== 'desc',
      incideFGTS: typeof cfg.compoeFGTS === 'boolean' ? cfg.compoeFGTS : cfg.tipo !== 'desc',
    };
  });
}

function addConfigVerba() {
  configVerbas.push({
    id: 'custom_'+Date.now(), cod:'', desc:'Nova Verba',
    tipo:'venc', refLabel:'valor', formulaVenc:'ref', formulaDesc:'', compoeHE:false, compoeIRRF:true, compoeINSS:true, compoeFGTS:true
  });
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  updateSharedSettings({ configVerbas });
  renderConfigVerbas();
  if (typeof configVerbas !== 'undefined') {
  renderQuickAddButtons();
}
}

function delConfigVerba(i) {
  if(!confirm('Remover esta verba?')) return;
  configVerbas.splice(i,1);
  localStorage.setItem('cfg_verbas', JSON.stringify(configVerbas));
  updateSharedSettings({ configVerbas });
  renderConfigVerbas();
  renderQuickList();
  syncQuickAddButtons();
}

function syncQuickAddButtons() {
  renderQuickAddButtons();
}

function quickAddConfig(id) {
  const cfg = configVerbas.find(v=>v.id===id);
  if(!cfg) return;
  verbas.push({
    id: Date.now(), cod:cfg.cod, desc:cfg.desc,
    ref:'', venc:0, desc2:0,
    auto: !!(cfg.formulaVenc||cfg.formulaDesc),
    autoType: cfg.id, tipo: cfg.tipo,
    incideIRRF: typeof cfg.compoeIRRF === 'boolean' ? cfg.compoeIRRF : cfg.tipo !== 'desc',
    incideINSS: typeof cfg.compoeINSS === 'boolean' ? cfg.compoeINSS : cfg.tipo !== 'desc',
    incideFGTS: typeof cfg.compoeFGTS === 'boolean' ? cfg.compoeFGTS : cfg.tipo !== 'desc',
    formulaVenc: cfg.formulaVenc, formulaDesc: cfg.formulaDesc,
    refLabel: cfg.refLabel
  });
  calc();
}

// sobrescreve calcVerba para usar fórmulas configuráveis
function calcVerba(v, sal, salDia, valDias) {
  let venc = 0, desc = 0;
  const ref = getRefNumerica(v);
  const horasMes = configParams.horasMes||220;
  const salHoraCalc = sal / horasMes;
  const diasTrab = parseFloat(document.getElementById('f-dias').value) || 0;
  const diasMes = parseFloat(document.getElementById('f-diasmes').value) || 30;
  const diasUteis = parseFloat(document.getElementById('f-diasuteis').value) || 0;
  const diasDSR = parseFloat(document.getElementById('f-diasdsr').value) || 0;
  const totalHE = getVerbasParaTotais(verbas)
    .filter(h => {
      if (h.autoType === 'he50' || h.autoType === 'he100') return true;
      const cfgHE = configVerbas.find(c => c.id === h.autoType);
      return !!(cfgHE && cfgHE.compoeHE);
    })
    .reduce((sum, h) => {
      const valorVenc = parseFloat(h.venc) || 0;
      if (valorVenc > 0) return sum + valorVenc;
      const refHE = getRefNumerica(h);
      if (h.autoType === 'he50') return sum + (refHE * salHoraCalc * (configParams.he50Mult || 1.5));
      if (h.autoType === 'he100') return sum + (refHE * salHoraCalc * (configParams.he100Mult || 2));
      return sum;
    }, 0);
  const cfg = configVerbas.find(c=>c.id===v.autoType);

  switch(v.autoType) {

    case 'diasnormais':
      return { venc: valDias, desc: 0, detalhes: [`${fmtBRL(sal)} ÷ ${diasMes} × ${diasTrab} dias`] };

    case 'proLabore':
      return { venc: sal, desc: 0, detalhes: ['Valor informado no campo Salário Base.'] };

    case 'he50':
    case 'he100': {
      const multiplicador = v.autoType === 'he50' ? configParams.he50Mult || 1.5 : configParams.he100Mult || 2;
      return {
        venc: ref * salHoraCalc * multiplicador,
        desc: 0,
        detalhes: [`${formatHoraRefDisplay(v.ref)} h (${fmtMemoriaNumero(ref)} horas decimais) × (${fmtBRL(sal)} ÷ ${horasMes}) × ${fmtMemoriaNumero(multiplicador)}`]
      };
    }

    case 'dsrhe': {
      if (diasUteis <= 0 || diasDSR <= 0 || totalHE === 0) {
        return { venc: 0, desc: 0 };
      }
      return {
        venc: (totalHE / diasUteis) * diasDSR,
        desc: 0,
        detalhes: [`${fmtMemoriaNumero(totalHE)} em horas extras ÷ ${diasUteis} dias úteis × ${diasDSR} dias de DSR`]
      };
    }
  }

  // verbas configuráveis
  if(cfg) {
    const normalizeFormulaNumbers = (formula) => String(formula || '')
      // remove separador de milhar (ex: 1.234,56 -> 1234,56)
      .replace(/(\d)\.(\d{3})(?=[^\d]|$)/g, '$1$2')
      // converte decimal com vírgula para ponto (ex: 1,5 -> 1.5)
      .replace(/(\d),(\d)/g, '$1.$2');

    const sanitizeFormula = (raw) => String(raw || '')
      .trim()
      .replace(/^return\s+/i, '')
      .replace(/;+$/g, '')
      .trim();

    const runFormula = (formula) => {
      const exp = sanitizeFormula(normalizeFormulaNumbers(formula));
      if (!exp) return 0;
      try {
        const fn = Function('sal','salHora','salDia','ref','valDias','diasTrab','diasMes','diasUteis','diasDSR','totalHE', `return (${exp});`);
        return fn(sal, salHoraCalc, salDia, ref, valDias, diasTrab, diasMes, diasUteis, diasDSR, totalHE) || 0;
      } catch (e) {
        return 0;
      }
    };

    venc = runFormula(cfg.formulaVenc);
    desc = runFormula(cfg.formulaDesc);
    const variaveis = { sal, salHora: salHoraCalc, salDia, ref, valDias, diasTrab, diasMes, diasUteis, diasDSR, totalHE };
    const detalhes = [[cfg.formulaVenc, 'Vencimento'], [cfg.formulaDesc, 'Desconto']]
      .filter(([formula]) => formula)
      .flatMap(([formula, tipo]) => {
        const entradas = Object.entries(variaveis)
          .filter(([nome]) => new RegExp(`\\b${nome}\\b`).test(formula))
          .map(([nome, valor]) => `${nome} = ${fmtMemoriaNumero(valor)}`);
        return [`${tipo} = ${formula}`, ...entradas];
      });
    return { venc: roundFiscal(venc), desc: roundFiscal(desc), detalhes };
  }

  // legado
  switch(v.autoType) {
    case 'adicfunc':
      venc = sal*(getRefNumerica(v))/100;
      break;

    case 'premiotempo':
      venc = sal*(getRefNumerica(v))/100;
      break;

    case 'adiant':
      desc = getRefNumerica(v);
      break;
  }

  return { venc: roundFiscal(venc), desc: roundFiscal(desc), detalhes: [`Referência: ${fmtMemoriaNumero(ref)}`] };
}

  
function showSenhaTab() {
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  document.getElementById('pg-main').style.display='none';
  document.getElementById('pg-hist').style.display='none';
  document.getElementById('pg-config').style.display='none';
  document.getElementById('pg-empresas').style.display='none';
  document.getElementById('pg-feriados').style.display='none';
  document.getElementById('pg-admin').style.display='none';
  document.getElementById('pg-senha').style.display='block';
  document.getElementById('senha-atual').value = '';
  document.getElementById('senha-nova').value = '';
  document.getElementById('senha-confirma').value = '';
  document.getElementById('senha-atual').focus();
}

function salvarNovaSenha() {
  const atual = normalizeSharedSettings(feriadosConfig?.[SHARED_SETTINGS_KEY]).cfgSenha;
  const confirmAtual = document.getElementById('senha-atual').value;
  const nova = document.getElementById('senha-nova').value;
  const confirma = document.getElementById('senha-confirma').value;
  if (confirmAtual !== atual) { toast('Senha atual incorreta!', 'err'); return; }
  if (!nova || nova.trim() === '') { toast('Senha não pode ser vazia!', 'err'); return; }
  if (nova !== confirma) { toast('Senhas não conferem!', 'err'); return; }
  localStorage.setItem('cfg_senha', nova);
  updateSharedSettings({ cfgSenha: nova });
  document.getElementById('senha-atual').value = '';
  document.getElementById('senha-nova').value = '';
  document.getElementById('senha-confirma').value = '';
  toast('Senha alterada com sucesso!');
}

// ── ADMIN ──
let adminData = { recibos: [], grupos: [], empresas: [] };

async function showAdmin() {
  if (!currentUser?.isAdmin) return;
  window.adiantamentosEmLote?.fechar();
  window.recibosPrebenda?.fechar();
  ['pg-main','pg-hist','pg-config','pg-empresas','pg-feriados','pg-senha'].forEach(id => {
    document.getElementById(id).style.display = 'none';
  });
  document.getElementById('pg-admin').style.display = 'block';
  document.getElementById('admin-hist-grid').innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:2rem;color:var(--ink3)">Carregando...</div>';

  try {
    // carrega todos os dados
    const [recibos, grupos, empresas] = await Promise.all([
      sbFetch('recibos?select=*&order=saved_at.desc'),
      sbFetch('grupos?select=*&order=nome.asc'),
      sbFetch('empresas?select=*&order=nome.asc'),
    ]);
    adminData = { recibos: recibos||[], grupos: grupos||[], empresas: empresas||[] };

    // popula filtros
    const selUser = document.getElementById('admin-filter-user');
    selUser.innerHTML = '<option value="">Todos os usuários</option>';
    grupos.forEach(g => {
      selUser.innerHTML += `<option value="${g.user_id}">${g.nome}</option>`;
    });

    const selEmp = document.getElementById('admin-filter-emp');
    selEmp.innerHTML = '<option value="">Todas as empresas</option>';
    empresas.forEach(e => {
      selEmp.innerHTML += `<option value="${e.id}">${e.nome}</option>`;
    });

    adminRenderStats();
    adminRenderRecibos(recibos);
  } catch(e) {
    toast('Erro ao carregar dados: ' + e.message, 'err');
  }
}

function adminFiltrar() {
  const userId = document.getElementById('admin-filter-user').value;
  const empId  = document.getElementById('admin-filter-emp').value;
  let lista = [...adminData.recibos];
  if (userId) lista = lista.filter(r => r.user_id === userId);
  if (empId)  lista = lista.filter(r => r.dados?.emp === adminData.empresas.find(e=>e.id===empId)?.nome);
  adminRenderRecibos(lista);
}

function adminRenderStats() {
  const { recibos, grupos } = adminData;
  const totalLiq = recibos.reduce((s,r) => s+(r.liq||0), 0);
  document.getElementById('admin-stats').innerHTML = `
    <div class="total-box" style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:.75rem 1rem">
      <label style="font-size:.65rem;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--ink3);display:block;margin-bottom:.25rem">Total de Usuários</label>
      <div style="font-size:1.5rem;font-weight:700;font-family:'Inconsolata',monospace">${grupos.length}</div>
    </div>
    <div class="total-box" style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:.75rem 1rem">
      <label style="font-size:.65rem;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--ink3);display:block;margin-bottom:.25rem">Total de Recibos</label>
      <div style="font-size:1.5rem;font-weight:700;font-family:'Inconsolata',monospace">${recibos.length}</div>
    </div>
    <div class="total-box" style="background:var(--ink);border-radius:8px;padding:.75rem 1rem">
      <label style="font-size:.65rem;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:rgba(255,255,255,.5);display:block;margin-bottom:.25rem">Total Valor Líquido</label>
      <div style="font-size:1.2rem;font-weight:700;font-family:'Inconsolata',monospace;color:#7dd3fc">${fmtBRL(totalLiq)}</div>
    </div>
  `;
}

function adminRenderRecibos(lista) {
  const g = document.getElementById('admin-hist-grid');
  if (!lista.length) {
    g.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:3rem;color:var(--ink3)">Nenhum recibo encontrado.</div>';
    return;
  }
  // encontra grupo de cada recibo
  g.innerHTML = lista.map(r => {
    const grupo = adminData.grupos.find(g => g.user_id === r.user_id);
    return `
    <div class="hcard">
      <div style="font-size:.65rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--accent);margin-bottom:.25rem">Usuário: ${grupo?.nome || r.user_id || '—'}</div>
      <div class="hc-emp">${r.emp||'—'}</div>
      <div class="hc-func">${r.func||'—'} · ${r.cargo||'—'}</div>
      <div class="hc-comp">${r.comp||'—'} · ${r.folha||'—'}</div>
      <div class="hc-foot">
        <span class="hc-liq">${fmtBRL(r.liq||0)}</span>
        <span style="font-size:.7rem;color:var(--ink3)">${fmtBRL(r.tot_venc||0)} bruto</span>
      </div>
      <div class="hc-acts">
        <button class="hcbtn d" onclick="adminDelRec('${r.id}')">Excluir</button>
      </div>
    </div>`;
  }).join('');
}

async function adminDelRec(id) {
  if (!confirm('Excluir este recibo?')) return;
  try {
    await sbFetch('recibos?id=eq.' + id, { method: 'DELETE' });
    adminData.recibos = adminData.recibos.filter(r => r.id != id);
    adminRenderStats();
    adminFiltrar();
    toast('Recibo excluído!');
  } catch(e) {
    toast('Erro ao excluir!', 'err');
  }
}

function formatDateBRFromInput(value) {
  if (!value) return '';
  const [y, m, d] = String(value).split('-');
  if (!y || !m || !d) return '';
  return `${d}/${m}/${y}`;
}

function calcDiasEntreDatas(inicio, fim) {
  if (!inicio || !fim) return 0;
  const a = new Date(inicio + 'T00:00:00');
  const b = new Date(fim + 'T00:00:00');
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  const diff = Math.round((b - a) / 86400000) + 1;
  return Math.max(diff, 0);
}

function getDiasFeriasPorFaltas(faltas) {
  const n = Number(faltas) || 0;

  if (n <= 5) return 30;
  if (n <= 14) return 24;
  if (n <= 23) return 18;
  if (n <= 32) return 12;

  return 0;
}

function addDiasDateInput(dateStr, dias) {
  if (!dateStr) return '';

  const dt = new Date(dateStr + 'T00:00:00');
  if (Number.isNaN(dt.getTime())) return '';

  dt.setDate(dt.getDate() + dias);

  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');

  return `${y}-${m}-${d}`;
}

function applyFeriasPeriodoPorFaltas() {
  if (getTipoFolhaKey() !== 'ferias') {
    calc();
    return;
  }

  const faltasEl = document.getElementById('f-ferias-faltas');
  const gozoIniEl = document.getElementById('f-ferias-gozo-ini');
  const gozoFimEl = document.getElementById('f-ferias-gozo-fim');

  if (!faltasEl || !gozoIniEl || !gozoFimEl) {
    calc();
    return;
  }

  const faltas = parseInt(faltasEl.value, 10) || 0;
  const diasDireito = getDiasFeriasPorFaltas(faltas);
  const inicio = gozoIniEl.value;

  gozoFimEl.removeAttribute('min');
  gozoFimEl.removeAttribute('max');

  if (diasDireito <= 0) {
    gozoFimEl.value = '';
    gozoFimEl.disabled = true;
    toast('Com mais de 32 faltas injustificadas, há perda do direito às férias.', 'err');
    calc();
    return;
  }

  gozoFimEl.disabled = false;

  if (inicio) {
    const fimMaximo = addDiasDateInput(inicio, diasDireito - 1);

    gozoFimEl.min = inicio;
    gozoFimEl.max = fimMaximo;

    if (gozoFimEl.value) {
      if (gozoFimEl.value < inicio || gozoFimEl.value > fimMaximo) {
        gozoFimEl.value = '';
        toast(`Data fim inválida. Para ${diasDireito} dias de direito, escolha até ${formatDateBRFromInput(fimMaximo)}.`, 'err');
      }
    }
  }

  calc();
}

function getDiasNoMesDaData(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return 30;
  return new Date(dateObj.getFullYear(), dateObj.getMonth() + 1, 0).getDate();
}

function calcValorPeriodoProporcionalPorMes(valorMensal, inicioStr, fimStr) {
  const inicio = inputDateToDate(inicioStr);
  const fim = inputDateToDate(fimStr);

  if (!inicio || !fim || fim < inicio) return { total: 0, parcelas: [] };

  let total = 0;
  const parcelas = [];
  let cursor = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());

  while (cursor <= fim) {
    const ano = cursor.getFullYear();
    const mes = cursor.getMonth();

    const ultimoDiaMes = new Date(ano, mes + 1, 0);
    const fimTrecho = ultimoDiaMes < fim ? ultimoDiaMes : fim;

    const diasNoMes = getDiasNoMesDaData(cursor);
    const diasTrecho = Math.round((fimTrecho - cursor) / 86400000) + 1;

    const valor = (Number(valorMensal) || 0) / diasNoMes * diasTrecho;
    total += valor;
    parcelas.push({
      inicio: toISODate(cursor), fim: toISODate(fimTrecho), diasNoMes, diasTrecho, valor
    });

    cursor = new Date(ano, mes + 1, 1);
  }

  return { total: roundFiscal(total), parcelas };
}

function getFeriasData() {
  const sal = parseN(document.getElementById('f-sal')?.value) || 0;

  const aqIni = document.getElementById('f-ferias-aq-ini')?.value || '';
  const aqFim = document.getElementById('f-ferias-aq-fim')?.value || '';
  const concessivoIni = document.getElementById('f-ferias-concessivo-ini')?.value || '';
  const concessivoFim = document.getElementById('f-ferias-concessivo-fim')?.value || '';
  const gozoIni = document.getElementById('f-ferias-gozo-ini')?.value || '';
  const gozoFim = document.getElementById('f-ferias-gozo-fim')?.value || '';

  const diasInformadosGozo = calcDiasEntreDatas(gozoIni, gozoFim);
  const faltas = parseInt(document.getElementById('f-ferias-faltas')?.value, 10) || 0;
  const diasDireitoFerias = getDiasFeriasPorFaltas(faltas);
  const diasGozo = diasInformadosGozo || diasDireitoFerias;
  const diasFeriasCalc = Math.min(diasGozo, diasDireitoFerias);

  const mediaHoras = parseN(document.getElementById('f-ferias-media-horas')?.value);
  const mediaValores = parseN(document.getElementById('f-ferias-media-valores')?.value);
  const outras = parseN(document.getElementById('f-ferias-outras')?.value);
  const temAbono = !!document.getElementById('f-ferias-tem-abono')?.checked;
  const abonoIni = document.getElementById('f-ferias-abono-ini')?.value || '';
  const abonoFim = document.getElementById('f-ferias-abono-fim')?.value || '';
  const abonoValido = temAbono && abonoEhValidoForaDoGozo(abonoIni, abonoFim);
  const diasAbonoRaw = abonoValido ? calcDiasEntreDatas(abonoIni, abonoFim) : 0;
  const diasAbono = Math.min(Math.max(diasAbonoRaw, 0), 10);
  const salarioFamilia = parseN(document.getElementById('f-ferias-sal-familia')?.value);

  const totalBase = roundFiscal(sal + mediaHoras + mediaValores + outras);

  const gozo = calcValorPeriodoProporcionalPorMes(totalBase, gozoIni, gozoFim);
  const ferias = gozo.total;
  const tercoFerias = roundFiscal(ferias / 3);
  const venda = abonoValido
    ? calcValorPeriodoProporcionalPorMes(totalBase, abonoIni, abonoFim)
    : { total: 0, parcelas: [] };
  const abono = venda.total;
  const tercoAbono = roundFiscal(abono / 3);

  const totalProventos = roundFiscal(ferias + tercoFerias + abono + tercoAbono + salarioFamilia);
  const descontarINSSFerias = !!document.getElementById('f-ferias-descontar-inss')?.checked;
  const descontarIRRFFerias = !!document.getElementById('f-ferias-descontar-irrf')?.checked;
  const inss = descontarINSSFerias ? calcINSSProgressivo(totalProventos) : null;
  const inssVal = inss?.valor ?? 0;
  const deducaoIRRF = calcDeducaoBaseIRRF(inssVal);
  const irrfBase = Math.max(roundFiscal(totalProventos - salarioFamilia - deducaoIRRF.valor), 0);
  const irrf = descontarIRRFFerias ? calcIRRF(irrfBase, totalProventos) : null;
  const irrfVal = irrf?.val ?? 0;

  const totalDescontos = roundFiscal(inssVal + irrfVal);
  const liquido = roundFiscal(totalProventos - totalDescontos);

  return {
    carteira: document.getElementById('f-ferias-carteira')?.value || '',
    serie: document.getElementById('f-ferias-serie')?.value || '',

    aqIni,
    aqFim,
    aqIniFmt: formatDateBRFromInput(aqIni),
    aqFimFmt: formatDateBRFromInput(aqFim),


    concessivoIni,
    concessivoFim,
    concessivoIniFmt: formatDateBRFromInput(concessivoIni),
    concessivoFimFmt: formatDateBRFromInput(concessivoFim),
    
    gozoIni,
    gozoFim,
    gozoIniFmt: formatDateBRFromInput(gozoIni),
    gozoFimFmt: formatDateBRFromInput(gozoFim),
    diasGozo,
    diasDireitoFerias,
    diasFeriasCalc,

    dataAviso: document.getElementById('f-ferias-aviso')?.value || '',
    dataAvisoFmt: formatDateBRFromInput(document.getElementById('f-ferias-aviso')?.value || ''),

    dataRecibo: document.getElementById('f-ferias-recibo')?.value || '',
    dataReciboFmt: formatDateBRFromInput(document.getElementById('f-ferias-recibo')?.value || ''),

    faltas,
    temAbono,
    abonoIni,
    abonoFim,
    abonoIniFmt: formatDateBRFromInput(abonoIni),
    abonoFimFmt: formatDateBRFromInput(abonoFim),
    diasAbono,
    salarioBase: sal,
    mediaHoras,
    mediaValores,
    outras,
    totalBase,

    ferias,
    tercoFerias,
    abono,
    tercoAbono,
    salarioFamilia,
    descontarINSSFerias,
    descontarIRRFFerias,
    inssVal,
    irrfVal,
    totalProventos,
    totalDescontos,
    liquido,
    calculo: { gozo, venda, abonoValido, inss, deducaoIRRF, irrf }
  };
}

document.addEventListener('DOMContentLoaded', () => {
  initFeriasAquisitivoPicker();
  initFeriasRangePicker();
  initFeriasAbonoPicker();
});
