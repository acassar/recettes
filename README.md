# Recettes

Nos recettes préférées, à partager avec ses proches. Une app pensée d'abord pour le
téléphone, sans compte : on ouvre le lien de son groupe et on dit qui on est.

## Démarrer

Prérequis : Node 22 (voir `.nvmrc`) et pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm --filter @recettes/shared build
pnpm --filter @recettes/api build
pnpm dev                        # API sur :3000, front sur :5173
```

Ouvre `http://localhost:5173` : l'accueil propose de créer un groupe (nom du
groupe et ton prénom) puis affiche son lien secret à partager. En ligne de
commande, `pnpm group:create "Mon groupe"` crée aussi un groupe et affiche son
lien.

| Commande                | Rôle                                                              |
| ----------------------- | ----------------------------------------------------------------- |
| `pnpm dev`              | Paquet partagé en watch, API NestJS en watch, front Vite          |
| `pnpm lint`             | oxlint partout, plus ESLint (règles Vue) sur le front             |
| `pnpm typecheck`        | TypeScript strict sur les trois paquets                           |
| `pnpm test`             | Vitest : tests unitaires et e2e de l'API, tests du front          |
| `pnpm build`            | Build de production des trois paquets                             |
| `pnpm format`           | Prettier                                                          |
| `pnpm db:migrate`       | Applique les migrations (aussi fait automatiquement au démarrage) |
| `pnpm group:create "…"` | Crée un groupe et affiche son lien                                |
| `pnpm demo:seed`        | Crée un groupe « Démo » rempli de recettes d'exemple              |
| `pnpm backup`           | Sauvegarde la base et les photos (voir plus bas)                  |

Les commandes `db:migrate`, `group:create`, `demo:seed` et `backup` utilisent le build de
l'API (`pnpm --filter @recettes/api build` d'abord).

## Architecture

```
apps/
  api/        NestJS 12 (ESM) + Drizzle ORM + SQLite (better-sqlite3)
    src/db/         schéma, ouverture de la base, migrations au démarrage
    src/groups/     groupes, membres, garde « jeton de groupe »
    src/ingredients/catalogue d'ingrédients
    src/recipes/    création, édition, corbeille, notes du groupe
    src/photos/     compression (sharp → WebP) et service des photos
    src/search/     résumés des recettes du groupe (accueil, recherche)
    src/shopping/   listes de courses, temps réel (Socket.IO)
    src/backup/     sauvegarde à chaud
    src/cli/        scripts : migrate, create-group, backup
    drizzle/        migrations SQL générées (versionnées)
  web/        Vue 3 + Vite + Pinia + Vue Router, mobile d'abord
    src/api/        client HTTP (ajoute jeton de groupe et membre)
    src/stores/     session sans compte
    src/views/      un fichier par écran
packages/
  shared/     types de l'API, règles métier (saisons, régimes), catalogue
              d'ingrédients, vocabulaire des filtres ; utilisé par l'API et le front
custom_components/
  recettes/   intégration Home Assistant (Python) : liste de courses en `todo`
```

### Choix techniques

- **SQLite** plutôt que PostgreSQL : quelques dizaines de recettes et une
  dizaine de personnes, un seul serveur. Un fichier, rien à administrer, et une
  sauvegarde à chaud native. Mode WAL pour lire pendant qu'on écrit.
- **Drizzle** : schéma en TypeScript, requêtes typées, migrations SQL lisibles
  générées par `drizzle-kit`, aucun binaire à télécharger.
- **Validation par Zod** dans `@recettes/shared` : les mêmes schémas servent au
  formulaire côté front et au `StandardSchemaValidationPipe` de Nest.
- **Polices auto-hébergées** (`@fontsource`) : aucun appel à Google Fonts, l'app
  ne fuit rien vers des tiers.

### Accès sans compte

- Chaque **groupe** a un **lien secret** `/g/<jeton>` (24 caractères aléatoires).
  Avoir le lien, c'est avoir accès au groupe ; changer le jeton coupe l'accès.
