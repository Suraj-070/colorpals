"""Download colorable, public-domain line art from Wikimedia Commons into src/pages/art/<Category>/.

Setup once:           python -m pip install resvg-py opencv-python-headless numpy
Download:             python download_pages.py
Re-check the folders: python download_pages.py --check   (moves bad ones to art_rejected/)

Run from the project folder. Every drawing is rendered and tested for colorability.
Open art_preview.html afterwards and delete what you don't like.
"""
import csv
import hashlib
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

try:
    import cv2
    import numpy as np
    import resvg_py
except ImportError as missing:
    raise SystemExit(f"Missing {missing.name}. Run: python -m pip install resvg-py opencv-python-headless numpy")

CATEGORIES = {  # folder name: search words
    "Animals": ["cat", "dog", "butterfly", "elephant", "lion", "rabbit", "horse", "owl", "bear", "frog"],
    "Sea": ["fish", "whale", "dolphin", "turtle", "octopus", "crab", "shark", "seahorse"],
    "Nature": ["flower", "tree", "leaf", "mushroom", "rose", "sunflower", "mountain", "garden"],
    "Food": ["fruit", "apple", "cake", "ice cream", "vegetable", "pizza"],
    "Places": ["house", "castle", "lighthouse", "farm", "church", "bridge", "village"],
    "Vehicles": ["car", "boat", "airplane", "train", "truck", "bicycle", "rocket", "helicopter"],
    "Fantasy": ["dragon", "unicorn", "mermaid", "fairy", "knight", "robot", "monster"],
    "Seasons": ["christmas", "snowman", "halloween", "easter", "summer", "autumn"],
    "Patterns": ["mandala", "ornament", "geometric pattern", "floral pattern"],
}
PER_CATEGORY = 40  # added on each run
MAX_BYTES = 400_000
OUT = Path("src/pages/art")
REJECTED = Path("art_rejected")  # outside src, so the app never loads them
PREVIEW = Path("art_preview.html")
API = "https://commons.wikimedia.org/w/api.php"
# Wikimedia asks for a way to reach you: put your GitHub page or email here.
CONTACT = "sooraj.stha000@gmail.com"
AGENT = {"User-Agent": f"ColorPals-portfolio/1.0 (personal student project; {CONTACT})"}
PLAIN = {"none", "black", "white", "#000", "#000000", "#fff", "#ffffff", "currentcolor", "inherit"}


PAUSE = 4  # seconds between any two requests
limited = 0  # "slow down" replies in a row
last = 0.0


def fetch(url):
    """One request at a time, spaced out. Waits as long as the server asks."""
    global last, limited
    for attempt in range(3):
        time.sleep(max(0, last + PAUSE - time.time()))
        last = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=30) as reply:
                limited = 0
                return reply.read()
        except urllib.error.HTTPError as error:
            if error.code != 429:
                raise
            limited += 1
            if limited >= 6:
                raise SystemExit("Wikimedia is still limiting us. Stop for an hour, then run the script again.")
            asked = error.headers.get("Retry-After", "")
            wait = int(asked) if asked.isdigit() else 60 * (attempt + 1)
            print(f"  asked to slow down, waiting {wait} s")
            time.sleep(wait)
    raise OSError("still limited, will be retried next run")


def search(words):
    """Up to 150 results, from two phrasings."""
    for phrase in ("coloring", "line art"):
        yield from search_phrase(f"{words} {phrase}", pages=2 if phrase == "coloring" else 1)


def search_phrase(phrase, pages):
    for number in range(pages):
        query = {
            "action": "query", "format": "json", "generator": "search",
            "gsrsearch": f"{phrase} filetype:drawing", "gsrnamespace": 6, "gsrlimit": 50, "gsroffset": number * 50,
            "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata",
        }
        found = json.loads(fetch(f"{API}?{urllib.parse.urlencode(query)}")).get("query", {}).get("pages", {})
        yield from sorted(found.values(), key=lambda page: page.get("index", 0))
        if len(found) < 50:
            break


def public_domain(info):
    licence = info.get("extmetadata", {}).get("LicenseShortName", {}).get("value", "").lower()
    return licence.startswith(("cc0", "public domain"))


