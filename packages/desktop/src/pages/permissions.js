'use strict';
const api = window.dproDesktop;
const t = window.girruT;
const toggle = document.getElementById('microphone');
const files = document.getElementById('files');
const next = document.getElementById('next');
const error = document.getElementById('error');
let busy = false;
function showNotifications(value) {
  const sent = value?.notifications === 'sent';
  document.getElementById('notifications').setAttribute('aria-checked', String(sent));
  document.getElementById('notifications-label').textContent = t(sent ? 'desktop.notificationsTestSent' : 'desktop.enable');
  document.getElementById('notifications-status').textContent = t(({ 'not-requested': 'desktop.permissionsNotRequested', requested: 'desktop.notificationsRequested', sent: 'desktop.notificationsSent', failed: 'desktop.notificationsFailed', unavailable: 'desktop.notificationsUnavailable' })[value?.notifications] || 'desktop.permissionsNotRequested');
}
function show(value) {
  if (!value) throw new Error('Unavailable');
  showNotifications(value);
  const granted = value.microphone === 'granted';
  toggle.setAttribute('aria-checked', String(granted));
  toggle.disabled = busy || granted || value.microphone === 'restricted';
  next.disabled = busy || !value.files;
  files.setAttribute('aria-checked', String(value.files));
  files.disabled = busy;
  document.getElementById('files-status').textContent = value.files ? t('desktop.enabled') : (value.folders?.map(folder => t('desktop.folderStatus', { name: folder.name, status: t(folder.status === 'granted' ? 'desktop.folderAllowed' : folder.status === 'denied' ? 'desktop.folderDenied' : folder.status === 'missing' ? 'desktop.folderMissing' : 'desktop.folderUnavailable') })).join(' · ') || t('desktop.permissionsNotRequested'));
  document.getElementById('files-label').textContent = t(value.files ? 'desktop.enabled' : value.folders?.some(folder => folder.status === 'denied') ? 'desktop.openSettings' : 'desktop.enable');
  document.getElementById('microphone-status').textContent = t(granted ? 'desktop.enabled' : value.microphone === 'denied' ? 'desktop.permissionsNotEnabled' : value.microphone === 'restricted' ? 'desktop.microphoneRestricted' : 'desktop.permissionsNotEnabledYet');
  document.getElementById('microphone-label').textContent = t(granted ? 'desktop.enabled' : value.microphone === 'denied' ? 'desktop.openSettings' : 'desktop.enable');
  document.getElementById('help').textContent = t(value.files ? 'desktop.permissionsHelpEnabled' : 'desktop.permissionsHelpRequest');
  if (value.platform === 'win32') { document.getElementById('files').closest('.permission-row').hidden = true; document.getElementById('full-disk-row').hidden = true; }
}
async function refresh() { if (busy) return; try { show(await api.permissionStatus()); } catch { error.textContent = t('desktop.permissionsStatusUnavailable'); } }
toggle.addEventListener('click', async () => {
  busy = true; toggle.disabled = true; next.disabled = true; error.textContent = '';
  try { const value = await api.enableMicrophone(); busy = false; show(value); }
  catch { busy = false; toggle.disabled = false; error.textContent = t('desktop.permissionsRequestFailed'); }
});
files.addEventListener('click', async () => {
  busy = true; files.disabled = true; toggle.disabled = true; next.disabled = true; error.textContent = '';
  try { const value = await api.enableFiles(); busy = false; show(value); } catch { busy = false; files.disabled = false; error.textContent = t('desktop.permissionsFilesFailed'); await refresh(); }
});
document.getElementById('notifications').addEventListener('click', async () => {
  const button = document.getElementById('notifications'); button.disabled = true;
  try { showNotifications(await api.enableNotifications());  }
  catch { error.textContent = t('desktop.notificationsRequestFailed'); }
  finally { button.disabled = false; }
});
document.getElementById('notification-settings').addEventListener('click', async () => { try { await api.notificationSettings(); } catch { error.textContent = t('desktop.notificationsSettingsFailed'); } });
document.getElementById('full-disk').addEventListener('click', async () => {
  const button = document.getElementById('full-disk'); button.disabled = true;
  try { const result = await api.fullDiskSettings(); document.getElementById('full-disk-label').textContent = t('desktop.fullDiskCheckSettings'); document.getElementById('full-disk-status').textContent = t(result?.status === 'unavailable' ? 'desktop.fullDiskUnavailable' : 'desktop.fullDiskAttempted'); }
  catch { error.textContent = t('desktop.fullDiskFailed'); }
  finally { button.disabled = false; }
});
next.addEventListener('click', async () => { next.disabled = true; try { if (!await api.permissionsNext()) await refresh(); } catch { error.textContent = t('desktop.permissionsContinueFailed'); await refresh(); } });
window.addEventListener('focus', refresh);
void refresh();
