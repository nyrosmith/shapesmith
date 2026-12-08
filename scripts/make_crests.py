"""Generate original test crests with features typical of football club logos.

Not copies of any real club: invented names, generic shapes. Each image stresses one
property of the tracer (ring lettering, stripes, colour on colour, dark background,
transparency, thin lines, gradients, low resolution, JPEG artefacts).
Output: tests/fixtures/crests/<name>.png
"""
import math, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = Path(sys.argv[1] if len(sys.argv) > 1 else "tests/fixtures/crests")
OUT.mkdir(parents=True, exist_ok=True)
SS = 4  # supersampling for anti-aliasing
BOLD = "/usr/share/fonts/truetype/google-fonts/Poppins-Bold.ttf"
SERIF = "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"

NAVY, RED, BLUE, YELLOW, BLACK, WHITE = (18, 32, 84), (200, 30, 40), (20, 70, 170), (250, 205, 30), (10, 10, 10), (255, 255, 255)


def canvas(w, h, bg=WHITE, mode="RGB"):
    im = Image.new(mode, (w * SS, h * SS), bg)
    return im, ImageDraw.Draw(im)


def finish(im, w, h, name, fmt="PNG", **kw):
    im = im.resize((w, h), Image.LANCZOS)
    if fmt == "JPEG":
        im = im.convert("RGB")
    im.save(OUT / f"{name}.{'jpg' if fmt == 'JPEG' else 'png'}", fmt, **kw)


def font(path, px):
    return ImageFont.truetype(path, int(px * SS))


def star(d, cx, cy, r, fill, points=5):
    pts = []
    for i in range(points * 2):
        a = -math.pi / 2 + i * math.pi / points
        rr = r if i % 2 == 0 else r * 0.45
        pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
    d.polygon(pts, fill=fill)


def ring_text(im, text, cx, cy, radius, px, fill, start=-150, end=-30, bottom=False):
    """Letters placed along an arc (rotated), like the lettering in round badges."""
    f = font(BOLD, px)
    n = len(text)
    for i, ch in enumerate(text):
        a = math.radians(start + (end - start) * (i + 0.5) / n)
        tile = Image.new("RGBA", (int(px * 2 * SS), int(px * 2 * SS)), (0, 0, 0, 0))
        td = ImageDraw.Draw(tile)
        td.text((tile.width / 2, tile.height / 2), ch, font=f, fill=fill, anchor="mm")
        # top arc: letters lean outwards; bottom arc: upright, read left to right
        tile = tile.rotate(-math.degrees(a) + (90 if bottom else -90), resample=Image.BICUBIC)
        x = cx + radius * math.cos(a) - tile.width / 2
        y = cy + radius * math.sin(a) - tile.height / 2
        im.paste(tile, (int(x), int(y)), tile)


def shield_path(cx, top, w, h):
    pts = [(cx - w / 2, top), (cx + w / 2, top), (cx + w / 2, top + h * 0.55)]
    for i in range(1, 20):  # curved lower part to a point
        t = i / 20
        pts.append((cx + w / 2 * (1 - t) * math.cos(t * math.pi / 2) ** 0.3, top + h * 0.55 + h * 0.45 * t))
    pts.append((cx, top + h))
    left = [(2 * cx - x, y) for x, y in reversed(pts[2:-1])]
    return pts + left + [(cx - w / 2, top + h * 0.55)]


S = lambda v: v * SS  # noqa: E731

# 1 round badge: dark ring with light lettering, star in the middle
im, d = canvas(600, 600)
d.ellipse([S(30), S(30), S(570), S(570)], fill=NAVY)
d.ellipse([S(120), S(120), S(480), S(480)], fill=WHITE)
star(d, S(300), S(300), S(150), RED)
ring_text(im, "SPORTING VALLEROSSA", S(300), S(300), S(225), 46, WHITE, -165, -15)
ring_text(im, "1907", S(300), S(300), S(225), 46, WHITE, 130, 50, bottom=True)
finish(im, 600, 600, "01_rundes_abzeichen")

# 2 striped shield with a black top band and white lettering
im, d = canvas(500, 600)
sp = [(S(x), S(y)) for x, y in shield_path(250, 40, 400, 520)]
d.polygon(sp, fill=BLACK)
mask = Image.new("L", im.size, 0)
ImageDraw.Draw(mask).polygon([(S(x), S(y)) for x, y in shield_path(250, 60, 360, 480)], fill=255)
stripes = Image.new("RGB", im.size, WHITE)
sd = ImageDraw.Draw(stripes)
for i in range(9):
    if i % 2 == 0:
        sd.rectangle([S(70 + i * 40), 0, S(70 + i * 40 + 40), im.height], fill=BLACK)