- L'écran **« Qui es-tu ? »** liste les personnes du groupe ; on en choisit une ou
  on ajoute son prénom. Le choix est retenu sur l'appareil (`localStorage`, une
  personne par groupe, pour préparer le passage d'un groupe à l'autre).
- Le front envoie `X-Group-Token` et `X-Member-Id` à chaque requête.
  `GroupTokenGuard` vérifie le jeton et expose le groupe (`@CurrentGroup()`) et
  la personne (`@CurrentMemberId()`). Toute nouvelle route de données doit
  passer par ce garde. Seules l'ouverture d'un lien, `/api/health` et les
  photos sont publiques, plus la création d'un premier groupe (ci-dessous).
- Les **photos** sont servies sur `/api/photos/<uuid>.webp` sans jeton (une
  balise `<img>` ne peut pas en envoyer) : le nom aléatoire fait office de
  secret, comme le lien du groupe, et change à chaque nouvel envoi.
- **Premier groupe sans lien** : sans session, l'accueil (`/bienvenue`)
  propose de créer un groupe avec son prénom (`POST /api/groups/new`) ; on y
  entre aussitôt et l'écran affiche le lien à partager. Cette route est
  ouverte à tous, donc limitée en mémoire par `NewGroupLimiter` : 3 groupes
  par adresse IP et par heure (`NEW_GROUPS_PER_IP_PER_HOUR`), 20 par jour pour
  tout le serveur (`NEW_GROUPS_PER_DAY`) ; `0` coupe la création sans lien.
  L'adresse IP vient de `X-Forwarded-For` posé par Caddy (`trust proxy` limité
  aux réseaux privés). Derrière un second proxy, tout le monde partage
  l'adresse de ce proxy : la limite par IP devient une limite commune. Une
  adresse IPv6 compte pour tout son bloc /64. Quelqu'un qui dispose de
  plusieurs adresses peut épuiser le plafond du jour : la création depuis
  l'accueil est alors refusée jusqu'au lendemain (ou au redémarrage de l'API),
  sans gêner les groupes existants ni la création depuis l'écran Groupes.
  En développement, le proxy Vite transmet tel quel un `X-Forwarded-For`
  envoyé par le client : la limite par IP ne vaut que derrière Caddy.
- **Plusieurs groupes** : l'appareil retient les liens des groupes ouverts. On
  crée un groupe depuis l'app (il faut déjà être dans un groupe ; on y est
  ajouté avec le même prénom), on renomme le groupe actuel
  (`PATCH /api/groups/current`, pour tout le monde), on change son lien
  (`POST /api/groups/current/token` : l'ancien lien cesse de marcher partout).
- **Nom public et nom privé d'un groupe** : le nom public (`groups.name`) sert à
  tout ce qui se voit hors du groupe : lien d'invitation, « Qui es-tu ? »,
  recettes liées. Le nom privé (`groups.private_name`, facultatif, route
  `/api/groups/current/private-name`) est commun à toutes les personnes du groupe
  et le remplace dans l'app : accueil, écran Groupes, choix d'un groupe
  (`groupDisplayName()`). L'appareil retient les noms de ses groupes et les relit
  avant de proposer un choix.
- **Agir sur un autre groupe** (partager ou copier une recette) demande son
  lien secret : le front l'envoie dans le corps de la requête
  (`targetToken`), puisqu'il le connaît déjà.
- Se faire passer pour quelqu'un d'autre est possible et accepté : la personne
  sert à signer les recettes et aux favoris, pas à protéger quoi que ce soit.
  D'où la corbeille (`recipes.deleted_at`) et les sauvegardes.

### Modèle de données

Détail et commentaires dans [`apps/api/src/db/schema.ts`](apps/api/src/db/schema.ts).

| Table                   | Contenu                                                                           |
| ----------------------- | --------------------------------------------------------------------------------- |
| `groups`                | nom, jeton secret du lien                                                         |
| `members`               | prénom (unique dans le groupe, casse ignorée), couleur de pastille                |
| `ingredients`           | catalogue commun : rayon, régime, mois de saison (masque binaire), icône          |
| `seeded_ingredients`    | noms du catalogue de départ déjà insérés (ils ne reviennent pas si on les change) |
| `recipes`               | titre, parts, temps, type de plat, difficulté, étapes, photo, auteur, corbeille   |
| `recipe_groups`         | groupes où une recette apparaît                                                   |
| `recipe_ingredients`    | quantité, unité, précision, sous-partie, facultatif, remplaçable hors saison      |
| `tags`, `recipe_tags`   | étiquettes libres (« Batch cooking », « Sans four »…)                             |
| `favorites`             | favoris par personne                                                              |
| `recipe_notes`          | notes du groupe sur une recette (astuce, variante), signées                       |
| `shopping_lists`        | listes de courses d'un groupe, commune ou restreinte à quelques personnes         |
| `shopping_list_members` | personnes d'une liste restreinte                                                  |
| `shopping_list_recipes` | recettes ajoutées à une liste, avec le nombre de parts voulu                      |
| `shopping_list_items`   | lignes de la liste : cochée, par qui, quand ; rayon pour le tri                   |

Règles importantes :

- **Partager ≠ copier.** Partager une recette avec un autre groupe ajoute une
  ligne dans `recipe_groups` : c'est la même recette, une modification se voit
  partout (la fiche affiche un picto « liée » avec les autres groupes). Copier
  crée une nouvelle recette indépendante, avec `copied_from_recipe_id`, ses
  ingrédients, étiquettes et son propre fichier photo. **Délier** une recette
  partagée sépare le groupe courant des autres : le côté du groupe d'origine
  garde la recette, l'autre côté passe sur une copie (même auteur, mêmes
  dates ; favoris et listes de courses suivent). Code :
  `apps/api/src/sharing/`.
