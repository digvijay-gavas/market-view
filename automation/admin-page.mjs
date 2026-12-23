// Collector Admin, described as data (ARC-0004, PL-04): View Back draws this page in View Back Admin
// (http://127.0.0.1:5186/m/market-view/) and answers its buttons through action(). This file only
// says what the page holds and turns the collector's state into what each section shows.
import {reconciliationFeedback, fetchFeedback, stamp} from './admin-feedback.mjs';

export const MESSAGES = {
  SMALLCASE_CONSENT_REQUIRED: 'Groww asks once to authorize smallcase for this account. Open smallcases.groww.in in this Chrome profile, click Login and approve it yourself; the next capture then signs in automatically.',
  SMALLCASE_AUTH_REQUIRED: 'Could not sign in to smallcase with this profile’s Groww session. Open smallcases.groww.in in this Chrome profile and click Login once.',
  SMALLCASE_NOT_SUBSCRIBED: 'This account is not subscribed to the smallcase (it shows Invitation Required). Choose the subscribed account’s profile.',
  SMALLCASE_TIMEOUT: 'The smallcase page did not show its stock weights in time.',
  SMALLCASE_PARTIAL: 'Read the smallcase page but the weights did not add up to 100%; nothing was saved.',
  PNL_DOWNLOAD_NOT_STARTED: 'Groww’s P&L Download did not start a file.', PNL_UNEXPECTED_FILE: 'The downloaded file was not a Groww P&L workbook.', PNL_REPORT_UNRECOGNISED: 'The P&L workbook layout was not recognised.',
  ADMIN_SESSION_REQUIRED: 'This private session has ended. Reopen View Back Admin from its shortcut.',
  ADMIN_BUSY: 'Finish or cancel the current setup first.', COLLECTOR_BUSY: 'The collector is working. Try again when that run finishes.',
  DESKTOP_CLIENT_REQUIRED: 'Save the view-back Google client and connect Google on View Back Admin.',
  GOOGLE_LOGIN_REQUIRED: 'Connect Google on View Back Admin before starting collection.', GOOGLE_LOGIN_TIMEOUT: 'Google sign-in timed out. You can connect again.',
  PIN_MUST_HAVE_FOUR_DIGITS: 'Enter a four-digit Groww PIN.', PIN_REJECTED: 'Groww rejected the PIN. Update it or unlock Groww manually, then reconcile again.',
  PIN_INPUT_CHANGED: 'The Groww PIN form has changed. Unlock it manually in Groww, then reconcile again.',
  PIN_CHECK_REQUIRED: 'A PIN was entered but its result was not confirmed. Open Groww in this profile and unlock it yourself, then save the PIN again here to allow automatic captures.',
  PROFILE_SETUP_REQUIRED: 'Enroll this Groww account to collect its positions.', AUTH_REQUIRED: 'Sign in to this Groww account again.',
  HOLDINGS_TIMEOUT: 'Groww holdings did not finish loading. Try reconciling again.', ACCOUNT_ALREADY_EXISTS: 'That account nickname already exists.',
  INVALID_ACCOUNT: 'Use lowercase letters, numbers, underscores or hyphens for the nickname.',
  SET_EXACT_ROOT_ID_IN_CONFIG: 'Several market-data folders were found. Paste the correct folder link and save it.',
  PAUSE_BEFORE_CHANGING_FOLDER: 'Pause collection before changing the shared folder.', FOLDER_EDITOR_REQUIRED: 'This Google account needs editor access to the chosen Drive folder.',
  CONFIRMATION_TIMEOUT: 'Account confirmation timed out. Enroll again when ready.',
  NO_POSITION_BASELINE: 'No saved holdings were found. Pair an extension and capture holdings, then fetch again.',
  CANCELLED: 'Setup cancelled.', SETUP_OR_RUNTIME_ERROR: 'The operation could not finish. Check the account window and try again.',
  PDFTOTEXT_MISSING: 'pdftotext was not found on this PC (it comes with Git for Windows); dividend reports cannot be read.',
  DIVIDENDS_UNEXPECTED_FILE: 'The downloaded file did not look like Groww’s dividend report.', DIVIDEND_REPORT_UNRECOGNISED: 'The dividend report’s layout was not recognised.',
  DIVIDENDS_VERIFICATION: 'Groww’s reports page asked for a password, code or captcha.', DIVIDENDS_TIMEOUT: 'Groww’s reports page did not offer the dividend report in time.', DIVIDENDS_DOWNLOAD_NOT_STARTED: 'The dividend report download did not start.',
  SAVED_PROFILE_UNAVAILABLE: 'That saved Chrome session is no longer available. Choose another session.',
  PROFILE_BUSY_OR_UNAVAILABLE: 'The saved profile is busy or could not open. Close its other collector window, then retry.',
  NORMAL_CHROME_PROFILE_UNSUPPORTED: 'Choose a saved collector session instead of the normal Chrome data directory.',
  EXTENSION_NOT_PAIRED: 'Pair the extension in this account’s regular Chrome profile first.',
  EXTENSION_CAPTURE_REQUIRED: 'Open the paired Chrome profile and capture today’s holdings from the extension.',
  CHROME_PROFILE_NOT_LINKED: 'Open the correct Chrome profile manually, then load the extension.', OPEN_CHROME_MANUALLY: 'Open the correct Chrome profile manually.',
  INVALID_COLLECTION_WINDOW: 'Choose a window start time that is earlier than its end time.',
  PARTIAL_HOLDINGS: 'Groww returned an incomplete holdings list. No partial positions were saved. Try reconciling again.',
  PIN_REQUIRED: 'Save the Groww PIN here, or unlock Groww manually before reconciling.',
  EXTENSION_OFFLINE: 'Chrome did not respond. Check that the collector extension is installed and enabled in this profile, then retry.',
  CAPTURE_TIMED_OUT: 'Capture timed out. Check Groww in this account’s Chrome profile and try again.',
  INVALID_FREQUENCY: 'Choose price updates every 5–240 minutes.', INVALID_SMALLCASE: 'Use the smallcase ID, e.g. BAMIMO_0002.', UNKNOWN_ACCOUNT: 'Choose one of your accounts.',
  BM_NOT_CONFIGURED: 'Save the BM settings first.', INVALID_TIME: 'Choose a valid time.',
};
export const describe = code => MESSAGES[code] || String(code || '').replaceAll('_', ' ').toLowerCase();
const at = value => value ? stamp(value) : 'Not yet';
const ID = '[a-z0-9_-]+';

