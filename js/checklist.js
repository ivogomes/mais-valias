// Before submitting: what is still missing or worth a look, by annex and table, plus whether englobamento
// pays and the deadline. Pure: takes the saved state, the year, the broker annexes and today's date.
// → [{ title, items: [{ level: 'error'|'warn'|'ok'|'info', text, tab?, anchor? }] }]
//   tab: the view where it is fixed; anchor: an element id in the Declaração view.
import { yearOf, problems, summary, fmtEur, fmtSigned } from './model.js';
import { yearOfDividend, dividendProblems, creditable } from './dividends.js';
import { titleInfo } from './annex.js';
import { yearOfCrypto, cryptoProblems, cryptoSummary, withCrypto } from './crypto.js';
import { simulate, bracketsFor } from './tax.js';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const list = (names) => names.join(', ');

export function checklist(state, year, brokers, today = new Date().toISOString().slice(0, 10)) {
  const sales = state.sales.filter((s) => yearOf(s) === year);
  const divs = state.dividends.filter((d) => yearOfDividend(d) === year);
  const groups = [];
  const group = (title, items, okText) => groups.push({ title, items: items.length ? items : [{ level: 'ok', text: okText }] });

  // ── The data itself ──
  {
    const items = [];
    const saleIssues = sales.map((s) => problems(s, { rates: state.rates }));
    const saleErrors = saleIssues.filter((p) => p.some((x) => x.level === 'error')).length;
    const saleWarns = saleIssues.filter((p) => p.length && !p.some((x) => x.level === 'error')).length;
    if (saleErrors) items.push({ level: 'error', text: `${plural(saleErrors, 'venda tem', 'vendas têm')} dados em falta ou errados.`, tab: 'vendas' });
    if (saleWarns) items.push({ level: 'warn', text: `${plural(saleWarns, 'venda tem', 'vendas têm')} avisos para rever.`, tab: 'vendas' });
    const foreign = sales.filter((s) => s.currency && s.currency !== 'EUR' && (s.buyPrice != null || s.sellPrice != null));
    const unchecked = foreign.filter((s) => !state.rates[`${s.currency}:${s.buyDate}`] || !state.rates[`${s.currency}:${s.sellDate}`]).length;
    if (unchecked) items.push({ level: 'warn', text: `${plural(unchecked, 'venda', 'vendas')} em moeda estrangeira com o câmbio por conferir. Use "Conferir câmbios (BCE)".`, tab: 'vendas' });
    // The missing country is listed under quadro 8 A.
    const divIssues = divs.map((d) => dividendProblems(d).filter((p) => !p.text.startsWith('Falta o país')));
    const divErrors = divIssues.filter((p) => p.some((x) => x.level === 'error')).length;
    const divWarns = divIssues.filter((p) => p.length && !p.some((x) => x.level === 'error')).length;
    if (divErrors) items.push({ level: 'error', text: `${plural(divErrors, 'dividendo tem', 'dividendos têm')} dados em falta.`, tab: 'dividendos' });
    if (divWarns) items.push({ level: 'warn', text: `${plural(divWarns, 'dividendo tem', 'dividendos têm')} avisos para rever.`, tab: 'dividendos' });
    group('Vendas e dividendos', items, `${plural(sales.length, 'venda', 'vendas')} e ${plural(divs.length, 'dividendo', 'dividendos')} sem problemas.`);
  }

  // ── Brokers: which annex ──
  const brokerNames = [...new Set(sales.map((s) => s.broker || ''))];
  if (sales.length) {
    const unset = brokerNames.filter((n) => !brokers[n]).map((n) => n || 'sem corretora');
    group('Corretoras', unset.length
      ? [{ level: 'error', text: `Falta escolher o anexo de ${list(unset)}. As vendas dessas corretoras não entram nos anexos.`, anchor: 'decl-brokers-title' }]
      : [], 'Todas as corretoras têm anexo escolhido.');
  }

  const titleIssues = (ofAnnex, withCountry) => {
    const items = [];
    const symbols = [...new Set(ofAnnex.map((s) => s.symbol))];
    const info = (sym) => titleInfo(sym, state.titles, ofAnnex.find((s) => s.symbol === sym && s.isin)?.isin || '');
    const noCode = symbols.filter((sym) => !info(sym).code);
    if (noCode.length) items.push({ level: 'error', text: `Falta o código de ${list(noCode)}.`, anchor: 'decl-titles-title' });
    if (withCountry) {
      const noCountry = symbols.filter((sym) => !info(sym).country);
      if (noCountry.length) items.push({ level: 'error', text: `Falta o país da fonte de ${list(noCountry)} (vem do ISIN).`, anchor: 'decl-titles-title' });
    }
    const guessed = symbols.filter((sym) => info(sym).guessed);
    if (guessed.length) items.push({ level: 'warn', text: `O tipo de ${list(guessed)} é um palpite: escolha o tipo certo ou carregue em "Confirmar" (decide o código).`, anchor: 'decl-titles-title' });
    return items;
  };

  // ── Anexo J · 9.2 A ──
  const j = sales.filter((s) => brokers[s.broker || ''] === 'J');
  if (j.length) {
    const items = titleIssues(j, true);
    const noCp = [...new Set(j.map((s) => s.broker))].filter((n) => !(state.brokerCountry || {})[n]);
    if (noCp.length) items.push({ level: 'error', text: `Falta o país da contraparte de ${list(noCp)}.`, anchor: 'decl-brokers-title' });
    group('Anexo J · quadro 9.2 A', items, `${plural(j.length, 'linha pronta', 'linhas prontas')} a copiar.`);
  }

  // ── Anexo G · 9 ──
  const g = sales.filter((s) => brokers[s.broker || ''] === 'G');
  if (g.length) {
    const items = titleIssues(g, false);
    if (!items.length) items.push({ level: 'ok', text: `${plural(g.length, 'linha pronta', 'linhas prontas')} a copiar.` });
    items.push({ level: 'info', text: 'O Portal pode pedir o NIF da entidade emitente ou do fundo; está no extrato do banco.' });
    group('Anexo G · quadro 9', items, '');
  }

  // ── Anexo J · 8 A ──
  const foreignDivs = divs.filter((d) => d.gross != null && d.country !== 'PT');
  if (foreignDivs.length) {
    const noCountry = foreignDivs.filter((d) => !d.country).length;
    group('Anexo J · quadro 8 A', noCountry
      ? [{ level: 'error', text: `${plural(noCountry, 'dividendo sem', 'dividendos sem')} país da fonte.`, tab: 'dividendos' }]
      : [], `${plural(foreignDivs.length, 'dividendo', 'dividendos')} de fonte estrangeira, agrupados por país.`);
  }

  // ── Anexo J · 11 ──
  const abroad = Object.entries(brokers).filter(([, a]) => a === 'J').map(([n]) => n);
  const accounts = state.accounts || [];
  if (abroad.length || accounts.length) {
    const items = [];
    const missing = abroad.filter((n) => !accounts.some((a) => a.institution.toLowerCase().includes(n.toLowerCase())));
    if (missing.length) items.push({ level: 'error', text: `Falta a conta de ${list(missing)}.`, anchor: 'decl-q11-title' });
    const incomplete = accounts.filter((a) => !a.account || !a.country || !a.bic).map((a) => a.institution || 'sem nome');
    if (incomplete.length) items.push({ level: 'error', text: `Faltam dados (BIC, IBAN ou país) na conta de ${list(incomplete)}.`, anchor: 'decl-q11-title' });
    group('Anexo J · quadro 11', items, `${plural(accounts.length, 'conta registada', 'contas registadas')}.`);
  }

  // ── Criptoativos ──
  const crypto = (state.crypto || []).filter((l) => yearOfCrypto(l) === year);
  if (crypto.length) {
    const items = [];
    const bad = crypto.filter((l) => cryptoProblems(l).length).length;
    if (bad) items.push({ level: 'error', text: `${plural(bad, 'lote de cripto tem', 'lotes de cripto têm')} datas ou valores em falta.`, tab: 'cripto' });
    const c = cryptoSummary(state.crypto, year);
    if (c.short.count) items.push({ level: 'info', text: `${plural(c.short.count, 'lote', 'lotes')} com menos de 365 dias (saldo ${fmtSigned(c.short.balance)}): anexo J, quadro 9.4 A, ou anexo G, quadro 18.`, anchor: 'decl-c-short-title' });
    if (c.exempt.count) items.push({ level: 'info', text: `${plural(c.exempt.count, 'lote', 'lotes')} com 365 dias ou mais (saldo ${fmtSigned(c.exempt.balance)}, isento): declara-se no anexo G1, quadro 7.`, anchor: 'decl-c-long-title' });
    items.push({ level: 'warn', text: 'Os códigos dos quadros de criptoativos escolhem-se na lista do Portal: confirme-os ao preencher.' });
    group('Criptoativos', items, '');
  }

  // ── Englobamento ──
  {
    const inp = state.sim?.[year];
    const sum = summary(state.sales, year, brokers);
    const cry = cryptoSummary(state.crypto || [], year);
    const withGross = divs.filter((d) => d.gross != null).map((d) => ({ ...d, creditable: creditable(d) }));
    const items = [];
    if (!sum.total.count && !withGross.length && !cry.short.count) {
      // nothing to compare
    } else if (inp?.base == null) {
      items.push({ level: 'warn', text: 'Indique o rendimento coletável no simulador para saber se compensa englobar.', tab: 'simulador' });
    } else {
      const r = simulate({
        base: inp.base, joint: inp.joint, brackets: bracketsFor(year, state.brackets),
        gains: withCrypto({ total: sum.total.balance, short: sum.shortTerm.balance, long: sum.longTerm.balance }, cry),
        dividends: withGross,
      });
      items.push({
        level: 'info',
        text: r.saving
          ? `${r.best === 'all' ? 'Englobar' : 'Não englobar'} poupa ${fmtEur(r.saving)} (sem englobamento: ${fmtEur(r.separate.total)}; com: ${fmtEur(r.all.total)}).${r.best === 'all' ? ' Marque a opção de englobamento nos anexos onde declara estes rendimentos.' : ''}`
          : `Englobar ou não dá o mesmo (${fmtEur(r.separate.total)}).`,
        tab: 'simulador',
      });
      if (r.obligatory) items.push({ level: 'warn', text: `O saldo de vendas com menos de 365 dias (${fmtSigned(r.gains.short)}) é englobado obrigatoriamente, mesmo sem optar.`, tab: 'simulador' });
      if (r.carryLoss) items.push({ level: 'info', text: `Saldo negativo de ${fmtEur(r.carryLoss)}: só com englobamento pode reportá-lo aos 5 anos seguintes.`, tab: 'simulador' });
    }
    if (items.length) group('Englobamento', items, '');
  }

  // ── Deadline: 1 April to 30 June of the following year ──
  {
    const open = `${year + 1}-04-01`;
    const close = `${year + 1}-06-30`;
    const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
    let item;
    if (today < open) item = { level: 'info', text: `A entrega abre a 1 de abril de ${year + 1} (daqui a ${plural(days(today, open), 'dia', 'dias')}) e fecha a 30 de junho.` };
    else if (today <= close) {
      const left = days(today, close);
      item = { level: left <= 14 ? 'warn' : 'info', text: `Entrega até 30 de junho de ${year + 1}: ${left ? `faltam ${plural(left, 'dia', 'dias')}` : 'é hoje o último dia'}.` };
    } else item = { level: 'warn', text: `O prazo terminou a 30 de junho de ${year + 1}. Ainda pode entregar, fora de prazo e com coima.` };
    group('Prazo', [item], '');
  }

  return groups;
}
