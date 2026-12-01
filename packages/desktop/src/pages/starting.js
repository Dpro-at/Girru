'use strict';
const t = window.girruT;
const status = document.getElementById('start-status');
// The main process names the stage in English; only these stages are shown, in the page's language.
const stages = new Map([
  ['Looking for an existing workspace…', 'desktop.startingLooking'],
  ['Checking the installation files…', 'desktop.startingChecking'],
  ['Preparing your workspace…', 'desktop.startingPreparing'],
  ['Starting the local engine…', 'desktop.startingEngine'],
  ['Opening your workspace…', 'desktop.startingOpening'],
]);
const initial = new URLSearchParams(window.location.search).get('status');
if (stages.has(initial)) status.textContent = t(stages.get(initial));
window.dproDesktop?.onStartupStatus(value => {
  if (stages.has(value)) status.textContent = t(stages.get(value));
});