- **Supprimer une recette partagée.** Après « Mettre à la corbeille », on choisit :
  « Dans tous les groupes » (`DELETE /api/recipes/:id`) ou « Dans ce groupe
  seulement » (`POST /api/recipes/:id/leave`). Dans ce second cas, les autres
  groupes gardent la même recette ; si le groupe courant la possédait
  (`recipes.owner_group_id`), elle passe au plus ancien groupe à l'avoir reçue.
  Le groupe courant en a une copie indépendante dans sa corbeille.
- **Nom propre à un groupe.** Une recette liée peut porter un autre nom dans
  un groupe (`recipe_groups.title`, `PUT /api/recipes/:id/group-title`), vu par
  ce groupe seulement ; le reste de la recette est toujours commun. Les listes
  et les courses affichent `titleInGroup` ; la fiche renvoie `title` (commun, celui
  du formulaire) et `groupTitle`. La recherche trouve les deux noms. Quand la
  recette n'est plus que dans un groupe après « Délier », ce nom devient son titre.
  Une copie envoyée ailleurs part avec le titre commun.
- Une recette est visible dans un groupe quand une ligne `recipe_groups` les
  relie : créer une recette ajoute aussi la ligne de son groupe d'origine.
- **Saison calculée.** Une recette est de saison un mois donné si tous ses
  fruits, légumes et herbes le sont. Les produits disponibles toute l'année
  (oignon, ail, carotte…) et ceux sans saison (épicerie, viande…) ne comptent
  pas. Une recette sans produit saisonnier est « intemporelle ». Un produit
  frais peut être **remplaçable** (`recipe_ingredients.replaceable`) :
  `saison` (« ou tout autre légume de saison ») ne restreint plus la recette ;
  `liste` ajoute les mois des remplaçants choisis (`substitute_ids`, un
  remplaçant sans saison vaut toute l'année). Une recette dont tous les
  produits frais sont remplaçables est de saison toute l'année. Code :
  `recipeSeasonMask()` dans `packages/shared/src/season.ts`.
- **Régime calculé.** Chaque ingrédient a un régime (`vegan`, `vegetarien`,
  `poisson`, `viande`) ; la recette prend le moins strict. Code :
  `recipeDiet()`.
- **Ingrédient hors catalogue.** Une ligne de recette peut porter un nom
  libre (`recipe_ingredients.name`, `ingredient_id` à `null`) : rangée dans
  « Autres » dans les courses, ignorée pour la saison, et comptée comme
  « viande » pour le régime par prudence (`UNKNOWN_INGREDIENT`). Le
  formulaire l'explique avant d'enregistrer. Les noms sont rapprochés du
  catalogue avec tolérance (`packages/shared/src/ingredient-match.ts`).
- **Calendrier France métropolitaine** : `packages/shared/src/ingredients.ts`
  (≈160 ingrédients). Chaque ingrédient est inséré une seule fois, au démarrage
  de l'API (`seeded_ingredients` retient lesquels) ; ceux que les groupes
  ajoutent, modifient, renomment ou suppriment ne sont jamais écrasés.
- **Écran Catalogue** (`/catalogue`, lien depuis « Nouvelle recette ») : nom,
  rayon, régime et mois de saison de chaque ingrédient. Le catalogue est commun
  à tous les groupes : une modification change la saison et le régime des
  recettes partout, ainsi que le rayon et le nom dans les listes de courses en
  cours. Un ingrédient utilisé par une recette (même comme remplaçant ou dans la
  corbeille) ne peut pas être supprimé.
- **Icônes des ingrédients.** Un petit SVG par ingrédient
  (`ingredients.illustration`), ajouté par l'API, sans redéploiement.
  `GET /api/ingredients` donne `hasIllustration`, pour repérer ceux qui n'en ont
  pas ; `PUT /api/ingredients/:id/illustration` (`{ "svg": "…" }`) pose ou
  remplace l'icône, `GET` la relit, `DELETE` la retire. Format, vérifié par
  `packages/shared/src/illustration.ts` : `viewBox="0 0 64 64"`, 4 096
  caractères au plus, tracés simples seulement (ni script, style, image, lien,
  dégradé, texte ou métadonnées). À afficher dans une balise `<img>` (URI de
  données), jamais injecté dans la page. Le catalogue de départ a déjà les
  siennes (`apps/api/src/db/starter-art.ts`), posées une seule fois au démarrage
  (`seeded_ingredients.illustrated`) : une icône remplacée ou retirée ne revient
  pas. Une ligne de recette hors catalogue emprunte l'icône de l'ingrédient
  qu'elle désigne (« gousses d'ail » → Ail) ; à défaut, l'écran montre le dessin
  du rayon (`apps/web/src/recipes/categoryArt.ts`).
