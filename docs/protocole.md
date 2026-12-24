# Notes d’interopérabilité · Android 1.07

## Portée

Analyse statique de l’APK fourni, paquet `com.playstation.hiddenagenda`, version indiquée par le fichier 1.07, build 151136, ABI arm64-v8a.

```
SHA-256  5641762b30a2ea3536c0267f5c8574ac21e9cc2bc217c38cdf7f2b52f3b53432
```

Les symboles dynamiques et les instructions de `lib/arm64-v8a/libUE4.so` donnent les formats côté client et plusieurs fonctions d’hôte. Les adresses ci-dessous sont les adresses virtuelles ELF de cette version. On peut les retrouver avec `llvm-objdump -TC` puis examiner la fonction avec `llvm-objdump -dC`. Les observations en conditions réelles proviennent des datagrammes reçus par le relais et des photos de la TV pendant une partie en français.

## Transport

| Observation dans le binaire | Interprétation implémentée |
| --- | --- |
| `ASocketConnection::CreateSockets` 0x3f4ab00 et `StartClientConnection` 0x3f4b624 | Écoute des annonces UDP 8889, des réponses 8890, émission depuis 8891 |
| `FSocketListener::CreateSockets` 0x3f3af70 | Côté hôte, requêtes sur 8890, socket supplémentaire 8900, six ports 8891 à 8896 |
| `BroadcastServerPresence` 0x3f3b698 et `ProcessServerBroadcastPacket` 0x3f4bf74 | Type 0, version de protocole 1012, nom de machine, identifiant de jeu, places et drapeaux |
| `ConnectToServer` 0x3f4a444 et `ResolveNewClientConnect` 0x3f3c3c0 | Type 2 vers 8890, retour de type 3 depuis 8900, place indexée à partir de zéro |
| `ProcessHandshakePacket` 0x3f4c868 | Le port attribué dans la réponse est utilisé pour les prochains messages du joueur |
| `SendPacketToClient` et `RefreshStatusOnClient` 0x3f39c9c | Envoi depuis la socket propre à la place vers le port 8890 du mobile |
| `Tick` 0x3f49614 et constantes 0x4c5c1f4 | Battement toutes les secondes, délai nominal de 5 secondes |

Le relais associe les paquets privés au **port source** 8891 + numéro de place. Il utilise la place indiquée dans la réponse de connexion et traite un battement arrivant de 8890 comme commun. Une trame privée issue d’un port ambigu est ignorée. Deux clients WebSocket de test derrière la même adresse IPv4 ont reçu des états distincts depuis 8891 et 8892. Une troisième place a obtenu le port 8893 dans le salon.

## Format des trames

Une trame par datagramme. Les nombres sont en petit-boutiste. Les noms des types dans le projet sont des noms de travail.

| Décalage | Format | Signification |
| --- | --- | --- |
| 0 | u32 | Type interne + 1000 |
| 4 | u32 | Taille totale en octets, en-tête compris |
| 8 | variable | Charge utile sans alignement supplémentaire |

Un battement de type interne 1 donne `e9 03 00 00 08 00 00 00`. Un mouvement de type interne 1000 a donc la valeur 2000 sur le réseau. Cette distinction évite de confondre deux familles de messages.

| Notation | Encodage |
| --- | --- |
| b | Octet non signé |
| u, i | Entier de 32 bits non signé ou signé |
| f | Entier signé de 32 bits, valeur multipliée par 4096 puis tronquée vers zéro |
| c | Couleur RGBA, quatre entiers signés de 32 bits à l’échelle 1024 |
| s | Longueur u en octets, puis texte UTF-8 |
| n × (…) | Répétition du groupe selon le nombre précédent |

Points de contrôle dans `FOutboundPacket` — `Initialise` 0x3f3d714, `Finalise` 0x3f3d8f4, `PackFixedPoint` 0x3f3d968, `PackString` 0x3f3da00, `PackLinearColor` 0x3f3db00. Validation par `FInboundPacket::Validate` 0x3f3dcc4.

## Dialogue et messages

Les types ci-dessous sont **internes**. H désigne l’hôte et J le joueur. Les identifiants sont propres à la session. Le relais génère un identifiant aléatoire de 128 bits par joueur, écrit quatre mots de 32 bits, puis utilise sa représentation hexadécimale comme identifiant de connexion. Il ne collecte aucun identifiant matériel.

