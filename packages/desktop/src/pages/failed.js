'use strict';
const t = window.girruT;
const params = new URLSearchParams(window.location.search);
const $ = id => document.getElementById(id);
const show = (id, text) => { const el = $(id); if (text !== undefined) el.textContent = text; el.hidden = false; };
const version = v => (v ? t('desktop.versionNamed', { version: v }) : t('desktop.versionNewer'));
const kind = params.get('kind');
$('reason').textContent = params.get('reason') || t('desktop.failedUnknown');
if (kind === 'migration_failed') {
  // STORE-MAP-01 P3 (FD4a): one plain sentence, the step, the error id.
  $('title').textContent = t('desktop.updateFailedTitle');
  show('lead', t('desktop.updateFailedLead'));
  $('reason').textContent = t('desktop.updateFailedReason', { version: version(params.get('thisVersion')), step: params.get('step') || t('desktop.updateFailedStepUnknown') });
  const previous = params.get('previous');
  if (previous) {
    // FD4a: the one main button puts back the backup from before the update and opens the version you had.
    show('lead', t('desktop.updateRestoreLead'));
    show('restore', t('desktop.updateRestore', { version: version(previous) }));
    $('retry').classList.remove('primary');
    $('restore').addEventListener('click', () => { $('restore').disabled = true; void window.dproDesktop.restoreFromFailed(); });
  }
  const id = params.get('errorId');
  if (id) {
    show('error-id', t('desktop.errorId', { id }));
    show('copy-id');
    $('copy-id').addEventListener('click', () => { void navigator.clipboard?.writeText(id).then(() => { $('copy-id').textContent = t('desktop.failedCopied'); }); });
  }
} else if (kind === 'layout_newer') {
  // STORE-MAP-01 P3 (FD4b): an older Girru never opens newer data.
  $('title').textContent = t('desktop.newerTitle');
  show('lead', t('desktop.newerLead'));
  $('reason').textContent = t('desktop.newerReason', { writtenBy: version(params.get('writtenBy')), thisVersion: version(params.get('thisVersion')) });
  $('retry').hidden = true;
  show('update');
  show('workspace');
  $('retry').hidden = true;
  $('update').addEventListener('click', () => window.dproDesktop.updateFromFailed());
  $('workspace').addEventListener('click', () => window.dproDesktop.otherWorkspace());
} else if (kind === 'unreadable_data' || kind === 'missing_workspace') {
  // SIGNIN-01: Girru picks the workspace by itself; when the earlier one cannot be opened it says so plainly,
  // never treats it as a new installation, and never changes it. A new workspace goes beside it, only on request.
  $('title').textContent = t(kind === 'unreadable_data' ? 'desktop.unreadableTitle' : 'desktop.missingTitle');
  $('reason').textContent = t(kind === 'unreadable_data' ? 'desktop.unreadableReason' : 'desktop.missingReason');
  show('lead', t('desktop.workspaceLead'));
  $('retry').classList.remove('primary');
  show('workspace');
  show('new-workspace');
  $('new-workspace').addEventListener('click', () => { $('new-workspace').disabled = true; void window.dproDesktop.startNewWorkspace(); });
  $('workspace').addEventListener('click', () => window.dproDesktop.otherWorkspace());
}
if (params.get('remote') === '1') {
  $('title').textContent = t('desktop.failedUnreachable');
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
  if (!result?.ok) $('connect-error').textContent = result?.error || t('desktop.connectFailed');
});
$('local').addEventListener('click', () => window.dproDesktop.useLocal());
