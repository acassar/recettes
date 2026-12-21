"""Données de la liste de courses : relecture régulière et temps réel."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import urlsplit

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
import socketio

from .api import RecettesAuthError, RecettesClient, RecettesError, ShoppingList
from .const import DOMAIN, SCAN_INTERVAL, SOCKET_PATH

_LOGGER = logging.getLogger(__name__)

type RecettesConfigEntry = ConfigEntry[RecettesCoordinator]

# Fins de connexion qui ne relancent pas de reconnexion automatique.
_FINAL_DISCONNECTS = {
    socketio.AsyncClient.reason.SERVER_DISCONNECT,
    socketio.AsyncClient.reason.CLIENT_DISCONNECT,
}


class RecettesCoordinator(DataUpdateCoordinator[ShoppingList]):
    """Liste de courses du groupe, poussée par Socket.IO comme dans l'app."""

    config_entry: RecettesConfigEntry

    def __init__(
        self, hass: HomeAssistant, entry: RecettesConfigEntry, client: RecettesClient
    ) -> None:
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=SCAN_INTERVAL,
        )
        self.client = client
        self._sio: socketio.AsyncClient | None = None

    async def _async_update_data(self) -> ShoppingList:
        try:
            data = await self.client.get_list()
        except RecettesAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except RecettesError as err:
            raise UpdateFailed(str(err)) from err
        if self._sio is None:
            self.config_entry.async_create_background_task(
                self.hass, self.async_start_live(), f"{DOMAIN} temps réel"
            )
        return data

    def apply(self, data: ShoppingList) -> None:
        """Liste renvoyée par une modification : affichée sans attendre."""
        self.async_set_updated_data(data)

    async def async_start_live(self) -> None:
        """Ouvre le canal temps réel ; en cas d'échec, la prochaine relecture réessaie."""
        if self._sio is not None:
            return
        sio = socketio.AsyncClient(
            handle_sigint=False,
            http_session=async_get_clientsession(self.hass),
        )
        self._sio = sio

        @sio.on("list")
        async def on_list(data: dict[str, Any]) -> None:
            try:
                self.async_set_updated_data(ShoppingList.from_api(data))
            except (KeyError, TypeError) as err:
                _LOGGER.debug("Liste reçue illisible : %s", err)

        @sio.on("disconnect")
        async def on_disconnect(reason: str | None = None) -> None:
            if reason in _FINAL_DISCONNECTS and self._sio is sio:
                # Coupé par le serveur (lien changé ?) ou arrêt : on relit tout de suite.
                # Un 401 lance la réauthentification, sinon la relecture rouvre un canal.
                self._sio = None
                if reason == socketio.AsyncClient.reason.SERVER_DISCONNECT:
                    await self.async_request_refresh()

        # Socket.IO ne garde que l'origine de l'adresse : le sous-chemin éventuel
        # de l'app va dans le chemin du canal, comme pour les routes HTTP.
        url = urlsplit(self.client.base_url)
        try:
            await sio.connect(
                f"{url.scheme}://{url.netloc}",
                socketio_path=url.path.rstrip("/") + SOCKET_PATH,
                # Sans personne : Home Assistant n'apparaît pas comme « fait les courses
                # avec toi » dans l'app. Les coches restent signées (en-tête HTTP).
                auth={"token": self.client.token, "memberId": None},
                transports=["websocket"],
                wait_timeout=10,
            )
        except (socketio.exceptions.ConnectionError, OSError, TimeoutError) as err:
            _LOGGER.debug("Temps réel indisponible : %s", err)
            if self._sio is sio:
                self._sio = None
            return
        if self._sio is not sio:
            # Intégration déchargée pendant la connexion.
            await sio.disconnect()

    async def async_stop_live(self) -> None:
        sio, self._sio = self._sio, None
        if sio is not None:
            await sio.disconnect()
