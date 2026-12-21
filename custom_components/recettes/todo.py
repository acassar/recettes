"""Entité « liste de tâches » : la liste de courses du groupe."""

from __future__ import annotations

from collections.abc import Awaitable

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .api import QUANTITY_SEPARATOR, RecettesError, ShoppingList
from .const import DOMAIN
from .coordinator import RecettesConfigEntry, RecettesCoordinator

MAX_LABEL_LENGTH = 80


async def async_setup_entry(
    hass: HomeAssistant,
    entry: RecettesConfigEntry,
    async_add_entities: AddConfigEntryEntitiesCallback,
) -> None:
    async_add_entities([ShoppingTodoList(entry.runtime_data)])


def _same_item(summary: str, label: str) -> bool:
    """Même article, même si sa quantité a changé depuis l'affichage (« Poireau · 3 »)."""
    return summary.rsplit(QUANTITY_SEPARATOR, 1)[0] == label or summary == label


class ShoppingTodoList(CoordinatorEntity[RecettesCoordinator], TodoListEntity):
    """Courses du groupe : cocher, ajouter ou retirer, synchronisé avec l'app."""

    _attr_has_entity_name = True
    _attr_translation_key = "shopping_list"
    _attr_supported_features = (
        TodoListEntityFeature.CREATE_TODO_ITEM
        | TodoListEntityFeature.UPDATE_TODO_ITEM
        | TodoListEntityFeature.DELETE_TODO_ITEM
        # Le panneau renvoie la description (« Pour : … ») à chaque coche.
        | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
    )

    def __init__(self, coordinator: RecettesCoordinator) -> None:
        super().__init__(coordinator)
        entry = coordinator.config_entry
        self._attr_unique_id = f"{entry.unique_id}_shopping_list"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, entry.unique_id or entry.entry_id)},
            name=entry.title,
            manufacturer="Recettes",
            entry_type=DeviceEntryType.SERVICE,
            configuration_url=coordinator.client.base_url,
        )

    @property
    def todo_items(self) -> list[TodoItem]:
        return [
            TodoItem(
                uid=item.id,
                summary=item.summary,
                description=item.description,
                status=TodoItemStatus.COMPLETED if item.checked else TodoItemStatus.NEEDS_ACTION,
            )
            for item in self.coordinator.data.items
        ]

    async def async_create_todo_item(self, item: TodoItem) -> None:
        label = (item.summary or "").strip()
        if not label:
            raise HomeAssistantError("Écris le nom de l’article")
        if len(label) > MAX_LABEL_LENGTH:
            raise HomeAssistantError("Le nom est trop long (80 caractères au plus)")
        before = {i.id for i in self.coordinator.data.items}
        data = await self._call(self.coordinator.client.add_item(label))
        if item.status == TodoItemStatus.COMPLETED:
            # L'article créé, pas une ligne de recette du même nom.
            added = next((i for i in data.items if i.id not in before), None)
            if added is not None:
                data = await self._call(self.coordinator.client.set_checked(added.id, True))
        self.coordinator.apply(data)

    async def async_update_todo_item(self, item: TodoItem) -> None:
        current = next((i for i in self.coordinator.data.items if i.id == item.uid), None)
        if current is None:
            raise HomeAssistantError("Cet article n’est plus dans la liste")
        if item.summary is not None and not _same_item(item.summary, current.label):
            raise HomeAssistantError("Renommer un article se fait dans l’app Recettes")
        if item.description and item.description != current.description:
            raise HomeAssistantError("Les recettes d’un article se changent dans l’app Recettes")
        checked = item.status == TodoItemStatus.COMPLETED
        if checked != current.checked:
            self.coordinator.apply(
                await self._call(self.coordinator.client.set_checked(current.id, checked))
            )

    async def async_delete_todo_items(self, uids: list[str]) -> None:
        data: ShoppingList | None = None
        for uid in uids:
            data = await self._call(self.coordinator.client.remove_item(uid))
        if data is not None:
            self.coordinator.apply(data)

    async def _call(self, request: Awaitable[ShoppingList]) -> ShoppingList:
        try:
            return await request
        except RecettesError as err:
            await self.coordinator.async_request_refresh()
            raise HomeAssistantError(f"Recettes injoignable : {err}") from err
