// Pure DOM projection, also serialized into page.waitForFunction.
// An unrecognized icon is unreadable, never evidence of an empty star.
export function favoriteStarState(svg) {
  if(!svg)return null;
  const use=svg.querySelector('use');
  const symbol=use?.getAttribute('href')??use?.getAttribute('xlink:href');
  if(symbol?.split('#').at(-1)==='onekey-StarSolid')return true;
  if(symbol?.split('#').at(-1)==='onekey-StarOutline')return false;
  const source=svg.getAttribute('data-sentry-source-file');
  if(source?.includes('/solid/'))return true;
  if(source?.includes('/outline/'))return false;
  return null;
}
