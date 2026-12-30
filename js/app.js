// Mais-valias: the page shell. The header (views and year) and one render for everything; each view
// lives in its own module (sales-, dividends-, transactions-, sim- and declaration-view.js), the rules
// in model.js, dividends.js, fifo.js, tax.js and annex.js.
import { years, yearOf } from './model.js';
import { yearOfDividend } from './dividends.js';
import { $, state, view, syncUrl } from './state.js';
import { initSales, renderSales, openSale, importSalesDialog } from './sales-view.js';
import { initDividends, renderDividends } from './dividends-view.js';
import { initSim, renderSim } from './sim-view.js';
import { initTransactions, renderTransactions } from './transactions-view.js';
import { initDeclaration, renderDeclaration } from './declaration-view.js';

const TABS = { vendas: renderSales, dividendos: renderDividends, transacoes: renderTransactions, simulador: renderSim, declaracao: renderDeclaration };

// The year on screen: asked for in the URL, else the newest year with sales or dividends.
function pickYear() {
  const dated = [...state.sales.map(yearOf), ...state.dividends.map(yearOfDividend)].filter(Boolean);
  return dated.length ? Math.max(...dated) : new Date().getFullYear();
}

function render() {
  if (!view.year) view.year = pickYear();
  const ys = new Set([...years(state.sales), ...state.dividends.map(yearOfDividend).filter(Boolean), view.year]);
  $('#year').innerHTML = [...ys].sort((a, b) => b - a).map((y) => `<option value="${y}" ${y === view.year ? 'selected' : ''}>${y}</option>`).join('');
  for (const [tab, fn] of Object.entries(TABS)) {
    const on = tab === view.tab;
    $(`#view-${tab}`).hidden = !on;
    const link = document.querySelector(`[data-tab="${tab}"].mv-tab`);
    if (on) link.setAttribute('aria-current', 'page'); else link.removeAttribute('aria-current');
    if (on) fn();
  }
  syncUrl();
}

for (const init of [initSales, initDividends, initSim, initTransactions, initDeclaration]) init(render);

document.addEventListener('click', (e) => {
  const tabLink = e.target.closest('a[data-tab]');
  if (tabLink) {
    e.preventDefault();
    view.tab = tabLink.dataset.tab;
    render();
    $('#main').focus();
    return;
  }
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.close != null) t.closest('dialog').close();
  else if (t.dataset.action === 'import') importSalesDialog();
  else if (t.dataset.action === 'add') openSale();
});

$('#year').addEventListener('change', (e) => {
  view.year = Number(e.target.value);
  render();
});

render();
