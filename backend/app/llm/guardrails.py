"""Guardrail: the LLM may NOT introduce numbers that are not in the ML fact sheet.

Any number in the LLM text must match (within rounding) a number from the fact sheet,
or be a small list/step number (1-10 without a % sign), or be part of an incident id like INC-002.
Otherwise the text is rejected and the deterministic template is used instead.
"""
from __future__ import annotations

import re

NUM = re.compile(r"(?<![\w.])(\d+(?:\.\d+)?)(\s?%)?")
ID = re.compile(r"\b[A-Z]{2,4}-\d+\b")


def collect_numbers(obj) -> list[float]:
    out: list[float] = []
    if isinstance(obj, bool):
        return out
    if isinstance(obj, (int, float)):
        out.append(float(obj))
    elif isinstance(obj, dict):
        for v in obj.values():
            out += collect_numbers(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            out += collect_numbers(v)
    return out


def validate(text: str, fact_sheet: dict) -> tuple[bool, list[str]]:
    """Returns (ok, offending_numbers)."""
    allowed = collect_numbers(fact_sheet)
    # also allow numbers written in a different unit of the same fact (probability 0.73 <-> 73%)
    allowed += [a * 100 for a in allowed if 0 <= a <= 1]
    cleaned = ID.sub(" ", text)
    bad = []
    for m in NUM.finditer(cleaned):
        val, pct = float(m.group(1)), bool(m.group(2))
        if not pct and val <= 10 and val == int(val):
            continue
        if not any(abs(val - a) <= 0.051 + 0.005 * abs(a) for a in allowed):
            bad.append(m.group(0).strip())
    return (not bad), bad