- **Favoris par personne.** Le cœur de la fiche (`PUT` / `DELETE
/api/recipes/:id/favorite`) ajoute ou retire la recette des favoris de la
  personne courante (`X-Member-Id`, obligatoire). La fiche et les résumés
  donnent `favoritedBy` (personnes du groupe courant seulement) ; l'onglet
  Favoris, la tuile « Mes favoris » et le filtre « Favoris de… » s'en servent.
- Le vocabulaire des filtres (types de plat, difficultés, tranches de temps,
  étiquettes suggérées) est dans `packages/shared/src/recipes.ts`.
- **Recherche côté front.** `GET /api/search/recipes` renvoie en une fois le
  résumé de toutes les recettes du groupe (régime, mois de saison, temps total,
  ingrédients, étiquettes, auteur, favoris). L'accueil et la recherche filtrent
  et trient localement avec `searchRecipes()` (`packages/shared/src/search.ts`) :
  réponse instantanée, compteur « Voir N recettes » en direct. Avec quelques
  centaines de recettes, ça reste léger ; au-delà, on déplacera le filtrage
  dans l'API avec les mêmes fonctions. Les filtres tiennent dans l'adresse
  (`/recherche?q=poireau&regime=vegetarien&saison=maintenant`).

Changer le schéma : modifier `schema.ts`, puis `pnpm --filter @recettes/api
db:generate` et versionner la migration produite. La CI échoue si une
migration manque.

