Petite mise à jour de la 0.1.8 — ZS Quality universelle et compatibilité de lecture restaurée

Correctifs
- Compatibilité `IOS_PRODUCER` restaurée (sans `visitorData` croisé) et secours automatique vers `ANDROID_VR` en Opus 48 kHz dès qu'une source est refusée (HTTP 403)
- Correction du suivi `reading` et du cache de platines (`handoff` / `engine.has`) en mode Automatique, plus retour au streaming HTTP 206 strict dans le buffer RAM

ZS Quality améliorée
- `ZS Quality` reste actif sur 100 % des titres (plus de rétrogradation silencieuse en « Haute ») avec priorité au meilleur débit disponible : `774` (Opus 256 kbps) › `141` (AAC 256 kbps) › meilleur Opus 48 kHz › meilleur format disponible, tout en conservant `ZS Loudness`, `R128` et `ZS Guard`
