from __future__ import annotations

import importlib
import logging
import pkgutil
import re
from types import ModuleType

logger = logging.getLogger(__name__)
_STRATEGY_ID_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def load_special_strategy_module(strategy_id: str) -> ModuleType:
    if not _STRATEGY_ID_RE.match(strategy_id) or strategy_id.startswith("_"):
        raise ModuleNotFoundError(strategy_id)
    return importlib.import_module(f"{__name__}.{strategy_id}")


def discover_special_strategies() -> list[dict]:
    importlib.invalidate_caches()
    strategies = []
    for module_info in sorted(pkgutil.iter_modules(__path__), key=lambda item: item.name):
        strategy_id = module_info.name
        if module_info.ispkg or strategy_id.startswith("_"):
            continue

        try:
            module = load_special_strategy_module(strategy_id)
            if not callable(getattr(module, "run", None)):
                logger.warning("Special strategy skipped because run(params) is missing: %s", strategy_id)
                continue

            strategies.append({
                "id": strategy_id,
                "title": getattr(module, "STRATEGY_TITLE", strategy_id),
                "description": getattr(module, "STRATEGY_DESCRIPTION", ""),
                "params": getattr(module, "STRATEGY_PARAMS", []),
            })
        except Exception:
            logger.exception("Special strategy discovery failed: %s", strategy_id)

    return strategies
