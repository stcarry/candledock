'use strict';
// Native-shell strings follow the system language: Korean for ko-*, English otherwise.
let korean = false;
const setLanguage = (locale) => { korean = String(locale || '').toLowerCase().startsWith('ko'); };
const tr = (ko, en) => (korean ? ko : en);
module.exports = { setLanguage, tr, isKorean: () => korean };
