"""LLM providers. Default = local Ollama (free). If it is not running we fall back to templates."""
from __future__ import annotations

import logging
import time

import httpx

from app.config import Settings

log = logging.getLogger(__name__)


class LLMUnavailable(RuntimeError):
    pass


class OllamaProvider:
    def __init__(self, url: str, model: str, timeout: float):
        self.url, self.model, self.timeout = url.rstrip("/"), model, timeout
        self._checked_at = 0.0
        self._ok = False

    @property
    def name(self) -> str:
        return f"ollama:{self.model}"

    def available(self) -> bool:
        if time.time() - self._checked_at > 30:      # cache the health check for 30 s
            self._checked_at = time.time()
            try:
                self._ok = httpx.get(f"{self.url}/api/tags", timeout=1.5).status_code == 200
            except httpx.HTTPError:
                self._ok = False
        return self._ok

    def generate(self, system: str, prompt: str) -> str:
        if not self.available():
            raise LLMUnavailable("Ollama is not reachable")
        try:
            r = httpx.post(f"{self.url}/api/generate", timeout=self.timeout, json={
                "model": self.model, "system": system, "prompt": prompt, "stream": False,
                "options": {"temperature": 0.2, "num_predict": 500}})
            r.raise_for_status()
            return r.json().get("response", "").strip()
        except (httpx.HTTPError, ValueError) as exc:
            raise LLMUnavailable(str(exc)) from exc


def get_provider(settings: Settings):
    if settings.llm_provider == "ollama":
        return OllamaProvider(settings.ollama_url, settings.ollama_model, settings.llm_timeout)
    return None
