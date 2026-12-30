// The import dialog, shared by sales and dividends: paste or pick a file, preview, then replace or append.
import { $ } from './state.js';

const dialog = $('#import-dialog');
let current = null; // { parse(text) → { items, summary }, apply(items, mode) }
let pending = null;

export function openImport({ title, hint, parse, apply }) {
  current = { parse, apply };
  pending = null;
  $('#import-title').textContent = title;
  $('#import-hint').textContent = hint;
  $('#import-text').value = '';
  $('#import-file').value = '';
  $('#import-preview').textContent = '';
  $('#import-error').textContent = '';
  $('#import-go').disabled = true;
  dialog.showModal();
  $('#import-text').focus();
}

function preview(text) {
  $('#import-error').textContent = '';
  $('#import-preview').textContent = '';
  $('#import-go').disabled = true;
  pending = null;
  if (!text.trim() || !current) return;
  try {
    const { items, summary } = current.parse(text);
    if (!items.length) throw new Error('Não encontrei linhas para importar neste conteúdo.');
    pending = items;
    $('#import-preview').textContent = summary;
    $('#import-go').disabled = false;
  } catch (err) {
    $('#import-error').textContent = err.message;
  }
}

$('#import-text').addEventListener('input', (e) => preview(e.target.value));
$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const text = await file.text();
  $('#import-text').value = text;
  preview(text);
});
$('#import-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pending || !current) return;
  const mode = new FormData(e.target).get('mode');
  dialog.close();
  current.apply(pending, mode);
});
