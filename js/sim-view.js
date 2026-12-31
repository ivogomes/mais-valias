// Simulador: the user's other income, the brackets, and the two scenarios side by side.
import { summary, fmtEur, fmtSigned, fmtNum, parseNumber } from './model.js';
import { yearOfDividend, creditable } from './dividends.js';
import { cryptoSummary, withCrypto } from './crypto.js';
import { simulate, bracketsFor, isDefaultBrackets, colectavelFromWork, DEFAULT_BRACKETS } from './tax.js';
import { $, esc, state, save, view, brokers, numberField } from './state.js';

let rerender = () => {};
export function initSim(renderAll) { rerender = renderAll; }

// Specific deduction for category A: 8,54 × IAS (IAS 2026: 537,13 €). Editable.
const MIN_DEDUCTION = { 2025: 4462.15, 2026: 4587.09 };

const inputs = () => {
  const y = view.year;
  if (!state.sim[y]) state.sim[y] = { base: null, joint: false, gross: null, socialSecurity: null, minDeduction: MIN_DEDUCTION[y] ?? MIN_DEDUCTION[2026] };
  return state.sim[y];
};

const pct = (r) => `${fmtNum(r * 100, 1)}%`;

export function renderSim() {
  const { year } = view;
  const inp = inputs();
  $('#sim-year').textContent = year;
  $('#sim-decl-year').textContent = year + 1;
  const f = $('#sim-form').elements;
  if (document.activeElement?.form !== $('#sim-form')) {
    f.base.value = numberField(inp.base);
    f.joint.checked = inp.joint;
    f.gross.value = numberField(inp.gross);
    f.socialSecurity.value = numberField(inp.socialSecurity);
    f.minDeduction.value = numberField(inp.minDeduction);
  }
  renderBrackets();
  renderResult();
}

function renderBrackets() {
  const { year } = view;
  const b = bracketsFor(year, state.brackets);
  const dflt = isDefaultBrackets(year, state.brackets);
  $('#sim-brackets-note').textContent = dflt
    ? `Valores do Orçamento do Estado para ${year}. Confirme-os no Portal das Finanças; pode alterá-los aqui.`
    : state.brackets[year]
      ? 'Escalões alterados por si.'
      : `Não tenho os escalões de ${year}: estes são os de ${Math.max(...Object.keys(DEFAULT_BRACKETS))}. Altere-os para os do ano.`;
  $('#sim-brackets-reset').hidden = !state.brackets[year];
  let from = 0;
  $('#sim-brackets').innerHTML = `
    <caption class="mv-visually-hidden">Escalões de IRS de ${year}</caption>
    <thead><tr><th scope="col">Escalão</th><th scope="col">De</th><th scope="col">Até</th><th scope="col">Taxa</th></tr></thead>
    <tbody>${b.map(([upTo, rate], i) => {
      const row = `<tr>
        <th scope="row">${i + 1}.º</th>
        <td class="num">${fmtNum(from, 0)} €</td>
        <td>${upTo == null ? 'sem limite' : `<label class="mv-visually-hidden" for="br-up-${i}">Limite do ${i + 1}.º escalão</label><input id="br-up-${i}" class="mv-input mv-input-sm mv-input-num" data-bracket="${i}" data-field="upTo" value="${esc(numberField(upTo))}" inputmode="decimal">`}</td>
        <td><label class="mv-visually-hidden" for="br-rate-${i}">Taxa do ${i + 1}.º escalão</label><input id="br-rate-${i}" class="mv-input mv-input-sm mv-input-num" data-bracket="${i}" data-field="rate" value="${esc(numberField(rate))}" inputmode="decimal"> %</td>
      </tr>`;
      from = upTo ?? from;
      return row;
    }).join('')}</tbody>`;
}

