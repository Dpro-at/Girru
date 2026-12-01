'use strict';
// SIGNIN-01 (SI6–SI8): Uninstall Girru. Keep is the default; Delete needs DELETE typed. The app (main process)
// decides what may be deleted: only folders Girru made inside its own app-data folder.
const api = window.dproDesktop;
const t = window.girruT;
const $ = id => document.getElementById(id);
const step = name => {
  for (const s of ['data', 'delete', 'done']) { $(`step-${s}`).hidden = s !== name; }
  const at = { data: 0, delete: 1, done: 2 }[name];
  ['dot-data', 'dot-remove', 'dot-done'].forEach((id, i) => { const el = $(id); if (i === at) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current'); if (i < at) el.dataset.done = '1'; else delete el.dataset.done; });
};
const choice = () => document.querySelector('input[name="data"]:checked')?.value === 'delete';
let busy = false;
async function run(deleteData) {
  if (busy) return; busy = true; $('error').textContent = '';
  try {
    const result = await api.uninstallRun(deleteData, $('confirm').value);
    if (!result?.ok) { $('error').textContent = result?.error || t('desktop.uninstallFailed'); if (!deleteData) step('data'); return; }
    $('done-text').textContent = t(result.deleted ? 'desktop.uninstallDoneDeleted' : 'desktop.uninstallDoneKept');
    if (!result.removedApp) $('done-text').textContent += ` ${t('desktop.uninstallFromSource')}`;
    step('done');
  } finally { busy = false; }
}
void api.uninstallInfo().then(info => {
  if (!info) return;
  if (info.owner) $('warn-text').textContent = Number.isSafeInteger(info.agents)
    ? t('desktop.uninstallWarnOwnerAgents', { owner: info.owner, count: info.agents })
    : t('desktop.uninstallWarnOwner', { owner: info.owner });
  if (Array.isArray(info.keptFolders) && info.keptFolders.length) {
    $('kept').hidden = false;
    $('kept').textContent = t('desktop.uninstallKeptFolders', { folders: info.keptFolders.join(', ') });
  }
}).catch(() => {});
$('cancel').addEventListener('click', () => window.close());
$('backup').addEventListener('click', () => { void api.uninstallBackup(); });
$('next').addEventListener('click', () => { if (choice()) { step('delete'); $('confirm').focus(); } else void run(false); });
$('back').addEventListener('click', () => { $('confirm').value = ''; $('delete').disabled = true; step('data'); });
$('confirm').addEventListener('input', () => { $('delete').disabled = $('confirm').value !== 'DELETE'; });
$('delete').addEventListener('click', () => { if ($('confirm').value === 'DELETE') void run(true); });
$('close').addEventListener('click', () => { void api.uninstallClose(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !$('step-data').hidden) window.close(); });