im.paste(stripes, (0, 0), mask)
d.rectangle([S(70), S(60), S(430), S(150)], fill=BLACK)
d.text((S(250), S(105)), "AC MONTEVERDE", font=font(BOLD, 40), fill=WHITE, anchor="mm")
finish(im, 500, 600, "02_gestreiftes_schild")

# 3 multicolour shield: red field, blue chevron, yellow star + yellow lettering
im, d = canvas(500, 600)
d.polygon([(S(x), S(y)) for x, y in shield_path(250, 40, 420, 530)], fill=RED)
d.polygon([(S(40), S(330)), (S(250), S(180)), (S(460), S(330)), (S(460), S(400)), (S(250), S(250)), (S(40), S(400))], fill=BLUE)
star(d, S(250), S(420), S(70), YELLOW)
d.text((S(250), S(110)), "ATHLETIC", font=font(BOLD, 52), fill=YELLOW, anchor="mm")
finish(im, 500, 600, "03_mehrfarbig")

# 4 monogram on a transparent background
im, d = canvas(450, 450, (0, 0, 0, 0), "RGBA")
d.text((S(180), S(225)), "H", font=font(SERIF, 300), fill=NAVY + (255,), anchor="mm")
d.text((S(270), S(225)), "F", font=font(SERIF, 300), fill=RED + (255,), anchor="mm")
finish(im, 450, 450, "04_monogramm_transparent")

# 5 light crest on a dark background
im, d = canvas(600, 600, NAVY)
d.ellipse([S(80), S(80), S(520), S(520)], outline=WHITE, width=S(26))
star(d, S(300), S(280), S(120), WHITE)
d.text((S(300), S(430)), "HARBOURSIDE", font=font(BOLD, 34), fill=WHITE, anchor="mm")
finish(im, 600, 600, "05_hell_auf_dunkel")

# 6 thin double rings and small lettering
im, d = canvas(800, 800)
for r, wdt in ((370, 3), (350, 2), (250, 3)):
    d.ellipse([S(400 - r), S(400 - r), S(400 + r), S(400 + r)], outline=BLUE, width=S(wdt))
ring_text(im, "FOOTBALL CLUB RIVAMARE", S(400), S(400), S(300), 30, BLUE, -170, -10)
d.ellipse([S(320), S(320), S(480), S(480)], outline=BLUE, width=S(8))
finish(im, 800, 800, "06_duenne_linien")

# 7 gradient shield with drop shadow and white emblem
w, h = 500, 600
im, d = canvas(w, h)
sh = Image.new("L", im.size, 0)
ImageDraw.Draw(sh).polygon([(S(x + 12), S(y + 12)) for x, y in shield_path(250, 40, 400, 520)], fill=110)
sh = sh.filter(ImageFilter.GaussianBlur(S(8)))
im.paste((90, 90, 90), (0, 0), sh)
grad = Image.new("RGB", im.size)
gd = ImageDraw.Draw(grad)
for y in range(im.height):
    t = y / im.height
    gd.line([(0, y), (im.width, y)], fill=(int(20 + 120 * t), int(90 + 60 * t), int(40 + 40 * t)))
m = Image.new("L", im.size, 0)
ImageDraw.Draw(m).polygon([(S(x), S(y)) for x, y in shield_path(250, 40, 400, 520)], fill=255)
im.paste(grad, (0, 0), m)
d = ImageDraw.Draw(im)
d.ellipse([S(170), S(220), S(330), S(380)], fill=WHITE)
d.text((S(250), S(120)), "VERDI", font=font(BOLD, 60), fill=WHITE, anchor="mm")
finish(im, w, h, "07_verlauf_schatten")

# 8 the round badge at very low resolution
Image.open(OUT / "01_rundes_abzeichen.png").resize((96, 96), Image.LANCZOS).save(OUT / "08_klein_96px.png")

# 9 multicolour shield as a heavily compressed JPEG
Image.open(OUT / "03_mehrfarbig.png").convert("RGB").save(OUT / "09_jpeg_artefakte.jpg", "JPEG", quality=30)
print("ok", sorted(p.name for p in OUT.iterdir()))
