# The reins rider for the AI review comment: 8-bit, two gallop frames, black outline so it reads on light and
# dark themes. Regenerate: python3 docs/assets/reins-mascot.py 4 > docs/assets/reins-mascot.svg
import sys

PALETTE = {
    'K': '#000000',  # outline
    'H': '#C8102E',  # cap
    'S': '#F2B48A',  # skin
    'J': '#2F6F8F',  # jacket
    'W': '#FFFFFF',  # horse
    'G': '#B8B8C8',  # horse shade
    'Y': '#E8B030',  # saddle, reins
    'M': '#C8102E',  # mane and tail
}

TOP = [
    "..........KKKK...........",
    ".........KHHHHK..........",
    "........KHHHHHHKK...KK...",
    ".........KSSSSK....KWK...",
    ".........KSSKSK...KWWWKK.",
    "........KJJJJK...KMWWKWWK",
    ".......KJJJJJSKYKMWWWWWWK",
    ".......KJJJJKKYYKMWWWKKK.",
    ".......KJJJJK..KMWWWK....",
    "..KK...KKJJKK.KMWWWK.....",
    ".KMMK.KYYKKYYKWWWWK......",
    ".KMKKKWWWWWWWWWWWWK......",
    "KMK.KWWWWWWWWWWWWWK......",
    "KMK.KWWWWWWWWWWWWWK......",
    ".K..KGWWWWWWWWWWWGK......",
    "....KGGWWWWWWWWWGGK......",
]

LEGS = [
    [
        "...KWK..KWK....KWK..KWK..",
        "..KWK....KWK..KWK....KWK.",
        "..KK......KK..KK......KK.",
    ],
    [
        ".....KWK.KWK...KWK.KWK...",
        ".....KWK.KWK...KWK.KWK...",
        ".....KKK.KKK...KKK.KKK...",
    ],
]

def rects(rows, dy=0):
    out = []
    for y, row in enumerate(rows):
        for x, ch in enumerate(row):
            if ch in PALETTE:
                out.append(f'<rect x="{x}" y="{y + dy}" width="1" height="1" fill="{PALETTE[ch]}"/>')
    return '\n    '.join(out)

width = len(TOP[0])
height = len(TOP) + len(LEGS[0]) + 1
scale = int(sys.argv[1]) if len(sys.argv) > 1 else 4
frames = []
for i, legs in enumerate(LEGS):
    bob = 0 if i == 0 else 1  # the body dips one pixel while the legs gather
    frames.append(f'  <g class="f{i}">\n    {rects(TOP, bob)}\n    {rects(legs, len(TOP))}\n  </g>')

print(f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width * scale}" height="{height * scale}" shape-rendering="crispEdges" role="img" aria-label="reins">
  <title>reins</title>
  <style>
    .f1 {{ opacity: 0; }}
    .f0 {{ animation: a 0.5s steps(1) infinite; }}
    .f1 {{ animation: b 0.5s steps(1) infinite; }}
    @keyframes a {{ 0% {{ opacity: 1; }} 50% {{ opacity: 0; }} }}
    @keyframes b {{ 0% {{ opacity: 0; }} 50% {{ opacity: 1; }} }}
  </style>
{chr(10).join(frames)}
</svg>''')
