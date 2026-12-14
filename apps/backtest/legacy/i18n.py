# Added by CandleDock contributors. Language switch for the bundled backtest engine (ko / en).
"""`tr(ko, en)` returns the string for the language of the request being served.

The desktop shell sends `lang` with every request; `worker.py` calls `set_lang` before dispatching.
Never evaluate `tr()` at import time (the language is not known yet): call it while building a
response, or keep `{'ko': ..., 'en': ...}` tables and pick with `get_lang()`.
"""
import contextvars

_lang = contextvars.ContextVar('candledock_lang', default='ko')


def set_lang(lang):
    _lang.set('en' if str(lang or '').lower().startswith('en') else 'ko')


def get_lang():
    return _lang.get()


def tr(ko, en=None):
    return en if en is not None and _lang.get() == 'en' else ko
