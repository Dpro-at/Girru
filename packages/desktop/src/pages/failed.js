'use strict';
const params = new URLSearchParams(window.location.search);
const $ = id => document.getElementById(id);
const show = (id, text) => { const el = $(id); if (text !== undefined) el.textContent = text; el.hidden = false; };
const version = v => (v ? `Girru ${v}` : 'a newer Girru');
const kind = params.get('kind');
$('reason').textContent = params.get('reason') || 'Unknown problem.';
if (kind === 'migration_failed') {
  // STORE-MAP-01 P3 (FD4a): one plain sentence, the step, the error id.
  $('title').textContent = 'The update could not finish';
  show('lead', 'Nothing was lost. The step that failed was undone, and nothing after it ran.');
  $('reason').textContent = `The update to ${version(params.get('thisVersion'))} stopped at the step “${params.get('step') || 'unknown'}”.`;
  const previous = params.get('previous');
  if (previous) {
    // FD4a: the one main button puts back the backup from before the update and opens the version you had.
    show('lead', 'Girru can put back your data exactly as it was before the update and open the version you had.');
    show('restore', `Restore and open ${version(previous)}`);
    $('retry').classList.remove('primary');
    $('restore').addEventListener('click', () => { $('restore').disabled = true; void window.dproDesktop.restoreFromFailed(); });
  }
  const id = params.get('errorId');
  if (id) {
    show('error-id', `Error id ${id} · copy it if you ask for help`);
    show('copy-id');
    $('copy-id').addEventListener('click', () => { void navigator.clipboard?.writeText(id).then(() => { $('copy-id').textContent = 'Copied'; }); });
  }
} else if (kind === 'layout_newer') {
  // STORE-MAP-01 P3 (FD4b): an older Girru never opens newer data.
  $('title').textContent = 'This workspace needs a newer Girru';
  show('lead', 'Update Girru to open it, or open another workspace.');
  $('reason').textContent = `This workspace was last opened by ${version(params.get('writtenBy'))}. This is ${version(params.get('thisVersion'))}, which does not know the newer layout. Nothing was opened or changed.`;
  $('retry').hidden = true;
  show('update');
  show('workspace');
  $('retry').hidden = true;
  $('update').addEventListener('click', () => window.dproDesktop.updateFromFailed());
  $('workspace').addEventListener('click', () => window.dproDesktop.otherWorkspace());
} else if (kind === 'unreadable_data' || kind === 'missing_workspace') {
  // SIGNIN-01: Girru picks the workspace by itself; when the earlier one cannot be opened it says so plainly,
  // never treats it as a new installation, and never changes it. A new workspace goes beside it, only on request.
  $('title').textContent = kind === 'unreadable_data' ? 'Your earlier workspace could not be opened' : 'Your workspace folder is missing';
  $('reason').textContent = kind === 'unreadable_data'
    ? 'Girru found data from an earlier installation but could not open it. It was not changed.'
    : 'The folder of the workspace you used last is not there (an unplugged drive?). Nothing was changed.';
  show('lead', 'Choose another workspace, or start a new one beside it.');
  $('retry').classList.remove('primary');
  show('workspace');
  show('new-workspace');
  $('new-workspace').addEventListener('click', () => { $('new-workspace').disabled = true; void window.dproDesktop.startNewWorkspace(); });
  $('workspace').addEventListener('click', () => window.dproDesktop.otherWorkspace());
}
if (params.get('remote') === '1') {
  $('title').textContent = 'Girru could not be reached';
  $('local').hidden = false;
}
$('retry').addEventListener('click', () => window.dproDesktop.retry());
$('logs').addEventListener('click', () => window.dproDesktop.showLogs());
// SIGNIN-01 (D5): Connect is a form on this page (and a sheet in the Girru window), no separate window.
const openForm = () => { $('connect-form').hidden = false; $('actions').hidden = true; $('url').focus(); };
const closeForm = () => { $('connect-form').hidden = true; $('actions').hidden = false; $('connect-error').textContent = ''; };
$('connect').addEventListener('click', openForm);
window.dproDesktop.onShowConnect?.(openForm);
$('connect-cancel').addEventListener('click', closeForm);
$('connect-form').addEventListener('keydown', event => { if (event.key === 'Escape') closeForm(); });
$('connect-form').addEventListener('submit', async event => {
  event.preventDefault();
  $('connect-error').textContent = '';
  const result = await window.dproDesktop.connect($('url').value);
  if (!result?.ok) $('connect-error').textContent = result?.error || 'Could not connect.';
});
$('local').addEventListener('click', () => window.dproDesktop.useLocal());
