"""Configuration depuis l'interface : on colle le lien du groupe."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    SelectOptionDict,
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)
import voluptuous as vol

from .api import (
    Group,
    InvalidLinkError,
    RecettesAuthError,
    RecettesClient,
    RecettesError,
    parse_group_link,
)
from .const import CONF_BASE_URL, CONF_MEMBER_ID, CONF_TOKEN, DOMAIN, NO_MEMBER

CONF_LINK = "link"

LINK_SCHEMA = vol.Schema(
    {vol.Required(CONF_LINK): TextSelector(TextSelectorConfig(type=TextSelectorType.URL))}
)


class RecettesConfigFlow(ConfigFlow, domain=DOMAIN):
    """Lien du groupe, puis la personne qui coche depuis Home Assistant."""

    VERSION = 1

    def __init__(self) -> None:
        self._base_url = ""
        self._token = ""
        self._group: Group | None = None

    async def _open(self, link: str) -> dict[str, str]:
        """Vérifie le lien ; renvoie les erreurs du formulaire."""
        try:
            self._base_url, self._token = parse_group_link(link)
        except InvalidLinkError:
            return {CONF_LINK: "invalid_link"}
        client = RecettesClient(async_get_clientsession(self.hass), self._base_url, self._token)
        try:
            self._group = await client.open_group()
        except RecettesAuthError:
            return {CONF_LINK: "invalid_auth"}
        except RecettesError:
            return {"base": "cannot_connect"}
        return {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        errors: dict[str, str] = {}
        if user_input is not None:
            errors = await self._open(user_input[CONF_LINK])
            if not errors:
                assert self._group is not None
                await self.async_set_unique_id(self._group.id)
                self._abort_if_unique_id_configured()
                return await self.async_step_member()
        return self.async_show_form(
            step_id="user",
            data_schema=self.add_suggested_values_to_schema(LINK_SCHEMA, user_input),
            errors=errors,
        )

    async def async_step_member(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        assert self._group is not None
        if user_input is not None:
            member = user_input[CONF_MEMBER_ID]
            return self.async_create_entry(
                title=self._group.name,
                data={
                    CONF_BASE_URL: self._base_url,
                    CONF_TOKEN: self._token,
                    CONF_MEMBER_ID: None if member == NO_MEMBER else member,
                },
            )
        options = [SelectOptionDict(value=m.id, label=m.name) for m in self._group.members]
        options.append(SelectOptionDict(value=NO_MEMBER, label="Personne en particulier"))
        return self.async_show_form(
            step_id="member",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_MEMBER_ID, default=NO_MEMBER): SelectSelector(
                        SelectSelectorConfig(
                            options=options,
                            mode=SelectSelectorMode.LIST,
                        )
                    )
                }
            ),
            description_placeholders={"group": self._group.name},
        )

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Le lien du groupe a changé dans l'app : on colle le nouveau."""
        errors: dict[str, str] = {}
        if user_input is not None:
            errors = await self._open(user_input[CONF_LINK])
            if not errors:
                assert self._group is not None
                await self.async_set_unique_id(self._group.id)
                self._abort_if_unique_id_mismatch(reason="wrong_group")
                return self.async_update_reload_and_abort(
                    self._get_reauth_entry(),
                    data_updates={CONF_BASE_URL: self._base_url, CONF_TOKEN: self._token},
                )
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=LINK_SCHEMA,
            errors=errors,
            description_placeholders={"group": self._get_reauth_entry().title},
        )
