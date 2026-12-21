"""Entité liste de courses : lecture, coches, ajout, retrait."""

from typing import Any
from unittest.mock import AsyncMock

from homeassistant.components.todo import (
    DOMAIN as TODO_DOMAIN,
    TodoItem,
    TodoItemStatus,
    TodoServices,
)
from homeassistant.config_entries import ConfigEntryState
from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from .conftest import BASE_URL, TOKEN, item

ENTITY = "todo.nous_deux_shopping"
LIST_URL = f"{BASE_URL}/api/shopping-list"

pytestmark = pytest.mark.usefixtures("no_live")


async def setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def get_items(hass: HomeAssistant) -> list[dict[str, Any]]:
    result = await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.GET_ITEMS,
        {ATTR_ENTITY_ID: ENTITY},
        blocking=True,
        return_response=True,
    )
    return result[ENTITY]["items"]


async def test_items(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
    no_live: AsyncMock,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)

    # L'état d'une liste de tâches est le nombre d'articles à acheter.
    assert hass.states.get(ENTITY).state == "2"
    assert await get_items(hass) == [
        {
            "uid": "i1",
            "summary": "Poireau · 3",
            "description": "Pour : Soupe de poireaux, Quiche",
            "status": "needs_action",
        },
        {"uid": "i2", "summary": "Crème · 20,5 cl", "status": "completed"},
        {"uid": "i3", "summary": "Pain", "status": "needs_action"},
    ]
    no_live.assert_awaited_once()


async def test_check_item(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)

    updated = {**shopping_list, "items": [*shopping_list["items"]]}
    updated["items"][0] = {**updated["items"][0], "checked": True}
    aioclient_mock.patch(f"{LIST_URL}/items/i1", json=updated)

    await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.UPDATE_ITEM,
        {ATTR_ENTITY_ID: ENTITY, "item": "Poireau · 3", "status": "completed"},
        blocking=True,
    )
    method, url, body, headers = aioclient_mock.mock_calls[-1]
    assert (method, str(url), body) == ("PATCH", f"{LIST_URL}/items/i1", {"checked": True})
    assert headers["X-Group-Token"] == TOKEN
    # La réponse de l'API est affichée tout de suite.
    assert hass.states.get(ENTITY).state == "1"


async def test_rename_refused(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    with pytest.raises(HomeAssistantError, match="Renommer"):
        await hass.services.async_call(
            TODO_DOMAIN,
            TodoServices.UPDATE_ITEM,
            {ATTR_ENTITY_ID: ENTITY, "item": "i3", "rename": "Baguette"},
            blocking=True,
        )


async def test_add_item(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)

    updated = {**shopping_list, "items": [*shopping_list["items"], item("i4", "Beurre")]}
    aioclient_mock.post(f"{LIST_URL}/items", json=updated)
    await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.ADD_ITEM,
        {ATTR_ENTITY_ID: ENTITY, "item": " Beurre "},
        blocking=True,
    )
    method, url, body, _ = aioclient_mock.mock_calls[-1]
    assert (method, str(url), body) == ("POST", f"{LIST_URL}/items", {"label": "Beurre"})
    assert hass.states.get(ENTITY).state == "3"


async def test_add_too_long(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    with pytest.raises(HomeAssistantError, match="trop long"):
        await hass.services.async_call(
            TODO_DOMAIN,
            TodoServices.ADD_ITEM,
            {ATTR_ENTITY_ID: ENTITY, "item": "x" * 81},
            blocking=True,
        )


async def test_remove_completed(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)

    remaining = {**shopping_list, "items": [shopping_list["items"][0], shopping_list["items"][2]]}
    aioclient_mock.delete(f"{LIST_URL}/items/i2", json=remaining)
    await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.REMOVE_COMPLETED_ITEMS,
        {ATTR_ENTITY_ID: ENTITY},
        blocking=True,
    )
    assert aioclient_mock.mock_calls[-1][0] == "DELETE"
    assert [i["uid"] for i in await get_items(hass)] == ["i1", "i3"]


async def test_api_error_on_update(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    aioclient_mock.patch(f"{LIST_URL}/items/i1", status=500)
    with pytest.raises(HomeAssistantError, match="injoignable"):
        await hass.services.async_call(
            TODO_DOMAIN,
            TodoServices.UPDATE_ITEM,
            {ATTR_ENTITY_ID: ENTITY, "item": "i1", "status": "completed"},
            blocking=True,
        )


async def test_link_changed_starts_reauth(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, config_entry: MockConfigEntry
) -> None:
    aioclient_mock.get(LIST_URL, status=401)
    config_entry.add_to_hass(hass)
    assert not await hass.config_entries.async_setup(config_entry.entry_id)
    assert config_entry.state is ConfigEntryState.SETUP_ERROR
    flows = hass.config_entries.flow.async_progress()
    assert [f["context"]["source"] for f in flows] == ["reauth"]


async def test_unreachable_retries(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, config_entry: MockConfigEntry
) -> None:
    aioclient_mock.get(LIST_URL, status=502)
    config_entry.add_to_hass(hass)
    await hass.config_entries.async_setup(config_entry.entry_id)
    assert config_entry.state is ConfigEntryState.SETUP_RETRY


async def test_unload(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    assert await hass.config_entries.async_unload(config_entry.entry_id)
    assert config_entry.state is ConfigEntryState.NOT_LOADED


async def test_check_item_sent_back_with_description(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    """Le panneau des listes renvoie la description quand on coche."""
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    aioclient_mock.patch(f"{LIST_URL}/items/i1", json=shopping_list)
    await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.UPDATE_ITEM,
        {
            ATTR_ENTITY_ID: ENTITY,
            "item": "i1",
            "rename": "Poireau · 3",
            "description": "Pour : Soupe de poireaux, Quiche",
            "status": "completed",
        },
        blocking=True,
    )
    assert aioclient_mock.mock_calls[-1][0] == "PATCH"


async def test_check_item_after_quantity_changed(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    """Coché avec l'ancien affichage (« Poireau · 3 ») après passage à 6."""
    shopping_list["items"][0]["quantity"] = 6
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    aioclient_mock.patch(f"{LIST_URL}/items/i1", json=shopping_list)
    await hass.services.async_call(
        TODO_DOMAIN,
        TodoServices.UPDATE_ITEM,
        {ATTR_ENTITY_ID: ENTITY, "item": "i1", "rename": "Poireau · 3", "status": "completed"},
        blocking=True,
    )
    assert aioclient_mock.mock_calls[-1][0] == "PATCH"


async def test_add_completed_item_ticks_the_new_one(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    """« poireau » libre créé déjà coché : on coche le nouveau, pas la ligne de recette."""
    aioclient_mock.get(LIST_URL, json=shopping_list)
    await setup(hass, config_entry)
    added = {**shopping_list, "items": [*shopping_list["items"], item("i9", "poireau")]}
    aioclient_mock.post(f"{LIST_URL}/items", json=added)
    aioclient_mock.patch(f"{LIST_URL}/items/i9", json=added)

    # Le service add_item crée toujours « à faire » : on passe par l'entité.
    entity = hass.data[TODO_DOMAIN].get_entity(ENTITY)
    await entity.async_create_todo_item(
        TodoItem(summary="poireau", status=TodoItemStatus.COMPLETED)
    )
    method, url, _, _ = aioclient_mock.mock_calls[-1]
    assert (method, str(url)) == ("PATCH", f"{LIST_URL}/items/i9")
