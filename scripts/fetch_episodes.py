#!/usr/bin/env python3
"""Fetch regular Air Crash (Mayday) episodes (Seasons 1 to 26) from French Wikipedia."""

import json
import re
from pathlib import Path
from typing import Any

import requests
from bs4 import BeautifulSoup, Tag

WIKIPEDIA_API_URL = "https://fr.wikipedia.org/w/api.php"
USER_AGENT = "AirCrashTracker/1.0 (https://github.com/jordan64-labs/air-crash-tracker)"
OUTPUT_PATH = Path(__file__).resolve().parent.parent / "data" / "episodes.json"


def clean_text(text: str) -> str:
    """Normalize whitespace, non-breaking spaces, and Wikipedia formatting artifacts."""
    text = text.replace("\xa0", " ").replace("\u202f", " ")
    text = re.sub(r"\s*\((?:en|de|es|it|ru)\)\s*", " ", text, flags=re.IGNORECASE)
    text = re.sub(r"\s+([,.;])", r"\1", text)
    text = re.sub(r"\(\s+", "(", text)
    text = re.sub(r"\s+\)", ")", text)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def strip_references(tag: Tag) -> None:
    """Remove Wikipedia footnote/reference sup tags in-place."""
    for sup in tag.find_all("sup"):
        sup.decompose()


def parse_titles(cell: Tag) -> tuple[str, str]:
    """Split a Wikipedia title cell into (titre_fr, titre_en)."""
    cell_copy = BeautifulSoup(str(cell), "html.parser")
    strip_references(cell_copy)

    titre_en = ""
    italic_tags = cell_copy.find_all("i")
    for itag in reversed(italic_tags):
        candidate = clean_text(itag.get_text(" ", strip=True))
        if candidate.startswith("(") and candidate.endswith(")"):
            titre_en = candidate[1:-1].strip()
            itag.decompose()
            break

    # Collect remaining text lines (FR / QC variants) cleanly
    for br in cell_copy.find_all("br"):
        br.replace_with("\n")
    for p in cell_copy.find_all("p"):
        p.insert_before("\n")
        p.insert_after("\n")

    raw_lines = cell_copy.get_text().splitlines()
    fr_parts = []
    for line in raw_lines:
        part = clean_text(line).strip("/ ").strip()
        if part:
            fr_parts.append(part)
    titre_fr = " / ".join(fr_parts)

    # Fallback if English title wasn't in <i> tags
    if not titre_en:
        match = re.search(r"\(([^()]+)\)\s*$", titre_fr)
        if match and match.group(1).upper() not in {"FR", "QC"}:
            titre_en = match.group(1).strip()
            titre_fr = titre_fr[: match.start()].strip("/ ").strip()

    return titre_fr, titre_en


def fetch_wikipedia_html() -> str:
    """Fetch parsed HTML of the French Wikipedia Air Crash page via MediaWiki API."""
    params = {
        "action": "parse",
        "page": "Air_Crash",
        "prop": "text",
        "format": "json",
    }
    headers = {"User-Agent": USER_AGENT}
    response = requests.get(WIKIPEDIA_API_URL, params=params, headers=headers, timeout=30)
    response.raise_for_status()
    data = response.json()
    if "parse" not in data or "text" not in data["parse"]:
        raise RuntimeError(f"Unexpected MediaWiki API response: {data.get('error', data)}")
    return data["parse"]["text"]["*"]


def parse_episodes(html: str) -> list[dict[str, Any]]:
    """Extract regular season episodes (Saisons 1 à 26) from Wikipedia HTML."""
    soup = BeautifulSoup(html, "html.parser")
    episodes: list[dict[str, Any]] = []

    current_season: int | None = None
    is_special_season = False

    # Walk headings and wikitables in document order
    for element in soup.find_all(["h2", "h3", "h4", "table"]):
        if element.name in {"h2", "h3", "h4"}:
            heading_text = clean_text(element.get_text(" ", strip=True))
            match = re.search(r"\bSaison\s+(\d+)\b", heading_text, re.IGNORECASE)
            if match:
                season_num = int(match.group(1))
                lower_heading = heading_text.lower()
                is_special_season = (
                    "hors-série" in lower_heading
                    or "spécial" in lower_heading
                    or season_num in {6, 8}
                )
                current_season = season_num if 1 <= season_num <= 26 else None
            elif "épisodes spéciaux" in heading_text.lower() or "hors-série" in heading_text.lower():
                current_season = None
                is_special_season = True
            continue

        if element.name == "table" and "wikitable" in (element.get("class") or []):
            if current_season is None or is_special_season:
                continue

            rows = element.find_all("tr")
            if not rows:
                continue

            # Verify this table is an episode table by checking its header
            header_text = clean_text(rows[0].get_text(" ", strip=True)).lower()
            if "titre" not in header_text or "appareil" not in header_text:
                continue

            last_episode: dict[str, Any] | None = None
            for row in rows[1:]:
                cells = row.find_all(["th", "td"], recursive=False)
                if not cells:
                    continue

                # Main episode row: >= 5 cells and first cell is episode number
                first_text = clean_text(cells[0].get_text(" ", strip=True))
                if len(cells) >= 5 and re.fullmatch(r"\d+", first_text):
                    for cell in cells[2:5]:
                        strip_references(cell)

                    titre_fr, titre_en = parse_titles(cells[1])
                    ep: dict[str, Any] = {
                        "saison": current_season,
                        "numero": int(first_text),
                        "titre_fr": titre_fr,
                        "titre_en": titre_en,
                        "vol": clean_text(cells[2].get_text(" ", strip=True)),
                        "date": clean_text(cells[3].get_text(" ", strip=True)),
                        "appareil": clean_text(cells[4].get_text(" ", strip=True)),
                    }
                    episodes.append(ep)
                    last_episode = ep
                elif last_episode is not None and 2 <= len(cells) <= 4:
                    # Secondary aircraft row in multi-aircraft collision episodes
                    for cell in cells:
                        strip_references(cell)
                    extra_vol = clean_text(cells[0].get_text(" ", strip=True))
                    if extra_vol and extra_vol not in last_episode["vol"]:
                        last_episode["vol"] = f"{last_episode['vol']} / {extra_vol}"
                    if len(cells) >= 3:
                        extra_app = clean_text(cells[2].get_text(" ", strip=True))
                        if extra_app and extra_app not in last_episode["appareil"]:
                            last_episode["appareil"] = f"{last_episode['appareil']} / {extra_app}"

    return episodes


def main() -> None:
    print("Fetching Air Crash episodes from French Wikipedia MediaWiki API...")
    html = fetch_wikipedia_html()
    episodes = parse_episodes(html)

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT_PATH.open("w", encoding="utf-8") as f:
        json.dump(episodes, f, ensure_ascii=False, indent=2)

    seasons = sorted({ep["saison"] for ep in episodes})
    print(f"Saved {len(episodes)} episodes across {len(seasons)} regular seasons to {OUTPUT_PATH}")
    print(f"Seasons included: {seasons}")


if __name__ == "__main__":
    main()
