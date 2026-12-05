"""Klipper ut ikonene fra arket «Byens vannverktøy» og gjør bakgrunnen gjennomsiktig.

Bruk: python3 scripts/crop_icons.py <ikonark.png> <utmappe>
"""
import sys
from PIL import Image

NAMES = [
    ["vannpost", "hydrant", "kum", "pumpestasjon"],
    ["hoydebasseng", "renseanlegg", "regnbed", "flomvei"],
]
ROWS = [(180, 532), (590, 935)]  # ikonområdet i hver rad, uten teksten under
BG = (246, 237, 223)


def dist(c):
    return max(abs(c[0] - BG[0]), abs(c[1] - BG[1]), abs(c[2] - BG[2]))


def keep_largest_component(icon):
    """Fjerner småbiter fra nabocellene: beholder bare den største synlige delen."""
    w, h = icon.size
    px = icon.load()
    seen = [[False] * w for _ in range(h)]
    best = []
    for sy in range(h):
        for sx in range(w):
            if seen[sy][sx] or px[sx, sy][3] == 0:
                continue
            stack, comp = [(sx, sy)], []
            seen[sy][sx] = True
            while stack:
                x, y = stack.pop()
                comp.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and px[nx, ny][3] > 0:
                        seen[ny][nx] = True
                        stack.append((nx, ny))
            if len(comp) > len(best):
                best = comp
    keep = set(best)
    for y in range(h):
        for x in range(w):
            if (x, y) not in keep and px[x, y][3] > 0:
                px[x, y] = (0, 0, 0, 0)


def main(src, out):
    im = Image.open(src).convert("RGB")
    w = im.width // 4
    for r, (y0, y1) in enumerate(ROWS):
        for c in range(4):
            cell = im.crop((c * w + 14, y0, (c + 1) * w - 14, y1))
            px = cell.load()
            xs, ys = [], []
            for y in range(cell.height):
                for x in range(cell.width):
                    if dist(px[x, y]) > 24:
                        xs.append(x)
                        ys.append(y)
            box = (max(0, min(xs) - 4), max(0, min(ys) - 4), min(cell.width, max(xs) + 5), min(cell.height, max(ys) + 5))
            icon = cell.crop(box).convert("RGBA")
            ip = icon.load()
            for y in range(icon.height):
                for x in range(icon.width):
                    d = dist(ip[x, y][:3])
                    a = 0 if d < 10 else 255 if d > 30 else int((d - 10) / 20 * 255)
                    ip[x, y] = (*ip[x, y][:3], a)
            keep_largest_component(icon)
            icon.thumbnail((192, 192), Image.LANCZOS)
            icon.save(f"{out}/{NAMES[r][c]}.png", optimize=True)
            print(NAMES[r][c], icon.size)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