### Interface

Maquette : 5 écrans mobile (profil, accueil saison, recherche, filtres, fiche
recette), plus groupes et courses. Couleurs et typo reprises dans
`apps/web/src/styles/main.css` : fond `#F4F5F0`, vert `#2F5D3A`, tomate
`#C8472A`, titres en Bricolage Grotesque, texte en Inter. Colonne centrée de
560 px au plus sur ordinateur, barre de navigation en bas, cibles tactiles de
44 px minimum.

- **Accueil** : recettes de saison du mois (recette de la semaine, puces des
  fruits et légumes du moment présents dans ces recettes), puis « Toute
  l’année » (recettes intemporelles, les plus récentes d'abord), lien vers
  toutes les recettes et raccourcis « Envie de… ».
- **Recherche** (`/recherche`) : texte libre, puces des filtres actifs, tri.
- **Filtres** (`/recherche/filtres`) : plein écran, compteur « Voir N recettes »
  en direct, appliqués au clic. Les rubriques sont décrites dans
  `apps/web/src/utils/filterOptions.ts`.
- **Nouvelle recette** (`/ajouter`) : la saisie est gardée en brouillon sur
  l'appareil, un par groupe (`apps/web/src/recipes/draft.ts` : texte dans
  `localStorage`, photo dans IndexedDB), jusqu'à l'enregistrement ou « Tout
  effacer ». La modification d'une recette existante n'a pas de brouillon.
- **Suivre une recette** (`/recettes/:id/suivre`, `FollowRecipeView`) : sortir
  les ingrédients, une étape à la fois, puis une note pour le groupe. Une
  colonne sur téléphone, ingrédients à droite dès 900 px, liste des étapes à
  gauche dès 1200 px. Rien à saisir en plus : `packages/shared/src/follow.ts`
  repère dans le texte de l'étape les ingrédients de la recette (fautes de
  frappe, noms incomplets, familles comme « le fromage ») et les durées, qui
  deviennent des minuteurs (la plus courte pour « 20 à 25 min »). L'avancée
  reste 24 h sur l'appareil (`stores/follow.ts`, `localStorage`). L'écran reste
  allumé pendant le suivi ; un minuteur ne sonne que si l'app est ouverte.
- **Marge du bas (Android)** : `env(safe-area-inset-bottom)` change pendant le
  défilement. Pour une hauteur ou un `padding` de l'écran, prendre
  `--safe-bottom-max` (`main.css`), qui ne bouge pas ; les barres fixes
  descendent avec un `transform`. Sinon la page se recalcule à chaque image.
- **Confirmations** : `useConfirm()` pose la question avant une suppression et
  `ConfirmDialog` (dans `App.vue`) l'affiche ; pas de `window.confirm`.

### Feuille de route

Le socle est en place ; les prochaines étapes s'y branchent ainsi :

1. **Recettes et photos** : module `recipes` dans l'API (création, édition,
   corbeille, notes du groupe), photo compressée en WebP (1600 px, sans
   métadonnées) dans `DATA_DIR/photos` ; formulaire et fiche recette côté
   front (`AddRecipeView`, `RecipeView`).
2. **Accueil saison, recherche, filtres** : remplacer le bloc d'attente de
   `HomeView` par les recettes de saison ; `SearchView` avec texte libre et
   filtres (vocabulaire déjà dans `@recettes/shared`).
3. **Groupes** : partager / copier une recette vers un autre groupe, passer d'un
   groupe à l'autre, régénérer un lien, créer un groupe depuis l'app.
4. **Courses en temps réel** : fait (voir « Liste de courses » plus bas). La
   fiche recette n'a plus qu'à poser `<AddToShoppingButton :recipe-id :servings>`.
5. **Déploiement sur le VPS** : fait (voir « Mise en ligne » plus bas).

## Application installable (PWA)

L'app s'installe sur l'écran d'accueil du téléphone et s'ouvre en plein écran,
comme une app native :

