// Declaração: the checklist before submitting, title and broker settings, then the annex lines ready to copy (anexo J 9.2 A, 8 A and 11;
// anexo G 9; crypto in anexo J 9.4 A or G 18, and the exempt part in anexo G1 7).
import { yearOf } from './model.js';
import { yearOfDividend, countryName, creditable } from './dividends.js';
import { yearOfCrypto, cryptoLines, isExempt, cryptoAnnex } from './crypto.js';
import { KINDS, DIVIDEND_CODE, countryCode, titleInfo, toTsv } from './annex.js';
import { $, esc, state, save, view, brokers, toast } from './state.js';
import { checklist } from './checklist.js';
import { cryptoGrouping } from './crypto-view.js';
import { GROUPINGS } from './crypto.js';

let rerender = () => {};
export function initDeclaration(renderAll) { rerender = renderAll; }

const plain = (cents) => (cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','));
const ymd = (iso) => (iso ? iso.split('-').map(Number) : ['', '', '']);
const withCode = (alpha2) => (alpha2 ? `${countryName(alpha2)} (${countryCode(alpha2) || alpha2})` : '<span class="mv-missing">em falta</span>');

const brokerCountry = (name) => (state.brokerCountry || {})[name] || '';

export function renderDeclaration() {
  const { year } = view;
  $('#decl-year').textContent = year;
  const sales = state.sales.filter((s) => yearOf(s) === year).sort((a, b) => a.sellDate.localeCompare(b.sellDate));
  const divs = state.dividends.filter((d) => yearOfDividend(d) === year && d.gross != null);
  const crypto = (state.crypto || []).filter((l) => yearOfCrypto(l) === year);
  const any = sales.length || divs.length || crypto.length;
  $('#decl-empty').hidden = Boolean(any);
  $('#decl-content').hidden = !any;
  if (!any) return;
  const b = brokers();
  renderChecklist(b);
  renderTitles(sales);
  renderBrokers(sales, b);
  renderJ92(sales.filter((s) => b[s.broker] === 'J'));
  renderG9(sales.filter((s) => b[s.broker] === 'G'));
  renderJ8(divs);
  renderCrypto(crypto);
  renderAccounts(b);
  const unset = [...new Set(sales.filter((s) => !b[s.broker]).map((s) => s.broker || 'sem corretora'))];
  $('#decl-unset').hidden = !unset.length;
  $('#decl-unset').textContent = unset.length ? `Falta escolher o anexo de: ${unset.join(', ')}. As vendas dessas corretoras não aparecem abaixo.` : '';
}

// ── Before submitting ─────────────────────────────────────

const TAGS = { error: 'Falta', warn: 'Atenção', ok: 'OK', info: 'Nota' };
const TAB_NAMES = { vendas: 'Vendas', dividendos: 'Dividendos', cripto: 'Cripto', simulador: 'Simulador' };

function renderChecklist(b) {
  const groups = checklist(state, view.year, b);
  $('#decl-check').innerHTML = groups.map((g) => `
    <div class="mv-check-group">
      <h4 class="mv-sublabel">${esc(g.title)}</h4>
      <ul class="mv-problem-list">${g.items.map((it) => `
        <li class="mv-problem is-${it.level}">
          <span class="mv-problem-tag">${TAGS[it.level]}</span>
          <span>${esc(it.text)}</span>
          ${it.tab ? `<a class="mv-link" href="?ano=${view.year}&amp;vista=${it.tab}" data-tab="${it.tab}">Ir para ${TAB_NAMES[it.tab]}</a>` : ''}
          ${it.anchor ? `<a class="mv-link" href="#${it.anchor}">Ver</a>` : ''}
        </li>`).join('')}</ul>
    </div>`).join('');
}

// ── Settings ──────────────────────────────────────────────

