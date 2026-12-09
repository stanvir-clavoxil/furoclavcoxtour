# Generates SYNTHETIC, clearly fake NID card images for automated tests.
# Nothing here is a real identity document.
from PIL import Image, ImageDraw, ImageFont
import io, os

def font(size, bold=False):
    for p in ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
              '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf']:
        if os.path.exists(p): return ImageFont.truetype(p, size)
    return ImageFont.load_default()

def card(side, w=1600, h=1010):
    im = Image.new('RGB', (w, h), (232, 244, 236) if side == 'front' else (240, 236, 228))
    d = ImageDraw.Draw(im)
    d.rectangle([20, 20, w - 20, h - 20], outline=(0, 85, 120), width=10)
    d.rectangle([20, 20, w - 20, 170], fill=(0, 106, 78) if side == 'front' else (120, 80, 30))
    d.text((60, 60), 'SPECIMEN - TEST CARD - NOT A REAL NID', fill='white', font=font(54, True))
    d.text((60, 220), f'{side.upper()} SIDE', fill=(0, 85, 120), font=font(90, True))
    if side == 'front':
        d.rectangle([60, 360, 420, 820], outline=(80, 80, 80), width=6)
        d.text((110, 560), 'NO PHOTO', fill=(120, 120, 120), font=font(50, True))
        for i, t in enumerate(['Name: TEST PERSON', 'Date of Birth: 01 Jan 2000', 'ID NO: 000 000 0000']):
            d.text((480, 400 + i * 110), t, fill=(20, 20, 20), font=font(58))
    else:
        for i, t in enumerate(['Address: 1 Example Road, Testville', 'Blood Group: --', 'Issue Date: 01 Jan 2020']):
            d.text((60, 400 + i * 110), t, fill=(20, 20, 20), font=font(58))
        d.rectangle([60, 800, w - 60, 940], fill=(30, 30, 30))
        d.text((90, 840), '<<SPECIMEN<<TEST<<ONLY<<<<<<<<<<<<<<<', fill='white', font=font(50))
    for x in range(0, w, 40):
        d.line([(x, h - 60), (x + 20, h - 40)], fill=(0, 85, 120), width=3)
    return im

f, b = card('front'), card('back')
f.save('front.jpg', quality=90)
b.save('back.png')
f.save('front.pdf', resolution=200)
b.save('back.pdf', resolution=200)
f.save('combined-2pages.pdf', save_all=True, append_images=[b], resolution=200)
page = Image.new('RGB', (1700, 2300), 'white')
page.paste(f.resize((1500, 947)), (100, 100))
page.paste(b.resize((1500, 947)), (100, 1250))
page.save('combined-1page.pdf', resolution=200)
f.resize((200, 126)).save('tiny.jpg')
with open('front.jpg', 'rb') as s: data = s.read()
open('corrupted.jpg', 'wb').write(data[:len(data) // 3])
open('not-really.pdf', 'w').write('this is plain text, not a PDF')
pdf = open('front.pdf', 'rb').read().replace(b'/Type /Catalog', b'/Type /Catalog /OpenAction << /S /JavaScript /JS (app.alert(1)) >>', 1)
open('with-javascript.pdf', 'wb').write(pdf)
print('fixtures written')
