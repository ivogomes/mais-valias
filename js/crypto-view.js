// Cripto: summary (exempt and taxed parts), problems, totals per asset, and the declaration lines.
import { fmtEur, fmtSigned, fmtNum, fmtDate, daysHeld, isShortTerm, TAX_RATE } from './model.js';
import { importCrypto, cryptoSummary, cryptoLines, cryptoGain, cryptoProblems, yearOfCrypto, GROUPINGS } from './crypto.js';
import { $, esc, state, save, view, toast, tone } from './state.js';
import { openImport } from './importer.js';

let rerender = () => {};
export function initCrypto(renderAll) { rerender = renderAll; }

const stat = (label, value, cls = '', note = '') => `<div class="${cls}"><dt>${label}</dt><dd>${value}</dd>${note ? `<p class="mv-stat-note">${note}</p>` : ''}</div>`;

export function renderCrypto() {
  const { year } = view;
  const all = state.crypto || [];
  const has = all.length > 0;
  $('#c-empty').hidden = has;
  $('#c-content').hidden = !has;
  $('#c-clear').disabled = !has;
  if (!has) return;

  const s = cryptoSummary(all, year);
  $('#c-year').textContent = year;
  $('#c-meta').textContent = s.total.count
    ? `${s.total.count} ${s.total.count === 1 ? 'lote vendido' : 'lotes vendidos'} em ${year}: ${s.exempt.count} com 365 dias ou mais, ${s.short.count} com menos.`
    : `Não há vendas de criptoativos em ${year}.`;
  $('#c-stats').innerHTML = [
    stat('Valor de venda', fmtEur(s.total.sellTotal)),
    stat('Custo de aquisição', fmtEur(s.total.buyTotal)),
    stat('Despesas', fmtEur(s.total.fees)),
    stat('Saldo total', `<span class="${tone(s.total.balance)}">${fmtSigned(s.total.balance)}</span>`, 'mv-stat-strong'),
    stat('365 dias ou mais', `<span class="${tone(s.exempt.balance)}">${fmtSigned(s.exempt.balance)}</span>`, '', 'Isento: não paga, e as perdas não contam'),
    stat('Menos de 365 dias', `<span class="${tone(s.short.balance)}">${fmtSigned(s.short.balance)}</span>`, '', 'Tributado'),
    stat(`IRS a ${Math.round(TAX_RATE * 100)}%`, fmtEur(s.tax), 'mv-stat-hero', 'Sobre o saldo de menos de 365 dias, sem englobamento'),
  ].join('');

  const note = $('#c-note');
  const parts = [];
  if (s.exempt.losses < 0) parts.push(`As perdas de ${fmtEur(-s.exempt.losses)} em lotes detidos 365 dias ou mais não abatem a nada: a lei isenta esses ganhos e, por isso, também ignora essas perdas.`);
  if (s.short.balance < 0) parts.push(`O saldo de menos de 365 dias é negativo (${fmtSigned(s.short.balance)}): não há imposto, e só com englobamento pode reportar a perda aos 5 anos seguintes.`);
  note.hidden = !parts.length;
  note.innerHTML = parts.map((p) => `<p>${esc(p)}</p>`).join('');

  const problems = all.filter((l) => yearOfCrypto(l) === year).flatMap((l) => cryptoProblems(l).map((p) => ({ ...p, l })));
  $('#c-problems').hidden = problems.length === 0;
  $('#c-problem-list').innerHTML = problems.slice(0, 20).map(({ level, text, l }) => `
    <li class="mv-problem is-${level}">
      <span class="mv-problem-tag">${level === 'error' ? 'Erro' : 'Atenção'}</span>
      <span><strong>${esc(l.asset)}</strong> · ${fmtDate(l.sellDate)}: ${esc(text)}</span>
    </li>`).join('');

  renderAssets(s);
  renderLines();
}

function renderAssets(s) {
  const cell = (part) => (part.count ? `<span class="${tone(part.balance)}">${fmtSigned(part.balance)}</span><span class="mv-sub">${part.count} ${part.count === 1 ? 'lote' : 'lotes'}</span>` : '—');
  $('#c-assets').innerHTML = `
    <caption class="mv-visually-hidden">Criptoativos vendidos em ${view.year}</caption>
    <thead><tr><th scope="col">Ativo</th><th scope="col" class="num">Valor de venda</th><th scope="col" class="num">Custo</th><th scope="col" class="num">365 dias ou mais (isento)</th><th scope="col" class="num">Menos de 365 dias</th></tr></thead>
    <tbody>${s.byAsset.map((a) => `<tr>
      <th scope="row"><span class="mv-symbol">${esc(a.asset)}</span></th>
      <td class="num">${fmtEur(a.short.sellTotal + a.exempt.sellTotal)}</td>
      <td class="num">${fmtEur(a.short.buyTotal + a.exempt.buyTotal)}</td>
      <td class="num">${cell(a.exempt)}</td>
      <td class="num">${cell(a.short)}</td>
    </tr>`).join('') || `<tr><td colspan="5" class="mv-none">Nenhuma venda em ${view.year}.</td></tr>`}</tbody>`;
}

export const cryptoGrouping = () => (GROUPINGS[state.prefs?.cryptoGroup] ? state.prefs.cryptoGroup : 'day');

