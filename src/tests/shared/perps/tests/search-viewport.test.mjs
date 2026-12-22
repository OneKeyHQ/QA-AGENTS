import test from 'node:test';import assert from 'node:assert/strict';
import {searchViewportSettled as ready} from '../search-viewport.mjs';
const state={box:{top:333.5,bottom:697.5},rows:[{top:333.5,bottom:387.5,height:54},{top:387.5,bottom:441.5,height:54},{top:441.5,bottom:495.5,height:54}],scrollHeight:364,clientHeight:364};
test('a real short result set is settled without filling the old viewport',()=>assert.equal(ready(state),true));
test('a virtualized long list with only its first few rows mounted still waits',()=>assert.equal(ready({...state,scrollHeight:2000}),false));
test('a long list is ready once the viewport rows have mounted',()=>assert.equal(ready({...state,scrollHeight:2000,rows:[...state.rows,{top:657.5,bottom:711.5,height:54}]}),true));
test('empty and vertically displaced transitional render is not settled',()=>{assert.equal(ready({...state,rows:[]}),false);assert.equal(ready({...state,rows:[{top:500,bottom:554,height:54}]}),false);});