function renderTitles(sales) {
  const symbols = [...new Set(sales.map((s) => s.symbol))].sort((a, c) => a.localeCompare(c, 'pt'));
  const isinFromSales = (sym) => sales.find((s) => s.symbol === sym && s.isin)?.isin || '';
  $('#decl-titles').innerHTML = `
    <caption class="mv-visually-hidden">Títulos vendidos em ${view.year}</caption>
    <thead><tr><th scope="col">Título</th><th scope="col">ISIN</th><th scope="col">Tipo</th><th scope="col">Código</th><th scope="col">País da fonte</th></tr></thead>
    <tbody>${symbols.map((sym, i) => {
      const t = titleInfo(sym, state.titles, isinFromSales(sym));
      return `<tr>
        <th scope="row">${esc(sym)}</th>
        <td><label class="mv-visually-hidden" for="t-isin-${i}">ISIN de ${esc(sym)}</label><input id="t-isin-${i}" class="mv-input mv-input-sm mv-mono mv-input-isin" data-title="${esc(sym)}" data-field="isin" value="${esc(t.isin)}" maxlength="12" autocomplete="off"></td>
        <td><label class="mv-visually-hidden" for="t-kind-${i}">Tipo de ${esc(sym)}</label><select id="t-kind-${i}" class="mv-input mv-input-sm" data-title="${esc(sym)}" data-field="kind">
          ${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${t.kind === k ? 'selected' : ''}>${v.label}${t.guessed && t.kind === k ? ' (palpite)' : ''}</option>`).join('')}</select>
          ${t.guessed ? `<button type="button" class="mv-link" data-confirm-kind="${esc(sym)}" data-isin="${esc(t.isin)}">Confirmar</button>` : ''}</td>
        <td><label class="mv-visually-hidden" for="t-code-${i}">Código de ${esc(sym)}</label><input id="t-code-${i}" class="mv-input mv-input-sm mv-input-code" data-title="${esc(sym)}" data-field="code" value="${esc(t.code)}" maxlength="4" autocomplete="off"></td>
        <td><label class="mv-visually-hidden" for="t-country-${i}">País da fonte de ${esc(sym)}</label><input id="t-country-${i}" class="mv-input mv-input-sm mv-input-code" data-title="${esc(sym)}" data-field="country" value="${esc(t.country)}" maxlength="2" autocomplete="off" placeholder="US"> <span class="mv-sub mv-inline">${t.country ? esc(countryCode(t.country) || '?') : ''}</span></td>
      </tr>`;
    }).join('')}</tbody>`;
}

function renderBrokers(sales, b) {
  const names = [...new Set(sales.map((s) => s.broker).filter(Boolean))].sort();
  $('#decl-brokers').innerHTML = `
    <caption class="mv-visually-hidden">Corretoras</caption>
    <thead><tr><th scope="col">Corretora</th><th scope="col">Anexo</th><th scope="col">País da contraparte</th></tr></thead>
    <tbody>${names.map((n, i) => `<tr>
      <th scope="row">${esc(n)}</th>
      <td><label class="mv-visually-hidden" for="b-annex-${i}">Anexo para ${esc(n)}</label><select id="b-annex-${i}" class="mv-input mv-input-sm" data-annex="${esc(n)}">
        ${[['', 'Por escolher'], ['G', 'Anexo G (em Portugal)'], ['J', 'Anexo J (no estrangeiro)']].map(([v, l]) => `<option value="${v}" ${b[n] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
      <td><label class="mv-visually-hidden" for="b-country-${i}">País da contraparte para ${esc(n)}</label><input id="b-country-${i}" class="mv-input mv-input-sm mv-input-code" data-broker-country="${esc(n)}" value="${esc(brokerCountry(n))}" maxlength="2" autocomplete="off" placeholder="DE"> <span class="mv-sub mv-inline">${brokerCountry(n) ? esc(`${countryName(brokerCountry(n))} ${countryCode(brokerCountry(n))}`) : ''}</span></td>
    </tr>`).join('')}</tbody>`;
}

// ── Annex tables ──────────────────────────────────────────

let copies = {}; // table id → rows for the clipboard

function salesRows(list) {
  return list.map((s, i) => {
    const t = titleInfo(s.symbol, state.titles, s.isin);
    const [ry, rm, rd] = ymd(s.sellDate);
    const [ay, am, ad] = ymd(s.buyDate);
    return { s, t, line: i + 1, cells: [t.country, t.code, ry, rm, rd, s.sellTotal, ay, am, ad, s.buyTotal, s.fees || 0, 0, brokerCountry(s.broker)] };
  });
}

function renderJ92(list) {
  const rows = salesRows(list);
  $('#decl-j92-card').hidden = !list.length;
  copies['decl-j92'] = rows.map(({ line, cells: [c, code, ry, rm, rd, rv, ay, am, ad, av, fees, tax, cp] }) => [line, countryCode(c), code, ry, rm, rd, plain(rv), ay, am, ad, plain(av), plain(fees), plain(tax), countryCode(cp)]);
  const tot = list.reduce((a, s) => ({ r: a.r + s.sellTotal, a: a.a + s.buyTotal, f: a.f + (s.fees || 0) }), { r: 0, a: 0, f: 0 });
  $('#decl-j92').innerHTML = `
    <caption class="mv-visually-hidden">Anexo J, quadro 9.2 A</caption>
    <thead>
      <tr><th scope="col" rowspan="2">Linha</th><th scope="col" rowspan="2">Título</th><th scope="col" rowspan="2">País da fonte</th><th scope="col" rowspan="2">Código</th><th scope="colgroup" colspan="4">Realização</th><th scope="colgroup" colspan="4">Aquisição</th><th scope="col" rowspan="2" class="num">Despesas e encargos</th><th scope="col" rowspan="2" class="num">Imposto pago no estrangeiro</th><th scope="col" rowspan="2">País da contraparte</th></tr>
      <tr><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th></tr>
    </thead>
    <tbody>${rows.map(({ s, line, cells: [c, code, ry, rm, rd, rv, ay, am, ad, av, fees, tax, cp] }) => `<tr>
      <td class="num">${line}</td><th scope="row">${esc(s.symbol)}</th><td>${withCode(c)}</td><td>${code ? esc(code) : '<span class="mv-missing">em falta</span>'}</td>
      <td class="num">${ry}</td><td class="num">${rm}</td><td class="num">${rd}</td><td class="num">${plain(rv)}</td>
      <td class="num">${ay}</td><td class="num">${am}</td><td class="num">${ad}</td><td class="num">${plain(av)}</td>
      <td class="num">${plain(fees)}</td><td class="num">${plain(tax)}</td><td>${withCode(cp)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><th scope="row" colspan="4">Total</th><td colspan="3"></td><td class="num">${plain(tot.r)}</td><td colspan="3"></td><td class="num">${plain(tot.a)}</td><td class="num">${plain(tot.f)}</td><td colspan="2"></td></tr></tfoot>`;
}

function renderG9(list) {
  const rows = salesRows(list);
  $('#decl-g9-card').hidden = !list.length;
  copies['decl-g9'] = rows.map(({ line, cells: [, code, ry, rm, rd, rv, ay, am, ad, av, fees] }) => [line, code, ry, rm, rd, plain(rv), ay, am, ad, plain(av), plain(fees)]);
  $('#decl-g9').innerHTML = `
    <caption class="mv-visually-hidden">Anexo G, quadro 9</caption>
    <thead>
      <tr><th scope="col" rowspan="2">Linha</th><th scope="col" rowspan="2">Título</th><th scope="col" rowspan="2">Código</th><th scope="colgroup" colspan="4">Realização</th><th scope="colgroup" colspan="4">Aquisição</th><th scope="col" rowspan="2" class="num">Despesas e encargos</th></tr>
      <tr><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th></tr>
    </thead>
    <tbody>${rows.map(({ s, line, cells: [, code, ry, rm, rd, rv, ay, am, ad, av, fees] }) => `<tr>
      <td class="num">${line}</td><th scope="row">${esc(s.symbol)}<span class="mv-sub">${esc(s.broker)}</span></th><td>${code ? esc(code) : '<span class="mv-missing">em falta</span>'}</td>
      <td class="num">${ry}</td><td class="num">${rm}</td><td class="num">${rd}</td><td class="num">${plain(rv)}</td>
      <td class="num">${ay}</td><td class="num">${am}</td><td class="num">${ad}</td><td class="num">${plain(av)}</td><td class="num">${plain(fees)}</td></tr>`).join('')}</tbody>`;
}

function renderJ8(divs) {
  const foreign = divs.filter((d) => d.country !== 'PT');
  $('#decl-j8-card').hidden = !foreign.length;
  const groups = new Map();
  for (const d of foreign) {
    const g = groups.get(d.country) || { country: d.country, gross: 0, paid: 0, credit: 0, pt: 0, count: 0 };
    g.gross += d.gross; g.paid += d.foreignTax || 0; g.credit += creditable(d); g.pt += d.ptTax || 0; g.count++;
    groups.set(d.country, g);
  }
  const list = [...groups.values()].sort((a, b) => b.gross - a.gross);
  copies['decl-j8'] = list.map((g, i) => [i + 1, DIVIDEND_CODE, countryCode(g.country), plain(g.gross), plain(g.paid), plain(g.pt)]);
  $('#decl-j8').innerHTML = `
    <caption class="mv-visually-hidden">Anexo J, quadro 8 A</caption>
    <thead><tr><th scope="col">Linha</th><th scope="col">Código</th><th scope="col">País da fonte</th><th scope="col" class="num">Rendimento bruto</th><th scope="col" class="num">Imposto pago no estrangeiro</th><th scope="col" class="num">Retido em Portugal</th></tr></thead>
    <tbody>${list.map((g, i) => `<tr>
      <td class="num">${i + 1}</td><td>${DIVIDEND_CODE}</td><th scope="row">${withCode(g.country)}<span class="mv-sub">${g.count} ${g.count === 1 ? 'pagamento' : 'pagamentos'}</span></th>
      <td class="num">${plain(g.gross)}</td><td class="num">${plain(g.paid)}${g.credit < g.paid ? `<span class="mv-sub">crédito até ${plain(g.credit)}</span>` : ''}</td><td class="num">${plain(g.pt)}</td></tr>`).join('')}</tbody>`;
}

// Crypto: one line per asset, sale date and acquisition date. Short holdings go to anexo J 9.4 A (platform
// abroad) or anexo G 18 (in Portugal); the exempt ones to anexo G1 7. Codes: chosen on the Portal.
function cryptoTable(id, lines, { tax }) {
  $(`#${id}-card`).hidden = !lines.length;
  copies[id] = lines.map((l, i) => {
    const [ry, rm, rd] = ymd(l.sellDate);
    const [ay, am, ad] = ymd(l.buyDate);
    return [i + 1, ry, rm, rd, plain(l.sellTotal), ay, am, ad, plain(l.buyTotal), plain(l.fees), ...(tax ? [plain(0)] : []), countryCode(l.country)];
  });
  const tot = lines.reduce((a, l) => ({ r: a.r + l.sellTotal, a: a.a + l.buyTotal, f: a.f + l.fees }), { r: 0, a: 0, f: 0 });
  $(`#${id}`).innerHTML = `
    <thead>
      <tr><th scope="col" rowspan="2">Linha</th><th scope="col" rowspan="2">Ativo</th><th scope="colgroup" colspan="4">Realização</th><th scope="colgroup" colspan="4">Aquisição</th><th scope="col" rowspan="2" class="num">Despesas e encargos</th>${tax ? '<th scope="col" rowspan="2" class="num">Imposto pago no estrangeiro</th>' : ''}<th scope="col" rowspan="2">País da contraparte</th></tr>
      <tr><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th><th scope="col" class="num">Ano</th><th scope="col" class="num">Mês</th><th scope="col" class="num">Dia</th><th scope="col" class="num">Valor</th></tr>
    </thead>
    <tbody>${lines.map((l, i) => {
      const [ry, rm, rd] = ymd(l.sellDate);
      const [ay, am, ad] = ymd(l.buyDate);
      return `<tr>
      <td class="num">${i + 1}</td><th scope="row">${esc(l.asset)}<span class="mv-sub">${esc(l.platform)}${l.lots > 1 ? ` · ${l.lots} lotes` : ''}</span></th>
      <td class="num">${ry}</td><td class="num">${rm}</td><td class="num">${rd}</td><td class="num">${plain(l.sellTotal)}</td>
      <td class="num">${ay}</td><td class="num">${am}</td><td class="num">${ad}</td><td class="num">${plain(l.buyTotal)}</td>
      <td class="num">${plain(l.fees)}</td>${tax ? `<td class="num">${plain(0)}</td>` : ''}<td>${withCode(l.country)}</td></tr>`;
    }).join('')}</tbody>
    <tfoot><tr><th scope="row" colspan="2">Total</th><td colspan="3"></td><td class="num">${plain(tot.r)}</td><td colspan="3"></td><td class="num">${plain(tot.a)}</td><td class="num">${plain(tot.f)}</td><td colspan="${tax ? 2 : 1}"></td></tr></tfoot>`;
}

function renderCrypto(lots) {
  const short = lots.filter((l) => !isExempt(l));
  const abroad = short.some((l) => cryptoAnnex(l) === 'J');
  const home = short.some((l) => cryptoAnnex(l) === 'G');
  $('#decl-c-short-title').textContent = home && !abroad
    ? 'Anexo G · quadro 18 · criptoativos com menos de 365 dias'
    : `Anexo J · quadro 9.4 A · criptoativos com menos de 365 dias${home ? ' (e anexo G · quadro 18 nas plataformas em Portugal)' : ''}`;
  const by = cryptoGrouping();
  $('#decl-c-short-hint').textContent = `Tributados a 28%, ou englobados se optar. Linhas: ${GROUPINGS[by].toLowerCase()} (muda-se na vista Cripto)${by === 'day' ? '' : '; as datas de aquisição são aproximadas'}. Escolha o código na lista do Portal.`;
  cryptoTable('decl-c-short', cryptoLines(short, by), { tax: abroad });
  cryptoTable('decl-c-long', cryptoLines(lots.filter(isExempt), by), { tax: false });
}

function renderAccounts(b) {
  const accounts = state.accounts || [];
  const abroad = Object.entries(b).filter(([, a]) => a === 'J').map(([n]) => n);
  const missing = abroad.filter((n) => !accounts.some((a) => a.institution.toLowerCase().includes(n.toLowerCase())));
  $('#decl-accounts-missing').hidden = !missing.length;
  $('#decl-accounts-missing').innerHTML = missing.length
    ? `Tem vendas em corretoras no estrangeiro sem conta registada aqui: <strong>${missing.map(esc).join(', ')}</strong>. ${missing.map((n) => `<button type="button" class="mv-link" data-add-account="${esc(n)}">Adicionar ${esc(n)}</button>`).join(' ')}`
    : '';
  copies['decl-q11'] = accounts.map((a, i) => [i + 1, a.bic, a.account, countryCode(a.country), a.holder]);
  const field = (a, i, key, label, extra = '') => `<label class="mv-visually-hidden" for="acc-${key}-${i}">${label}</label><input id="acc-${key}-${i}" class="mv-input mv-input-sm ${extra}" data-account="${i}" data-field="${key}" value="${esc(a[key])}" autocomplete="off">`;
  $('#decl-q11').innerHTML = `
    <caption class="mv-visually-hidden">Anexo J, quadro 11</caption>
    <thead><tr><th scope="col">Instituição</th><th scope="col">BIC / SWIFT</th><th scope="col">IBAN ou n.º de conta</th><th scope="col">País</th><th scope="col">Titularidade</th><th scope="col"><span class="mv-visually-hidden">Ações</span></th></tr></thead>
    <tbody>${accounts.map((a, i) => `<tr>
      <td>${field(a, i, 'institution', 'Instituição')}</td>
      <td>${field(a, i, 'bic', 'BIC ou SWIFT', 'mv-mono mv-input-bic')}</td>
      <td>${field(a, i, 'account', 'IBAN ou número de conta', 'mv-mono')}</td>
      <td>${field(a, i, 'country', 'País (2 letras)', 'mv-input-code')} <span class="mv-sub mv-inline">${a.country ? esc(countryCode(a.country)) : ''}</span></td>
      <td><label class="mv-visually-hidden" for="acc-holder-${i}">Titularidade</label><select id="acc-holder-${i}" class="mv-input mv-input-sm" data-account="${i}" data-field="holder">
        ${['Titular', 'Cotitular', 'Beneficiário', 'Autorizado'].map((h) => `<option ${a.holder === h ? 'selected' : ''}>${h}</option>`).join('')}</select></td>
      <td class="mv-row-actions"><button type="button" class="mv-icon-btn mv-icon-btn--danger" data-delete-account="${i}" aria-label="Apagar a conta ${esc(a.institution || i + 1)}" title="Apagar">
        <svg class="mv-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/></svg></button></td>
    </tr>`).join('') || '<tr><td colspan="6" class="mv-none">Nenhuma conta registada.</td></tr>'}</tbody>`;
}

// ── Editing ───────────────────────────────────────────────

const root = $('#view-declaracao');

root.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.title) {
    const sym = t.dataset.title;
    const current = titleInfo(sym, state.titles);
    const entry = state.titles[sym] || { isin: current.isin, kind: current.kind, code: '', country: '' };
    let v = t.value.trim();
    if (t.dataset.field === 'isin' || t.dataset.field === 'country' || t.dataset.field === 'code') v = v.toUpperCase();
    entry[t.dataset.field] = v;
    if (t.dataset.field === 'kind') entry.code = ''; // follow the new kind's code
    if (!entry.kind) entry.kind = current.kind;
    state.titles[sym] = entry;
    save(); rerender();
  } else if (t.dataset.brokerCountry != null) {
    state.brokerCountry = { ...(state.brokerCountry || {}), [t.dataset.brokerCountry]: t.value.trim().toUpperCase() };
    save(); rerender();
  } else if (t.dataset.account != null) {
    const a = state.accounts[Number(t.dataset.account)];
    a[t.dataset.field] = t.dataset.field === 'country' || t.dataset.field === 'bic' ? t.value.trim().toUpperCase() : t.value.trim();
    save(); rerender();
  }
});

