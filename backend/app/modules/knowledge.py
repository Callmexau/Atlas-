from __future__ import annotations

import asyncio
import html
import json
import time
import unicodedata
from collections import OrderedDict
from dataclasses import asdict, dataclass, replace
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any

import httpx

from ..config import Settings, is_qualified_model_id
from ..sentinel import OperationCategory, sentinel


SOURCE_LABELS = {
    "wikipedia": "Wikipedia / Wikimedia",
    "stack_exchange": "Stack Exchange",
    "github": "GitHub repositories",
    "openalex": "OpenAlex",
    "crossref": "Crossref",
    "official_docs": "Documentation officielle",
    "web_search": "Recherche Web (Perplexity)",
}

SOURCE_DETAILS = {
    "wikipedia": "Articles encyclopédiques; extraits courts avec attribution et lien.",
    "stack_exchange": "Questions techniques publiques; extraits attribués à leur auteur.",
    "github": "Métadonnées de dépôts publics uniquement; aucun code n’est exécuté.",
    "openalex": "Métadonnées bibliographiques; aucun résumé intégral n’est redistribué.",
    "crossref": "Métadonnées bibliographiques et DOI.",
    "official_docs": "Connecteur dédié non encore implémenté.",
    "web_search": "Recherche Web via Perplexity Agent API; activée uniquement avec clé, modèle et opt-in utilisateur.",
}


class KnowledgeSourceError(RuntimeError):
    pass


