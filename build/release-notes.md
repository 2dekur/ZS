Lecteur audio plus fiable, transitions sans coupure et interface optimisée

Correctifs lecteur & audio
- Repli automatique sur l'autre source YouTube en cas de refus HTTP 403/410 en cours de morceau (évite les coupures silencieuses et blocages en chargement), avec anti-boucle en cas d'échec double
- Fondu enchaîné (crossfade) et enchaînement de platines fiabilisés : annulation propre des courbes Web Audio, reprise de position exacte et retour arrière propre en cas d'erreur de lecture
- Clips vidéo : synchronisation immédiate lors du déplacement sur la barre de progression et secours vidéo `ANDROID_VR` si les autres sources refusent

Fluidité, stabilité & réseau
- Barre de progression fluide à 60 FPS, fermeture du menu « Plus » via Échap et préreglage de vitesse rapide `1.15×`
- Déduplication des requêtes de session YouTube, timeouts réseau sur tous les téléchargements/pochettes, écriture atomique de l'index local et protection complète du buffer RAM et des flux annulés
- Limitation des caches en mémoire (pochettes avec libération des blobs, traductions, pages artistes/albums) et boutons « Réessayer » sur l'accueil, les artistes et les collections