function renderLines() {
  const lots = (state.crypto || []).filter((l) => yearOfCrypto(l) === view.year);
  const by = cryptoGrouping();
  const lines = cryptoLines(lots, by);
  $('#c-lines-count').textContent = lines.length;
  $('#c-group').innerHTML = Object.entries(GROUPINGS).map(([k, label]) => {
    const n = cryptoLines(lots, k).length;
    return `<option value="${k}" ${k === by ? 'selected' : ''}>${label} · ${n} ${n === 1 ? 'linha' : 'linhas'}</option>`;
  }).join('');
  $('#c-group-hint').textContent = by === 'day'
    ? 'Exato: cada linha tem a data de aquisição verdadeira dos lotes que junta.'
    : 'Aproximado: uma linha junta lotes comprados em dias diferentes e leva a data de aquisição mais recente (a de "desde" fica por baixo). A separação entre isento e tributado e os totais não mudam, mas as datas declaradas deixam de ser as de cada lote. Confirme com a AT ou um contabilista se este agrupamento é aceite.';
  $('#c-lines').innerHTML = `
    <caption class="mv-visually-hidden">Vendas de criptoativos em ${view.year}, por data de aquisição</caption>
    <thead><tr><th scope="col">Ativo</th><th scope="col">Aquisição</th><th scope="col">Venda</th><th scope="col" class="num">Dias</th><th scope="col" class="num">Unidades</th><th scope="col" class="num">Venda</th><th scope="col" class="num">Custo</th><th scope="col" class="num">Despesas</th><th scope="col" class="num">Mais-valia</th></tr></thead>
    <tbody>${lines.map((l) => {
      const d = daysHeld(l);
      const g = cryptoGain(l);
      return `<tr>
        <th scope="row"><span class="mv-symbol">${esc(l.asset)}</span><span class="mv-sub">${esc(l.platform)}${l.lots > 1 ? ` · ${l.lots} lotes` : ''}</span></th>
        <td>${fmtDate(l.buyDate)}${l.buyFrom !== l.buyDate ? `<span class="mv-sub">desde ${fmtDate(l.buyFrom)}</span>` : ''}</td><td>${fmtDate(l.sellDate)}</td>
        <td class="num">${d ?? '—'}${isShortTerm(l) ? '' : '<span class="mv-pill mv-pill--info" title="365 dias ou mais: isento">isento</span>'}</td>
        <td class="num">${fmtNum(l.units, 8)}</td>
        <td class="num">${fmtEur(l.sellTotal)}</td><td class="num">${fmtEur(l.buyTotal)}</td><td class="num">${fmtEur(l.fees)}</td>
        <td class="num ${tone(g)}">${fmtSigned(g)}</td>
      </tr>`;
    }).join('')}</tbody>`;
}

// ── Import ────────────────────────────────────────────────

function importDialog() {
  openImport({
    title: 'Importar criptoativos',
    hint: 'Revolut: Cripto → … → Documentos → Extrato consolidado (de 2020 até hoje), exportado para folha de cálculo. Cole a folha inteira ou escolha o ficheiro .csv/.tsv: a ferramenta lê a tabela "Transaction statement (only sales)", com os valores em euros.',
    parse: (text) => {
      const { lots, platform, country, total } = importCrypto(text);
      const sumOf = (k) => lots.reduce((a, l) => a + (l[k] || 0), 0);
      const years = [...new Set(lots.map(yearOfCrypto))].sort().join(', ');
      let check = '';
      if (total) {
        const off = ['sellTotal', 'buyTotal', 'fees'].filter((k) => total[k] != null && Math.abs(sumOf(k) - total[k]) > 100);
        check = off.length
          ? ` Atenção: a soma dos lotes difere do total do extrato em ${off.map((k) => ({ sellTotal: 'venda', buyTotal: 'aquisição', fees: 'despesas' })[k]).join(', ')}.`
          : ' A soma dos lotes bate com o total do extrato.';
      }
      return {
        items: lots,
        summary: `${lots.length} lotes vendidos (${years}) na ${platform}${country ? ` (${country})` : ''}: venda ${fmtEur(sumOf('sellTotal'))}, aquisição ${fmtEur(sumOf('buyTotal'))}, despesas ${fmtEur(sumOf('fees'))}.${check}`,
      };
    },
    apply: (items, mode) => {
      const before = structuredClone(state.crypto || []);
      state.crypto = mode === 'append' ? [...before, ...items] : items;
      save();
      const ys = items.map(yearOfCrypto).filter(Boolean);
      if (ys.length && !ys.includes(view.year)) view.year = Math.max(...ys);
      rerender();
      toast(`${items.length} lotes de criptoativos importados.`, () => { state.crypto = before; save(); rerender(); });
    },
  });
}

$('#c-import').addEventListener('click', importDialog);
$('#c-group').addEventListener('change', (e) => {
  state.prefs = { ...(state.prefs || {}), cryptoGroup: e.target.value };
  save(); rerender();
});
$('#c-clear').addEventListener('click', () => {
  const before = structuredClone(state.crypto || []);
  state.crypto = [];
  save(); rerender();
  toast('Criptoativos apagados.', () => { state.crypto = before; save(); rerender(); });
});
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (t?.dataset.action === 'c-import') importDialog();
});