- **Android (Chrome)** : menu ⋮ → « Installer l'application » (ou la bannière
  proposée par Chrome).
- **iPhone (Safari)** : bouton Partager → « Sur l'écran d'accueil ».

Ouvre d'abord le lien de ton groupe et choisis qui tu es, puis installe : l'app
démarre sur `/`, qui renvoie vers le groupe retenu sur l'appareil. Si l'app
installée ne le retrouve pas (sur iPhone, elle n'a pas toujours accès à ce
qu'a retenu Safari), l'écran d'accueil permet de **coller le lien du groupe**.

Côté technique (`vite-plugin-pwa`, réglages dans `apps/web/vite.config.ts`) :

- Manifeste et service worker (Workbox) générés au build. Le squelette de l'app
  (JS, CSS, polices latines, icônes) est mis en cache à l'installation : l'app
  s'ouvre vite, même sans réseau.
- L'**API n'est jamais mise en cache** (les réponses dépendent du groupe et
  doivent rester à jour, la liste de courses surtout) ; sans réseau, les écrans
  affichent leur message d'erreur habituel. Seules les **photos** le sont
  (cache d'abord, 300 au plus, 90 jours) : leur nom change à chaque envoi.
- **Mises à jour** : l'app cherche une nouvelle version à l'ouverture et à chaque
  retour au premier plan. Le nouveau service worker s'active tout seul ; la page
  ouverte garde l'ancienne version et affiche le bandeau « Nouvelle version
  disponible » avec « Mettre à jour » (`src/pwa/update.ts`, `UpdateBanner.vue`).
  Sans y toucher, la nouvelle version arrive à la prochaine ouverture. Le bandeau
  n'apparaît pas pendant les saisies en cours (`useHoldUpdate()`, à appeler dans tout écran
  avec une saisie) ni pendant une écriture vers l'API (`api()` s'en charge) ;
  déjà affiché, il reste et son bouton attend. Si un écran
  de l'ancienne version n'existe plus, l'app le charge directement dans la nouvelle.
- **Icônes** : PNG dans `apps/web/public/`, tirés de `favicon.svg` par
  `pnpm --filter @recettes/web icons` (à relancer si le favicon change).
- Caddy sert `sw.js` et le manifeste en `no-cache`, pour que les mises à jour
  arrivent.

## Liste de courses

Chaque groupe a **une liste en cours** (`/api/shopping-list`, derrière
`GroupTokenGuard`) :

- **Ajouter une recette** (`POST /recipes`, `{ recipeId, servings? }`) : les
  quantités sont mises à l'échelle des parts voulues ; renvoyer la même recette
  change ses parts. Les ingrédients facultatifs ne sont pas ajoutés.
- Un même ingrédient dans la même unité, venant de plusieurs recettes, tient sur
  **une ligne** (« Oignon · 2 · Gratin, Velouté »). Retirer une recette
  (`DELETE /recipes/:id`) enlève seulement ce qu'elle apportait (table
  `shopping_list_item_recipes` : la part de chaque recette dans chaque ligne). Une ligne déjà
  cochée redevient à acheter si une nouvelle recette en redemande.
- **Articles libres** (`POST /items`, `{ label }`) : rangés dans le rayon de
  l'ingrédient du catalogue s'ils portent son nom, sinon dans « Autres ».
- **Cocher** (`PATCH /items/:id`, `{ checked }`) signe la coche avec la personne
  courante ; **retirer** une ligne (`DELETE /items/:id`) ; **vider**
  (`POST /clear`) archive la liste et en commence une nouvelle.