function renderResult() {
  const { year } = view;
  const inp = inputs();
  const out = $('#sim-result');
  const gainsSum = summary(state.sales, year, brokers());
  const divs = state.dividends.filter((d) => yearOfDividend(d) === year && d.gross != null).map((d) => ({ ...d, creditable: creditable(d) }));
  if (inp.base == null) {
    out.innerHTML = '<p class="mv-none">Indique o rendimento coletável (ou calcule-o a partir do salário) para comparar os cenários.</p>';
    return;
  }
  const crypto = cryptoSummary(state.crypto || [], year);
  if (!gainsSum.total.count && !divs.length && !crypto.total.count) {
    out.innerHTML = `<p class="mv-none">Não há vendas, cripto nem dividendos em ${year}.</p>`;
    return;
  }
  const r = simulate({
    base: inp.base, joint: inp.joint, brackets: bracketsFor(year, state.brackets),
    gains: withCrypto({ total: gainsSum.total.balance, short: gainsSum.shortTerm.balance, long: gainsSum.longTerm.balance }, crypto),
    dividends: divs,
  });
  const cryptoNote = crypto.short.count ? `; cripto com menos de 365 dias: ${fmtSigned(crypto.short.balance)}` : '';
  const S = r.separate;
  const A = r.all;
  const col = (key, html) => `<td class="num${r.best === key ? ' is-best' : ''}">${html}</td>`;
  const row = (label, sep, all, note = '') => `<tr><th scope="row">${label}${note ? `<span class="mv-sub">${note}</span>` : ''}</th>${col('separate', sep)}${col('all', all)}</tr>`;
  const badge = (key) => (r.best === key ? ' <span class="mv-pill mv-pill--best">Mais barato</span>' : '');

  out.innerHTML = `
    <div class="mv-table-wrap"><table class="mv-table mv-compare">
      <caption class="mv-visually-hidden">Imposto com e sem englobamento em ${year}</caption>
      <thead><tr><th scope="col"><span class="mv-visually-hidden">Parcela</span></th>
        <th scope="col" class="num${r.best === 'separate' ? ' is-best' : ''}">Sem englobamento${badge('separate')}</th>
        <th scope="col" class="num${r.best === 'all' ? ' is-best' : ''}">Com englobamento${badge('all')}</th></tr></thead>
      <tbody>
        ${row('Mais-valias', fmtEur(S.gains), fmtEur(A.gains),
          `${r.obligatory ? `${fmtEur(S.gainsSpecial)} a 28% + ${fmtEur(S.gainsGeneral)} do curto prazo às taxas gerais` : `Saldo ${fmtSigned(r.gains.total)}`}${cryptoNote}`)}
        ${divs.length ? row('Dividendos', fmtEur(S.dividends), fmtEur(A.dividends), `${fmtEur(r.dividendsGross)} brutos${A.dividendsIncluded !== r.dividendsGross ? `; englobados ${fmtEur(A.dividendsIncluded)}` : ''}`) : ''}
        ${r.foreignPaid ? row('Crédito por dupla tributação', fmtSigned(-S.credit), fmtSigned(-A.credit), `${fmtEur(r.foreignPaid)} pagos no estrangeiro`) : ''}
      </tbody>
      <tfoot>
        ${row('IRS sobre estes rendimentos', `<strong>${fmtEur(S.total)}</strong>`, `<strong>${fmtEur(A.total)}</strong>`)}
        ${r.ptWithheld ? row('Já retido em Portugal', fmtSigned(-r.ptWithheld), fmtSigned(-r.ptWithheld)) : ''}
        ${r.ptWithheld ? row('Falta pagar', fmtSigned(S.due), fmtSigned(A.due), 'Negativo: a receber') : ''}
      </tfoot>
    </table></div>
    <ul class="mv-sim-notes">
      <li><strong>${r.best === 'all' ? 'Englobar' : 'Não englobar'} poupa ${fmtEur(r.saving)}</strong> em ${year}.</li>
      <li>A sua taxa marginal é de ${pct(r.marginal)}${r.marginalAfter !== r.marginal ? `, e passa a ${pct(r.marginalAfter)} se englobar tudo` : ''}${inp.joint ? ' (tributação conjunta: por cada metade do rendimento)' : ''}.</li>
      <li>${r.gains.short > 0
        ? r.obligatory
          ? `<strong>Englobamento obrigatório:</strong> o rendimento coletável com o saldo de curto prazo (${fmtSigned(r.gains.short)}) chega ao último escalão (${fmtEur(r.threshold * 100)}${inp.joint ? ' por cada metade' : ''}). Esse saldo paga às taxas gerais, mesmo sem optar pelo englobamento.`
          : `O saldo de curto prazo (${fmtSigned(r.gains.short)}) fica a 28%: o rendimento coletável com ele não chega ao último escalão (${fmtEur(r.threshold * 100)}${inp.joint ? ' por cada metade' : ''}).`
        : 'Não há saldo positivo de vendas detidas menos de 365 dias.'}</li>
      ${r.carryLoss ? `<li>O saldo das vendas é negativo (${fmtSigned(-r.carryLoss)}). Só com englobamento pode reportar essa perda aos 5 anos seguintes.</li>` : ''}
      ${crypto.exempt.count ? `<li>Os ${crypto.exempt.count} lotes de cripto detidos 365 dias ou mais (saldo ${fmtSigned(crypto.exempt.balance)}) estão isentos e não entram nestas contas.</li>` : ''}
      <li>Se optar pelo englobamento, tem de englobar todos os rendimentos de capitais e mais-valias do ano (não pode escolher uns e outros não).</li>
    </ul>`;
}

// ── Inputs ────────────────────────────────────────────────

$('#sim-form').addEventListener('input', (e) => {
  const inp = inputs();
  const f = e.currentTarget.elements;
  const t = e.target;
  if (t.dataset.bracket != null) {
    const year = view.year;
    const b = structuredClone(bracketsFor(year, state.brackets));
    const v = parseNumber(t.value);
    if (v == null) return;
    b[Number(t.dataset.bracket)][t.dataset.field === 'upTo' ? 0 : 1] = v;
    state.brackets[year] = b;
    save();
    renderResult();
    $('#sim-brackets-reset').hidden = false;
    $('#sim-brackets-note').textContent = 'Escalões alterados por si.';
    return;
  }
  inp.base = parseNumber(f.base.value);
  inp.joint = f.joint.checked;
  inp.gross = parseNumber(f.gross.value);
  inp.socialSecurity = parseNumber(f.socialSecurity.value);
  inp.minDeduction = parseNumber(f.minDeduction.value) ?? 0;
  const fromWork = inp.gross != null ? colectavelFromWork(inp) : null;
  $('#sim-from-work').textContent = fromWork != null ? `Rendimento coletável: ${fmtEur(Math.round(fromWork * 100))}` : '';
  save();
  renderResult();
});

$('#sim-use-work').addEventListener('click', () => {
  const inp = inputs();
  if (inp.gross == null) { $('#sim-from-work').textContent = 'Indique o rendimento bruto anual.'; return; }
  inp.base = Math.round(colectavelFromWork(inp) * 100) / 100;
  save();
  $('#sim-form').elements.base.value = numberField(inp.base);
  renderResult();
  $('#sim-form').elements.base.focus();
});

$('#sim-brackets-reset').addEventListener('click', () => {
  delete state.brackets[view.year];
  save();
  rerender();
});
