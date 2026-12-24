# Hidden Agenda · Compagnon web

[Ouvrir le compagnon](https://olivierchatry.github.io/hidden-agenda-web/) · [Essayer la démo solo](https://olivierchatry.github.io/hidden-agenda-web/demo/) · [Télécharger le relais](https://olivierchatry.github.io/hidden-agenda-web/hidden-agenda-relais.zip)

Prototype local d’une application compagnon non officielle pour **Hidden Agenda sur PS4**. Chaque joueur a sa propre session dans le navigateur, avec ses choix, son journal et ses informations confidentielles. Le jeu original s’exécute sur la console. L’APK a servi à l’analyse et aucune de ses ressources n’est requise pour démarrer.

**État du projet** — En réseau local, deux clients WebSocket ont joué en mode Rivalité jusqu’au [résultat du premier objectif secret](docs/protocole.md#vérifications-sur-le-réseau-local). Le test couvre les votes opposés, le changement de vote, la prise de contrôle, la pause, le journal, les cartes privées et les scores. Le salon s’annonçait sous le nom « PS5 ». Ce nom ne permet pas de confirmer le modèle de console.

Sur un téléphone Android en portrait, les essais dans Chrome ont couvert le glissement sur le pavé, les commandes, les vues privées, le journal, le vote et le score avec une console simulée. Une partie complète sur Android et iOS reste à vérifier.

<p>
  <img src="docs/accueil.png" width="30%" alt="Accueil sur téléphone">
  <img src="docs/pave.png" width="30%" alt="Pavé tactile et commandes de la partie">
  <img src="docs/journal.png" width="30%" alt="Un indice dans le journal">
</p>

## Jouer à plusieurs

1. Connecter la console, les téléphones et un ordinateur au même réseau privé. Lancer le jeu sur la PlayStation.
2. Sur un seul ordinateur, installer [Node.js 22 ou plus récent](https://nodejs.org/fr/download) et décompresser [le relais](https://olivierchatry.github.io/hidden-agenda-web/hidden-agenda-relais.zip). Les dépendances sont incluses.
3. Ouvrir `Lancer.cmd` sous Windows ou `Lancer.command` sous macOS. Sur Linux ou dans un terminal ouvert dans le dossier décompressé, exécuter `node relais.mjs`. Garder le relais en marche pendant la partie.
4. Sur l’ordinateur, ouvrir [le salon local](http://127.0.0.1:4173) puis **Inviter**. Chaque joueur scanne le QR code avec l’appareil photo ou le lecteur du [site](https://olivierchatry.github.io/hidden-agenda-web/). Sur un autre ordinateur, coller l’invitation complète dans **Rejoindre une partie**.
5. Attendre tous les joueurs avant le démarrage. L’accès à la partie est alors verrouillé. Le relais fonctionne aussi sans console pour une démo partagée avec `node relais.mjs --demo`.

La démo solo de GitHub Pages fonctionne intégralement dans l’onglet. La caméra ne s’active que sur demande pour lire un QR code sur l’appareil. Le site vérifie le format de l’invitation puis ouvre le relais local. Les votes et les informations de partie restent sur le réseau de l’hôte. Après ouverture d’une invitation, l’adresse visible dans le navigateur ne contient plus le code. Utiliser le lien d’origine pour inviter d’autres personnes.

## Depuis les sources

Il faut Node.js 22 ou plus récent. Depuis le dossier du projet, exécuter `npm ci` pour installer les dépendances une première fois, puis lancer la démo.

```sh
npm start
```

Ouvrir [la table locale](http://127.0.0.1:4173) dans deux onglets. Choisir deux pseudos et deux places. La première personne arrivée lance l’enquête **Quai 17** quand tout le monde est présent. Chaque personne lit son objectif et le masque. Après la dernière confirmation, chacun a 30 secondes pour voter. La décision est close dès que tout le monde a répondu ou à la fin du temps imparti. Seuls les totaux sont affichés. L’hôte peut rouvrir le salon.

Cette scène originale permet d’essayer la [carte confidentielle](docs/confidentiel.png) et le [vote chronométré](docs/vote.png). Les options, la durée et le dépouillement sont propres à ce scénario de test.

Le titre stylisé fonctionne sans APK. Pour utiliser l’écran de démarrage de sa propre copie de la version Android 1.07, extraire uniquement le fichier facultatif suivant avant le démarrage du serveur. Le dossier `local/` reste hors du dépôt.

```sh
mkdir -p local
unzip -j "/chemin/vers/HiddenAgenda.apk" res/drawable/splashscreen_portrait.png -d local
```

## Inviter des téléphones

Arrêter le serveur avec Ctrl+C avant de changer de mode. Connecter tous les appareils au même réseau local de confiance. Pour une démonstration avec les téléphones, lancer le serveur ainsi.

```sh
npm start -- --lan
```

Ouvrir [la table sur l’ordinateur](http://127.0.0.1:4173), puis **Inviter**. Scanner le QR code avec chaque téléphone. En présence de plusieurs interfaces, choisir celle du Wi-Fi utilisé par les invités. L’ordinateur peut rester sur l’écran d’invitation. Les joueurs gardent le navigateur ouvert et utilisent chacun un onglet.

- Le mode local par défaut écoute sur la boucle locale. L’option `--lan` ouvre le service HTTP et WebSocket sur les interfaces IPv4. Les invités ont besoin du lien avec le code de la table. Le lien change à chaque démarrage.
- Les communications HTTP, WebSocket et UDP sont en clair. Utiliser uniquement un réseau privé de confiance. Garder le lien d’invitation dans le groupe et éviter toute redirection de ports vers Internet.
- Le serveur conserve les parties en mémoire. Après la perte d’une connexion web, il réserve la place pendant 20 secondes pour une reprise dans le même onglet. Une commande de sortie libère la place côté relais. La console peut mettre plus longtemps à la libérer.
- Pour choisir un autre port HTTP, définir la variable `PORT`. Les ports du jeu restent fixes.

## Jouer avec la PS4 depuis les sources

Lancer Hidden Agenda et ouvrir le salon du jeu. Avec l’ordinateur et les téléphones sur le même réseau que la console, démarrer le relais en mode PS4.

```sh
npm start -- --lan --ps4 --trace
```

Si la découverte automatique échoue, indiquer l’adresse IPv4 privée de la console. Remplacer l’adresse d’exemple.

```sh
npm start -- --lan --ps4=192.168.1.40 --trace
```

Sans adresse, le relais attend une annonce du premier serveur compatible. Avec une adresse, il n’accepte que cette source et lui envoie une demande de présence pendant la recherche. Un seul serveur de jeu est pris en charge à la fois.

1. Sur l’ordinateur, ouvrir **Inviter**. Chaque personne scanne le QR code, saisit son pseudo et rejoint une place libre. Vérifier sa couleur sur la TV.
2. Glisser sur le pavé tactile pour déplacer le pointeur sur la TV. On peut lever le doigt et recommencer. Seule la personne aux commandes peut naviguer dans certains menus.
3. Vérifier le groupe avant de démarrer. **Une nouvelle partie peut effacer la sauvegarde précédente.** Quand le jeu affiche « Démarrer », chaque personne place son pointeur dans la case. Le jeu ferme alors le salon.
4. Aux décisions narratives, regarder les choix sur la TV et faire glisser son pointeur dans une case. En cas de désaccord, on peut déplacer à nouveau son pointeur. Le bouton **Contrôle** dépense un jeton quand le jeu l’autorise. Seule la personne qui a mis la partie en pause peut la reprendre depuis son téléphone.
5. Ouvrir **Journal** pour consulter les portraits, les indices, les conséquences et le résumé. Les informations individuelles se trouvent dans **Privé**. L’onglet **Partie** permet de revenir au pavé.
6. En mode Rivalité, masquer son écran aux autres avant de révéler la carte. Confirmer sa lecture, même si on ne reçoit aucun objectif. Pour un [vote privé](docs/vote-prive.png), sélectionner directement une des réponses proposées sur son téléphone. Si la TV affiche **Continuer**, chacun y déplace son pointeur, même si le téléphone indique « Regarder le téléviseur ».
7. À la fin de l’objectif, chaque téléphone affiche [son propre score](docs/score.png).

Pour documenter un problème, relever le navigateur, le moment du blocage et les lignes pertinentes de `--trace`. La trace indique sens, port, type et taille. Elle omet les contenus, les mouvements et les battements de connexion. Au démarrage, on attend `ANNOUNCE → CONNECT → HELLO → PROFILE → SETUP`.

Si la console reste introuvable, vérifier le pare-feu local, l’isolation des appareils sur le Wi-Fi et la disponibilité des ports UDP 8889, 8890 et 8891 sur l’ordinateur. L’option `--lan` concerne uniquement l’accès des navigateurs. L’option `--ps4` active les sockets UDP.

## Architecture et limites

Une application web ordinaire n’a pas accès aux datagrammes UDP bruts du jeu. Le [modèle de sockets du navigateur](https://developer.chrome.com/docs/iwa/direct-sockets) explique cette contrainte. Le relais Node.js héberge les fichiers web, convertit les actions du navigateur en datagrammes et trie les retours de la console par place. Il fonctionne sans service distant après installation.

| Composant | Fonction |
| --- | --- |
| [Protocole](docs/protocole.md) | Formats, indices dans l’APK et hypothèses |
| [Sérialisation](lib/protocol.js) | Lecture et écriture des trames binaires |
| [Relais UDP](lib/udp.js) | Découverte, filtrage de la source et réception |
| [Table](lib/table.js) | Connexion, identité, état, décisions et journal de chaque joueur |
| [Démo](lib/demo.js) | Scénario original et minuterie commune |
| [Serveur](server.js) et [interface](public/app.js) | Invitations, sessions web et vues mobiles |

Les écrans de choix directs couvrent les rôles, la confiance et les prédictions. Les premières décisions narratives sur la télévision utilisent le pavé tactile. Le jeu garde la maîtrise du déroulement et des résultats. La reprise après redémarrage du relais, les synchronisations de toutes les scènes et une partie complète restent à vérifier.

## Tests reproductibles

```sh
npm test
npm run test:ui
npm run test:layout
npm run build
npm run test:pages
```

Les tests UDP restent sur des ports éphémères de la boucle locale, même pendant une partie réelle. Les tests d’interface utilisent Playwright. Installer les navigateurs avec `npx playwright install chromium webkit`. La suite couvre deux sessions, le rechargement en cours de vote, six connexions WebSocket et le parcours navigateur → relais → console simulée → navigateur.

La commande `test:layout` vérifie le centrage du pointeur, les libellés, les zones tactiles et l’espace disponible sur 13 formats en portrait et paysage dans Chromium et WebKit. La commande `test:pages` vérifie le site sur neuf formats, le lancement du relais extrait et la lecture d’un QR code de test sous Chromium.

## Publication

`npm run build` produit le site statique et l’archive dans `dist/`. Le dossier ne contient ni APK, ni ressources locales, ni identifiants de partie. Publier son contenu à la racine de la branche `gh-pages`, en gardant `.nojekyll`. Les sources restent sur `main`. Les polices et bibliothèques embarquées sont accompagnées de leurs [licences](https://olivierchatry.github.io/hidden-agenda-web/licences.txt).

Ce projet indépendant de préservation ne fournit pas le jeu. Le visuel de couverture a été créé pour ce compagnon. La marque Hidden Agenda appartient à ses titulaires respectifs.
