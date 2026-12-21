"""Fixtures des tests de l'intégration Home Assistant."""

from __future__ import annotations

from collections.abc import Generator
from copy import deepcopy
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.recettes.const import CONF_BASE_URL, CONF_MEMBER_ID, CONF_TOKEN, DOMAIN

BASE_URL = "https://recettes.example.fr"
TOKEN = "abcdefghijklmnopqrstuvwx"
GROUP_ID = "group-1"
MEMBER_ID = "member-adrien"

GROUP: dict[str, Any] = {
    "id": GROUP_ID,
    "name": "Nous deux",
    "members": [
        {"id": MEMBER_ID, "name": "Adrien", "color": "#2F5D3A", "createdAt": "2026-12-19"},
        {"id": "member-diane", "name": "Diane", "color": "#C8472A", "createdAt": "2026-12-19"},
    ],
}


def item(item_id: str, label: str, **extra: Any) -> dict[str, Any]:
    return {
        "id": item_id,
        "ingredientId": None,
        "label": label,
        "quantity": None,
        "unit": None,
        "category": "autre",
        "checked": False,
        "checkedByMemberId": None,
        "checkedAt": None,
        "recipeTitles": [],
        **extra,
    }


LIST: dict[str, Any] = {
    "id": "list-1",
    "name": "Courses",
    "recipes": [{"recipeId": "r1", "title": "Soupe de poireaux", "servings": 4}],
    "items": [
        item(
            "i1",
            "Poireau",
            quantity=3,
            category="legumes",
            recipeTitles=["Soupe de poireaux", "Quiche"],
        ),
        item("i2", "Crème", quantity=20.5, unit="cl", checked=True),
        item("i3", "Pain"),
    ],
}


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations: None) -> None:
    """Charge custom_components/ dans chaque test."""


@pytest.fixture
def shopping_list() -> dict[str, Any]:
    return deepcopy(LIST)


@pytest.fixture
def config_entry() -> MockConfigEntry:
    return MockConfigEntry(
        domain=DOMAIN,
        title="Nous deux",
        unique_id=GROUP_ID,
        data={CONF_BASE_URL: BASE_URL, CONF_TOKEN: TOKEN, CONF_MEMBER_ID: MEMBER_ID},
    )


@pytest.fixture
def no_live() -> Generator[AsyncMock]:
    """Pas de Socket.IO pendant les tests HTTP."""
    with patch(
        "custom_components.recettes.coordinator.RecettesCoordinator.async_start_live",
        new_callable=AsyncMock,
    ) as mock:
        yield mock
