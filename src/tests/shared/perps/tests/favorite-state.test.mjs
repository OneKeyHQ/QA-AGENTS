import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {favoriteStarState} from '../favorite-state.mjs';
const svg=markup=>new JSDOM(`<svg>${markup}</svg>`).window.document.querySelector('svg');
test('reads current symbol sprites and legacy inline icons, never treats missing metadata as unfavorited',()=>{
 assert.equal(favoriteStarState(svg('<use href="#onekey-StarSolid"/>')),true);
 assert.equal(favoriteStarState(svg('<use href="#onekey-StarOutline"/>')),false);
 const solid=svg('');solid.setAttribute('data-sentry-source-file','/icons/solid/Star.tsx');assert.equal(favoriteStarState(solid),true);
 const outline=svg('');outline.setAttribute('data-sentry-source-file','/icons/outline/Star.tsx');assert.equal(favoriteStarState(outline),false);
 assert.equal(favoriteStarState(svg('<use href="#onekey-Unknown"/>')),null);
 assert.equal(favoriteStarState(null),null);
});
