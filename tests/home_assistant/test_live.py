"""Temps réel : la liste poussée par Socket.IO met l'entité à jour."""

from typing import Any, ClassVar
from unittest.mock import patch

from homeassistant.core import HomeAssistant
from pytest_homeassistant_custom_component.common import MockConfigEntry
from pytest_homeassistant_custom_component.test_util.aiohttp import AiohttpClientMocker
import socketio

from custom_components.recettes.const import CONF_BASE_URL

from .conftest import BASE_URL, TOKEN

ENTITY = "todo.nous_deux_shopping"


class FakeSocket:
    """Remplace socketio.AsyncClient : garde les gestionnaires et les appels."""

    reason = socketio.AsyncClient.reason
    instances: ClassVar[list["FakeSocket"]] = []
    fail = False

    def __init__(self, **kwargs: Any) -> None:
        self.kwargs = kwargs
        self.handlers: dict[str, Any] = {}
        self.connect_args: dict[str, Any] | None = None
        self.disconnected = False
        FakeSocket.instances.append(self)

    def on(self, event: str):
        def register(handler):
            self.handlers[event] = handler
            return handler

        return register

    async def connect(self, url: str, **kwargs: Any) -> None:
        if FakeSocket.fail:
            raise socketio.exceptions.ConnectionError("refusé")
        self.connect_args = {"url": url, **kwargs}

    async def disconnect(self) -> None:
        self.disconnected = True


async def setup(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


async def test_live_updates(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    FakeSocket.instances = []
    FakeSocket.fail = False
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)
    with patch("custom_components.recettes.coordinator.socketio.AsyncClient", FakeSocket):
        await setup(hass, config_entry)

        [sock] = FakeSocket.instances
        assert sock.kwargs["handle_sigint"] is False
        assert sock.connect_args == {
            "url": BASE_URL,
            "socketio_path": "/api/socket.io",
            "auth": {"token": TOKEN, "memberId": None},
            "transports": ["websocket"],
            "wait_timeout": 10,
        }
        assert hass.states.get(ENTITY).state == "2"

        # Diane coche le pain dans l'app.
        shopping_list["items"][2]["checked"] = True
        await sock.handlers["list"](shopping_list)
        await hass.async_block_till_done()
        assert hass.states.get(ENTITY).state == "1"

        # Une liste illisible est ignorée.
        await sock.handlers["list"]({"items": "?"})
        assert hass.states.get(ENTITY).state == "1"

        # Le serveur coupe : relecture immédiate, qui rouvre un canal.
        calls = aioclient_mock.call_count
        await sock.handlers["disconnect"](socketio.AsyncClient.reason.SERVER_DISCONNECT)
        await hass.async_block_till_done()
        assert aioclient_mock.call_count == calls + 1
        assert len(FakeSocket.instances) == 2

        assert await hass.config_entries.async_unload(config_entry.entry_id)
        assert FakeSocket.instances[1].disconnected


async def test_live_unavailable_falls_back_to_polling(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    FakeSocket.instances = []
    FakeSocket.fail = True
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)
    with patch("custom_components.recettes.coordinator.socketio.AsyncClient", FakeSocket):
        await setup(hass, config_entry)
        assert hass.states.get(ENTITY).state == "2"
        # Échec : on réessaie à la relecture suivante.
        await config_entry.runtime_data.async_refresh()
        await hass.async_block_till_done()
        assert len(FakeSocket.instances) == 2


async def test_stop_while_connecting(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    FakeSocket.instances = []
    FakeSocket.fail = False
    aioclient_mock.get(f"{BASE_URL}/api/shopping-list", json=shopping_list)
    with patch("custom_components.recettes.coordinator.socketio.AsyncClient", FakeSocket):
        await setup(hass, config_entry)
        coordinator = config_entry.runtime_data
        await coordinator.async_stop_live()

        class SlowSocket(FakeSocket):
            async def connect(self, url: str, **kwargs: Any) -> None:
                await super().connect(url, **kwargs)
                # Arrêt pendant la connexion : son disconnect() ne fait encore rien.
                coordinator._sio = None

        with patch("custom_components.recettes.coordinator.socketio.AsyncClient", SlowSocket):
            await coordinator.async_start_live()
        # La connexion arrivée après l'arrêt est refermée.
        assert FakeSocket.instances[-1].disconnected


async def test_live_with_path_prefix(
    hass: HomeAssistant,
    aioclient_mock: AiohttpClientMocker,
    config_entry: MockConfigEntry,
    shopping_list: dict,
) -> None:
    FakeSocket.instances = []
    FakeSocket.fail = False
    config_entry = MockConfigEntry(
        domain=config_entry.domain,
        title=config_entry.title,
        unique_id=config_entry.unique_id,
        data={**config_entry.data, CONF_BASE_URL: f"{BASE_URL}/app"},
    )
    aioclient_mock.get(f"{BASE_URL}/app/api/shopping-list", json=shopping_list)
    with patch("custom_components.recettes.coordinator.socketio.AsyncClient", FakeSocket):
        await setup(hass, config_entry)
        [sock] = FakeSocket.instances
        assert sock.connect_args["url"] == BASE_URL
        assert sock.connect_args["socketio_path"] == "/app/api/socket.io"