| Type | Sens | Charge utile ou rôle |
| --- | --- | --- |
| 0 | H → J | u version, s machine, s jeu, b n, n × (c couleur, b libre, s nom, s identifiant), b drapeaux. Le bit 0 ferme les nouvelles inscriptions |
| 1 | ↔ | Battement sans données |
| 2 | J → H | 4 × u, s pseudo, b place demandée, s identifiant de connexion |
| 3 | H → J | i place, u port, c couleur |
| 4 | ↔ | i séquence, f temps, f mesure. La séquence est incrémentée jusqu’à 100. La mesure locale est provisoirement nulle |
| 5 | H → J | Transition de chargement |
| 6 | ↔ | s clé de synchronisation. Le relais répond immédiatement |
| 7, 8 | J → H, H → J | s clé, i index. Interrogation facultative de l’état de l’animation des cartes, hors du chemin normal du relais |
| 9 | J → H | Demande de présence sans données, uniquement si une adresse a été indiquée |
| 1000 | J → H | f temps en secondes, u contact, f x, f y, f x normalisé, f y normalisé, i index du doigt en mouvement |
| 1002 | J → H | Prise de contrôle, sans données |
| 1003 | H → J | i n, n × i scores, u crédits, f fraction, b interaction, s indice, b prise autorisée, b prise active, b état objectif, b état prédiction, b pause, s résumé, s titre indice, b icône, b score visible, b pause visible |
| 1004, 1005 | H → J, J → H | u identifiant, s texte, b attribué, i points, b icône, s titre. Réponse u identifiant |
| 1006, 1007 | H → J, J → H | u n, n × (u identifiant, s texte, s titre, s difficulté, i points, b icône), i tour. Réponse u identifiant choisi |
| 1008, 1009 | J → H, H → J | u icône, s pseudo. Réponse vide ou état initial détaillé, voir `setup` dans le décodeur |
| 1010, 1011 | J → H, H → J | b pause demandée. Réponse vide ou b état |
| 1012, 1013 | J → H, H → J | i numéro de requête de sortie. L’interface libère seulement la place locale |
| 1014, 1015 | H → J, J → H | i tour, u n, n × (u identifiant, s texte, s titre). Réponse u identifiant choisi |
| 1016, 1017 | H → J, J → H | i tour, u n, n × (u identifiant, s nom, c couleur). Réponse u identifiant choisi |
| 1018, 1020, 1022 | H → J | Portraits, conséquences, indices. u lot, i index, b n, n × (u identifiant, b icône, s titre, s sous-titre, i ordre, i nombre de paragraphes, paragraphes s) |
| 1019, 1021, 1023 | J → H | u identifiant de lot reçu |
| 1024, 1025 | H → J, J → H | s langue, s résumé. Réponse s langue |
| 1026, 1027 | H → J, J → H | Effacement du journal et accusé sans données |
| 2000, 2001 | H → J | s identifiant de partie, puis message de fin sans données |

Les correspondances viennent notamment de `CheckServerMessages` 0x3f4b9fc et des fonctions `Process…Packet`, des méthodes d’envoi de `FSocketHost` et des méthodes `Acknowledge…`. Le résumé s’organise en paires identifiant et texte séparées par une barre verticale. Les choix renvoient l’identifiant réseau de l’option. Une liste vide est interprétée comme une clôture. Les renvois UDP d’un même choix peuvent être acquittés à nouveau.

Une carte 1004 non nulle reste en attente de lecture. `ProcessHiddenAgendaPacket` à 0x3f4cee4 compare son identifiant à celui de la carte courante puis à celui de la carte déjà lue. Un doublon déjà lu est à nouveau acquitté. L’identifiant 0 met fin à la carte et est acquitté immédiatement. Les deux chaînes sont lues par `GetHiddenAgendaText` à 0x3f5108c et `GetCurrentHiddenAgendaTitle` à 0x3f510fc.

## Pointeur tactile

`ATouchInputInterpreter::Tick` à 0x21986f4 échantillonne les contacts environ 30 fois par seconde et sélectionne le doigt qui a le plus bougé. `SendMovementUpdate` à 0x3f50408 transmet la **position absolue** du doigt, une première fois multipliée par deux fois le facteur d’échelle de l’interface, une seconde fois divisée par les dimensions de l’écran. Le jeu en déduit le mouvement du pointeur TV.

Le navigateur gère un doigt à la fois, origine en haut à gauche. Pour une position normalisée (x, y), le relais utilise un écran virtuel de 360 × 640 et une échelle de 1. Les quatre valeurs sont donc 720x, 1280y, x et y. Le dernier entier vaut 0 lorsque le doigt se déplace et −1 au repos. Au relâchement, le contact vaut 0 et les coordonnées restent celles du dernier mouvement. Chaque place conserve son propre historique. Le tutoriel, les menus et le démarrage commun ont validé ce modèle. La sensibilité sur les différentes tailles de téléphones reste à mesurer.

## Vérifications sur le réseau local

