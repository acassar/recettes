"""Ajout du groupe depuis l'interface de Home Assistant."""

from unittest.mock import AsyncMock

from homeassistant import config_entries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker

from custom_components.recettes.const import (
    CONF_BASE_URL,
    CONF_MEMBER_ID,
    CONF_TOKEN,
    DOMAIN,
    NO_MEMBER,
)

from .conftest import BASE_URL, GROUP, GROUP_ID, MEMBER_ID, TOKEN

LINK = f"{BASE_URL}/g/{TOKEN}"

pytestmark = pytest.mark.usefixtures("no_live")


async def test_full_flow(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, shopping_list: dict
) -> None:
    aioclient_mock.get(f"{BASE_URL}/api/groups/{TOKEN}", json=GROUP)
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)

    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "user"

    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"link": LINK})
    assert result["type"] is FlowResultType.FORM
    assert result["step_id"] == "member"

    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_MEMBER_ID: MEMBER_ID}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["title"] == "Nous deux"
    assert result["result"].unique_id == GROUP_ID
    assert result["data"] == {
        CONF_BASE_URL: BASE_URL,
        CONF_TOKEN: TOKEN,
        CONF_MEMBER_ID: MEMBER_ID,
    }
    # Le jeton part dans l'en-tête, comme pour l'app.
    _, _, _, headers = aioclient_mock.mock_calls[-1]
    assert headers["X-Group-Token"] == TOKEN
    assert headers["X-Member-Id"] == MEMBER_ID


async def test_flow_without_member(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, shopping_list: dict
) -> None:
    aioclient_mock.get(f"{BASE_URL}/api/groups/{TOKEN}", json=GROUP)
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"link": LINK})
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {CONF_MEMBER_ID: NO_MEMBER}
    )
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"][CONF_MEMBER_ID] is None


@pytest.mark.parametrize(
    ("link", "status", "exc", "errors"),
    [
        ("pas un lien", None, None, {"link": "invalid_link"}),
        (LINK, 404, None, {"link": "invalid_auth"}),
        (LINK, 500, None, {"base": "cannot_connect"}),
        (LINK, None, TimeoutError, {"base": "cannot_connect"}),
    ],
)
async def test_flow_errors(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    link: str,
    status: int | None,
    exc: type[Exception] | None,
    errors: dict,
) -> None:
    aioclient_mock.get(f"{BASE_URL}/api/groups/{TOKEN}", status=status or 200, exc=exc)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"link": link})
    assert result["type"] is FlowResultType.FORM
    assert result["errors"] == errors


async def test_flow_already_configured(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, config_entry: MockConfigEntry
) -> None:
    config_entry.add_to_hass(hass)
    aioclient_mock.get(f"{BASE_URL}/api/groups/{TOKEN}", json=GROUP)
    result = await hass.config_entries.flow.async_init(
        DOMAIN, context={"source": config_entries.SOURCE_USER}
    )
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"link": LINK})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "already_configured"


async def test_reauth_with_new_link(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
    no_live: AsyncMock,
) -> None:
    new_token = "zyxwvutsrqponmlkjihgfedc"
    config_entry.add_to_hass(hass)
    aioclient_mock.get(f"{BASE_URL}/api/groups/{new_token}", json=GROUP)
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)

    result = await config_entry.start_reauth_flow(hass)
    assert result["step_id"] == "reauth_confirm"
    result = await hass.config_entries.flow.async_configure(
        result["flow_id"], {"link": f"{BASE_URL}/g/{new_token}"}
    )
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "reauth_successful"
    assert config_entry.data[CONF_TOKEN] == new_token
    assert config_entry.data[CONF_MEMBER_ID] == MEMBER_ID
    # L'intégration se recharge en tâche de fond : on attend la fin avant de quitter le test.
    await hass.async_block_till_done()
    assert config_entry.state is config_entries.ConfigEntryState.LOADED


async def test_reauth_other_group(
    hass: HomeAssistant, aioclient_mock: AiohttpClientMocker, config_entry: MockConfigEntry
) -> None:
    config_entry.add_to_hass(hass)
    aioclient_mock.get(f"{BASE_URL}/api/groups/{TOKEN}", json={**GROUP, "id": "autre"})
    result = await config_entry.start_reauth_flow(hass)
    result = await hass.config_entries.flow.async_configure(result["flow_id"], {"link": LINK})
    assert result["type"] is FlowResultType.ABORT
    assert result["reason"] == "wrong_group"
