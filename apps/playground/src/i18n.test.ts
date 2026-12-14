import {afterEach, expect, it} from 'vitest';
import {createT, format, getLang, intlLocale, setLangForTest} from './i18n';

afterEach(() => setLangForTest(undefined));

it('substitutes placeholders and leaves unknown ones alone', () => {
  expect(format('{a} → {b} ({c})', {a: 1, b: 'x'})).toBe('1 → x ({c})');
  expect(format('plain')).toBe('plain');
});

it('picks the table of the active language', () => {
  const t = createT({ko: {hello: '안녕 {name}'}, en: {hello: 'Hello {name}'}});
  setLangForTest('ko');
  expect(t('hello', {name: 'A'})).toBe('안녕 A');
  expect(getLang()).toBe('ko');
  expect(intlLocale()).toBe('ko-KR');
  setLangForTest('en');
  expect(t('hello', {name: 'A'})).toBe('Hello A');
  expect(intlLocale()).toBe('en-US');
});
