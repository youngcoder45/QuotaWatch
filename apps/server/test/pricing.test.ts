import { expect, it } from 'vitest';
import { findModelPrice } from '../src/lib/pricing';
it('keeps generic fallbacks distinguishable from configured model prices', () => {
  expect(findModelPrice(undefined, 'unknown-provider-model').priceKey).toBeNull();
  expect(findModelPrice(undefined, 'openai/gpt-4o').priceKey).toBe('gpt-4o');
  expect(findModelPrice({ custom: { input: 0, output: 0 } }, 'custom').priceKey).toBe('custom');
});
