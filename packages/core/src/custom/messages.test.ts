import {afterEach, expect, it} from 'vitest';
import {fiveMaDefinition} from './definitions.js';
import {msg, setCustomLocale} from './messages.js';

afterEach(() => setCustomLocale('ko'));

it('returns the Korean text by default and the English text after the locale switch', () => {
  expect(msg('청산 수량을 확인해주세요.', 'Check the quantity to close.')).toBe('청산 수량을 확인해주세요.');
  setCustomLocale('en');
  expect(msg('청산 수량을 확인해주세요.', 'Check the quantity to close.')).toBe('Check the quantity to close.');
});

it('gives every indicator parameter its own English label, not a copy of the Korean one', () => {
  for (const param of fiveMaDefinition.params) {
    expect(param.label.en, param.key).not.toMatch(/[가-힣]/);
  }
  const title = fiveMaDefinition.title!({p1: 5, p2: 20, p3: 200, p4: 240, p5: 365} as never);
  expect(title).toBe('커스텀 5종 MA (5, 20, 200, 240, 365)');
  setCustomLocale('en');
  expect(fiveMaDefinition.title!({p1: 5, p2: 20, p3: 200, p4: 240, p5: 365} as never)).toBe('Custom 5 MA (5, 20, 200, 240, 365)');
});
