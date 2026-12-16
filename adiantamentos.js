(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const page = byId('pg-adiantamentos');
  const nav = byId('btn-adiantamentos');
  const month = byId('lote-competencia');
  const view = byId('lote-filtro');
  const companiesEl = byId('lote-empresas');
  const editor = byId('lote-editor');
  const form = byId('lote-form');
  const historyEl = byId('lote-historico');
  const resultsEl = byId('lote-resultados');
  const screens = ['pg-main', 'pg-hist', 'pg-config', 'pg-empresas', 'pg-feriados', 'pg-senha', 'pg-admin'];
  const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const brl = cents => fmtBRL(cents / 100);
  const number = cents => (cents / 100).toFixed(2).replace('.', ',');
  const periodLabel = value => value.split('-').reverse().join('/');
  let state;
  let storageKey;
  let editing;
  let managing = false;
  let selected = new Set();
  let expanded = new Set();
  let reportError = '';
  const remotePath = 'adiantamentos_lote?id=eq.1&select=dados,versao';
  const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  const generatedFiles = new WeakMap();
  let revision = null;
  let syncing = false;
  let legacy = null;
  let sort = { key: 'code', direction: 1 };

  function status(message, error = false) {
    const element = byId('lote-status');
    element.hidden = !message;
    element.textContent = message;
    element.dataset.error = error;
  }

  function initMonth() {
    const now = new Date();
    month.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  function activate() {
    if (!currentUser?.id) return;
    const key = 'recibos.adiantamentos.v1.' + currentUser.id;
    if (key === storageKey) return;
    storageKey = key;
    nav.hidden = false;
    reportError = '';
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      legacy = validData(saved) && saved.companies.length ? saved : null;
    } catch {
      legacy = null;
    }
    initMonth();
  }

  function close() {
    page.hidden = true;
    nav.removeAttribute('aria-current');
    if (editor.open) editor.close();
  }

  function endSession() {
    close();
    nav.hidden = true;
    historyEl.hidden = true;
    historyEl.replaceChildren();
    companiesEl.replaceChildren();
    resultsEl.replaceChildren();
    selected.clear();
    expanded.clear();
    form.reset();
    byId('lote-arquivo').value = '';
    status('');
    editing = null;
    state = null;
    storageKey = null;
    managing = false;
    revision = null;
    syncing = false;
    legacy = null;
    sort = { key: 'code', direction: 1 };
    setBusy(false);
    view.value = 'pending';
  }

  function open() {
    if (!currentUser?.id) return;
    activate();
    window.recibosPrebenda?.fechar();
    screens.forEach(id => { byId(id).style.display = 'none'; });
    page.hidden = false;
    nav.setAttribute('aria-current', 'page');
    window.scrollTo(0, 0);
    byId('lote-titulo').focus({ preventScroll: true });
    refresh();
  }

  function validData(data) {
    return Array.isArray(data?.companies) &&
      data.periods && typeof data.periods === 'object' && !Array.isArray(data.periods) &&
      data.issued && typeof data.issued === 'object' && !Array.isArray(data.issued);
  }

  function setBusy(value) {
    syncing = value;
    page.setAttribute('aria-busy', String(value));
    byId('lote-painel').inert = value;
    byId('lote-atualizar').disabled = value;
    byId('lote-importar').disabled = value;
    byId('lote-migrar').disabled = value;
    byId('lote-gerenciar').disabled = value;
    form.querySelector('[type=submit]').disabled = value;
  }

  function acceptRemote(row) {
    if (!row || !validData(row.dados) || !Number.isSafeInteger(row.versao)) {
      throw new Error('A base compartilhada de adiantamentos está indisponível para esta conta.');
    }
    const known = new Set(state?.companies.map(company => company.id));
    for (const company of row.dados.companies) {
      if (!known.has(company.id)) selected.add(company.id);
    }
    state = row.dados;
    revision = row.versao;
    reportError = '';
  }

  async function refresh({ history = false } = {}) {
    if (!storageKey || syncing) return;
    const account = storageKey;
    setBusy(true);
    if (!history) status('Carregando dados do Supabase…');
    try {
      const rows = await sbFetch(remotePath);
      if (account !== storageKey) return;
      acceptRemote(rows?.[0]);
      if (!page.hidden) status('');
    } catch (error) {
      if (account !== storageKey) return;
      reportError = error.message.startsWith('A base compartilhada') ? error.message :
        'Não foi possível consultar o Supabase. Confira a instalação e clique em Atualizar dados.';
      if (!page.hidden) status(reportError, true);
      else toast(reportError, 'err');
    } finally {
      if (account === storageKey) {
        setBusy(false);
        if (!page.hidden) render();
        if (history || byId('pg-hist').style.display === 'block') renderHistory();
      }
    }
  }

  async function update(apply) {
    if (!storageKey || !state || reportError) {
      throw new Error(reportError || 'Atualize os dados para salvar no Supabase.');
    }
    if (syncing) throw new Error('Aguarde a sincronização em andamento.');
    const account = storageKey;
    const next = structuredClone(state);
    apply(next);
    setBusy(true);
    try {
      const rows = await sbFetch(`${remotePath}&versao=eq.${revision}`, {
        method: 'PATCH',
        prefer: 'return=representation',
        body: JSON.stringify({ dados: next })
      });
      if (account !== storageKey) return false;
      if (!rows?.length) {
        const latest = await sbFetch(remotePath);
        if (account !== storageKey) return false;
        acceptRemote(latest?.[0]);
        if (!page.hidden) render();
        throw new Error('Outro computador atualizou o lote. Os dados foram recarregados. Confira e repita a alteração.');
      }
      acceptRemote(rows[0]);
      return true;
    } finally {
      if (account === storageKey) {
        setBusy(false);
        if (byId('pg-hist').style.display === 'block') renderHistory();
      }
    }
  }

  async function migrateLocal() {
    if (!legacy || state?.companies.length || syncing) return;
    if (!window.confirm('Enviar os cadastros, ajustes e emissões deste navegador para a base compartilhada?')) return;
    try {
      if (!await update(next => Object.assign(next, legacy))) return;
      render();
      status('Cadastros, ajustes e emissões migrados para o Supabase.');
    } catch (error) {
      status(error.message, true);
    }
  }

  function cents(value) {
    const text = String(value).trim();
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text) && !/^\d+\.\d{1,2}$/.test(text)) return null;
    const normalized = /^\d+\.\d{1,2}$/.test(text) ? text : text.replace(/\./g, '').replace(',', '.');
    const amount = Math.round(Number(normalized) * 100);
    return Number.isSafeInteger(amount) && amount <= 99999999999 ? amount : null;
  }

  function employeeFrom(source, id) {
    const employee = { id };
    for (const field of ['code', 'name', 'role', 'start', 'cbo', 'department', 'branch']) {
      employee[field] = String(source[field] ?? '').trim();
    }
    if (!employee.code || !employee.name) throw new Error('Preencha o código e o nome do funcionário.');
    for (const field of ['salary', 'amount']) {
      if (!Number.isSafeInteger(source[field]) || source[field] < 0 || source[field] > 99999999999) {
        throw new Error('Informe valores válidos para o salário base e o adiantamento.');
      }
      employee[field] = source[field];
    }
    employee.enabled = source.enabled === true;
    return employee;
  }

  async function importFile(file) {
    if (!file) return;
    const account = storageKey;
    try {
      const data = JSON.parse(await file.text());
      if (account !== storageKey || !state) return;
      if (data.version !== 1 || !Array.isArray(data.companies) || !data.companies.length) {
        throw new Error('Selecione o arquivo de cadastro de adiantamentos.');
      }
      const ids = new Set();
      const companies = data.companies.map(company => {
        const cnpj = String(company.cnpj || '').trim();
        const id = cnpj.replace(/\D/g, '');
        const name = String(company.name || '').trim();
        const label = String(company.label || '').trim();
        if (id.length !== 14 || ids.has(id) || !name || !label || !Array.isArray(company.employees)) {
          throw new Error('Há uma empresa inválida ou repetida no cadastro.');
        }
        ids.add(id);
        const codes = new Set();
        const employees = company.employees.map((row, index) => {
          const employee = employeeFrom(row, String(index + 1));
          if (codes.has(employee.code)) throw new Error(`Código de funcionário repetido em ${label}.`);
          codes.add(employee.code);
          return employee;
        });
        return { id, cnpj, name, label, employees };
      });
      if (!await update(next => {
        if (next.companies.length) throw new Error('O cadastro inicial já foi importado. Edite os registros em Gerenciar funcionários.');
        next.companies = companies;
      })) return;
      render();
      status(`Cadastro importado para ${companies.length} empresas.`);
    } catch (error) {
      status(error.message, true);
    } finally {
      byId('lote-arquivo').value = '';
    }
  }

  function companyData(company, source = state) {
    const issued = source.issued[month.value]?.[company.id];
    const overrides = source.periods[month.value]?.[company.id] || {};
    const issuedIds = new Set(issued?.employees.map(row => row.id));
    const marked = company.employees
      .filter(row => !row.archived && !issuedIds.has(row.id))
      .map(row => {
        const override = overrides[row.id] || {};
        const amount = override.amount ?? row.amount;
        return { ...row, amount, include: row.enabled && (override.include ?? amount > 0) };
      })
      .filter(row => row.include);
    const pending = marked.filter(row => row.amount > 0);
    return { issued, issuedIds, marked, pending, overrides };
  }

  function updateCompanyView(card, data) {
    const rows = [...card.querySelectorAll('[data-employee]')];
    const markedIds = new Set(data.marked.map(row => row.id));
    const focusedRow = document.activeElement?.closest('[data-employee]');
    for (const row of rows) {
      const id = row.dataset.employee;
      row.hidden = !managing && (view.value === 'pending' ? !markedIds.has(id) :
        view.value === 'issued' && !data.issuedIds.has(id));
    }
    const count = rows.filter(row => !row.hidden).length;
    const summary = card.querySelector('summary');
    const label = !managing && view.value === 'pending' ? 'para emitir' :
      !managing && view.value === 'issued' ? 'já emitidos' : 'no cadastro';
    summary.textContent = `${count} ${count === 1 ? 'funcionário' : 'funcionários'} ${label}`;
    const empty = card.querySelector('[data-empty]');
    empty.hidden = count > 0;
    empty.firstElementChild.textContent = !managing && view.value === 'pending'
      ? 'Nenhum funcionário selecionado para emissão nesta competência.'
      : !managing && view.value === 'issued'
        ? 'Nenhum recibo emitido nesta competência.'
        : 'Nenhum funcionário cadastrado.';
    if (focusedRow?.hidden && card.contains(focusedRow)) summary.focus({ preventScroll: true });
  }

  function renderTotals() {
    let count = 0;
    let total = 0;
    let pending = 0;
    let invalid = false;
    for (const company of state.companies) {
      const data = companyData(company);
      const rows = [...(data.issued?.employees || []), ...data.pending];
      const companyTotal = rows.reduce((sum, row) => sum + row.amount, 0);
      const card = companiesEl.querySelector(`[data-company="${company.id}"]`);
      card.querySelector('[data-company-total]').textContent = `${rows.length} recibo(s) · ${brl(companyTotal)}`;
      updateCompanyView(card, data);
      if (!selected.has(company.id)) continue;
      count += rows.length;
      total += companyTotal;
      pending += data.pending.length;
      invalid ||= data.marked.length !== data.pending.length;
    }
    byId('lote-totais').textContent = `${count} recibo(s) · ${brl(total)}${pending < count ? ` · ${pending} a emitir` : ''}`;
    byId('lote-gerar').disabled = !validMonth(month.value) || pending === 0 || invalid;
    const clearButton = byId('lote-limpar');
    clearButton.hidden = managing;
    clearButton.disabled = !validMonth(month.value) ||
      !downloadRows(month.value, id => selected.has(id)).length;
    return invalid;
  }

  function renderEmployee(employee, data) {
    const issued = data.issued?.employees.find(row => row.id === employee.id);
    const override = data.overrides[employee.id] || {};
    const enabled = !employee.archived && employee.enabled;
    const amount = override.amount ?? employee.amount;
    const checked = enabled && (override.include ?? amount > 0);
    const action = employee.archived ? 'Restaurar' : employee.enabled ? 'Desabilitar' : 'Habilitar';
    const registration = employee.archived ? 'Arquivado' : employee.enabled ? 'Habilitado' : 'Desabilitado';
    let controls;
    if (managing) {
      const registrationState = employee.archived ? 'archived' : enabled ? 'enabled' : 'disabled';
      controls = `<td class="lote-registration" data-registration="${registrationState}">${registration}</td>
        <td><div class="lote-actions">
          <button type="button" class="lote-btn" data-action="edit">${employee.archived ? 'Editar arquivado' : 'Editar'}</button>
          <button type="button" class="lote-btn" data-action="toggle" data-registration="${registrationState}">${action}</button>
          ${employee.archived ? '' : '<button type="button" class="lote-btn" data-action="delete">Excluir</button>'}
        </div></td>`;
    } else if (issued) {
      controls = `<td>${brl(issued.amount)}</td><td><div class="lote-actions">
        Emitido <button type="button" class="lote-btn" data-action="correct">Corrigir valor</button>
      </div></td>`;
    } else {
      controls = `<td><input type="text" inputmode="decimal" aria-label="Valor na competência de ${escHtml(employee.name)}"
          data-field="amount" value="${number(amount)}" ${enabled && validMonth(month.value) ? '' : 'disabled'}></td>
        <td><input type="checkbox" aria-label="Emitir para ${escHtml(employee.name)}" data-field="include"
          ${checked ? 'checked' : ''} ${enabled && validMonth(month.value) ? '' : 'disabled'}>
          ${enabled && validMonth(month.value) ? '<button class="lote-btn" type="button" data-action="issue-one">Emitir só este</button>' : ''}</td>`;
    }
    return `<tr data-employee="${escHtml(employee.id)}" data-code="${escHtml(employee.code)}"
      data-name="${escHtml(employee.name)}" data-default-amount="${employee.amount}"
      data-value="${managing ? registration : issued?.amount ?? amount}"
      data-action-order="${managing ? action : issued ? 2 : Number(checked)}"><td>${escHtml(employee.code)}</td>
      <td>${escHtml(employee.name)}</td><td>${brl(employee.amount)}</td>${controls}</tr>`;
  }

  function sortHeaders() {
    return [
      ['code', 'Código'],
      ['name', 'Funcionário'],
      ['defaultAmount', 'Valor padrão'],
      ['value', managing ? 'Cadastro' : 'Valor na competência'],
      ['actionOrder', managing ? 'Ações' : 'Emitir']
    ].map(([key, label]) => `<th scope="col">
      <button type="button" class="lote-sort" data-sort="${key}">${label}<span aria-hidden="true"></span></button>
    </th>`).join('');
  }

  function sortVisibleRows() {
    companiesEl.querySelectorAll('table').forEach(table => {
      const body = table.tBodies[0];
      const empty = body.querySelector('[data-empty]');
      const rows = [...body.querySelectorAll('[data-employee]')];
      table.querySelectorAll('[data-sort]').forEach(button => {
        const active = button.dataset.sort === sort.key;
        const th = button.closest('th');
        if (active) th.setAttribute('aria-sort', sort.direction === 1 ? 'ascending' : 'descending');
        else th.removeAttribute('aria-sort');
        button.lastElementChild.textContent = active ? (sort.direction === 1 ? ' ↑' : ' ↓') : ' ↕';
      });
      rows.sort((left, right) => sort.direction * collator.compare(left.dataset[sort.key], right.dataset[sort.key]) ||
        collator.compare(left.dataset.code, right.dataset.code));
      rows.forEach((row, index) => {
        if (body.rows[index] !== row) body.insertBefore(row, body.rows[index] || empty);
      });
    });
  }

  function render() {
    const connected = Boolean(state) && !reportError;
    const hasCompanies = connected && state.companies.length > 0;
    byId('lote-vazio').hidden = !connected || hasCompanies;
    byId('lote-migrar').hidden = !connected || hasCompanies || !legacy;
    byId('lote-painel').hidden = !hasCompanies;
    byId('lote-filtro-campo').hidden = managing;
    byId('lote-gerenciar').hidden = !hasCompanies;
    byId('lote-gerenciar').setAttribute('aria-pressed', String(managing));
    byId('lote-importar').hidden = !connected || hasCompanies;
    if (!hasCompanies) return;
    companiesEl.innerHTML = state.companies.map(company => {
      const data = companyData(company);
      const rows = company.employees.filter(employee => managing || !employee.archived || data.issuedIds.has(employee.id));
      const title = escHtml(company.label);
      return `<article class="lote-company" data-company="${company.id}">
        <div class="lote-company-head">
          <div><h2>${title}</h2><span class="lote-muted">${escHtml(company.cnpj)}</span></div>
          <span data-company-total></span>
          ${managing
            ? '<button type="button" class="lote-btn" data-action="add">Incluir funcionário</button>'
            : `<label><input type="checkbox" data-field="company" aria-label="Selecionar ${title}" ${selected.has(company.id) ? 'checked' : ''}> Incluir empresa</label>`}
        </div>
        <details ${expanded.has(company.id) || managing ? 'open' : ''}>
          <summary></summary>
          <div class="lote-scroll"><table class="lote-table" aria-label="Funcionários de ${title}">
            <thead><tr>${sortHeaders()}</tr></thead>
            <tbody>${rows.map(employee => renderEmployee(employee, data)).join('')}
              <tr data-empty hidden><td colspan="5" class="lote-muted"></td></tr></tbody>
          </table></div>
        </details>
      </article>`;
    }).join('');
    sortVisibleRows();
    renderTotals();
    renderResults();
  }

  function openEditor(company, employee) {
    editing = { company: company.id, employee: employee?.id };
    form.reset();
    byId('lote-editor-titulo').textContent = `${employee ? 'Editar' : 'Incluir'} funcionário · ${company.label}`;
    for (const name of ['code', 'name', 'role', 'start', 'cbo', 'department', 'branch']) {
      form.elements.namedItem(name).value = employee?.[name] || '';
    }
    form.elements.namedItem('salary').value = number(employee?.salary ?? 0);
    form.elements.namedItem('amount').value = number(employee?.amount ?? 0);
    form.elements.namedItem('enabled').checked = employee?.enabled ?? true;
    byId('lote-editor-erro').hidden = true;
    editor.showModal();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const id = editing.employee || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    try {
      const employee = employeeFrom({
        ...fields, salary: cents(fields.salary), amount: cents(fields.amount), enabled: fields.enabled === 'on'
      }, id);
      if (!await update(next => {
        const company = next.companies.find(item => item.id === editing.company);
        if (company.employees.some(row => row.code === employee.code && row.id !== id)) {
          throw new Error('Já existe um funcionário com esse código nesta empresa.');
        }
        const existing = company.employees.find(row => row.id === id);
        if (existing) Object.assign(existing, employee);
        else company.employees.push(employee);
      })) return;
      editor.close();
      render();
      status('Cadastro do funcionário salvo.');
    } catch (error) {
      const text = byId('lote-editor-erro');
      text.textContent = error.message;
      text.hidden = false;
    }
  });

  companiesEl.addEventListener('toggle', event => {
    if (event.target.tagName !== 'DETAILS' || managing) return;
    const id = event.target.closest('[data-company]').dataset.company;
    if (event.target.open) expanded.add(id);
    else expanded.delete(id);
  }, true);

  companiesEl.addEventListener('change', async event => {
    const input = event.target;
    if (!input.dataset.field) return;
    const companyId = input.closest('[data-company]').dataset.company;
    if (input.dataset.field === 'company') {
      if (input.checked) selected.add(companyId);
      else selected.delete(companyId);
      const invalid = renderTotals();
      renderResults();
      status(invalid ? 'Informe um valor maior que zero para os funcionários marcados.' : '', invalid);
      return;
    }
    const employeeId = input.closest('[data-employee]').dataset.employee;
    try {
      if (!validMonth(month.value)) throw new Error('Selecione uma competência válida.');
      const value = input.dataset.field === 'amount' ? cents(input.value) : input.checked;
      if (value === null) throw new Error('Informe um valor válido, como 300,00.');
      if (!await update(next => {
        const byCompany = (next.periods[month.value] ||= {});
        const overrides = (byCompany[companyId] ||= {});
        const override = (overrides[employeeId] ||= {});
        override[input.dataset.field] = value;
      })) return;
      if (input.dataset.field === 'amount') {
        input.value = number(value);
        const override = state.periods[month.value][companyId][employeeId];
        if (override.include === undefined) input.closest('tr').querySelector('[data-field=include]').checked = value > 0;
      }
      const row = input.closest('tr');
      row.dataset.value = state.periods[month.value][companyId][employeeId].amount ??
        state.companies.find(company => company.id === companyId).employees.find(employee => employee.id === employeeId).amount;
      row.dataset.actionOrder = Number(row.querySelector('[data-field=include]').checked);
      sortVisibleRows();
      const invalid = renderTotals();
      status(invalid ? 'Informe um valor maior que zero para os funcionários marcados.' : '', invalid);
    } catch (error) {
      render();
      status(error.message, true);
    }
  });

  companiesEl.addEventListener('click', async event => {
    const sorter = event.target.closest('[data-sort]');
    if (sorter) {
      const key = sorter.dataset.sort;
      sort = { key, direction: sort.key === key ? -sort.direction : 1 };
      sortVisibleRows();
      return;
    }
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const company = state.companies.find(row => row.id === button.closest('[data-company]').dataset.company);
    const employee = company.employees.find(row => row.id === button.closest('[data-employee]')?.dataset.employee);
    const action = button.dataset.action;
    if (action === 'add' || action === 'edit') return openEditor(company, employee);
    if (action === 'issue-one') return issue({ companyId: company.id, employeeId: employee.id });
    try {
      if (action === 'correct') {
        const issued = companyData(company).issued.employees.find(row => row.id === employee.id);
        const response = window.prompt(`Novo valor para ${issued.name} em ${periodLabel(month.value)} (R$)`, number(issued.amount));
        if (response === null) return;
        const amount = cents(response);
        if (amount === null || amount === 0) throw new Error('Informe um valor maior que zero.');
        if (!await update(next => {
          const saved = next.issued[month.value][company.id].employees.find(row => row.id === employee.id);
          saved.amount = amount;
        })) return;
        status('Valor corrigido. Baixe os dois PDFs atualizados da empresa.');
      } else {
        const wasIssued = Object.values(state.issued).some(period =>
          period[company.id]?.employees.some(row => row.id === employee.id));
        if (action === 'delete' && !window.confirm(wasIssued
          ? `Arquivar ${employee.name}? Os recibos emitidos continuarão no Histórico.`
          : `Excluir ${employee.name} do cadastro?`)) return;
        if (!await update(next => {
          const registered = next.companies.find(row => row.id === company.id);
          const index = registered.employees.findIndex(row => row.id === employee.id);
          const row = registered.employees[index];
          if (action === 'toggle') {
            row.enabled = row.archived || !row.enabled;
            row.archived = false;
          } else if (wasIssued) {
            row.archived = true;
            row.enabled = false;
          } else {
            registered.employees.splice(index, 1);
          }
        })) return;
        status('Cadastro atualizado.');
      }
      render();
    } catch (error) {
      status(error.message, true);
    }
  });

  function makeReceipt(employee, batch, competence) {
    const [year, monthNumber] = competence.split('-').map(Number);
    const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
      .format(new Date(year, monthNumber - 1, 1));
    const amount = employee.amount / 100;
    return {
      emp: batch.name, cnpj: batch.cnpj, func: employee.name, cargo: employee.role,
      comp: label[0].toUpperCase() + label.slice(1),
      folha: 'Adiantamento', tipo: 'Mensalista', admissao: formatDateBRFromInput(employee.start),
      identificacaoMensal: {
        codigo: employee.code, cbo: employee.cbo, departamento: employee.department, filial: employee.branch
      },
      sal: employee.salary / 100, totVenc: amount, totDesc: 0, liq: amount,
      encs: { inss: false, fgts: false, irrf: false },
      verbas: [{ cod: '980', desc: 'ADIANTAMENTO SALARIAL', tipo: 'venc', venc: amount }]
    };
  }

  function receiptPdf(batch, competence) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
    batch.employees.forEach((employee, index) => {
      if (index > 0) doc.addPage();
      const receipt = makeReceipt(employee, batch, competence);
      criarPDFReciboVetorial(receipt, obterRubricasRecibo(receipt, true).rowsData, doc);
    });
    return doc;
  }

  function summaryPdf(batch, competence) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
    doc.setProperties({ title: 'Relação de Líquidos' });
    const pageSize = 32;
    const pages = Math.ceil(batch.employees.length / pageSize);
    for (let i = 0; i < pages; i += 1) {
      if (i) doc.addPage();
      doc.setFont('helvetica', 'bold').setFontSize(16).text('Relação de Líquidos', 14, 21);
      doc.setFontSize(10).text(batch.name, 14, 30, { maxWidth: 182 });
      doc.setFont('helvetica', 'normal').text(`CNPJ ${batch.cnpj}   |   Adiantamento salarial   |   ${periodLabel(competence)}`, 14, 42);
      doc.setFillColor(239, 240, 243).rect(14, 49, 182, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.text('Código', 17, 54);
      doc.text('Funcionário', 44, 54);
      doc.text('Valor líquido', 193, 54, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      const rows = batch.employees.slice(i * pageSize, (i + 1) * pageSize);
      rows.forEach((employee, index) => {
        const y = 62 + index * 6;
        for (const [value, x, width, align] of [
          [employee.code, 17, 24, 'left'], [employee.name, 44, 112, 'left'],
          [brl(employee.amount), 193, 33, 'right']
        ]) {
          doc.setFontSize(9);
          const measured = doc.getTextWidth(value);
          if (measured > width) doc.setFontSize(9 * width / measured);
          doc.text(value, x, y, { align });
        }
        doc.setDrawColor(218, 221, 229).line(14, y + 2, 196, y + 2);
      });
      if (i === pages - 1) {
        const total = batch.employees.reduce((sum, employee) => sum + employee.amount, 0);
        const y = 66 + rows.length * 6;
        doc.setFont('helvetica', 'bold').setFontSize(10);
        doc.text(`Total · ${batch.employees.length} recibo(s)`, 17, y);
        doc.text(brl(total), 193, y, { align: 'right' });
      }
      doc.setFont('helvetica', 'normal').setFontSize(8).text(`${i + 1} / ${pages}`, 196, 282, { align: 'right' });
    }
    return doc;
  }

  async function issue(individual) {
    if (!validMonth(month.value) || (!individual && renderTotals())) return;
    const competence = month.value;
    try {
      if (!jsPDF) throw new Error('O gerador de PDFs não foi carregado. Atualize a página.');
      let count = 0;
      const filesByCompany = new Map();
      let individualFile;
      if (!await update(next => {
        const batches = (next.issued[competence] ||= {});
        for (const company of next.companies.filter(row => individual
          ? row.id === individual.companyId : selected.has(row.id))) {
          const data = companyData(company, next);
          let pending = data.pending;
          if (individual) {
            const row = company.employees.find(employee => employee.id === individual.employeeId);
            const amount = data.overrides[individual.employeeId]?.amount ?? row?.amount;
            if (!row?.enabled || row.archived || data.issuedIds.has(row.id) || !(amount > 0)) {
              throw new Error('Informe um valor maior que zero para emitir este recibo.');
            }
            pending = [{ ...row, amount, include: true }];
          }
          if (!pending.length) continue;
          const batch = (batches[company.id] ||= {
            label: company.label, name: company.name, cnpj: company.cnpj, employees: []
          });
          batch.employees.push(...pending);
          const files = Object.fromEntries(['receipts', 'summary'].map(kind =>
            [kind, buildDocument(batch, competence, kind)]));
          filesByCompany.set(company.id, files);
          if (individual) {
            individualFile = buildDocument({ ...batch, employees: pending }, competence, 'receipts');
            individualFile.name = individualFile.name.replace(/^Recibos/, 'Recibo individual');
          }
          count += pending.length;
        }
      })) return;
      for (const [id, files] of filesByCompany) {
        generatedFiles.set(state.issued[competence][id], files);
      }
      render();
      status(count ? `${count} recibo(s) emitido(s). Os PDFs estão disponíveis abaixo e no Histórico.` :
        'Os recibos desta competência já foram emitidos.');
      if (individualFile) saveBlob(new Blob([individualFile.bytes], { type: 'application/pdf' }), individualFile.name);
    } catch (error) {
      status(error.message, true);
    }
  }

  async function clearIssuance() {
    const competence = month.value;
    if (!validMonth(competence) || managing) return;
    const rows = downloadRows(competence, id => selected.has(id));
    if (!rows.length) return;

    const labels = rows.map(([, batch]) => batch.label).join(', ');
    const confirmed = window.confirm(
      `Limpar a emissão de ${periodLabel(competence)} para ${labels}?\n\n` +
      'Os documentos dessas empresas serão retirados do Histórico deste mês. ' +
      'Os cadastros e os ajustes de emissão do mês serão mantidos para gerar os recibos novamente.'
    );
    if (!confirmed) return;

    try {
      if (!await update(next => {
        const batches = next.issued[competence];
        if (!batches) return;
        for (const [id] of rows) delete batches[id];
        if (!Object.keys(batches).length) delete next.issued[competence];
      })) return;
      view.value = 'pending';
      render();
      status(`Emissão de ${periodLabel(competence)} limpa para ${labels}. Confira os valores e gere novamente.`);
      const generate = byId('lote-gerar');
      (generate.disabled ? view : generate).focus({ preventScroll: true });
    } catch (error) {
      status(error.message, true);
    }
  }

  function downloadRows(competence, filter = () => true) {
    return Object.entries(state?.issued[competence] || {}).filter(([id]) => filter(id));
  }

  function downloadPanel(competence, rows, title) {
    return `<div class="lote-company-head lote-results-title">
      <h2>${title}</h2>
      <button type="button" class="lote-btn" data-download="zip" data-month="${competence}">Baixar todos (ZIP)</button>
    </div>${rows.map(([id, batch]) => `<div class="lote-download">
      <div><strong>${escHtml(batch.label)}</strong> <span class="lote-muted">${batch.employees.length} recibo(s)</span></div>
      <div class="lote-actions">
        <button type="button" class="lote-btn" data-download="receipts" data-month="${competence}" data-id="${id}">Recibos</button>
        <button type="button" class="lote-btn" data-download="summary" data-month="${competence}" data-id="${id}">Relação de Líquidos</button>
      </div>
      <details style="flex-basis:100%">
        <summary>Baixar recibos selecionados</summary>
        <div class="lote-actions">
          ${batch.employees.map(employee => `<label>
            <input type="checkbox" value="${escHtml(employee.id)}"> ${escHtml(employee.name)}
          </label>`).join('')}
        </div>
        <button type="button" class="lote-btn" data-download="subset" data-month="${competence}" data-id="${id}">Baixar selecionados (PDF)</button>
      </details>
    </div>`).join('')}`;
  }

  function renderResults() {
    const rows = downloadRows(month.value, id => selected.has(id));
    resultsEl.hidden = rows.length === 0;
    resultsEl.innerHTML = rows.length ? downloadPanel(month.value, rows, 'Documentos emitidos') : '';
  }

  function renderHistory() {
    const periods = Object.keys((!reportError && state?.issued) || {}).sort().reverse().filter(key => downloadRows(key).length);
    historyEl.hidden = !periods.length;
    historyEl.innerHTML = periods.length ? `<h2>Adiantamentos em lote</h2>${periods.map(key => `
      <details class="lote-download"><summary>${periodLabel(key)} · ${downloadRows(key).length} empresa(s)</summary>
      ${downloadPanel(key, downloadRows(key), 'Documentos da competência')}</details>`).join('')}` : '';
  }

  function documentFile(batch, competence, kind) {
    return generatedFiles.get(batch)?.[kind] || buildDocument(batch, competence, kind);
  }

  function buildDocument(batch, competence, kind) {
    const period = periodLabel(competence).replace('/', '-');
    const company = batch.label.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-');
    const title = kind === 'receipts' ? 'Recibos' : 'Relação de Líquidos';
    const doc = kind === 'receipts' ? receiptPdf(batch, competence) : summaryPdf(batch, competence);
    return { name: `${title} - ${company} - ${period}.pdf`, bytes: new Uint8Array(doc.output('arraybuffer')) };
  }

  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // PDF streams are already compressed. Store them as UTF-8 ZIP entries.
  function zipPdfs(files) {
    const encoder = new TextEncoder();
    const localParts = [];
    const directoryParts = [];
    let offset = 0;
    let directoryLength = 0;
    for (const { name, bytes } of files) {
      const filename = encoder.encode(name);
      let crc = 0xffffffff;
      for (const byte of bytes) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
      }
      crc ^= 0xffffffff;

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, bytes.length, true);
      local.setUint32(22, bytes.length, true);
      local.setUint16(26, filename.length, true);
      localParts.push(local.buffer, filename, bytes);

      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      new Uint8Array(entry.buffer, 8, 22).set(new Uint8Array(local.buffer, 6, 22));
      entry.setUint32(42, offset, true);
      directoryParts.push(entry.buffer, filename);
      offset += local.byteLength + filename.length + bytes.length;
      directoryLength += entry.byteLength + filename.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, directoryLength, true);
    end.setUint32(16, offset, true);
    return new Blob([...localParts, ...directoryParts, end.buffer], { type: 'application/zip' });
  }

  function download(event) {
    const button = event.target.closest('[data-download]');
    if (!button || !state || !currentUser) return;
    const { month: competence, id, download: kind } = button.dataset;
    try {
      if (kind === 'zip') {
        const rows = downloadRows(competence, companyId =>
          event.currentTarget === historyEl || selected.has(companyId));
        const files = rows.flatMap(([, batch]) =>
          ['receipts', 'summary'].map(type => documentFile(batch, competence, type)));
        saveBlob(zipPdfs(files), `Adiantamentos-${periodLabel(competence).replace('/', '-')}.zip`);
      } else if (kind === 'subset') {
        const checked = button.closest('details').querySelectorAll('input:checked');
        const ids = new Set([...checked].map(input => input.value));
        if (!ids.size) return toast('Selecione pelo menos um funcionário.', 'err');
        const batch = state.issued[competence][id];
        const employees = batch.employees.filter(employee => ids.has(String(employee.id)));
        if (!employees.length) return;
        const file = buildDocument({ ...batch, employees }, competence, 'receipts');
        saveBlob(new Blob([file.bytes], { type: 'application/pdf' }), file.name.replace(/^Recibos/, 'Recibos selecionados'));
      } else {
        const file = documentFile(state.issued[competence][id], competence, kind);
        saveBlob(new Blob([file.bytes], { type: 'application/pdf' }), file.name);
      }
    } catch (error) {
      console.error(error);
      toast('Não foi possível gerar os PDFs deste lote.', 'err');
    }
  }

  nav.addEventListener('click', open);
  byId('lote-atualizar').addEventListener('click', () => refresh());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !page.hidden && !editor.open &&
      !page.contains(document.activeElement)) refresh();
  });
  byId('lote-migrar').addEventListener('click', migrateLocal);
  byId('lote-importar').addEventListener('click', () => byId('lote-arquivo').click());
  byId('lote-arquivo').addEventListener('change', event => importFile(event.target.files[0]));
  byId('lote-gerenciar').addEventListener('click', () => {
    managing = !managing;
    render();
  });
  byId('lote-editor-cancelar').addEventListener('click', () => editor.close());
  byId('lote-gerar').addEventListener('click', () => issue());
  byId('lote-limpar').addEventListener('click', clearIssuance);
  month.addEventListener('change', () => { status(''); render(); });
  view.addEventListener('change', renderTotals);
  resultsEl.addEventListener('click', download);
  historyEl.addEventListener('click', download);
  window.adiantamentosEmLote = {
    fechar: close, ativarSessao: activate, encerrarSessao: endSession, mostrarHistorico: () => { activate(); refresh({ history: true }); }
  };
})();
