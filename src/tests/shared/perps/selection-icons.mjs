// Selected indicators in Select, TIF and footer menus. Match exact legacy or
// current sprite identities; a generic SVG cannot prove selection.
export const selectionIconSelector='svg[data-sentry-component="SvgCheckLarge"],svg[data-sentry-component="SvgCheckRadioSolid"],svg[data-sentry-component="SvgCheckRadio"],svg:has(use[href="#onekey-CheckLargeOutline"]),svg:has(use[href="#onekey-CheckRadioSolid"])';
export function selectedIconLabels(icons,expected) {
  return icons.map(icon=>{
    for(let node=icon.parentElement;node;node=node.parentElement){
      const text=node.innerText?.trim();
      if(expected.includes(text))return text;
    }
    throw Error('Selected icon has no exact expected option label');
  });
}

export function namedIconSelector(legacy,sprite) {
  if(!/^Svg[A-Za-z0-9]+$/.test(legacy)||!/^[A-Za-z0-9]+$/.test(sprite))throw Error('Exact icon identities required');
  return `svg[data-sentry-component="${legacy}"],svg:has(use[href="#onekey-${sprite}"])`;
}
