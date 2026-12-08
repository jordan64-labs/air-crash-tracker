# Air Crash Tracker

Application web progressive (PWA) mobile-first pour suivre l'avancement des épisodes réguliers de la série documentaire **Air Crash** (*Mayday*, Saisons 1 à 26).

## Fonctionnalités

- **Progression globale & par saison** : compteur en temps réel, pourcentage et barre de progression.
- **Recherche instantanée** : insensible aux accents et à la casse (titre FR/QC/EN, numéro de vol, type d'appareil, code `SxxExx`).
- **Filtres** : `Tous`, `À voir`, `Vus`.
- **Accordéons par saison** : bouton `Tout cocher` / `Tout décocher` par saison.
- **Liens de recherche directe** : Dailymotion (VF), YouTube (VF), WizeStream (sélecteur d'application mobile) et RMC+.
- **Sauvegarde locale & portabilité** : persistance `localStorage` + Export / Import JSON.
- **Thème sombre par défaut** avec bascule clair/sombre.
- **Mode hors-ligne** via Service Worker (`sw.js`).

## Mise à jour des épisodes

```bash
pip install -r requirements.txt
python scripts/fetch_episodes.py
```

Le script interroge l'API MediaWiki de Wikipédia (`https://fr.wikipedia.org/wiki/Air_Crash`) avec un `User-Agent` dédié et génère `data/episodes.json` en UTF-8.

## Lancer localement

Servez le dossier via un serveur HTTP local (requis pour le Service Worker) :

```bash
python -m http.server 8080
```

Puis ouvrez `http://localhost:8080`.
