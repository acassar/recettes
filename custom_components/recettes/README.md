# Recettes dans Home Assistant

Intégration Home Assistant qui ajoute la **liste de courses du groupe** comme
liste de tâches (`todo`). Elle se synchronise dans les deux sens et en direct,
comme entre deux téléphones dans l'app :

- un article coché, ajouté ou retiré dans l'app apparaît aussitôt dans Home
  Assistant (canal temps réel Socket.IO de l'app, relecture toutes les 5 min
  au cas où la connexion tombe) ;
- depuis Home Assistant, on peut cocher et décocher, ajouter un article libre,
  retirer un article (ou « Retirer les éléments terminés »). Les coches sont
  signées par la personne choisie à l'installation. Home Assistant n'apparaît pas
  dans « … fait les courses avec toi » de l'app.

Renommer un article ou ajouter une recette à la liste se fait dans l'app.
L'état de l'entité est le nombre d'articles restant à acheter, utile pour une
automatisation (« rappelle-moi les courses en passant devant le magasin »).

## Installation

Il faut Home Assistant 2025.2 ou plus récent.

**Avec HACS** : HACS → menu ⋮ → _Dépôts personnalisés_ → dépôt
`https://github.com/acassar/recettes`, type _Intégration_. Cherche « Recettes »
dans HACS, installe, puis redémarre Home Assistant.

**À la main** : copie le dossier `custom_components/recettes` de ce dépôt dans
le dossier `config/custom_components/` de Home Assistant, puis redémarre.

Ensuite : _Paramètres_ → _Appareils et services_ → _Ajouter une intégration_ →
« Recettes ».

1. Colle le **lien du groupe**, celui qu'on partage pour ouvrir l'app
   (`https://recettes.adrien-cassar.fr/g/…`). Dans l'app : écran Groupes,
   « Envoyer le lien ». Home Assistant doit pouvoir joindre cette adresse.
2. Choisis **qui coche** depuis Home Assistant (ou personne en particulier).

Seule la liste de **tout le groupe** est synchronisée : les listes ouvertes avec
quelques personnes seulement restent dans l'app.

Un groupe = une liste. Ajoute l'intégration une fois par groupe si besoin.

Si le lien du groupe est changé dans l'app, l'ancien cesse de marcher :
Home Assistant affiche alors « Réauthentification requise » et demande de
coller le nouveau lien.

## Afficher la liste

**Tableau de bord** : la liste apparaît dans le panneau _Listes de tâches_.
Pour une carte, _Modifier le tableau de bord_ → _Ajouter une carte_ →
_Liste de tâches_, ou en YAML :

```yaml
type: todo-list
entity: todo.nous_deux_courses # nom du groupe + « courses »
hide_completed: false
```

**Widget de l'écran d'accueil** : sur Android, l'app compagnon Home Assistant
propose un widget _Liste de tâches_ ; choisis l'entité `todo.<groupe>_courses`.

**Assist** : « Ajoute du pain à la liste Courses ».

## Développement

Les tests utilisent `pytest-homeassistant-custom-component` (Python 3.14) :

```bash
python3.14 -m venv .venv && . .venv/bin/activate
pip install -r tests/home_assistant/requirements.txt
ruff check . && ruff format --check . && pytest
```

L'intégration n'utilise que l'API existante (`/api/shopping-list`, en-têtes
`X-Group-Token` et `X-Member-Id`, Socket.IO sur `/api/socket.io`) : aucune
route n'a été ajoutée côté serveur.