root.addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.copy) {
    const rows = copies[t.dataset.copy] || [];
    try {
      await navigator.clipboard.writeText(toTsv(rows));
      toast(`${rows.length} ${rows.length === 1 ? 'linha copiada' : 'linhas copiadas'}. Cole numa folha de cálculo para conferir.`);
    } catch {
      toast('O navegador não deixou copiar.');
    }
  } else if (t.dataset.confirmKind != null) {
    const sym = t.dataset.confirmKind;
    const current = titleInfo(sym, state.titles, t.dataset.isin);
    state.titles[sym] = { isin: current.isin, code: '', country: '', ...state.titles[sym], kind: current.kind };
    save(); rerender();
    toast(`${sym}: ${KINDS[current.kind].label} confirmado.`);
  } else if (t.dataset.addAccount != null) {
    state.accounts = state.accounts || [];
    state.accounts.push({ institution: t.dataset.addAccount, bic: '', account: '', country: brokerCountry(t.dataset.addAccount), holder: 'Titular' });
    save(); rerender();
  } else if (t.dataset.deleteAccount != null) {
    const i = Number(t.dataset.deleteAccount);
    const [gone] = state.accounts.splice(i, 1);
    save(); rerender();
    toast('Conta apagada.', () => { state.accounts.splice(i, 0, gone); save(); rerender(); });
  } else if (t.id === 'decl-add-account') {
    state.accounts = state.accounts || [];
    state.accounts.push({ institution: '', bic: '', account: '', country: '', holder: 'Titular' });
    save(); rerender();
  }
});

