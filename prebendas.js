(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const page = byId('pg-prebendas');
  const nav = byId('btn-prebendas');
  const month = byId('prebendas-mes');
  const form = byId('prebendas-form');
  const editor = byId('prebendas-editor');
  const list = byId('prebendas-lista');
  const selectAll = byId('prebendas-selecionar');
  const path = 'adiantamentos_lote?id=eq.1&select=dados,versao';
  const screens = ['pg-main', 'pg-hist', 'pg-config', 'pg-empresas', 'pg-feriados', 'pg-senha', 'pg-admin'];
  const paymentMethods = { transferencia: 'Transferência bancária', pix: 'PIX', especie: 'Espécie' };
  const textFields = ['code', 'cpf', 'pis', 'name', 'notes', 'gps', 'information', 'details'];
  const amountFields = ['amount', 'extra', 'gpsAmount'];
  const selected = new Set();
  const overrides = new Map();
  const invalidAmounts = new Map();
  const money = cents => cents === null ? '—' : fmtBRL(cents / 100);
  const decimal = cents => cents === null ? '' : (cents / 100).toFixed(2).replace('.', ',');
  const period = value => value.split('-').reverse().join('/');
  const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
  const canOpen = () => String(currentUser?.email || '').trim().toLowerCase() === 'rh@jaguarcontabilidade.com.br';
  let session = 0;
  let remote = null;
  let busy = false;
  let editing = null;

  function status(message, error = false) {
    const target = byId('prebendas-status');
    target.textContent = message;
    target.hidden = !message;
    target.dataset.error = error;
  }

  function data() {
    return remote?.dados.prebendas ?? { recipients: [], issued: {} };
  }

  function setBusy(value) {
    busy = value;
    page.setAttribute('aria-busy', String(value));
    byId('prebendas-painel').inert = value;
    for (const id of ['prebendas-atualizar', 'prebendas-importar', 'prebendas-adicionar']) byId(id).disabled = value;
    form.querySelector('[type=submit]').disabled = value;
  }

  function accept(rows) {
    const row = rows?.[0];
    if (!row?.dados || !Number.isSafeInteger(row.versao)) {
      throw new Error('A base de prebendas está indisponível para esta conta.');
    }
    remote = row;
  }

  async function reload() {
    if (!canOpen() || busy) return;
    const activeSession = session;
    setBusy(true);
    status('Carregando cadastros e recibos…');
    try {
      const rows = await sbFetch(path);
      if (activeSession !== session) return;
      accept(rows);
      status('');
    } catch {
      if (activeSession !== session) return;
      remote = null;
      status('Não foi possível carregar os dados da conta de RH. Atualize os dados para tentar novamente.', true);
    } finally {
      if (activeSession === session) {
        setBusy(false);
        render();
      }
    }
  }

  async function save(change) {
    if (!remote || busy || !canOpen()) throw new Error('Atualize os dados para continuar.');
    const activeSession = session;
    const dados = structuredClone(remote.dados);
    dados.prebendas ??= { recipients: [], issued: {} };
    change(dados.prebendas);
    setBusy(true);
    try {
      const rows = await sbFetch(`${path}&versao=eq.${remote.versao}`, {
        method: 'PATCH', prefer: 'return=representation', body: JSON.stringify({ dados })
      });
      if (activeSession !== session) return false;
      if (!rows?.length) {
        const latest = await sbFetch(path);
        if (activeSession !== session) return false;
        accept(latest);
        render();
        throw new Error('Outro computador atualizou a base. Confira os dados recarregados e repita a operação.');
      }
      accept(rows);
      return true;
    } finally {
      if (activeSession === session) setBusy(false);
    }
  }

  function activate() {
    nav.hidden = !canOpen();
  }

  function close() {
    page.hidden = true;
    nav.removeAttribute('aria-current');
    if (editor.open) editor.close();
  }

  function logout() {
    session++;
    close();
    nav.hidden = true;
    remote = null;
    setBusy(false);
    selected.clear();
    overrides.clear();
    invalidAmounts.clear();
    form.reset();
    list.replaceChildren();
    month.value = '';
    byId('prebendas-pagamento').value = '';
    byId('prebendas-forma').value = '';
    status('');
  }

  function open() {
    if (!canOpen()) return;
    window.adiantamentosEmLote?.fechar();
    screens.forEach(id => { byId(id).style.display = 'none'; });
    if (!month.value) {
      const today = new Date();
      month.value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    }
    page.hidden = false;
    nav.setAttribute('aria-current', 'page');
    byId('prebendas-titulo').focus({ preventScroll: true });
    window.scrollTo(0, 0);
    reload();
  }

  function readCents(raw, optional = false) {
    const value = String(raw ?? '').trim();
    if (optional && !value) return null;
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) {
      throw new Error('Informe os valores em reais, como 2.181,90.');
    }
    return checkCents(Math.round(Number(value.replace(/\./g, '').replace(',', '.')) * 100));
  }

  function checkCents(value, optional = false) {
    if (optional && value === null) return null;
    if (!Number.isSafeInteger(value) || value < 0 || value > 99999999999) throw new Error('Há um valor monetário inválido.');
    return value;
  }

  function recipient(fields, id) {
    const row = { id };
    for (const key of textFields) row[key] = String(fields[key] ?? '').trim();
    for (const key of amountFields) row[key] = checkCents(fields[key], key !== 'amount');
    if (!row.name || row.name.length > 140) throw new Error('Informe o nome do recebedor com até 140 caracteres.');
    return row;
  }

  async function importFile(file) {
    if (!file) return;
    const activeSession = session;
    try {
      const input = JSON.parse(await file.text());
      if (activeSession !== session) return;
      if (input.version !== 1 || !Array.isArray(input.recipients) || !input.recipients.length) {
        throw new Error('Selecione o arquivo de cadastro de prebendas.');
      }
      const ids = new Set();
      const recipients = input.recipients.map(item => {
        const id = String(item.id || '');
        if (!/^[a-zA-Z0-9-]+$/.test(id) || ids.has(id)) throw new Error('Há identificadores inválidos ou repetidos no cadastro.');
        ids.add(id);
        return recipient(item, id);
      });
      if (!await save(next => {
        if (next.recipients.length) throw new Error('O cadastro já tem recebedores. Use Editar cadastro para ajustar os dados.');
        next.recipients = recipients;
      })) return;
      render();
      status(`Cadastro importado com ${recipients.length} recebedores. Selecione a competência e quem deve receber.`);
    } catch (error) {
      if (activeSession === session) status(error.message, true);
    } finally {
      byId('prebendas-arquivo').value = '';
    }
  }

  function batch() { return data().issued[month.value] || []; }
  function amount(row) { return overrides.get(row.id) ?? row.amount; }

  function available() {
    const issued = new Set(batch().map(item => item.id));
    return data().recipients.filter(row => !issued.has(row.id) && amount(row) > 0);
  }

  function totals() {
    const active = available();
    const current = active.filter(row => selected.has(row.id));
    const total = current.reduce((sum, row) => sum + amount(row), 0);
    byId('prebendas-totais').textContent = `${current.length} selecionado(s) · ${money(total)}`;
    byId('prebendas-gerar').disabled = !validMonth(month.value) || !current.length ||
      [...selected].some(id => invalidAmounts.has(id));
    selectAll.checked = active.length > 0 && current.length === active.length;
    selectAll.indeterminate = current.length > 0 && !selectAll.checked;
    selectAll.disabled = active.length === 0;
  }

  function render() {
    const hasRemote = Boolean(remote);
    const { recipients } = data();
    const issued = new Map(batch().map(item => [item.id, item]));
    byId('prebendas-painel').hidden = !hasRemote;
    byId('prebendas-importar').hidden = !hasRemote || recipients.length > 0;
    byId('prebendas-adicionar').hidden = !hasRemote;
    if (!hasRemote) return;
    list.innerHTML = recipients.map(row => {
      const previous = issued.get(row.id);
      const name = escHtml(previous?.name ?? row.name);
      const cpf = escHtml(previous?.cpf ?? row.cpf);
      const value = amount(row);
      return `<tr data-employee="${escHtml(row.id)}"><td>${escHtml(row.code) || '—'}</td>
        <td>${name}</td><td>${cpf || '<span class="lote-muted">Em branco</span>'}</td>
        <td>${previous ? money(previous.amount) : `<input type="text" inputmode="decimal" data-value aria-label="Valor de ${name}" value="${escHtml(invalidAmounts.get(row.id) ?? decimal(value))}" aria-invalid="${invalidAmounts.has(row.id)}">`}</td>
        <td>${money(row.extra)}</td><td>${escHtml(row.gps) || '—'}${row.gpsAmount === null ? '' : ` · ${money(row.gpsAmount)}`}</td>
        <td>${previous ? 'Emitido' : `<input type="checkbox" data-select aria-label="Emitir para ${name}" ${value && selected.has(row.id) ? 'checked' : ''} ${value ? '' : 'disabled'}>`}</td>
        <td><div class="lote-actions">
          <button class="lote-btn" type="button" data-edit>Editar cadastro</button>
          ${previous ? '<button class="lote-btn" type="button" data-download>Baixar</button>' : ''}
        </div></td></tr>`;
    }).join('') || '<tr><td colspan="8">Importe o cadastro privado ou inclua um recebedor.</td></tr>';
    byId('prebendas-historico').hidden = issued.size === 0;
    byId('prebendas-historico-titulo').textContent = `Emitidos em ${period(month.value)} · ${issued.size} recibo(s)`;
    totals();
  }

  function edit(row) {
    editing = row?.id || null;
    byId('prebendas-editor-titulo').textContent = row ? 'Editar recebedor' : 'Incluir recebedor';
    for (const key of textFields) form.elements[key].value = row?.[key] || '';
    for (const key of amountFields) form.elements[key].value = decimal(row?.[key] ?? null);
    byId('prebendas-editor-erro').hidden = true;
    editor.showModal();
  }

  function receiptDocument(rows, competence) {
    if (!jsPDF) throw new Error('O gerador de PDF não foi carregado. Atualize a página.');
    const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true, putOnlyUsedFonts: true });
    doc.setProperties({ title: 'Recibo de Prebenda Pastoral' });
    const [year, mon] = competence.split('-').map(Number);
    const lastDay = new Date(year, mon, 0).getDate();
    const printDate = value => value ? value.split('-').reverse().join('/') : '____ / ____ / ______';

    rows.forEach((row, index) => {
      if (index) doc.addPage();
      doc.setFont('helvetica', 'bold').setFontSize(12);
      doc.text('RECIBO DE PREBENDA PASTORAL', 105, 25, { align: 'center' });
      doc.setFont('helvetica', 'normal').setLineHeightFactor(1.3);
      const left = 20;
      doc.text('Igreja Evangélica Assembleia de Deus', left, 42);
      doc.text('CNPJ: 75.659.938/0001-17', left, 51);
      doc.text('Endereço: Rua do Expedicionário, s/nº, Centro, Jaguariaíva- Pr.', left, 60);

      let y = 77;
      const paragraph = (value, gap = 5) => {
        const lines = doc.splitTextToSize(value, 170);
        doc.text(lines, left, y);
        y += lines.length * 5.5 + gap;
      };
      const paragraphWithBold = (before, bold, after = '', gap = 5) => {
        let x = left;
        let space = '';
        for (const [style, phrase] of [['normal', before], ['bold', bold], ['normal', after]]) {
          doc.setFont('helvetica', style);
          for (const word of phrase.split(/( +)/).filter(Boolean)) {
            if (word.startsWith(' ')) {
              space = ' ';
              continue;
            }
            let text = (x === left ? '' : space) + word;
            if (x + doc.getTextWidth(text) > left + 170 && x !== left) {
              x = left;
              y += 5.5;
              text = word;
            }
            doc.text(text, x, y);
            x += doc.getTextWidth(text);
            space = '';
          }
        }
        doc.setFont('helvetica', 'normal');
        y += 5.5 + gap;
      };
      paragraphWithBold('Recebedor (Pastor/Ministro): ', row.name, '', 1);
      paragraphWithBold('CPF: ', row.cpf || '____________________', '', 8);
      paragraphWithBold('Declaro, para os devidos fins, que recebi da igreja acima identificada, nesta data, a quantia de ',
        money(row.amount).replace(/ /g, '\u00a0'),
        ', referente à PREBENDA PASTORAL, destinada ao sustento ministerial, conforme os princípios religiosos e estatutários da instituição.');
      paragraph('A presente prebenda não possui natureza salarial, não caracteriza vínculo empregatício, não gera encargos trabalhistas, tampouco se submete às regras da Consolidação das Leis do Trabalho – CLT, tratando-se de auxílio de caráter religioso, vocacional e ministerial.');
      paragraph('O recebedor declara, ainda, estar ciente de suas responsabilidades quanto à declaração e recolhimento de tributos pessoais, quando aplicável, especialmente INSS (como contribuinte individual) e Imposto de Renda Pessoa Física, nos termos da legislação vigente.');
      paragraphWithBold('Competência: ', period(competence), '', 1);
      paragraph(`Data do pagamento: ${printDate(row.paymentDate)}`, 1);
      doc.text('Forma de pagamento:', left, y);
      let x = 67;
      for (const [key, label] of Object.entries(paymentMethods)) {
        doc.rect(x, y - 3.1, 3, 3);
        if (key === row.method) {
          doc.line(x + .5, y - 1.5, x + 1.3, y - .6);
          doc.line(x + 1.3, y - .6, x + 2.6, y - 2.7);
        }
        doc.text(label, x + 4.5, y);
        x += doc.getTextWidth(label) + 9;
      }
      y += 15;
      paragraph(`Local e data: Jaguariaíva-Pr, ${lastDay}/${period(competence)}`, 9);
      doc.text('Assinatura do recebedor:', left, y);
      doc.line(75, y + .8, 190, y + .8);
      doc.text('Nome legível:', left, y + 10);
      doc.line(51, y + 10.8, 190, y + 10.8);
    });
    return doc;
  }

  const filename = competence => `Recibos-Prebenda-${competence}.pdf`;

  async function issue() {
    const competence = month.value;
    if (!validMonth(competence)) return status('Selecione uma competência válida.', true);
    const payment = byId('prebendas-pagamento');
    if (!payment.reportValidity()) return;
    const rows = available().filter(row => selected.has(row.id)).map(row => ({
      id: row.id, name: row.name, cpf: row.cpf, amount: amount(row),
      paymentDate: payment.value, method: byId('prebendas-forma').value
    }));
    if (!rows.length || [...selected].some(id => invalidAmounts.has(id))) return;
    try {
      const doc = receiptDocument(rows, competence);
      if (!await save(next => {
        (next.issued[competence] ??= []).push(...rows);
      })) return;
      rows.forEach(row => selected.delete(row.id));
      render();
      status(`${rows.length} recibo(s) salvo(s) na competência ${period(competence)}.`);
      doc.save(filename(competence));
    } catch (error) {
      status(error.message, true);
    }
  }

  list.addEventListener('change', event => {
    const input = event.target;
    const id = input.closest('tr')?.dataset.employee;
    if (input.hasAttribute('data-select')) {
      if (input.checked) selected.add(id);
      else selected.delete(id);
    }
    if (input.hasAttribute('data-value')) {
      try {
        const value = readCents(input.value);
        overrides.set(id, value);
        invalidAmounts.delete(id);
        input.setAttribute('aria-invalid', 'false');
        input.value = decimal(value);
        const checkbox = input.closest('tr').querySelector('[data-select]');
        if (!value) selected.delete(id);
        checkbox.disabled = !value;
        checkbox.checked = selected.has(id);
        status('');
      } catch (error) {
        invalidAmounts.set(id, input.value);
        input.setAttribute('aria-invalid', 'true');
        status(error.message, true);
      }
    }
    totals();
  });

  list.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const id = button.closest('tr').dataset.employee;
    if (button.hasAttribute('data-edit')) edit(data().recipients.find(item => item.id === id));
    if (button.hasAttribute('data-download')) download(batch().filter(row => row.id === id));
  });

  function download(rows) {
    if (!rows.length) return;
    try {
      receiptDocument(rows, month.value).save(filename(month.value));
    } catch (error) {
      status(error.message, true);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(form));
    const id = editing || 'manual-' + [...crypto.getRandomValues(new Uint32Array(4))].join('-');
    const errorEl = byId('prebendas-editor-erro');
    try {
      for (const key of amountFields) fields[key] = readCents(fields[key], key !== 'amount');
      const row = recipient(fields, id);
      if (!await save(next => {
        const index = next.recipients.findIndex(item => item.id === id);
        if (index < 0) next.recipients.push(row);
        else next.recipients[index] = row;
      })) return;
      overrides.delete(id);
      invalidAmounts.delete(id);
      editor.close();
      render();
      status('Cadastro salvo.');
    } catch (error) {
      errorEl.textContent = error.message;
      errorEl.hidden = false;
    }
  });

  selectAll.addEventListener('change', () => {
    selected.clear();
    if (selectAll.checked) available().forEach(row => selected.add(row.id));
    render();
  });
  month.addEventListener('change', () => {
    selected.clear();
    overrides.clear();
    invalidAmounts.clear();
    status('');
    render();
  });
  nav.addEventListener('click', open);
  byId('prebendas-atualizar').addEventListener('click', reload);
  byId('prebendas-importar').addEventListener('click', () => byId('prebendas-arquivo').click());
  byId('prebendas-arquivo').addEventListener('change', event => importFile(event.target.files[0]));
  byId('prebendas-adicionar').addEventListener('click', () => edit());
  byId('prebendas-cancelar').addEventListener('click', () => editor.close());
  byId('prebendas-gerar').addEventListener('click', issue);
  byId('prebendas-baixar').addEventListener('click', () => download(batch()));
  window.recibosPrebenda = { ativarSessao: activate, encerrarSessao: logout, fechar: close };
})();
