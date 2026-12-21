"""Client HTTP de l'API Recettes (liste de courses du groupe)."""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any
from urllib.parse import urlsplit

import aiohttp

from .const import GROUP_TOKEN_HEADER, MEMBER_ID_HEADER

# Lien secret du groupe : https://exemple.fr/g/<jeton> (l'app peut être servie sous un sous-chemin).
_LINK_RE = re.compile(r"^(?P<prefix>.*?)/g/(?P<token>[A-Za-z0-9_-]{8,})/?$")


# « Poireau · 3 » : nom de l'article, puis quantité.
QUANTITY_SEPARATOR = " · "


class RecettesError(Exception):
    """Erreur de communication avec l'API."""


class RecettesAuthError(RecettesError):
    """Lien de groupe invalide ou changé."""


class InvalidLinkError(ValueError):
    """Le texte saisi n'est pas un lien de groupe."""


def parse_group_link(link: str) -> tuple[str, str]:
    """Découpe un lien de groupe en (adresse de l'app, jeton)."""
    parts = urlsplit(link.strip())
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise InvalidLinkError(link)
    match = _LINK_RE.match(parts.path)
    if not match:
        raise InvalidLinkError(link)
    base_url = f"{parts.scheme}://{parts.netloc}{match['prefix']}"
    return base_url.rstrip("/"), match["token"]


@dataclass(slots=True)
class Member:
    """Personne du groupe."""

    id: str
    name: str


@dataclass(slots=True)
class Group:
    """Groupe et ses personnes."""

    id: str
    name: str
    members: list[Member] = field(default_factory=list)

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> Group:
        return cls(
            id=data["id"],
            name=data["name"],
            members=[Member(id=m["id"], name=m["name"]) for m in data.get("members", [])],
        )


@dataclass(slots=True)
class ShoppingItem:
    """Ligne de la liste de courses."""

    id: str
    label: str
    quantity: float | None
    unit: str | None
    category: str
    checked: bool
    recipe_titles: list[str]

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> ShoppingItem:
        return cls(
            id=data["id"],
            label=data["label"],
            quantity=data.get("quantity"),
            unit=data.get("unit"),
            category=data.get("category", "autre"),
            checked=bool(data.get("checked")),
            recipe_titles=list(data.get("recipeTitles") or []),
        )

    @property
    def summary(self) -> str:
        """Nom affiché : « Poireau · 3 », « Farine · 200 g »."""
        amount = format_quantity(self.quantity, self.unit)
        return f"{self.label}{QUANTITY_SEPARATOR}{amount}" if amount else self.label

    @property
    def description(self) -> str | None:
        if not self.recipe_titles:
            return None
        return "Pour : " + ", ".join(self.recipe_titles)


@dataclass(slots=True)
class ShoppingList:
    """Liste de courses en cours du groupe."""

    id: str
    name: str
    items: list[ShoppingItem]

    @classmethod
    def from_api(cls, data: dict[str, Any]) -> ShoppingList:
        return cls(
            id=data["id"],
            name=data["name"],
            items=[ShoppingItem.from_api(item) for item in data.get("items", [])],
        )


def format_quantity(quantity: float | None, unit: str | None) -> str:
    """Même rendu que l'app : virgule décimale, unité après le nombre."""
    unit = (unit or "").strip()
    if quantity is None:
        return unit
    number = f"{round(quantity, 2):g}".replace(".", ",")
    return f"{number} {unit}" if unit else number


class RecettesClient:
    """Appels à l'API, authentifiés par le jeton secret du groupe."""

    def __init__(
        self,
        session: aiohttp.ClientSession,
        base_url: str,
        token: str,
        member_id: str | None = None,
    ) -> None:
        self._session = session
        self.base_url = base_url.rstrip("/")
        self.token = token
        self.member_id = member_id

    async def open_group(self) -> Group:
        """Groupe du lien, avec ses personnes (pour choisir qui coche)."""
        return Group.from_api(await self._request("GET", f"/api/groups/{self.token}"))

    async def get_list(self) -> ShoppingList:
        return ShoppingList.from_api(await self._request("GET", "/api/shopping-list"))

    async def add_item(self, label: str) -> ShoppingList:
        data = await self._request("POST", "/api/shopping-list/items", {"label": label})
        return ShoppingList.from_api(data)

    async def set_checked(self, item_id: str, checked: bool) -> ShoppingList:
        data = await self._request(
            "PATCH", f"/api/shopping-list/items/{item_id}", {"checked": checked}
        )
        return ShoppingList.from_api(data)

    async def remove_item(self, item_id: str) -> ShoppingList:
        data = await self._request("DELETE", f"/api/shopping-list/items/{item_id}")
        return ShoppingList.from_api(data)

    async def _request(self, method: str, path: str, json: Any = None) -> Any:
        headers = {GROUP_TOKEN_HEADER: self.token}
        if self.member_id:
            headers[MEMBER_ID_HEADER] = self.member_id
        try:
            async with self._session.request(
                method,
                self.base_url + path,
                json=json,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=15),
            ) as resp:
                # 401 sur les routes de données, 404 à l'ouverture d'un lien inconnu.
                if resp.status == 401 or (resp.status == 404 and path.startswith("/api/groups/")):
                    raise RecettesAuthError("Lien de groupe invalide ou changé")
                if resp.status >= 400:
                    raise RecettesError(f"{method} {path} : HTTP {resp.status}")
                return await resp.json()
        except (aiohttp.ClientError, TimeoutError, ValueError) as err:
            raise RecettesError(f"{method} {path} : {err}") from err
