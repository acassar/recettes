"""Lien de groupe et rendu des articles."""

import pytest

from custom_components.recettes.api import (
    InvalidLinkError,
    ShoppingItem,
    format_quantity,
    parse_group_link,
)

from .conftest import item


@pytest.mark.parametrize(
    ("link", "expected"),
    [
        (
            "https://recettes.example.fr/g/abcdefghijklmnopqrstuvwx",
            ("https://recettes.example.fr", "abcdefghijklmnopqrstuvwx"),
        ),
        (
            "  https://recettes.example.fr/g/abcdefghijklmnopqrstuvwx/  ",
            ("https://recettes.example.fr", "abcdefghijklmnopqrstuvwx"),
        ),
        (
            "http://192.168.1.10:8080/app/g/abc-def_12345",
            ("http://192.168.1.10:8080/app", "abc-def_12345"),
        ),
    ],
)
def test_parse_group_link(link: str, expected: tuple[str, str]) -> None:
    assert parse_group_link(link) == expected


@pytest.mark.parametrize(
    "link",
    [
        "",
        "abcdefghijklmnopqrstuvwx",
        "https://recettes.example.fr/",
        "https://recettes.example.fr/g/",
        "https://recettes.example.fr/g/abc",
        "https://recettes.example.fr/g/abcdefghijkl/recette/1",
        "ftp://recettes.example.fr/g/abcdefghijklmnopqrstuvwx",
    ],
)
def test_parse_group_link_refuses(link: str) -> None:
    with pytest.raises(InvalidLinkError):
        parse_group_link(link)


def test_format_quantity() -> None:
    assert format_quantity(None, None) == ""
    assert format_quantity(None, "botte") == "botte"
    assert format_quantity(3, None) == "3"
    assert format_quantity(200.0, "g") == "200 g"
    assert format_quantity(1.5, " kg ") == "1,5 kg"
    assert format_quantity(0.333333, "l") == "0,33 l"


def test_item_summary_and_description() -> None:
    poireau = ShoppingItem.from_api(
        item("i1", "Poireau", quantity=3, recipeTitles=["Soupe", "Quiche"])
    )
    assert poireau.summary == "Poireau · 3"
    assert poireau.description == "Pour : Soupe, Quiche"
    pain = ShoppingItem.from_api(item("i2", "Pain"))
    assert pain.summary == "Pain"
    assert pain.description is None
