// Geometry readiness, not a business result assertion. Short final search
// results need not fill the original virtualized list's viewport.
export function searchViewportSettled({box,rows,scrollHeight,clientHeight}) {
  if(!rows.length)return false;
  const first=rows[0],last=rows.at(-1);
  return first.top<=box.top+first.height &&
    (scrollHeight<=clientHeight+2 || last.bottom>=box.bottom-last.height);
}
