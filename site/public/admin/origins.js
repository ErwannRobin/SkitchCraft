// The origin of a download, named for people: the search engine, assistant or site the visitor came from
// (public/origin.js hands it to the download as ?from=). No DOM: src/origin.test.js tests it in Node.

/** Known origins: a referring host (or a utm_source tag) and its name. The first match wins. */
const NAMES = [
  [/^(chatgpt|openai)$|(^|\.)(chatgpt|openai)\.com$|^com\.openai\.chatgpt$/, "ChatGPT"],
  [/^gemini$|^gemini\.google\.com$/, "Gemini"],
  [/^claude$|(^|\.)claude\.ai$/, "Claude"],
  [/^perplexity$|(^|\.)perplexity\.ai$/, "Perplexity"],
  [/^copilot$|^copilot\.microsoft\.com$/, "Copilot"],
  [/^google$|^google\.[a-z]{2,3}(\.[a-z]{2})?$|^com\.google\.android\.googlequicksearchbox$/, "Google"],
  [/^bing$|(^|\.)bing\.com$/, "Bing"],
  [/^duckduckgo$|(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/^ecosia$|(^|\.)ecosia\.org$/, "Ecosia"],
  [/^reddit$|(^|\.)reddit\.com$|^com\.reddit\.frontpage$/, "Reddit"],
  [/^github$|^github\.com$/, "GitHub"],
  [/^producthunt$|(^|\.)producthunt\.com$/, "Product Hunt"],
  [/^hackernews$|^news\.ycombinator\.com$/, "Hacker News"],
  [/^(twitter|x)$|^(t\.co|x\.com|twitter\.com)$/, "X (Twitter)"],
];

export function originName(origin) {
  return NAMES.find(([pattern]) => pattern.test(origin))?.[1] ?? origin;
}

/**
 * Where the visitor of a download came from. A download without ?from= (counted before it existed, or a direct link on
 * another site) has only its referring site, which says nothing when it is this site (`host`).
 */
export function downloadOrigin(record, host) {
  const own = ["skitchcraft.com", host.replace(/^www\./, "")];
  const origin = record.origin || (own.includes(record.referrer) ? "" : record.referrer);
  return origin ? originName(origin) : "Direct or unknown";
}
