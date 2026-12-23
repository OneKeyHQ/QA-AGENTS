// Desktop Swap 10. Exercise the real dismiss callbacks with an in-memory dialog,
// estimate cancellation spy and timer queue. No transaction or wallet services.
import assert from 'node:assert/strict';
import { loadSwapCallbacks } from './swap-callbacks.mjs';

const load = loadSwapCallbacks(['dialogClose', 'onPreSwapClose']);

export const createSwapCancellation = !load ? null : () => {
  const generation = { current: 0 };
  const timers = [];
  const effects = [];
  const empty = { steps: [], preSwapData: {} };
  let visible = false;
  let state = empty;

  const { onPreSwapClose } = load({
    reviewGenerationRef: generation,
    reviewDialogTimerRef: { current: undefined }, // Dialog already displayed.
    dialogRef: { current: { close() { effects.push('close'); visible = false; } } },
    endGasAccountReviewSession() { effects.push('end'); },
    invalidateSwapReview() { effects.push('invalidate'); },
    setSwapBuildTxFetching(value) {
      assert.equal(value, false);
      effects.push('idle');
    },
    backgroundApiProxy: {
      serviceGas: { abortEstimateFee() { effects.push('abort'); } },
    },
    setTimeout(run, delay) {
      assert.ok(Number.isFinite(delay) && delay >= 0, '缺少有效的清理延时');
      timers.push({ owner: generation.current, run });
    },
    setSwapSteps(next) {
      effects.push('reset');
      state = structuredClone(next);
    },
  });

  const read = () => ({
    open: visible,
    amount: state.preSwapData.fromTokenAmount ?? null,
    pending: timers.length,
  });
  return {
    open(review) {
      assert.ok(!visible && review.steps.length && review.preSwapData.fromTokenAmount && review.quoteResult);
      const previous = generation.current++;
      visible = true;
      state = structuredClone(review);
      if (previous) {
        // A duplicate dismiss from the old dialog must leave this review intact.
        const before = read();
        onPreSwapClose(previous);
        assert.deepEqual(effects, []);
        assert.deepEqual(read(), before);
      }
    },
    cancel() {
      assert.ok(visible, '没有打开的确认页');
      const count = timers.length;
      onPreSwapClose(generation.current);
      assert.equal(visible, false);
      assert.equal(timers.length, count + 1);
      assert.deepEqual(effects.splice(0).sort(), ['abort', 'close', 'end', 'idle', 'invalidate']);
    },
    drain() {
      for (const { owner, run } of timers.splice(0)) {
        const before = state;
        run();
        if (owner !== generation.current) {
          assert.deepEqual(effects, [], '旧确认页的延迟清理影响了新确认页');
          assert.equal(state, before);
        } else {
          assert.deepEqual(effects.splice(0), ['reset']);
          assert.deepEqual(state, empty);
        }
      }
      assert.equal(timers.length, 0);
    },
    read,
  };
};