export const PAGE = {
  title: 'Market View collector',
  intro: 'Connect your accounts here. Collection runs quietly on this Windows computer and updates your family’s shared data.',
  notice: 'Your private collector settings. PINs are never shown after saving.',
  footer: 'PINs stay encrypted in the private Windows vault. This admin page runs locally and is separate from your public portfolio viewer.',
  messages: MESSAGES,
  sections: [
    {id: 'initialize', eyebrow: 'Get started', title: 'Create your collector',
      fields: [{id: 'account', label: 'First account nickname', pattern: ID, maxlength: 40, hint: 'Use lowercase letters, numbers, underscores or hyphens. You can add other accounts below.'}],
      actions: [{id: 'initialize', label: 'Create collector', submit: true, working: 'Creating…'}]},
    {id: 'job', title: 'Setting up', eyebrow: 'In progress', progress: true,
      actions: [{id: 'confirm', label: 'Confirm account'}, {id: 'cancel', label: 'Cancel', secondary: true}]},
    {id: 'folder', eyebrow: 'Shared data', title: 'Shared market-data folder', wide: false,
      text: 'The collector uses View Back’s Google login (above). It must be able to edit this folder.',
      fields: [{id: 'rootId', label: 'Drive folder link or ID', required: false, placeholder: 'Paste the Drive folder link or ID',
        hint: 'Leave unset to find a single market-data folder automatically. Pause collection before changing it.'}],
      actions: [{id: 'folder', label: 'Save folder', submit: true, secondary: true, working: 'Saving…'}]},
    {id: 'collection', eyebrow: 'Automatic updates', title: 'Collection', wide: false,
      text: 'How often shared prices update, and when Chrome collects fresh positions during NSE market hours. Keep this computer awake and your Windows user signed in; market hours and holidays are checked automatically.',
      fields: [
        {id: 'open', label: 'Collection window opens (IST)', type: 'time'}, {id: 'close', label: 'Collection window closes (IST)', type: 'time', hint: 'Automatic collection only runs between these times on market days.'},
        {id: 'pricesEnabled', label: 'Update shared prices automatically', type: 'checkbox', hint: 'Turn off to stop price fetching; daily position collection keeps running.'},
        {id: 'pnlEnabled', label: 'Download each account’s P&L report weekly', type: 'checkbox', hint: 'Keeps purchase lots current for XIRR. Saved to market-data/market-view-data; the Market app’s files are never changed.'},
        {id: 'minutes', label: 'Price updates every (minutes)', type: 'number', min: 5, max: 240, step: 1},
        {id: 'positionsCadence', label: 'Collect Groww positions', type: 'select'},
        {id: 'dailyCapture', label: 'Daily capture, every day (holidays too)', type: 'checkbox'},
        {id: 'dailyCaptureAt', label: 'Daily capture time (IST)', type: 'time', hint: 'Visits every paired Chrome profile once a day: refreshes positions and BM weights (P&L weekly) and keeps each Groww and smallcase sign-in active. If this PC is off at that time, it runs once when it next starts.'},
      ],
      actions: [{id: 'frequency', label: 'Save collection settings', submit: true, secondary: true, working: 'Saving…'},
        {id: 'start', label: 'Start automatic collection', working: 'Starting…'}, {id: 'pause', label: 'Pause collection', secondary: true, working: 'Pausing…'},
        {id: 'fetch', label: 'Fetch now', secondary: true, working: 'Fetching…'}, {id: 'reconcile-all', label: 'Reconcile all', secondary: true, working: 'Reconciling…'}]},
    {id: 'accounts', eyebrow: 'Chrome extension', title: 'Your family’s accounts',
      text: 'Use each account’s existing signed-in Chrome profile. Install the extension once from the folder below (Load unpacked in chrome://extensions; after an update, Reload it there), create a pairing code, then confirm the account inside the extension.',
      fields: [{id: 'extensionFolder', label: 'Extension folder (copy this path)', type: 'readonly'},
        {id: 'account', label: 'Add an account nickname', pattern: ID, maxlength: 40, placeholder: 'e.g. swati'}],
      actions: [{id: 'add-account', label: 'Add account', submit: true, secondary: true, working: 'Adding…'}],
      item: {
        fields: [{id: 'pin', label: 'Groww PIN', type: 'password', pattern: '[0-9]{4}', maxlength: 4, inputmode: 'numeric'},
          {id: 'code', label: 'One-time pairing code', type: 'readonly', hint: 'Paste this into the extension in the correct Chrome profile.'}],
        actions: [{id: 'pin', label: 'Save PIN', submit: true, secondary: true, working: 'Saving…'},
          {id: 'open-account-chrome', label: 'Open account Chrome profile', secondary: true, working: 'Opening…'},
          {id: 'pair-extension', label: 'Pair Chrome extension', working: 'Creating code…'},
          {id: 'capture-extension', label: 'Reconcile positions', secondary: true, working: 'Requesting…'},
          {id: 'capture-dividends', label: 'Download dividends now', secondary: true, working: 'Requesting…'},
          {id: 'revoke-extension', label: 'Revoke extension pairing', secondary: true, working: 'Revoking…', confirm: 'Revoke this account’s extension pairing? It needs a new pairing code afterwards.'}],
      }},
    {id: 'bm', eyebrow: 'BM smallcase', title: 'BM weights', wide: false,
      text: 'Target weights of your subscribed smallcase, read from smallcases.groww.in in the paired Chrome profile you choose. Saved to market-data/market-view-data.',
      fields: [{id: 'id', label: 'Smallcase ID', pattern: '[A-Za-z0-9_]{1,40}', placeholder: 'BAMIMO_0002'},
        {id: 'account', label: 'Read using the Chrome profile paired as', type: 'select'},
        {id: 'bmEnabled', label: 'Capture daily, during that profile’s positions capture', type: 'checkbox'}],
      actions: [{id: 'save-bm', label: 'Save BM settings', submit: true, working: 'Saving…'}, {id: 'capture-bm', label: 'Capture BM now', secondary: true, working: 'Requesting…'}]},
    {id: 'scripts', eyebrow: 'Developer', title: 'Script runner', wide: false,
      text: 'Lets Claude run short scripts in a paired profile’s Groww pages (groww.in and smallcases.groww.in only) to explore a page before changing the extension. Off until you turn it on; it turns itself off after 30 minutes or when this admin process restarts. Every script and result is logged to script-runner.log in the collector folder.',
      actions: [{id: 'script-enable', label: 'Turn on for 30 minutes'}, {id: 'script-disable', label: 'Turn off', secondary: true}], list: true},
    {id: 'history', eyebrow: 'Recent syncs', title: 'Recent syncs', list: true},
  ],
};