class _VisibleTextParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._hidden_depth = 0

    def handle_starttag(self, tag: str, _attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() in {"script", "style", "noscript"}:
            self._hidden_depth += 1

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() in {"script", "style", "noscript"} and self._hidden_depth:
            self._hidden_depth -= 1

    def handle_data(self, data: str) -> None:
        if not self._hidden_depth:
            self.parts.append(data)


def _plain_text(value: str, maximum: int = 600) -> str:
    parser = _VisibleTextParser()
    parser.feed(value)
    text = " ".join(" ".join(parser.parts).split())
    return html.unescape(text)[:maximum]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


@dataclass(frozen=True)
class KnowledgeEvidence:
    citation_id: str
    source: str
    title: str
    url: str
    snippet: str
    consulted_at: str
    published_at: str | None = None
    author: str | None = None
    author_url: str | None = None
    license: str | None = None
    cached: bool = False
    classification: str = "external"


@dataclass(frozen=True)
class KnowledgeConnectorResult:
    evidence: list[KnowledgeEvidence]
    summary: str | None = None


class KnowledgeConnector:
    source_id: str
    endpoint: str

    def __init__(self, network: KnowledgeNetwork) -> None:
        self.network = network

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        raise NotImplementedError

    async def get_json(
        self,
        params: dict[str, Any],
        settings: Settings,
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        return await self.network.get_json(self.source_id, self.endpoint, params, settings, headers)


class WikipediaConnector(KnowledgeConnector):
    source_id = "wikipedia"
    endpoint = "https://fr.wikipedia.org/w/api.php"

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        data = await self.get_json(
            {
                "action": "query",
                "generator": "search",
                "gsrsearch": query,
                "gsrlimit": 3,
                "prop": "extracts|info",
                "exintro": 1,
                "explaintext": 1,
                "inprop": "url",
                "format": "json",
                "formatversion": 2,
            },
            settings,
        )
        pages = data.get("query", {}).get("pages", [])
        if not isinstance(pages, list):
            raise KnowledgeSourceError("Réponse Wikimedia inattendue.")
        return [
            KnowledgeEvidence(
                citation_id="",
                source=self.source_id,
                title=str(page.get("title", "")),
                url=str(page.get("fullurl") or f"https://fr.wikipedia.org/wiki/{str(page.get('title', '')).replace(' ', '_')}"),
                snippet=_plain_text(str(page.get("extract", ""))),
                consulted_at=_utc_now(),
                license="CC BY-SA; vérifier la licence de l’article et attribuer la source.",
            )
            for page in pages[:3]
            if page.get("title") and page.get("fullurl")
        ]


class StackExchangeConnector(KnowledgeConnector):
    source_id = "stack_exchange"
    endpoint = "https://api.stackexchange.com/2.3/search/advanced"

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        data = await self.get_json(
            {
                "site": "stackoverflow",
                "order": "desc",
                "sort": "relevance",
                "q": query,
                "pagesize": 3,
                "filter": "withbody",
            },
            settings,
        )
        items = data.get("items", [])
        if not isinstance(items, list):
            raise KnowledgeSourceError("Réponse Stack Exchange inattendue.")
        backoff = data.get("backoff")
        if isinstance(backoff, (int, float)) and backoff > 0:
            self.network.set_backoff(self.source_id, float(backoff))
        return [
            KnowledgeEvidence(
                citation_id="",
                source=self.source_id,
                title=str(item.get("title", "")),
                url=str(item.get("link", "")),
                snippet=_plain_text(str(item.get("body", ""))) or (
                    "Question publique; consulter le lien pour le détail."
                ),
                consulted_at=_utc_now(),
                published_at=(
                    datetime.fromtimestamp(item["creation_date"], timezone.utc).isoformat()
                    if isinstance(item.get("creation_date"), (int, float))
                    else None
                ),
                author=str(item.get("owner", {}).get("display_name") or "") or None,
                author_url=str(item.get("owner", {}).get("link") or "") or None,
                license=str(item.get("content_license") or "Voir la licence de la publication."),
            )
            for item in items[:3]
            if item.get("title") and item.get("link")
        ]


class GitHubConnector(KnowledgeConnector):
    source_id = "github"
    endpoint = "https://api.github.com/search/repositories"

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        headers = {"Accept": "application/vnd.github+json"}
        if settings.knowledge_github_token:
            headers["Authorization"] = f"Bearer {settings.knowledge_github_token}"
        data = await self.get_json(
            {"q": query, "per_page": 3, "sort": "stars"},
            settings,
            headers,
        )
        items = data.get("items", [])
        if not isinstance(items, list):
            raise KnowledgeSourceError("Réponse GitHub inattendue.")
        return [
            KnowledgeEvidence(
                citation_id="",
                source=self.source_id,
                title=str(item.get("full_name", "")),
                url=str(item.get("html_url", "")),
                snippet=_plain_text(str(item.get("description") or "Dépôt public GitHub.")),
                consulted_at=_utc_now(),
                published_at=str(item.get("pushed_at") or "") or None,
                license=str((item.get("license") or {}).get("spdx_id") or "Non déclarée."),
            )
            for item in items[:3]
            if item.get("full_name") and item.get("html_url")
        ]


class OpenAlexConnector(KnowledgeConnector):
    source_id = "openalex"
    endpoint = "https://api.openalex.org/works"

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        params: dict[str, Any] = {
            "search": query,
            "per-page": 3,
            "select": "id,doi,title,publication_year,authorships",
        }
        if settings.openalex_api_key:
            params["api_key"] = settings.openalex_api_key
        data = await self.get_json(params, settings)
        items = data.get("results", [])
        if not isinstance(items, list):
            raise KnowledgeSourceError("Réponse OpenAlex inattendue.")
        results = []
        for item in items[:3]:
            title = str(item.get("title") or "")
            if not title:
                continue
            authorships = item.get("authorships") or []
            author = None
            if authorships and isinstance(authorships[0], dict):
                author = str(
                    authorships[0].get("author", {}).get("display_name") or ""
                ) or None
            results.append(
                KnowledgeEvidence(
                    citation_id="",
                    source=self.source_id,
                    title=title,
                    url=str(item.get("doi") or item.get("id") or ""),
                    snippet="Métadonnées bibliographiques; consulter la publication liée.",
                    consulted_at=_utc_now(),
                    published_at=str(item.get("publication_year") or "") or None,
                    author=author,
                    license="Métadonnées bibliographiques OpenAlex.",
                )
            )
        return results


class CrossrefConnector(KnowledgeConnector):
    source_id = "crossref"
    endpoint = "https://api.crossref.org/works"

    async def search(self, query: str, settings: Settings) -> list[KnowledgeEvidence]:
        params: dict[str, Any] = {
            "query.bibliographic": query,
            "rows": 3,
            "select": "DOI,title,author,published,publisher,type,URL",
            "sort": "score",
            "order": "desc",
        }
        if settings.knowledge_contact_email:
            params["mailto"] = settings.knowledge_contact_email
        data = await self.get_json(params, settings)
        items = data.get("message", {}).get("items", [])
        if not isinstance(items, list):
            raise KnowledgeSourceError("Réponse Crossref inattendue.")
        results = []
        for item in items[:3]:
            title_value = item.get("title") or []
            title = str(title_value[0]) if title_value else ""
            url = str(
                item.get("URL")
                or (f"https://doi.org/{item['DOI']}" if item.get("DOI") else "")
            )
            if not title or not url:
                continue
            author_value = item.get("author") or []
            author = None
            if author_value and isinstance(author_value[0], dict):
                author = " ".join(
                    part for part in (
                        str(author_value[0].get("given") or "").strip(),
                        str(author_value[0].get("family") or "").strip(),
                    ) if part
                ) or None
            published = item.get("published", {}).get("date-parts", [[]])
            year = published[0][0] if published and published[0] else None
            results.append(
                KnowledgeEvidence(
                    citation_id="",
                    source=self.source_id,
                    title=title,
                    url=url,
                    snippet=str(item.get("publisher") or "Métadonnées bibliographiques Crossref."),
                    consulted_at=_utc_now(),
                    published_at=str(year) if year else None,
                    author=author,
                    license="Métadonnées bibliographiques Crossref.",
                )
            )
        return results


class PerplexityConnector(KnowledgeConnector):
    source_id = "web_search"
    endpoint = "https://api.perplexity.ai/v1/agent"

    async def search(
        self,
        query: str,
        settings: Settings,
    ) -> KnowledgeConnectorResult:
        if not is_qualified_model_id(settings.perplexity_model):
            raise KnowledgeSourceError(
                "PERPLEXITY_MODEL doit utiliser le format fournisseur/modèle."
            )
        model = settings.perplexity_model.strip()
        data = await self.network.post_json(
            self.source_id,
            self.endpoint,
            {
                "model": model,
                "input": query,
                "tools": [{"type": "web_search", "max_results": 5}],
                "instructions": (
                    "Effectue une recherche Web avec web_search. Distingue les faits "
                    "appuyés par les résultats des affirmations incertaines. Ne fournis "
                    "pas de référence qui ne figure pas dans les résultats retournés."
                ),
                "max_output_tokens": 900,
                "store": False,
            },
            settings,
            headers={"Authorization": f"Bearer {settings.perplexity_api_key}"},
        )
        if data.get("status") != "completed":
            raise KnowledgeSourceError("La recherche Web n’a pas abouti.")
        summary = self._summary(data)
        records = []
        if isinstance(data.get("results"), list):
            records.extend(data["results"])
        for item in data.get("output", []):
            if isinstance(item, dict) and item.get("type") == "search_results":
                results = item.get("results")
                if isinstance(results, list):
                    records.extend(results)
        if not records:
            citations = data.get("citations")
            if isinstance(citations, list):
                records = [{"url": url} for url in citations if isinstance(url, str)]
        evidence = []
        seen_urls = set()
        for item in records[:8]:
            if not isinstance(item, dict):
                continue
            url = str(item.get("url") or "")
            if not self._valid_web_url(url) or url in seen_urls:
                continue
            seen_urls.add(url)
            title = str(item.get("title") or url)
            snippet = _plain_text(str(item.get("snippet") or "")) or (
                "Source citée par Perplexity; consulter la page pour vérifier son contenu."
            )
            evidence.append(
                KnowledgeEvidence(
                    citation_id="",
                    source=self.source_id,
                    title=title[:300],
                    url=url,
                    snippet=snippet[:1600],
                    consulted_at=_utc_now(),
                    published_at=str(item.get("date") or "") or None,
                    license="Contenu tiers; consulter les conditions du site cité.",
                )
            )
        return KnowledgeConnectorResult(evidence=evidence, summary=summary)

    @staticmethod
    def _valid_web_url(value: str) -> bool:
        from urllib.parse import urlparse

        if not value or len(value) > 2048:
            return False
        try:
            parsed = urlparse(value)
        except ValueError:
            return False
        return (
            parsed.scheme in {"http", "https"}
            and bool(parsed.hostname)
            and parsed.username is None
            and parsed.password is None
        )

    @staticmethod
    def _summary(payload: dict[str, Any]) -> str | None:
        parts = []
        for item in payload.get("output", []):
            if not isinstance(item, dict) or item.get("type") != "message":
                continue
            for content in item.get("content", []):
                if (
                    isinstance(content, dict)
                    and content.get("type") in {"output_text", "text"}
                    and isinstance(content.get("text"), str)
                ):
                    parts.append(content["text"])
        value = "\n".join(part.strip() for part in parts if part.strip())
        return value[:8000] or None


class KnowledgeNetwork:
    CACHE_SECONDS = 900
    CACHE_MAX_ENTRIES = 128
    REQUEST_TIMEOUT_SECONDS = 8
    MAX_RESPONSE_BYTES = 2_000_000
    MAX_QUERY_LENGTH = 300
    QUERY_STOP_WORDS = {
        "a", "an", "and", "are", "as", "at", "au", "aux", "avec", "brievement",
        "ce", "ces", "comment", "dans", "de", "des", "du", "elle", "en", "est",
        "et", "explique", "expliquer", "for", "from", "how", "in", "is", "it",
        "la", "le", "les", "me", "moi", "of", "on", "or", "ou", "par", "pour",
        "pourquoi", "présente", "présenter", "que", "quel", "quelle", "quels",
        "quelles", "résume", "résumer", "the", "un", "une", "what", "with",
    }

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._transport = transport
        self._cache: OrderedDict[
            tuple[str, str], tuple[float, list[KnowledgeEvidence], str | None]
        ] = OrderedDict()
        self._last_request: dict[str, float] = {}
        self._source_backoff: dict[str, float] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self.connectors: dict[str, KnowledgeConnector] = {
            connector.source_id: connector
            for connector in (
                WikipediaConnector(self),
                StackExchangeConnector(self),
                GitHubConnector(self),
                OpenAlexConnector(self),
                CrossrefConnector(self),
                PerplexityConnector(self),
            )
        }

    def clear_cache(self) -> None:
        self._cache.clear()
        self._source_backoff.pop("web_search", None)
        self._last_request.pop("web_search", None)

    @staticmethod
    def _email(settings: Settings) -> str:
        return settings.knowledge_contact_email.strip()

    def _headers(self, settings: Settings) -> dict[str, str]:
        contact = self._email(settings)
        user_agent = "ATLAS-KnowledgeNetwork/1.0"
        if contact:
            user_agent += f" (mailto:{contact})"
        return {"User-Agent": user_agent, "Accept": "application/json"}

    async def get_json(
        self,
        source_id: str,
        url: str,
        params: dict[str, Any],
        settings: Settings,
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        return await self._request_json(
            source_id, "GET", url, settings, params=params, headers=headers
        )

    async def post_json(
        self,
        source_id: str,
        url: str,
        body: dict[str, Any],
        settings: Settings,
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        return await self._request_json(
            source_id, "POST", url, settings, body=body, headers=headers
        )

    async def _request_json(
        self,
        source_id: str,
        method: str,
        url: str,
        settings: Settings,
        *,
        params: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        connector = self.connectors.get(source_id)
        if connector is None or url != connector.endpoint:
            raise KnowledgeSourceError("Destination de recherche non autorisée.")
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        blocked_until = self._source_backoff.get(source_id, 0)
        if blocked_until > time.monotonic():
            raise KnowledgeSourceError("La source a demandé une pause; réessayez plus tard.")
        lock = self._locks.setdefault(source_id, asyncio.Lock())
        async with lock:
            last_request = self._last_request.get(source_id, 0)
            wait = 1.0 - (time.monotonic() - last_request)
            if wait > 0:
                await asyncio.sleep(wait)
            request_headers = self._headers(settings)
            request_headers.update(headers or {})
            try:
                async with httpx.AsyncClient(
                    timeout=self.REQUEST_TIMEOUT_SECONDS,
                    transport=self._transport,
                    headers=request_headers,
                    follow_redirects=False,
                    trust_env=False,
                ) as client:
                    async with client.stream(
                        method, url, params=params, json=body
                    ) as response:
                        status_code = response.status_code
                        response_headers = response.headers
                        raw = b""
                        if status_code < 400:
                            content_length = response.headers.get("Content-Length")
                            if content_length:
                                try:
                                    declared_size = int(content_length)
                                except ValueError as exc:
                                    raise KnowledgeSourceError(
                                        "La source a renvoyé une taille invalide."
                                    ) from exc
                                if declared_size > self.MAX_RESPONSE_BYTES:
                                    raise KnowledgeSourceError(
                                        "La réponse de la source dépasse la taille autorisée."
                                    )
                            chunks = []
                            total_size = 0
                            async for chunk in response.aiter_bytes():
                                total_size += len(chunk)
                                if total_size > self.MAX_RESPONSE_BYTES:
                                    raise KnowledgeSourceError(
                                        "La réponse de la source dépasse la taille autorisée."
                                    )
                                chunks.append(chunk)
                            raw = b"".join(chunks)
            except httpx.TimeoutException as exc:
                raise KnowledgeSourceError("Délai dépassé.") from exc
            except httpx.RequestError as exc:
                raise KnowledgeSourceError("Source inaccessible.") from exc
            finally:
                self._last_request[source_id] = time.monotonic()
        if status_code == 429:
            retry_after = response_headers.get("Retry-After", "")
            try:
                seconds = float(retry_after)
            except ValueError:
                seconds = 60
            self.set_backoff(source_id, max(1, min(seconds, 3600)))
            raise KnowledgeSourceError("Limite de requêtes atteinte; la source est temporairement suspendue.")
        if not 200 <= status_code < 300:
            raise KnowledgeSourceError(f"Réponse HTTP {status_code}.")
        try:
            payload = json.loads(raw)
        except (json.JSONDecodeError, ValueError, UnicodeDecodeError) as exc:
            raise KnowledgeSourceError("La source a renvoyé un JSON invalide.") from exc
        if not isinstance(payload, dict):
            raise KnowledgeSourceError("Réponse source invalide.")
        return payload

    def set_backoff(self, source_id: str, seconds: float) -> None:
        self._source_backoff[source_id] = time.monotonic() + min(max(seconds, 1), 3600)

    @staticmethod
    def select_sources(query: str) -> list[str]:
        normalized = query.casefold()
        science_terms = (
            "science", "scientifique", "étude", "publication", "article", "recherche",
            "doi", "paper", "study", "research",
        )
        tech_terms = (
            "code", "programm", "python", "javascript", "typescript", "react", "fastapi",
            "api", "framework", "bibliothèque", "library", "bug", "technique",
            "documentation", "github", "stackoverflow",
        )
        economy_terms = (
            "économie", "économique", "finance", "financier", "marché", "inflation",
            "economic", "economy",
        )
        current_terms = (
            "aujourd'hui", "actuel", "actualité", "récent", "dernière nouvelle",
            "latest", "today", "news",
        )
        is_current = any(term in normalized for term in current_terms)
        if is_current and any(term in normalized for term in science_terms):
            return ["web_search", "openalex", "crossref"]
        if is_current:
            return ["web_search"]
        if any(term in normalized for term in science_terms):
            return ["openalex", "crossref"]
        if any(term in normalized for term in tech_terms):
            return ["stack_exchange", "github", "official_docs"]
        if any(term in normalized for term in economy_terms):
            return ["openalex", "crossref", "wikipedia", "web_search"]
        return ["wikipedia"]

    @classmethod
    def _search_terms(cls, query: str) -> str:
        words = query.split()
        terms = []
        for word in words:
            term = word.strip(".,;:!?()[]{}\"'")
            normalized = "".join(
                character
                for character in unicodedata.normalize("NFKD", term.casefold())
                if not unicodedata.combining(character)
            )
            if len(term) > 1 and normalized not in cls.QUERY_STOP_WORDS:
                terms.append(term)
        return " ".join(terms)[: cls.MAX_QUERY_LENGTH] or query[: cls.MAX_QUERY_LENGTH]

    @staticmethod
    def _enabled(settings: Settings, source_id: str) -> bool:
        if source_id == "web_search":
            return bool(
                settings.perplexity_enabled
                and settings.perplexity_api_key
                and is_qualified_model_id(settings.perplexity_model)
            )
        setting_name = f"knowledge_{source_id}_enabled"
        return bool(getattr(settings, setting_name, False))

    def status(self, settings: Settings) -> dict[str, Any]:
        return {
            "enabled": settings.knowledge_network_enabled,
            "privacy": "Recherche externe exécutée uniquement si l’utilisateur l’active pour cette requête.",
            "sources": [
                {
                    "id": source_id,
                    "label": label,
                    "implemented": source_id in self.connectors,
                    "enabled": (
                        settings.knowledge_network_enabled
                        and self._enabled(settings, source_id)
                        if source_id in self.connectors
                        else False
                    ),
                    "detail": SOURCE_DETAILS[source_id],
                }
                for source_id, label in SOURCE_LABELS.items()
            ],
        }

    async def _search_source(
        self, source_id: str, query: str, settings: Settings
    ) -> tuple[list[KnowledgeEvidence], str, str, str | None]:
        if source_id not in self.connectors:
            return [], "unavailable", SOURCE_DETAILS[source_id], None
        if (
            source_id == "web_search"
            and settings.perplexity_enabled
            and settings.perplexity_api_key
            and not is_qualified_model_id(settings.perplexity_model)
        ):
            return (
                [],
                "configuration_required",
                "PERPLEXITY_MODEL doit utiliser le format fournisseur/modèle.",
                None,
            )
        if not self._enabled(settings, source_id):
            return [], "disabled", "Source désactivée dans la configuration.", None
        cache_key = (source_id, query.casefold())
        cached = self._cache.get(cache_key)
        if cached and time.monotonic() - cached[0] < self.CACHE_SECONDS:
            self._cache.move_to_end(cache_key)
            return (
                [replace(item, consulted_at=_utc_now(), cached=True) for item in cached[1]],
                "cached",
                "Résultats servis depuis le cache local temporaire.",
                cached[2],
            )
        try:
            connector_result = await self.connectors[source_id].search(query, settings)
        except KnowledgeSourceError as exc:
            return [], "error", str(exc), None
        except (KeyError, TypeError, ValueError, IndexError):
            return [], "error", "La réponse de la source ne respecte pas le format attendu.", None
        if isinstance(connector_result, KnowledgeConnectorResult):
            results = connector_result.evidence
            summary = connector_result.summary
        else:
            results = connector_result
            summary = None
        evidence = [
            replace(item, citation_id=f"K{index}")
            for index, item in enumerate(results, start=1)
        ]
        self._cache[cache_key] = (time.monotonic(), evidence, summary)
        self._cache.move_to_end(cache_key)
        while len(self._cache) > self.CACHE_MAX_ENTRIES:
            self._cache.popitem(last=False)
        return (
            evidence,
            "available" if evidence else "no_results",
            "Résultats reçus de la source." if evidence else "Aucun résultat trouvé.",
            summary,
        )

    async def search(
        self,
        query: str,
        settings: Settings,
        user_enabled: bool,
    ) -> dict[str, Any]:
        sentinel.authorize_or_raise(
            OperationCategory.EXTERNAL,
            actor="core",
        )
        if not settings.knowledge_network_enabled or not user_enabled:
            return {
                "enabled": False,
                "evidence": [],
                "sources": [],
                "web_summary": None,
                "layers": {
                    "internal_context": "Conversation et mémoire internes, si fournies.",
                    "web_results": "Aucun résultat externe renvoyé.",
                    "uncertainties": [],
                },
                "detail": "Recherche externe non activée pour cette requête.",
            }
        bounded_query = " ".join(query.split())[: self.MAX_QUERY_LENGTH]
        if not bounded_query:
            return {
                "enabled": True,
                "evidence": [],
                "sources": [],
                "web_summary": None,
                "layers": {
                    "internal_context": "Conversation et mémoire internes, si fournies.",
                    "web_results": "Aucun résultat externe renvoyé.",
                    "uncertainties": [],
                },
                "detail": "Requête vide.",
            }
        selected = self.select_sources(bounded_query)
        search_terms = self._search_terms(bounded_query)
        outcomes = await asyncio.gather(
            *(self._search_source(source_id, search_terms, settings) for source_id in selected)
        )
        evidence: list[KnowledgeEvidence] = []
        sources = []
        web_summary = None
        for source_id, (items, state, detail, summary) in zip(selected, outcomes):
            evidence.extend(items)
            if source_id == "web_search":
                web_summary = summary
            sources.append(
                {
                    "id": source_id,
                    "label": SOURCE_LABELS[source_id],
                    "status": state,
                    "detail": detail,
                }
            )
        for unavailable_id in ("official_docs", "web_search"):
            if unavailable_id in selected:
                continue
            if unavailable_id == "official_docs" and "documentation" in bounded_query.casefold():
                sources.append({
                    "id": unavailable_id,
                    "label": SOURCE_LABELS[unavailable_id],
                    "status": "unavailable",
                    "detail": SOURCE_DETAILS[unavailable_id],
                })
        evidence = [
            replace(item, citation_id=f"K{index}")
            for index, item in enumerate(evidence, start=1)
        ]
        return {
            "enabled": True,
            "evidence": [asdict(item) for item in evidence],
            "sources": sources,
            "web_summary": web_summary,
            "layers": {
                "internal_context": (
                    "Conversation et mémoire internes, si fournies; elles ne sont pas "
                    "des sources Web indépendantes."
                ),
                "web_results": (
                    "Les éléments externes cités sont listés dans le champ evidence."
                    if evidence
                    else "Aucun résultat externe renvoyé."
                ),
                "uncertainties": [
                    "Les synthèses de fournisseurs et les résultats Web peuvent être "
                    "incomplets; les affirmations non étayées par les citations "
                    "restent incertaines."
                ],
            },
            "detail": "Résultats externes non fiables par défaut; citations à vérifier.",
        }


knowledge_network = KnowledgeNetwork()
