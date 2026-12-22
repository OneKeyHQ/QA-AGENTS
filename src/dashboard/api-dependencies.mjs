// Node caches ESM by URL. Carry the queue's version across relative imports,
// but only within the API directory of the panel that registered this hook.
const root = new URL('../tests/api/', import.meta.url).href;
// A scoped tsx import can prepend its own query string to a file URL.
// Normalize both that entry and every descendant to one ESM identity.
const versionOf = url => /[?&]apiVersion=([a-f0-9-]{36})(?:[?&#]|$)/.exec(url)?.[1];

export async function resolve(specifier, context, nextResolve) {
  const result = await nextResolve(specifier, context);
  if (!result.url.startsWith(root)) return result;
  const version = versionOf(result.url) || (context.parentURL?.startsWith(root) && versionOf(context.parentURL));
  if (!version) return result;
  const url = new URL(result.url);
  if (url.pathname.endsWith('.mjs')) url.searchParams.delete('tsx-namespace');
  url.searchParams.set('apiVersion', version);
  return {...result, url:url.href};
}