const CADENCE = [{value: 'daily', label: 'Once per market day'}, {value: 'each-run', label: 'Every automatic update'}, {value: 'evening', label: 'Only in the daily capture'}];
const busyJob = job => job && ['running', 'signin', 'confirm'].includes(job.phase);
const result = feedback => feedback && feedback.message ? {text: feedback.message, error: feedback.phase === 'failed', busy: feedback.phase === 'busy'} : null;
const tone = phase => phase === 'failed' ? 'warn' : phase === 'complete' ? 'ready' : '';

function holdingsDetail(d) {
  if (!d) return '';
  return d.reason === 'count-mismatch' ? ' (' + d.rows + ' of ' + d.expected + ' holdings read)' : d.reason === 'row-format' ? ' (holding row ' + d.row + ' of ' + d.rows + ' has an unexpected layout)'
    : d.reason === 'row-link' ? ' (holding row ' + d.row + ' has no stock link)' : ' (no holding rows found)';
}
function extrasLine(x) {
  if (!x) return '';
  const parts = [];
  if (x.pnl) parts.push(x.pnl.error ? 'P&L report: ' + describe(x.pnl.error) : 'P&L lots: ' + x.pnl.lots + ' as of ' + x.pnl.asOf + (x.pnl.publishedAt ? '' : ' (publishing…)') + (x.pnl.coverFrom ? ' · re-fetching daily until it covers ' + x.pnl.coverFrom : ''));
  if (x.dividends) parts.push(x.dividends.error ? 'Dividend report: ' + describe(x.dividends.error) : 'Dividends: ' + x.dividends.credits + ' credits to ' + x.dividends.asOf + (x.dividends.publishedAt ? '' : ' (publishing…)'));
  for (const [id, b] of Object.entries(x.bm || {})) parts.push(b.error ? 'BM ' + id.toUpperCase() + ': ' + describe(b.error) : 'BM weights: ' + b.stocks + ' stocks, ' + stamp(b.capturedAt));
  return parts.join(' · ');
}