- **Avec qui ?** À côté de la liste du groupe, on peut ouvrir des listes
  **restreintes à quelques personnes** (`shopping_lists.restricted`) :
  `GET /api/shopping-lists` (les miennes), `POST` (`{ memberIds }`, la personne
  courante en fait toujours partie ; les mêmes personnes retrouvent leur liste)
  et `DELETE /:id` (archivée). Toutes les routes ci-dessus acceptent
  `?list=<id>` pour viser une liste restreinte ; sans ce paramètre, c'est celle
  du groupe. Seules ses personnes y ont accès (`X-Member-Id`, avec la même
  confiance que le reste de l'app), sinon 404. La liste choisie est retenue sur
  l'appareil et sert aussi au bouton « Ajouter aux courses ».
- **Temps réel** : Socket.IO sur `/api/socket.io`. Le client envoie
  `auth: { token, memberId, listId? }` ; le serveur vérifie le jeton comme le garde, puis
  envoie `list` (liste complète) à la connexion et après chaque modification,
  `presence` (personnes qui ont la liste ouverte) et `closed` (liste restreinte
  supprimée). Le canal ne reçoit rien :
  toutes les modifications passent par HTTP.
- **Front** : store `useShoppingStore` (`apps/web/src/stores/shopping.ts`), écran
  `ShoppingView` (temps réel ouvert seulement quand l'écran est affiché) et
  composant réutilisable `AddToShoppingButton`. En production, le proxy HTTPS doit
  laisser passer les WebSockets sur `/api/socket.io`. Le jeton n'étant vérifié
  qu'à la connexion, régénérer un lien coupe les connexions ouvertes du groupe
  (`GroupsService.onTokenRegenerated`).
- **Home Assistant** : l'intégration `custom_components/recettes` (installable
  avec HACS) expose la liste du groupe entier en entité `todo`, synchronisée dans les deux sens
  par les mêmes routes et le même canal temps réel. Installation et carte :
  [`custom_components/recettes/README.md`](custom_components/recettes/README.md).

## Sauvegardes

`pnpm backup` fait une copie cohérente de la base (API de sauvegarde de SQLite,
sûre pendant que l'app tourne) et du dossier des photos dans
`BACKUP_DIR/<date>/`, puis ne garde que les `BACKUP_KEEP` plus récentes (14 par
défaut).

- **Avec Docker** (mise en ligne ci-dessous) : le service `backup` le fait
  chaque nuit à `BACKUP_AT` (heure de Paris, 03:30 par défaut) dans
  `deploy/backups/` (`node dist/cli/backup-scheduler.js`). Rien à ajouter.
- **Sans Docker** : une ligne de cron suffit.

  ```cron
  30 3 * * * cd /srv/recettes && DATA_DIR=/srv/recettes/data BACKUP_DIR=/srv/recettes/backups pnpm backup >> /var/log/recettes-backup.log 2>&1
  ```

Pense à copier aussi les sauvegardes hors du serveur de temps en temps (voir
plus bas).

## Mise en ligne (VPS avec Docker)

Tout est dans `Dockerfile` et `deploy/` :

| Service  | Rôle                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `web`    | Caddy : HTTPS automatique (Let's Encrypt), sert le front, relaie `/api` vers l'API, WebSockets du temps réel compris (`/api/socket.io`) |
| `api`    | NestJS sur le port 3000 (interne seulement), base et photos dans le volume `data`                                                       |
| `backup` | même image que l'API : sauvegarde chaque nuit dans `deploy/backups/`                                                                    |

Volumes : `data` (base SQLite et photos), `caddy_data` (certificats, à garder
pour ne pas les redemander à chaque démarrage). Les migrations de la base
s'appliquent toutes seules au démarrage de l'API.

### 1. DNS

Chez le registrar de ton domaine (ici `example.fr`), dans la zone DNS :

| Nom (sous-domaine) | Type   | Valeur                              | TTL  |
| ------------------ | ------ | ----------------------------------- | ---- |
| `recettes`         | `A`    | adresse IPv4 du VPS                 | 3600 |
| `recettes`         | `AAAA` | adresse IPv6 du VPS (s'il en a une) | 3600 |

`curl -4 ifconfig.me` et `curl -6 ifconfig.me` sur le VPS donnent ses adresses.
Vérifier ensuite depuis n'importe où : `dig +short recettes.example.fr`
doit renvoyer l'adresse du VPS. Ne mets l'`AAAA` que si le VPS répond vraiment
en IPv6 : Let's Encrypt l'essaie en premier.

### 2. Préparer le VPS (une fois)

```bash
# Docker et le plugin compose (si absents)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"   # puis se reconnecter

# Pare-feu : HTTP (certificat + redirection) et HTTPS (TCP et UDP pour HTTP/3)
sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp

# Le code
sudo mkdir -p /srv/recettes && sudo chown "$USER" /srv/recettes
git clone https://github.com/acassar/recettes.git /srv/recettes
```

Le dépôt est privé : `git clone` demande un identifiant GitHub et un jeton
(« Fine-grained token » en lecture seule sur ce dépôt), ou ajoute une clé de
déploiement SSH au dépôt et clone en `git@github.com:acassar/recettes.git`.

### 3. Configurer et lancer

```bash
cd /srv/recettes/deploy
cp .env.example .env              # puis mets ton domaine dans DOMAIN
docker compose up -d --build      # premier build : quelques minutes
docker compose ps                 # api « healthy », web et backup « Up »
docker compose logs -f web        # « certificate obtained successfully » pour le domaine
```

### 4. Créer un premier groupe

Ouvre le site : l'accueil propose de créer un groupe (nom et prénom) et
affiche son lien secret, à partager. Les groupes suivants se créent depuis
l'écran Groupes. En ligne de commande, c'est aussi possible :

```bash
docker compose exec api node dist/cli/create-group.js "Mon groupe"
```

### Mettre à jour

```bash
cd /srv/recettes && git pull && cd deploy && docker compose up -d --build
docker image prune -f             # libère les anciennes images
```

### Sauvegardes et restauration

```bash
ls deploy/backups/                                        # une sauvegarde par nuit, 14 gardées
docker compose exec -u node backup node dist/cli/backup.js # sauvegarde immédiate
docker compose logs backup                                # heure de la prochaine sauvegarde
```

Copie hors du serveur, depuis ton ordinateur :
`rsync -a vps:/srv/recettes/deploy/backups/ ~/sauvegardes-recettes/` (les
fichiers appartiennent à l'utilisateur 1000 du VPS ; avec un autre
utilisateur, passer par `sudo rsync` côté serveur).

Restaurer une sauvegarde (ici `2026-12-19T02-30-00Z`) :

```bash
cd /srv/recettes/deploy
docker compose stop api backup
B=backups/2026-12-19T02-30-00Z
docker compose run --rm --no-deps -v "$PWD/$B:/restore:ro" --entrypoint sh api -c \
  ': > /data/recettes.db-wal; cp /restore/recettes.db /data/recettes.db \
   && mkdir -p /data/photos && cp -r /restore/photos/. /data/photos/'
docker compose start api backup
```

Le journal WAL est vidé pour ne pas être rejoué sur la base restaurée ; les
photos ajoutées après la sauvegarde restent sur le disque, sans recette.

### Si un proxy occupe déjà les ports 80/443

Si le VPS a déjà nginx, Traefik ou Caddy pour d'autres sites, Caddy de l'app
écoute en HTTP sur un port local et ton proxy garde le HTTPS. Dans
`deploy/.env` :

```dotenv
SITE_ADDRESS=:80
HTTP_PORT=127.0.0.1:8080
HTTPS_PORT=127.0.0.1:8443
```

Puis, côté proxy existant, relayer `recettes.example.fr` vers
`http://127.0.0.1:8080` en laissant passer les WebSockets. Avec nginx :

```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    client_max_body_size 20m;
}
```

## Configuration

Variables de l'API, à exporter ou à mettre dans `apps/api/.env` (modèle :
`.env.example`) : `PORT`, `DATA_DIR`, `BACKUP_DIR`,
`BACKUP_KEEP`, `BACKUP_AT`, `PUBLIC_URL`, `NEW_GROUPS_PER_IP_PER_HOUR`,
`NEW_GROUPS_PER_DAY`. En production avec Docker, seul
`deploy/.env` est à remplir (modèle : `deploy/.env.example`).
