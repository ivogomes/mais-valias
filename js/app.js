// Mais-valias: the page shell. The header (views and year) and one render for everything; each view
// lives in its own module (sales-, dividends-, crypto-, transactions-, sim- and declaration-view.js), the
// rules in model.js, dividends.js, crypto.js, fifo.js, tax.js and annex.js.
import { years, yearOf } from './model.js';
import { yearOfDividend } from './dividends.js';
import { yearOfCrypto } from './crypto.js';
import { $, state, view, syncUrl, exportAll, parseBackup, replaceAll, download, toast } from './state.js';
import { initSales, renderSales, openSale, importSalesDialog } from './sales-view.js';
import { initDividends, renderDividends } from './dividends-view.js';
import { initCrypto, renderCrypto } from './crypto-view.js';
import { initSim, renderSim } from './sim-view.js';
import { initTransactions, renderTransactions } from './transactions-view.js';
import { initDeclaration, renderDeclaration } from './declaration-view.js';

const TABS = { vendas: renderSales, dividendos: renderDividends, cripto: renderCrypto, transacoes: renderTransactions, simulador: renderSim, declaracao: renderDeclaration };

// The year on screen: asked for in the URL, else the newest year with sales, dividends or crypto.
function pickYear() {
  const dated = [...state.sales.map(yearOf), ...state.dividends.map(yearOfDividend), ...state.crypto.map(yearOfCrypto)].filter(Boolean);
  return dated.length ? Math.max(...dated) : new Date().getFullYear();
}

function render() {
  if (!view.year) view.year = pickYear();
  const ys = new Set([...years(state.sales), ...state.dividends.map(yearOfDividend).filter(Boolean), ...state.crypto.map(yearOfCrypto).filter(Boolean), view.year]);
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

for (const init of [initSales, initDividends, initCrypto, initSim, initTransactions, initDeclaration]) init(render);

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

// ── Settings: everything at once ──
$('#settings-open').addEventListener('click', () => $('#settings-dialog').showModal());
$('#backup-export').addEventListener('click', () => {
  download(exportAll(), `mais-valias-copia-${new Date().toISOString().slice(0, 10)}.json`, 'application/json');
  toast('Cópia de segurança descarregada.');
});
$('#backup-import').addEventListener('click', () => $('#backup-file').click());
$('#backup-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = parseBackup(await file.text());
    const has = state.sales.length + state.dividends.length + state.transactions.length + state.crypto.length > 0;
    if (has && !window.confirm(`Substituir todos os dados deste navegador pelos da cópia (${data.sales.length} vendas, ${data.dividends.length} dividendos, ${data.crypto.length} lotes de cripto, ${data.transactions.length} transações)?`)) return;
    const before = structuredClone(state);
    $('#settings-dialog').close();
    replaceAll(data);
    view.year = null;
    render();
    const n = (k) => data[k].length;
    toast(`Importado: ${n('sales')} vendas, ${n('dividends')} dividendos, ${n('crypto')} lotes de cripto, ${n('transactions')} transações. Os dados anteriores foram substituídos.`, () => { replaceAll(before); view.year = null; render(); });
  } catch (err) {
    toast(err.message);
  }
});

$('#year').addEventListener('change', (e) => {
  view.year = Number(e.target.value);
  render();
});

render();
