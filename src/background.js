chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const tabId = sender.tab?.id;

  switch (message.action) {
    case 'INJECT_INTERCEPTOR':
      chrome.scripting
        .executeScript({
          target: { tabId },
          files: ['src/interceptor.js'],
          world: 'MAIN',
        })
        .then(() => sendResponse({ ok: true }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;

    case 'COLLECTION_STARTED':
      chrome.storage.local.set({
        tweets: [],
        username: message.username,
        status: 'collecting',
        count: 0,
      });
      sendResponse({ ok: true });
      break;

    case 'TWEETS_INTERCEPTED':
      handleTweetsIntercepted(message.payload, sendResponse);
      return true;

    case 'GET_COUNT':
      chrome.storage.local.get(['count'], (result) => {
        sendResponse({ tweetCount: result.count || 0 });
      });
      return true;

    case 'COLLECTION_COMPLETE':
      chrome.storage.local.set({ status: 'done' });
      chrome.runtime
        .sendMessage({ action: 'STATUS_UPDATE', status: 'done' })
        .catch(() => {});
      sendResponse({ ok: true });
      break;

    case 'GET_STATE':
      chrome.storage.local.get(['tweets', 'username', 'status', 'count'], sendResponse);
      return true;

    case 'EXPORT':
      handleExport(message.format, sendResponse);
      return true;

    case 'RESET':
      chrome.storage.local.set({ tweets: [], count: 0, status: 'idle' });
      sendResponse({ ok: true });
      break;

    default:
      sendResponse({ ok: false, error: 'Unknown action' });
  }
});

async function handleTweetsIntercepted(data, sendResponse) {
  const extracted = extractTweets(data);
  if (extracted.length === 0) {
    sendResponse({ ok: true, added: 0 });
    return;
  }

  const stored = await chrome.storage.local.get(['tweets']);
  const existing = stored.tweets || [];
  const existingIds = new Set(existing.map((t) => t.id));
  const newTweets = extracted.filter((t) => t.id && !existingIds.has(t.id));
  const merged = existing.concat(newTweets);

  await chrome.storage.local.set({ tweets: merged, count: merged.length });
  sendResponse({ ok: true, added: newTweets.length });
}

function extractTweets(graphqlResponse) {
  const tweets = [];
  try {
    const instructions =
      graphqlResponse?.data?.user?.result?.timeline_v2?.timeline?.instructions || [];

    for (const instruction of instructions) {
      if (instruction.type === 'TimelineAddEntries') {
        for (const entry of instruction.entries || []) {
          const tweet = parseTweetEntry(entry);
          if (tweet) tweets.push(tweet);
        }
      }
    }
  } catch (_e) {
    // malformed response — skip silently
  }
  return tweets;
}

function parseTweetEntry(entry) {
  try {
    const itemContent = entry?.content?.itemContent;
    if (!itemContent) return null;

    const tweetResult = itemContent.tweet_results?.result;
    if (!tweetResult) return null;

    // Some entries nest the actual tweet under .tweet
    const tweet = tweetResult.__typename === 'Tweet' ? tweetResult : tweetResult.tweet;
    if (!tweet) return null;

    const legacy = tweet.legacy || {};
    if (!legacy.id_str) return null;

    const userLegacy = tweet.core?.user_results?.result?.legacy || {};
    const isBlueVerified = tweet.core?.user_results?.result?.is_blue_verified || false;

    const media = (legacy.entities?.media || []).map((m) => ({
      type: m.type,
      url: m.media_url_https,
      expandedUrl: m.expanded_url,
    }));

    return {
      id: legacy.id_str,
      text: legacy.full_text || legacy.text || '',
      createdAt: legacy.created_at,
      lang: legacy.lang,
      likes: legacy.favorite_count || 0,
      retweets: legacy.retweet_count || 0,
      replies: legacy.reply_count || 0,
      quotes: legacy.quote_count || 0,
      isRetweet: !!legacy.retweeted_status_result,
      isQuote: legacy.is_quote_status || false,
      author: {
        id: userLegacy.id_str,
        name: userLegacy.name,
        screenName: userLegacy.screen_name,
        verified: userLegacy.verified || isBlueVerified,
      },
      retweetedFrom:
        legacy.retweeted_status_result?.result?.core?.user_results?.result?.legacy
          ?.screen_name || null,
      media,
      url: `https://x.com/${userLegacy.screen_name}/status/${legacy.id_str}`,
    };
  } catch (_e) {
    return null;
  }
}

async function handleExport(format, sendResponse) {
  const stored = await chrome.storage.local.get(['tweets', 'username']);
  const tweets = stored.tweets || [];
  const username = stored.username || 'unknown';
  const timestamp = new Date().toISOString().slice(0, 10);

  let content, mimeType, filename;

  if (format === 'json') {
    content = JSON.stringify(tweets, null, 2);
    mimeType = 'application/json';
    filename = `${username}_tweets_${timestamp}.json`;
  } else {
    const headers = [
      'id', 'createdAt', 'text', 'likes', 'retweets', 'replies', 'quotes',
      'isRetweet', 'isQuote', 'authorName', 'authorScreenName', 'authorVerified',
      'retweetedFrom', 'url',
    ];
    const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = tweets.map((t) =>
      [
        t.id, t.createdAt, t.text, t.likes, t.retweets, t.replies, t.quotes,
        t.isRetweet, t.isQuote,
        t.author?.name, t.author?.screenName, t.author?.verified,
        t.retweetedFrom, t.url,
      ].map(escape).join(',')
    );
    content = [headers.join(','), ...rows].join('\n');
    mimeType = 'text/csv';
    filename = `${username}_tweets_${timestamp}.csv`;
  }

  const dataUrl =
    'data:' + mimeType + ';charset=utf-8,' + encodeURIComponent(content);

  chrome.downloads.download(
    { url: dataUrl, filename, saveAs: true },
    (downloadId) => {
      sendResponse({ ok: true, downloadId });
    }
  );
}
