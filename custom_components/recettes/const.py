"""Constantes de l'intégration Recettes."""

from datetime import timedelta
from typing import Final

DOMAIN: Final = "recettes"

CONF_BASE_URL: Final = "base_url"
CONF_TOKEN: Final = "token"
CONF_MEMBER_ID: Final = "member_id"

# Valeur du choix « personne » dans la liste des membres.
NO_MEMBER: Final = "none"

# Le temps réel (Socket.IO) pousse chaque changement ; la relecture régulière
# rattrape une connexion perdue.
SCAN_INTERVAL: Final = timedelta(minutes=5)

GROUP_TOKEN_HEADER: Final = "X-Group-Token"
MEMBER_ID_HEADER: Final = "X-Member-Id"
SOCKET_PATH: Final = "/api/socket.io"
