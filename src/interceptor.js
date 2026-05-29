(function () {
  if (window.__xDownloaderInjected) return;
  window.__xDownloaderInjected = true;

  const TARGET_ENDPOINTS = ['UserTweets', 'UserTweetsAndReplies'];

  const originalFetch = window.fetch;

  window.fetch = async function (...args) {
    const response = await originalFetch.apply(this, args);

    const url =
      typeof args[0] === 'string'
        ? args[0]
        : args[0] instanceof Request
        ? args[0].url
        : '';

    const isTarget =
      url.includes('/graphql/') &&
      TARGET_ENDPOINTS.some((ep) => url.includes(ep));

    if (isTarget) {
      response.clone().json().then((data) => {
        window.postMessage(
          { type: '__X_DOWNLOADER_TWEETS__', payload: data, url },
          '*'
        );
      }).catch(() => {});
    }

    return response;
  };

  window.postMessage({ type: '__X_DOWNLOADER_READY__' }, '*');
})();
