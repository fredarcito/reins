# The reins rider for the AI review comment: 8-bit, a four-frame gallop (legs, body bob, tail, dust, moving ground),
# black outline so it reads on light and dark themes. It gallops in place: lively, never moving across the comment.
# Regenerate: python3 docs/assets/reins-mascot.py 4 > docs/assets/reins-mascot.svg
# One still frame (for previews): python3 docs/assets/reins-mascot.py 4 <frame 0-3>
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
    'D': '#9A9AA8',  # dust and ground: mid grey, visible on light and dark themes
}

PAD = 3  # columns left of the horse, for the dust

# rider and horse; the tail (columns 0-3 of rows 9-14) is redrawn per frame from TAILS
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

# the tail, columns 0-3 of rows 9-14: hanging, lifting, streaming back, lifting
TAILS = [
    ["..KK", ".KMM", ".KMK", "KMK.", "KMK.", ".K.."],
    ["..KK", ".KMM", "KMMK", "KMK.", ".KK.", "...."],
    ["....", "KKMM", "KMMK", ".KK.", "....", "...."],
    ["..KK", ".KMM", "KMMK", "KMK.", ".KK.", "...."],
]

# the legs through one stride: reaching, passing, gathered, pushing
LEGS = [
    [
        "...KWK..KWK....KWK..KWK..",
        "..KWK....KWK..KWK....KWK.",
        "..KK......KK..KK......KK.",
    ],
    [
        "....KWK.KWK....KWK.KWK...",
        "....KWK..KWK...KWK..KWK..",
        "....KK....KK...KK....KK..",
    ],
    [
        ".....KWK.KWK...KWK.KWK...",
        ".....KWK.KWK...KWK.KWK...",
        ".....KKK.KKK...KKK.KKK...",
    ],
    [
        "....KWK..KWK...KWK..KWK..",
        "...KWK....KWK...KWK..KWK.",
        "...KK......KK....KK...KK.",
    ],
]

BOB = [0, 1, 1, 0]  # the body dips while the legs gather
# dust behind the rear hooves (x before padding, y from the top): kicked up, then drifting back and fading
DUST = [[], [(-1, 18)], [(-2, 17), (-1, 18)], [(-3, 17)]]
GROUND = "DD.." * 8  # dashes that slide left one pixel per frame: the ground moves, the rider stays

WIDTH = PAD + len(TOP[0])
HEIGHT = len(TOP) + len(LEGS[0]) + 2  # one row of bob, one of ground


def frame_grid(index):
    grid = [['.'] * WIDTH for _ in range(HEIGHT)]

    def put(rows, dx, dy):
        for y, row in enumerate(rows):
            for x, char in enumerate(row):
                if char != '.':
                    grid[y + dy][x + dx] = char

    bob = BOB[index]
    put(TOP, PAD, bob)
    for y, row in enumerate(TAILS[index]):  # the tail replaces columns 0-3 of rows 9-14
        for x, char in enumerate(row):
            grid[9 + y + bob][PAD + x] = char
    put(LEGS[index], PAD, len(TOP))
    for x, y in DUST[index]:
        grid[y][PAD + x] = 'D'
    ground = GROUND[index:index + WIDTH]
    for x, char in enumerate(ground):
        if char != '.':
            grid[HEIGHT - 1][x] = char
    return grid


def rects(grid):
    return '\n    '.join(
        f'<rect x="{x}" y="{y}" width="1" height="1" fill="{PALETTE[char]}"/>'
        for y, row in enumerate(grid)
        for x, char in enumerate(row)
        if char in PALETTE
    )


scale = int(sys.argv[1]) if len(sys.argv) > 1 else 4
still = int(sys.argv[2]) if len(sys.argv) > 2 else None
count = len(LEGS)
period = 0.56  # seconds for one stride
header = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" width="{WIDTH * scale}" height="{HEIGHT * scale}" shape-rendering="crispEdges" role="img" aria-label="reins">\n  <title>reins</title>'
if still is not None:
    print(f'{header}\n  <g>\n    {rects(frame_grid(still))}\n  </g>\n</svg>')
else:
    # each frame shows for a quarter of the stride; negative delays put them in order
    styles = '\n'.join(
        f'    .f{i} {{ opacity: 0; animation: frame {period}s steps(1) infinite; animation-delay: -{((count - i) % count) * period / count:.2f}s; }}'
        for i in range(count)
    )
    frames = '\n'.join(f'  <g class="f{i}">\n    {rects(frame_grid(i))}\n  </g>' for i in range(count))
    print(f'''{header}
  <style>
{styles}
    @keyframes frame {{ 0% {{ opacity: 1; }} 25% {{ opacity: 0; }} 100% {{ opacity: 0; }} }}
  </style>
{frames}
</svg>''')