L’essai du mode Rivalité s’est arrêté au résultat du premier objectif secret. Les deux joueurs étaient des clients de test WebSocket sur le même Mac. Le geste vers « Continuer » a été rejoué directement par le module de conversion tactile du relais. Les tests de navigateur avec console simulée reproduisent cette situation.

- Annonce 1012, six places, langue `fr_FR`. La réponse HELLO de 32 octets provient de 8900. Le profil de chaque client reçoit un SETUP de 101 octets puis des STATUS.
- Le passage du tutoriel à la nouvelle partie, le mode Rivalité et la confirmation de remplacement de sauvegarde ont été contrôlés sur la TV. Si le groupe se réduit à une personne avant le départ, le jeu peut revenir au choix du mode.
- Après les deux glissements vers « Démarrer », fermeture des inscriptions, même identifiant GAME pour les deux places, CLEAR et réponse CLEARED pour chacune.
- Pause par Bleu, réponse PAUSED de 8 octets. Le STATUS indique 1 pour Bleu et 2 pour Rouge avec le nom du joueur à l’origine de la pause. La reprise par Bleu ramène les deux valeurs à 0.
- Réception du résumé, de six portraits BIO et d’une conséquence RIPPLE par joueur au début de la partie. Les lots reçoivent des accusés 1019 et 1021 de 12 octets sur leur propre port. Les portraits déjà présents sont mis à jour.
- Lors des premiers dialogues, STATUS transporte la question. Les cases de réponse sont dessinées par le jeu sur la TV. Les deux glissements opposés ont placé Rouge dans « Autoritaire » et Bleu dans « Apaisante ». Le déplacement suivant de Rouge vers Bleu a fermé ce choix.
- Pendant une décision, TAKEOVER depuis le port de Bleu fait passer son crédit de 1 à 0, active le champ `taken` et désactive `interaction` pour Rouge. Les deux places retrouvent leur état normal après le choix.
- Première distribution en mode Rivalité. Deux AGENDA distincts de 112 et 85 octets ont le même identifiant de tour (1). Un seul porte le drapeau d’attribution. Chaque client conserve son propre état de lecture. Après un premier READ de 12 octets, seule la carte de la seconde place a continué à être retransmise. Le deuxième READ a arrêté les renvois et la partie a enchaîné sur un autre dialogue.
- Les deux listes de vote privé de type 1016, tour 1, font 73 et 74 octets. Chacune comporte « AUCUN » (`0xffffffff`) et la place adverse (0 ou 1). Deux réponses de type 1017 de 12 octets, une désignation et un vote « AUCUN », ont été émises. Les listes ont cessé d’être renvoyées. Le code se sert de l’identifiant de l’option, y compris pour « AUCUN ».
- Après ce vote, la TV demande de placer les deux pointeurs sur « Continuer ». Le STATUS reste à `interaction=false` avec « Regarder le téléviseur ». **Garder le pavé tactile accessible.** Les deux mouvements ont fait avancer la scène.
- Les fichiers d’interface Android nomment les animations `holdOnTrustCardDeal` et `holdOnTrustCardReturn`. Lors du test manuel sur « Continuer », les deux premières requêtes pour la distribution ont reçu un READY de 35 octets, celles pour le retour sont restées sans réponse. Dans `FSocketListener::ProcessServerWaitPacket` à 0x3f3d084, l’hôte répond si la clé demandée diffère de la clé active. Cette interrogation permet à l’application de suivre la fin de l’animation.
- Résultat du premier objectif. Les deux états portent `agendaStatus=3` et `showScore=true`. La carte 1 est encore en mémoire. Le client Android n’affiche plus l’objectif actif dans cet état (`HiddenAgendaAvailable`, 0x3f5104c). L’interface web remplace l’objectif actif par le résultat. Les valeurs sont des catégories de score du joueur concerné. Le total est calculé par place.

| Joueur | Valeurs reçues | Total |
| --- | --- | --- |
| Rouge | `[0, 0, 50, 0]` | 50 |
| Bleu | `[0, 0, 0, 0]` | 0 |

Le journal de chaque place contenait alors huit portraits et une conséquence, en plus du résumé. Les deux prises de contrôle avaient consommé un jeton chacune.

## Limites

- Le relais ne reçoit pas les coordonnées des cibles TV dans les messages observés. L’ouverture et la fermeture du pavé permettent de détecter les actions rapides. Elles ne prouvent pas que la cible a été touchée. Le vote chronométré de la démo est un exemple indépendant.
- La synchronisation visuelle des animations de cartes et les échanges génériques de type 6 restent à vérifier sur l’ensemble des séquences du jeu.
- L’icône du profil est fixée à zéro. Le titre peut utiliser l’écran de démarrage extrait localement de l’APK. Les titres et paragraphes transmis par l’hôte sont affichés comme texte.
