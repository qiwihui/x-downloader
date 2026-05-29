let collecting = false;
let scrollTimer = null;
let lastTweetCount = 0;
let stallCounter = 0;

window.addEventListener('message', (event) => {
  if (event.source !== window) return;

  if (event.data?.type === '__X_DOWNLOADER_TWEETS__') {
    chrome.runtime.sendMessage({
      action: 'TWEETS_INTERCEPTED',
      payload: event.data.payload,
      url: event.data.url,
    }).catch(() => {});
  }

  if (event.data?.type === '__X_DOWNLOADER_READY__') {
    chrome.runtime.sendMessage({ action: 'INTERCEPTOR_READY' }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === 'START_COLLECTING') {
    startCollecting();
    sendResponse({ ok: true });
  }

  if (message.action === 'STOP_COLLECTING') {
    stopScrolling();
    sendResponse({ ok: true });
  }

  if (message.action === 'PING') {
    sendResponse({ alive: true, username: detectUsername() });
  }

  return true;
});

function detectUsername() {
  const match = location.pathname.match(/^\/([^/?#]+)/);
  return match ? match[1] : null;
}

function startCollecting() {
  collecting = true;
  stallCounter = 0;
  lastTweetCount = 0;

  chrome.runtime.sendMessage({
    action: 'COLLECTION_STARTED',
    username: detectUsername(),
  }).catch(() => {});

  chrome.runtime.sendMessage({ action: 'INJECT_INTERCEPTOR' }).catch(() => {});

  startScrolling();
}

function startScrolling() {
  if (scrollTimer) clearInterval(scrollTimer);

  scrollTimer = setInterval(async () => {
    if (!collecting) return;

    window.scrollBy({ top: 800, behavior: 'smooth' });

    try {
      const { tweetCount } = await chrome.runtime.sendMessage({ action: 'GET_COUNT' });

      if (tweetCount === lastTweetCount) {
        stallCounter++;
      } else {
        stallCounter = 0;
        lastTweetCount = tweetCount;
      }

      const atBottom =
        window.innerHeight + window.scrollY >= document.body.scrollHeight - 200;

      if (stallCounter >= 5 || (atBottom && stallCounter >= 2)) {
        chrome.runtime.sendMessage({ action: 'COLLECTION_COMPLETE' }).catch(() => {});
        stopScrolling();
      }
    } catch (_e) {
      // background may have restarted — keep scrolling
    }
  }, 1200);
}

function stopScrolling() {
  collecting = false;
  if (scrollTimer) {
    clearInterval(scrollTimer);
    scrollTimer = null;
  }
}
