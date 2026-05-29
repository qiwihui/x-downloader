const usernameDisplay = document.getElementById('usernameDisplay');
const countDisplay    = document.getElementById('count');
const statusDisplay   = document.getElementById('status');
const startBtn        = document.getElementById('startBtn');
const stopBtn         = document.getElementById('stopBtn');
const exportJsonBtn   = document.getElementById('exportJson');
const exportCsvBtn    = document.getElementById('exportCsv');
const errorDisplay    = document.getElementById('error');

let pollInterval = null;

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isXProfileUrl(url) {
  if (!url) return false;
  return /https:\/\/(x|twitter)\.com\/(?!home|explore|notifications|messages|i\/)[^/?#]+\/?$/.test(url);
}

async function init() {
  const tab = await getActiveTab();

  if (!isXProfileUrl(tab?.url)) {
    statusDisplay.textContent = 'Navigate to an X profile page first.';
    startBtn.disabled = true;
    return;
  }

  try {
    const res = await chrome.tabs.sendMessage(tab.id, { action: 'PING' });
    usernameDisplay.textContent = res?.username || extractUsername(tab.url);
  } catch (_e) {
    usernameDisplay.textContent = extractUsername(tab.url);
  }

  const state = await chrome.runtime.sendMessage({ action: 'GET_STATE' });
  renderState(state);

  if (state?.status === 'collecting') {
    startPolling();
  }
}

function extractUsername(url) {
  try {
    return new URL(url).pathname.replace(/^\//, '').split('/')[0];
  } catch (_e) {
    return 'unknown';
  }
}

function renderState(state) {
  const { status, count } = state || {};
  countDisplay.textContent = count || 0;
  errorDisplay.textContent = '';

  if (status === 'collecting') {
    statusDisplay.textContent = 'Collecting tweets…';
    startBtn.style.display    = 'none';
    stopBtn.style.display     = 'block';
    exportJsonBtn.style.display = 'none';
    exportCsvBtn.style.display  = 'none';
  } else if (status === 'done') {
    statusDisplay.textContent = '✓ Collection complete!';
    startBtn.style.display    = 'block';
    startBtn.textContent      = 'Restart';
    startBtn.disabled         = false;
    stopBtn.style.display     = 'none';
    exportJsonBtn.style.display = 'block';
    exportCsvBtn.style.display  = 'block';
  } else {
    statusDisplay.textContent = 'Ready';
    startBtn.style.display    = 'block';
    startBtn.textContent      = 'Start Collecting';
    startBtn.disabled         = false;
    stopBtn.style.display     = 'none';
    const hasData = (count || 0) > 0;
    exportJsonBtn.style.display = hasData ? 'block' : 'none';
    exportCsvBtn.style.display  = hasData ? 'block' : 'none';
  }
}

function startPolling() {
  stopPolling();
  pollInterval = setInterval(async () => {
    try {
      const state = await chrome.runtime.sendMessage({ action: 'GET_STATE' });
      countDisplay.textContent = state?.count || 0;
      if (state?.status !== 'collecting') {
        stopPolling();
        renderState(state);
      }
    } catch (_e) {
      stopPolling();
    }
  }, 800);
}

function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

startBtn.addEventListener('click', async () => {
  errorDisplay.textContent = '';
  const tab = await getActiveTab();
  try {
    await chrome.tabs.sendMessage(tab.id, { action: 'START_COLLECTING' });
    renderState({ status: 'collecting', count: 0 });
    startPolling();
  } catch (_e) {
    errorDisplay.textContent = 'Could not connect. Try refreshing the page.';
  }
});

stopBtn.addEventListener('click', async () => {
  stopPolling();
  const tab = await getActiveTab();
  try {
    await chrome.tabs.sendMessage(tab.id, { action: 'STOP_COLLECTING' });
  } catch (_e) {}
  await chrome.storage.local.set({ status: 'done' });
  const state = await chrome.runtime.sendMessage({ action: 'GET_STATE' });
  renderState({ ...state, status: 'done' });
});

exportJsonBtn.addEventListener('click', async () => {
  exportJsonBtn.disabled = true;
  await chrome.runtime.sendMessage({ action: 'EXPORT', format: 'json' });
  exportJsonBtn.disabled = false;
});

exportCsvBtn.addEventListener('click', async () => {
  exportCsvBtn.disabled = true;
  await chrome.runtime.sendMessage({ action: 'EXPORT', format: 'csv' });
  exportCsvBtn.disabled = false;
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.action === 'STATUS_UPDATE' && message.status === 'done') {
    stopPolling();
    chrome.runtime.sendMessage({ action: 'GET_STATE' }).then(renderState).catch(() => {});
  }
});

init();
