// A tab highlight can commit before its virtual rows; neither alone is ready.
export function coherentFavoriteView({selected, query, stars, recommended, topCount}) {
  if(selected!=='自选'||query!=='')return false;
  if(!stars.length)return recommended&&!(topCount>0);
  return topCount!==0&&stars.every(Boolean);
}

// FavoritesBar.web.tsx now renders useWebPointerReorder's direct children.
// Keep the legacy attributes for older builds. Use browser-native CSS here:
// the same selectors are also passed to document.querySelector in the app.
const pointerRow = 'div[tabindex="0"][style*="flex-shrink: 0"]';
export const favoriteBarSelector = [
  '[data-rbd-droppable-id="favorites-bar"]',
  'div[style*="overflow-x: auto"][style*="scrollbar-width: none"]' +
    `[style*="flex-direction: row"]:has(> ${pointerRow})`,
].join(', ');
export const favoriteRowSelector = `[data-rbd-draggable-id], :scope > ${pointerRow}`;
export const favoriteBar = page => page.locator(favoriteBarSelector).filter({visible:true});
export const favoriteBarRows = page => favoriteBar(page).locator(favoriteRowSelector);

// Pick a visible member of the applied "新上架" category. Its star and DEX
// badge must agree with the raw contract, including when symbols overlap.
export function chooseListedFavorite(catalog, rows, baseline, activePair) {
  const candidates = catalog.filter(item => {
    if (item.spot || activePair === item.name + 'USDC' ||
        baseline.some(f => f.id === item.id || f.name === item.name)) return false;
    const matches = rows.filter(r => r.id === item.id && r.name === item.name);
    return matches.length === 1 && matches[0].favorite === false && matches[0].dex === item.dex;
  });
  return candidates.find(item => item.dex) ?? candidates[0] ?? null;
}

// Serialized into projectReactAll. The name alone cannot establish whether
// the top bar rendered io:KRAK or another DEX contract with the same ticker.
export function projectTopFavorite(fiber, element) {
  const name = element.innerText.split('\n')[0].trim();
  const props = fiber.child?.memoizedProps;
  const key = props?.mode && props?.coinName
    ? `${props.mode}:${props.coinName}` : element.dataset.rbdDraggableId;
  if (!name || !key || (props?.displayName && props.displayName !== name))
    throw Error('Missing or inconsistent favorite bar identity');
  return `${key}|${name}`;
}