// The collector's state (AdminService.status) as the page's view state.
export function pageStatus(state) {
  if (!state.initialized) {
    const hidden = Object.fromEntries(PAGE.sections.filter(s => s.id !== 'initialize').map(s => [s.id, {hidden: true}]));
    return {sections: {...hidden, initialize: {values: {account: 'self'}}}};
  }
  state = {...state, accounts: state.accounts ?? []};
  const job = state.job, active = busyJob(job), connected = state.googleConnected, fetching = fetchFeedback(state, describe);
  const runner = state.scriptRunner || {enabled: false, recent: []};
  const bm = state.bm, bmStatus = bm?.status;
  const history = Array.isArray(state.syncHistory) ? state.syncHistory : [];
  const confirming = job?.phase === 'confirm';
  return {
    actions: active ? Object.fromEntries(PAGE.sections.flatMap(s => [...(s.actions ?? []), ...(s.item?.actions ?? [])]).map(a => [a.id, ['confirm', 'cancel'].includes(a.id)])) : {},
    sections: {
      initialize: {hidden: true},
      job: job && job.type !== 'fetch' ? {
        badge: {text: job.phase === 'partial' ? 'Partly updated' : job.phase === 'complete' ? 'Succeeded' : job.phase === 'failed' ? 'Needs attention' : job.phase === 'cancelled' ? 'Cancelled' : confirming ? 'Confirm account' : 'In progress', tone: tone(job.phase)},
        text: job.type === 'enroll' ? 'Enroll ' + job.account : 'Refresh shared portfolio',
        progress: active && !confirming ? 'busy' : 100,
        result: {text: job.phase === 'failed' ? describe(job.error) : job.phase === 'cancelled' ? 'Setup was cancelled. You can start again.' : job.phase === 'complete' ? 'Succeeded. Your settings have been saved.'
          : confirming ? 'Check the open Groww window. Only confirm if the visible account belongs to ' + job.account + '.' : 'A dedicated Chrome window is open. Finish sign-in and any OTP there. Return here when holdings load.', error: job.phase === 'failed'},
        labels: {confirm: 'Confirm this is ' + job.account}, hide: {confirm: !confirming, cancel: !active},
      } : {hidden: true},
      folder: {values: {rootId: state.rootId || ''}, disabled: {rootId: state.enabled, folder: state.enabled}},
      collection: {
        badge: state.enabled ? {text: 'Running', tone: 'ready'} : {text: 'Paused'},
        text: ['Scheduled task: ' + (state.taskInstalled ? 'installed' : 'not installed') + ' · Last run: ' + at(state.lastRunAt) + ' · Next run: ' + (state.enabled ? at(state.nextRunAt) : 'paused'),
          (state.dailyCapture ? 'Last daily capture: ' + stamp(state.dailyCapture.completedAt) + (state.dailyCapture.partial ? ' (partly updated).' : '.') : '')
          + (state.dailyAttempt ? ' Last attempt failed ' + stamp(state.dailyAttempt.at) + ' (' + state.dailyAttempt.error + '): ' + (state.dailyAttempt.error === 'GOOGLE_LOGIN_REQUIRED' ? 'reconnect Google above; it will not retry until then.' : 'it retries an hour after a failure.') : '')],
        values: {open: state.schedule?.open || '09:15', close: state.schedule?.close || '15:30', pricesEnabled: state.pricesEnabled !== false, pnlEnabled: state.extrasSettings?.pnlEnabled !== false,
          minutes: (state.schedule?.intervalSeconds || 600) / 60, positionsCadence: state.positionsCadence || 'daily', dailyCapture: state.schedule?.dailyCapture !== false, dailyCaptureAt: state.schedule?.dailyCaptureAt || '20:00'},
        options: {positionsCadence: CADENCE},
        hide: {start: state.enabled, pause: !state.enabled},
        disabled: {start: !connected, fetch: !connected || fetching.phase === 'busy', 'reconcile-all': !connected || fetching.phase === 'busy'},
        results: {fetch: result(fetching), 'reconcile-all': fetching.phase === 'busy' && job?.account ? {text: 'Collecting ' + job.account + '…', busy: true} : null},
        labels: {fetch: fetching.phase === 'busy' ? 'Fetching…' : 'Fetch now'},
      },
      accounts: {
        badge: {text: state.accounts.filter(a => a.extensionPaired).length + ' of ' + state.accounts.length + ' paired'},
        values: {extensionFolder: state.extensionFolder || ''},
        items: state.accounts.map(a => {
          const paired = a.extensionPaired, reconcile = reconciliationFeedback(a, connected, describe);
          const opening = job?.type === 'fetch' && job.account === a.id && job.phase === 'running' && !['queued', 'running', 'captured'].includes(a.reconciliation?.phase);
          return {key: a.id, title: a.id,
            badge: !paired ? {text: 'Not paired'} : a.extensionStale ? {text: 'Reload extension'} : {text: 'Extension paired', tone: 'ready'},
            text: [(paired ? 'Extension ' + (a.extensionVersion || 'older than 1.3.1') + '. ' + (a.extensionStale ? 'Chrome is still running an older copy of it: open chrome://extensions in this profile and click reload. ' : '') : '') + (a.pinSaved ? 'PIN saved encrypted. ' : 'PIN not saved yet. ')
              + (a.extensionError ? describe(a.extensionError) + holdingsDetail(a.extensionErrorDetail) : a.extensionCapturedAt ? 'Captured ' + stamp(a.extensionCapturedAt) : 'No extension capture yet.'),
              ['Positions reconciled: ' + at(a.lastPosition), extrasLine(a.extras)].filter(Boolean).join(' · ')],
            labels: {'pair-extension': paired ? 'Create replacement pairing code' : 'Pair Chrome extension', 'capture-extension': opening ? 'Opening Chrome…' : reconcile.label || 'Reconcile positions'},
            hide: {'open-account-chrome': !a.suggestedProfile, 'revoke-extension': !paired, ...(a.pairingPending ? {} : {code: true})},
            disabled: {'capture-extension': !paired || reconcile.phase === 'busy' || opening, 'capture-dividends': !paired || reconcile.phase === 'busy' || opening},
            results: {'capture-extension': opening ? {text: 'Starting collection in the paired Chrome profile…', busy: true} : result(reconcile)}};
        }),
      },
      bm: {
        badge: {text: !bm ? 'Not set up' : bmStatus?.error ? 'Needs attention' : bmStatus?.capturedAt ? 'Captured' : 'Set up', tone: !bmStatus?.error && bmStatus?.capturedAt ? 'ready' : ''},
        text: !bm ? 'Choose the smallcase and the Chrome profile that is subscribed to it.' : bmStatus?.error ? 'Last attempt ' + stamp(bmStatus.attemptedAt) + ': ' + describe(bmStatus.error)
          : bmStatus?.capturedAt ? bmStatus.stocks + ' stocks captured ' + stamp(bmStatus.capturedAt) + (bmStatus.publishedAt ? ' · saved to Drive' : ' · waiting to save') : 'Not captured yet. Use Capture BM now, or wait for the next positions capture of ' + bm.account + '.',
        values: {id: bm?.id || '', account: bm?.account || '', bmEnabled: state.extrasSettings?.bmEnabled !== false},
        options: {account: state.accounts.map(a => ({value: a.id, label: a.id + (a.extensionPaired ? '' : ' (not paired)'), disabled: !a.extensionPaired}))},
        disabled: {'capture-bm': !bm || !state.accounts.some(a => a.extensionPaired && a.id === bm.account)},
      },
      scripts: {
        badge: runner.enabled ? {text: 'On until ' + new Date(runner.until).toLocaleTimeString('en-IN', {timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit'}), tone: 'ready'} : {text: 'Off'},
        labels: {'script-enable': runner.enabled ? 'Extend to 30 minutes' : 'Turn on for 30 minutes'}, disabled: {'script-disable': !runner.enabled},
        text: runner.recent.length ? 'Recent scripts (newest first):' : 'No scripts run since the admin started.',
        list: runner.recent.map(j => {
          let path = j.url; try { const u = new URL(j.url); path = u.hostname + u.pathname; } catch {}
          return {title: stamp(j.createdAt) + ' · ' + j.account, lines: [path + ' · ' + j.state + (j.error ? ' (' + j.error.split('\n')[0].slice(0, 80) + ')' : '')]};
        }),
      },
      history: {
        text: history[0]?.phase === 'running' ? 'Collection in progress · ' + history[0].scope + ' · ' + stamp(history[0].startedAt) : 'Most recent ' + Math.min(history.length, 8) + ' runs. Only complete captures are published.',
        list: history.length ? history.slice(0, 8).map(entry => ({
          title: ({succeeded: 'Succeeded', partial: 'Partly updated', failed: 'Failed', running: 'In progress', interrupted: 'Interrupted'}[entry.phase] || entry.phase) + ' · ' + entry.source + ' · ' + entry.scope,
          lines: [stamp(entry.startedAt) + (entry.error ? ' · ' + describe(entry.error) : ''),
            ...(entry.accounts || []).map(a => a.account + ' · ' + ({synced: 'Positions synced', captured: 'Captured; waiting for sync', running: 'Collecting…', failed: 'Failed'}[a.phase] || a.phase)
              + (a.error ? ' · ' + describe(a.error) : a.positions !== undefined ? ' · ' + a.positions + ' positions' : ''))],
        })) : [{title: 'No managed syncs yet.'}],
      },
    },
  };
}

const SUCCESS = {pin: 'PIN saved encrypted.', 'revoke-extension': 'Pairing revoked.', folder: 'Shared folder saved.', 'add-account': 'Account added. Pair its extension next.',
  'open-account-chrome': 'Chrome profile opened.', start: 'Automatic collection started.', pause: 'Automatic collection paused.', initialize: 'Collector created.',
  frequency: 'Collection settings saved.', 'save-bm': 'BM settings saved.', confirm: 'Account confirmed.', cancel: 'Cancelled.'};
const SERVICE = {initialize: 'initialize', pin: 'savePin', 'add-account': 'addAccount', folder: 'saveRoot', confirm: 'confirm', cancel: 'cancel', start: 'startSchedule', pause: 'pause',
  fetch: 'fetchNow', 'reconcile-all': 'reconcileAll', frequency: 'saveFrequency', 'open-account-chrome': 'openAccountChrome', 'pair-extension': 'pairExtension',
  'revoke-extension': 'revokeExtension', 'capture-extension': 'requestExtensionCapture', 'capture-dividends': 'captureDividends', 'save-bm': 'saveBm', 'capture-bm': 'captureBm'};

// One button: the page's input (fields of the section or card, plus `item` for a card) to the service.
export async function pageAction(service, id, input) {
  if (id === 'script-enable') { service.scripts.enable(30); return {message: 'Script runner on for 30 minutes.'}; }
  if (id === 'script-disable') { service.scripts.disable(); return {message: 'Script runner off.'}; }
  const method = SERVICE[id];
  if (!method) throw Object.assign(new Error('UNKNOWN_ACTION'), {status: 400});
  const args = {...input};
  if (input.item !== undefined) { args.account = input.item; delete args.item; }
  if (id === 'confirm' || id === 'cancel') args.id = (await service.status()).job?.id;
  const answer = await service[method](args);
  if (answer?.code) return {message: 'Pairing code ready. Valid until ' + stamp(answer.expiresAt) + '.', values: {code: answer.code}};
  if (id === 'capture-extension') return {message: 'Reconciliation requested. Chrome opens automatically.'};
  if (id === 'fetch' || id === 'reconcile-all' || id === 'capture-bm' || id === 'capture-dividends') return {message: 'Collection started. Progress appears here and in Recent syncs.'};
  return {message: SUCCESS[id] || 'Updated.'};
}
