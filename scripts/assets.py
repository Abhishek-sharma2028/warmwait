from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageOps

public = Path("apps/web/public")
(public / "images").mkdir(exist_ok=True)
image = Image.open(sys.argv[1]).convert("RGB")
image = ImageOps.fit(image, (1100, 760), centering=(0.5, 0.50))
image.save(public / "images/winter-waiting.webp", "WEBP", quality=87)

for size in (192, 512):
    scale = size / 192
    icon = Image.new("RGB", (size, size), "#112733")
    draw = ImageDraw.Draw(icon)
    points = [(103, 42), (116, 59), (131, 83), (138, 109), (136, 126), (126, 140), (110, 149), (91, 149), (75, 143), (63, 130), (57, 115), (60, 97), (73, 77), (74, 87), (84, 96), (87, 77), (97, 61)]
    draw.polygon([(round(x*scale),round(y*scale)) for x,y in points], fill="#ffc47b")
    inner = [(104, 97), (114, 110), (117, 123), (113, 133), (103, 138), (91, 136), (83, 129), (82, 120), (92, 104), (93, 115), (100, 111)]
    draw.polygon([(round(x*scale),round(y*scale)) for x,y in inner], fill="#112733")
    icon.save(public / f"icons/warmwait-{size}.png")