def problem(svg):
    """Why this drawing would be bad to color, or None if it is fine."""
    if re.search(rb"<(image|script|foreignobject)\b", svg, re.I):
        return "embedded picture or script"
    try:
        png = bytes(resvg_py.svg_to_bytes(svg_string=svg.decode("utf-8", "ignore"), width=700, background="#ffffff"))
        image = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
    except BaseException as error:  # the renderer can panic on broken files
        if isinstance(error, KeyboardInterrupt):
            raise
        return "cannot be drawn"
    if image is None or not 1 / 3 < image.shape[0] / image.shape[1] < 3:
        return "very long or wide"
    pixels = image.shape[0] * image.shape[1]
    spread = image.max(axis=2).astype(int) - image.min(axis=2)
    if np.mean(spread > 40) > 0.005:
        return "has colour"
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if np.mean((gray > 60) & (gray < 210)) > 0.08:
        return "grey shading"
    ink = (gray < 128).astype(np.uint8)
    if ink.mean() < 0.01:
        return "nearly empty"
    if ink.mean() > 0.3 or cv2.erode(ink, np.ones((11, 11), np.uint8)).mean() > 0.04:
        return "solid black areas"
    # Count areas fill could paint: closed off from the page edge. Thicker walls bridge small gaps.
    free = 1 - cv2.dilate(ink, np.ones((3, 3), np.uint8))
    count, labels, stats, _ = cv2.connectedComponentsWithStats(free, connectivity=4)
    outside = set(np.unique(np.concatenate([labels[0], labels[-1], labels[:, 0], labels[:, -1]])))
    areas = [stats[i, cv2.CC_STAT_AREA] / pixels for i in range(1, count) if i not in outside]
    if sum(a > 0.002 for a in areas) < 4 or sum(areas) < 0.1:
        return "too few closed areas"
    if sum(a < 0.001 for a in areas) > 250:
        return "too detailed"
    return None


def write_preview():
    """One page showing every drawing, to delete the ones you dislike."""
    cards = "".join(
        f'<figure><img loading="lazy" src="{urllib.parse.quote(p.as_posix())}"><figcaption>{html.escape(f"{p.parent.name}/{p.name}")}</figcaption></figure>'
        for p in sorted(OUT.glob("*/*.svg"))
    )
    PREVIEW.write_text(
        '<meta charset="utf-8"><style>body{display:flex;flex-wrap:wrap;gap:12px;font:13px sans-serif}'
        "figure{width:220px;margin:0;border:1px solid #ccc;padding:8px}img{width:220px;height:280px;object-fit:contain}</style>" + cards,
        encoding="utf-8",
    )


def check_folders():
    moved = Counter()
    for path in sorted(OUT.glob("*/*.svg")):
        reason = problem(path.read_bytes())
        if reason:
            target = REJECTED / path.parent.name / path.name
            target.parent.mkdir(parents=True, exist_ok=True)
            path.replace(target)
            moved[reason] += 1
            print(f"moved {path.parent.name}/{path.name}: {reason}")
    write_preview()
    print(f"Moved {sum(moved.values())} to {REJECTED}. Kept {len(list(OUT.glob('*/*.svg')))}.")


def safely(results, label):
    try:
        yield from results
    except Exception as error:
        print(f"{label}: search failed ({error})")


def main():
    if not Path("src/pages").is_dir():
        raise SystemExit("Run this from your project folder, the one that contains src.")
    log = OUT / "sources.csv"
    rows = []
    if log.exists():
        with open(log, newline="", encoding="utf-8") as file:
            rows = list(csv.reader(file))[1:]
    seen = {row[1] for row in rows}
    hashes = {hashlib.md5(p.read_bytes()).hexdigest() for p in OUT.glob("*/*.svg")}
    skipped = Counter()
    before = len(rows)
    for category, subjects in CATEGORIES.items():
        folder = OUT / category
        folder.mkdir(parents=True, exist_ok=True)
        saved = 0
        share = -(-PER_CATEGORY // len(subjects))  # a few of each subject
        for subject in subjects:
            found = 0
            number = 0
            for page in safely(search(subject), f"{category}/{subject}"):
                if saved >= PER_CATEGORY or found >= share:
                    break
                info = (page.get("imageinfo") or [{}])[0]
                if page["title"] in seen or info.get("mime") != "image/svg+xml":
                    continue
                if info.get("size", MAX_BYTES + 1) > MAX_BYTES or not public_domain(info):
                    continue
                seen.add(page["title"])
                try:
                    svg = fetch(info["url"])
                except Exception as error:
                    print(f"  skipped {page['title']} ({error})")
                    continue
                digest = hashlib.md5(svg).hexdigest()
                reason = "duplicate" if digest in hashes else problem(svg)
                if reason:
                    skipped[reason] += 1
                    continue
                hashes.add(digest)
                found += 1
                saved += 1
                number += 1
                while (folder / f"{subject}-{number}.svg").exists():
                    number += 1
                name = f"{subject}-{number}.svg"
                (folder / name).write_bytes(svg)
                rows.append([f"{category}/{name}", page["title"], info.get("descriptionurl", "")])
                print(f"saved {category}/{name}")
                # Written as we go, so stopping halfway loses nothing.
                OUT.mkdir(parents=True, exist_ok=True)
                with open(log, "w", newline="", encoding="utf-8") as file:
                    csv.writer(file).writerows([["file", "title", "source"], *rows])
        print(f"{category}: {saved} saved")
    write_preview()
    print(f"Done: {len(rows) - before} new drawings. Sources in {log}")
    print("Skipped:", ", ".join(f"{n} {why}" for why, n in skipped.most_common()) or "none")
    print(f"Now open {PREVIEW} in your browser.")


if __name__ == "__main__":
    check_folders() if "--check" in sys.argv else main()