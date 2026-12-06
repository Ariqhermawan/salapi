// One scene per seed cause, in three frames: the cover (who and where), a flat lay of what the money buys,
// and the result or a second angle. Every frame is 1500 x 1000 (3:2) with the subject inside the centre band,
// so the 2.25:1 card crop and the near-square gallery crop both keep it.
import {
  C, H, INK, W, at, babyBundle, babyScale, backpack, bag, banana, band, beam, bench, book, bookStack, bowl, box, boat, boot, brace,
  bucket, bus, calendar, can, canalBank, carrier, cat, ceramicBowl, circle, cloud, comic, compostBucket, cone, counter, crutch,
  diapers, dog, drawingBoard, dropper, egg, firstAid, flip, freezer, g, gateway, glasses, glazeJar, glove, groceryBag,
  gutter, hammer, house, indoor, jeepney, jerrycan, join, kennel, kiln, kilnShelf, ladder, lifeJacket, line, mangrove, manikin,
  mat, mealBox, motorbike, mudLine, net, noodles, notebook, outdoor, padlock, palm, parallelBars, path, pencil, person, petBag,
  pipeCoil, plank, poly, pot, pump, raindrops, rake, rays, rect, riceSack, rods, roofTiles, ruler, sandPile, seated, seedling,
  seeded, sewingMachine, sheet, shelf, shoes, shovel, solarLamp, solarPanel, sparkle, squeegee, stake, steam, storeShelf, stove,
  syringe, tank, tankStand, tap, tarpRoll, ticket, tiles, tin, trash, tree, vest, vial, waterJar, waterLine, waves, wheel,
  bpMonitor, kennel as doghouse, mudLine as mud, ellipse, type Svg,
} from "./art.ts";

const svg = (body: Svg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
const flatLay = (surface: string, backdrop: string, ...items: Svg[]) => join(mat(surface, backdrop), ...items,
  sparkle(230, 210, 1), sparkle(1280, 790, 0.8, C.blueMid), sparkle(1270, 220, 0.7, C.green));

type Frames = [Svg, Svg, Svg];
const scenes: Record<string, (rand: () => number) => Frames> = {
  "lombok-solar-lamps": () => {
    const dusk = { top: "#4a5bd6", bottom: "#f5b38b", ground: "#7b6a55", hills: "#4f5fb0", sun: "#ffd27a" };
    const lane = (lit: boolean) => join(
      path("M560 1000L700 700L800 700L1060 1000Z", lit ? "#a8916f" : "#93805f", { sw: 0 }),
      house(120, 700, 260, 170, { wall: C.orangeLight }), house(1120, 700, 240, 160, { wall: C.blueLight, roof: C.woodDark }),
      tree(420, 700, 0.7), tree(1050, 700, 0.6, C.greenDark),
      solarLamp(500, 940, 470, lit), solarLamp(1000, 900, 380, lit), solarLamp(820, 760, 200, lit),
      person(690, 930, 0.95, { shirt: C.green, scarf: C.blue, skirt: true, pants: C.orange, skin: C.skinC, pose: "hold" }),
      person(790, 940, 0.95, { shirt: C.yellow, pants: C.blue, skin: C.skinC, child: true, pose: "wave" }),
    );
    return [
      join(outdoor(dusk), lane(true), circle(300, 160, 4, C.white, { sw: 0 }), circle(620, 110, 4, C.white, { sw: 0 }), circle(960, 140, 4, C.white, { sw: 0 })),
      flatLay(C.bluePale, C.blueLight, solarLamp(340, 820, 480), solarLamp(560, 820, 480),
        beam(720, 520, 460, 40), beam(720, 590, 460, 40), beam(720, 660, 460, 40), bag(760, 820, 160, 140, C.paper, C.blue), bag(960, 820, 160, 140, C.paper, C.blue), sandPile(1170, 820, 0.7)),
      join(outdoor({ ...dusk, top: "#1d2a7a", bottom: "#4152b8", ground: "#5b4f40", hills: "#2e3a8f", sun: C.white }),
        solarLamp(560, 900, 560, true), house(860, 720, 340, 230, { wall: C.orangeLight }),
        person(520, 930, 1.1, { shirt: C.orange, pants: C.greyDark, skin: C.skinC, cap: C.blue }), person(680, 930, 1.05, { shirt: C.blue, scarf: C.yellow, skirt: true, pants: C.green, skin: C.skinB, pose: "wave" }),
        person(600, 940, 1, { child: true, shirt: C.green, pants: C.blue, skin: C.skinC })),
    ];
  },
  "iloilo-waiting-shed": rand => {
    const shed = (x: number, y: number) => join(rect(x, y - 300, 22, 300, C.greyDark), rect(x + 520, y - 300, 22, 300, C.greyDark),
      poly([[x - 50, y - 300], [x + 590, y - 300], [x + 560, y - 360], [x - 20, y - 360]], C.blueMid), bench(x + 120, y, 300));
    const day = { top: "#bcd3ff", bottom: "#eef3ff", ground: "#c7c1b5", hills: C.greenLight };
    return [
      join(outdoor({ ...day, top: "#8fa6d9", sun: null }), cloud(300, 170, 1.2, C.grey), cloud(800, 120, 1.4, C.grey), raindrops(0, 220, W, 420, rand, 60),
        rect(-10, 860, W + 20, 140, C.greyDark), line(0, 930, W, 930, { sw: 6, stroke: C.white, opacity: 0.6 }),
        shed(440, 860), person(560, 860, 0.95, { shirt: C.white, pants: C.navy, skin: C.skinB, child: true }), person(660, 860, 0.95, { shirt: C.pink, skirt: true, pants: C.blue, skin: C.skinB, pose: "hold" }),
        person(820, 860, 0.95, { shirt: C.green, pants: C.greyDark, skin: C.skinC, cap: C.red }), jeepney(1250, 930, 0.6)),
      flatLay(C.paper, C.line, beam(260, 400, 420, 44), beam(260, 470, 420, 44), sheet(760, 470, 480, 200), sheet(790, 500, 480, 200, C.blueLight),
        bag(280, 820, 170, 150, C.paper, C.green), bag(470, 820, 170, 150, C.paper, C.green), plank(700, 760, 380, 40), rect(1150, 680, 100, 140, C.yellow, 12)),
      join(outdoor(day), shed(400, 860), person(500, 860, 0.95, { shirt: C.white, pants: C.navy, skin: C.skinB, child: true, pose: "wave" }),
        seated(640, 790, 0.9, { shirt: C.orange, pants: C.blue, skin: C.skinC }), seated(800, 790, 0.9, { shirt: C.pink, pants: C.greyDark, skin: C.skinB, facing: -1 }),
        tree(200, 700, 0.8), palm(1300, 760, 0.9, 6), sparkle(1000, 300, 1.2)),
    ];
  },
  "tegal-cataract-surgery": () => {
    const room = () => join(indoor({ wall: C.orangeLight, floor: C.sand }), rect(980, 180, 300, 260, C.bluePale, 16), line(1130, 180, 1130, 440), line(980, 310, 1280, 310));
    return [
      join(room(), rect(400, 640, 680, 30, C.wood, 6), rect(430, 670, 24, 190, C.woodDark), rect(1026, 670, 24, 190, C.woodDark),
        sewingMachine(760, 640, 1.1), path("M470 640Q560 590 610 640Z", C.blue), rect(200, 760, 180, 100, C.wood, 8),
        seated(280, 760, 1.2, { shirt: C.green, scarf: C.blueMid, pants: C.orange, skin: C.skinB }), bag(1120, 860, 200, 150, C.pink, C.white), rays(820, 420, 1)),
      flatLay(C.yellowLight, C.orangeLight, glasses(420, 360, 1.3), dropper(780, 470, 1.2), dropper(880, 470, 1, C.green), ticket(1120, 380, 1.1), ticket(1100, 560, 1, C.blueLight, 6),
        groceryBag(420, 830, 1.1), bag(700, 820, 170, 150, C.paper, C.orange), circle(1000, 760, 50, C.orange), circle(1100, 780, 46, C.red)),
      join(outdoor({ top: "#a9c4ff", bottom: "#eef3ff", ground: "#9fc79a", hills: C.greenLight }), rect(-10, 800, W + 20, 120, C.greyDark), line(0, 860, W, 860, { sw: 6, stroke: C.white, opacity: 0.6 }),
        bus(760, 900, 1), tree(200, 800, 0.8), tree(1350, 800, 0.7, C.greenDark), cloud(400, 180), cloud(1000, 150, 0.8)),
    ];
  },
  "hue-physiotherapy": rand => {
    const ward = () => join(indoor({ wall: C.bluePale, floor: C.line }), rect(140, 160, 260, 200, C.white, 12), line(270, 160, 270, 360));
    return [
      join(ward(), parallelBars(420, 860, 640), person(640, 860, 1.2, { shirt: C.blue, pants: C.greyDark, skin: C.skinA, pose: "hold" }), crutch(480, 860, 1, -8),
        person(980, 860, 1.15, { shirt: C.white, pants: C.green, skin: C.skinA, pose: "reach", facing: -1 }), sparkle(1230, 260, 1)),
      flatLay(C.greenLight, C.bluePale, brace(380, 700, 1.4), band(760, 420, 1, C.green), band(760, 620, 0.8, C.orange), calendar(1100, 520, 1.1),
        crutch(1100, 860, 0.9, 78), ticket(560, 830, 0.9, C.yellow, 4)),
      join(outdoor({ top: "#c9d8ff", bottom: "#fff1df", ground: "#a6d39c", horizon: 640, hills: "#b9c7f0", sun: "#ffc75a" }), waves(700, C.waterLight, rand), rect(-10, 860, W + 20, 140, "#a6d39c"),
        boat(1150, 790, 0.6, C.orange), person(560, 900, 1.15, { shirt: C.blue, pants: C.greyDark, skin: C.skinA, pose: "down" }), crutch(470, 900, 1, -6),
        person(740, 900, 1.1, { shirt: C.pink, pants: C.white, skin: C.skinA, pose: "wave" }), tree(250, 880, 0.7)),
    ];
  },
  "garut-flood-cleanup": () => {
    const street = () => join(outdoor({ top: "#b9c8e8", bottom: "#eef1f7", ground: C.mud, hills: "#9fb38f" }),
      house(80, 720, 300, 200, { wall: C.white }), house(560, 720, 300, 200, { wall: C.blueLight }), house(1060, 720, 320, 210, { wall: C.orangeLight }),
      mudLine(60, 640, 340), mudLine(540, 640, 340), mudLine(1040, 640, 360));
    return [
      join(street(), person(420, 900, 1, { shirt: C.yellow, pants: C.blue, skin: C.skinB, pose: "work", cap: C.orange }), shovel(470, 920, 0.9, 30),
        person(900, 900, 1, { shirt: C.green, scarf: C.pink, skirt: true, pants: C.blue, skin: C.skinB, pose: "hold" }), bucket(960, 900, 0.8),
        person(1180, 910, 0.9, { shirt: C.white, pants: C.greyDark, skin: C.skinC, pose: "carry" }), bag(1120, 640, 120, 100, C.paper, C.green)),
      flatLay(C.paper, C.yellowLight, shovel(330, 850, 1, -8), squeegee(520, 850, 1), bucket(760, 840, 1.2), boot(980, 840, 1), boot(1080, 840, 1),
        glove(760, 520, 1), glove(900, 520, 1, C.yellow), bag(1100, 560, 160, 180, C.paper, C.green), dropper(1240, 560, 1.2, C.blue)),
      join(street(), pump(380, 900, 1), person(860, 910, 1, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, pose: "reach", cap: C.yellow }),
        person(1080, 910, 1, { shirt: C.orange, pants: C.blue, skin: C.skinB, pose: "wave" }), jerrycan(1250, 900, 0.7)),
    ];
  },
  "guiuan-storm-relief": rand => {
    const coast = (stormy: boolean) => join(outdoor({ top: stormy ? "#8b98bf" : "#bcd3ff", bottom: "#eef3ff", ground: C.sand, horizon: 640, sun: stormy ? null : undefined }), waves(640, C.water, rand),
      `<rect x="-10" y="780" width="${W + 20}" height="230" fill="${C.sand}"/>`);
    return [
      join(coast(true), cloud(300, 160, 1.3, C.grey), cloud(900, 120, 1.5, C.grey), palm(160, 800, 1, 22), palm(1340, 820, 0.9, 18),
        house(380, 800, 260, 170, { wall: C.orangeLight, broken: true, stilts: 40 }), house(820, 800, 260, 170, { wall: C.white, broken: true, stilts: 40, roof: C.blueMid }),
        person(640, 920, 1, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, pose: "carry" }), tarpRoll(640, 640, 0.8), person(760, 930, 1, { shirt: C.red, pants: C.blue, skin: C.skinC, child: true })),
      flatLay(C.bluePale, C.blueLight, tarpRoll(420, 480, 1.3), riceSack(780, 820, 1.4), jerrycan(1100, 820, 1.2), jerrycan(1220, 820, 0.8, C.green),
        box(260, 820, 220, 160), box(300, 660, 160, 120, C.sand)),
      join(coast(false), boat(700, 720, 1.2, C.yellow), box(620, 660, 90, 70), box(720, 660, 90, 70, C.sand),
        person(360, 900, 1, { shirt: C.green, pants: C.blue, skin: C.skinC, pose: "carry" }), box(320, 610, 80, 60),
        person(1000, 900, 1, { shirt: C.white, pants: C.greyDark, skin: C.skinC, pose: "wave", facing: -1 }), palm(1350, 820, 0.9, 6)),
    ];
  },
  "kupang-school-kits": rand => {
    const seaside = () => join(outdoor({ top: "#a9c4ff", bottom: "#eef3ff", ground: C.sand, horizon: 620 }), waves(620, C.water, rand), `<rect x="-10" y="760" width="${W + 20}" height="250" fill="${C.sand}"/>`);
    return [
      join(seaside(), boat(1200, 700, 0.5, C.orange), boat(300, 690, 0.4, C.green),
        person(520, 920, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinD, pose: "wave" }), backpack(560, 820, 0.45),
        person(720, 930, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinD, skirt: true }), backpack(760, 830, 0.45, C.orange),
        person(920, 920, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinC, pose: "hold" }), backpack(960, 820, 0.45, C.green), palm(160, 800, 0.9, 10)),
      flatLay(C.yellowLight, C.bluePale, shoes(380, 520, 1.2), backpack(420, 850, 1, C.blue), notebook(700, 520, 1, C.green), notebook(800, 540, 1, C.orange), notebook(900, 520, 1, C.blueMid),
        pencil(1080, 520, 1, -20), pencil(1140, 520, 1, -10, C.green), bookStack(1000, 850, 1.2)),
      join(indoor({ wall: C.orangeLight, floor: C.wood, floorY: 700 }), rect(-10, 640, W + 20, 30, C.woodDark),
        seated(420, 860, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinD }), seated(620, 860, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinC }),
        seated(1000, 860, 1.15, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, scarf: C.pink, facing: -1 }), book(820, 790, 160, 110, C.yellow, -8), bookStack(260, 880, 0.6)),
    ];
  },
  "benguet-reading-corner": rand => [
    join(indoor({ wall: C.greenLight, floor: C.sand }), rect(1020, 160, 320, 240, C.bluePale, 16), path("M1020 400L1120 260L1200 330L1260 280L1340 400Z", C.leaf, { sw: 4 }),
      shelf(160, 760, 420, 420, rand), rect(500, 820, 600, 70, C.blue, 24),
      seated(640, 850, 1, { child: true, shirt: C.yellow, pants: C.greyDark, skin: C.skinB }), seated(820, 850, 1, { child: true, shirt: C.red, pants: C.blue, skin: C.skinB, facing: -1 }),
      book(730, 820, 110, 80, C.orange, 0), seated(1100, 860, 1.1, { shirt: C.blue, pants: C.green, skin: C.skinB, facing: -1 })),
    flatLay(C.bluePale, C.greenLight, bookStack(380, 800, 1.3, [C.red, C.yellow, C.blue, C.green, C.orange]), bookStack(680, 800, 1.1, [C.green, C.blueMid, C.pink, C.yellow]),
      book(1000, 520, 180, 240, C.orange, -8), book(1180, 540, 180, 240, C.blue, 8), rect(900, 640, 260, 170, C.greyDark, 18), rect(930, 670, 200, 20, C.white, 6)),
    join(indoor({ wall: C.yellowLight, floor: C.sand }), shelf(1000, 760, 380, 400, rand), rect(260, 800, 700, 80, C.green, 24),
      seated(720, 830, 1.2, { shirt: C.pink, pants: C.blue, skin: C.skinB, facing: -1 }), book(600, 690, 150, 110, C.yellow, -10),
      seated(400, 860, 1, { child: true, shirt: C.blue, pants: C.greyDark, skin: C.skinB }), seated(520, 870, 1, { child: true, shirt: C.orange, pants: C.blue, skin: C.skinC }), sparkle(300, 260, 1)),
  ],
  "medan-twins-support": () => [
    join(indoor({ wall: C.bluePale, floor: C.wood }), rect(160, 200, 280, 220, C.white, 16), seated(560, 840, 1.25, { shirt: C.green, scarf: C.pink, pants: C.blue, skin: C.skinB }),
      babyBundle(650, 720, 1.2), person(900, 880, 1.15, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, pose: "hold" }), babyBundle(910, 700, 1.1, C.blueLight),
      rect(1100, 620, 220, 220, C.wood, 12), sparkle(1180, 300, 1), sparkle(760, 260, 0.6, C.pink)),
    flatLay(C.yellowLight, C.pink, tin(340, 560, 1.2), tin(480, 560, 1.2), tin(410, 820, 1.2), diapers(760, 820, 1.2), path("M1000 700L1260 700L1260 860L1000 860Z", C.white),
      rect(1040, 730, 180, 24, C.line, 6, { sw: 3 }), rect(1040, 780, 120, 24, C.line, 6, { sw: 3 }), groceryBag(1080, 520, 0.9)),
    join(outdoor({ top: "#ffd9b8", bottom: "#fff6ec", ground: C.greyDark, horizon: 760, sun: C.orange }), house(820, 760, 420, 280, { wall: C.blueLight }), motorbike(480, 900, 1.1, C.green),
      person(330, 910, 1.1, { shirt: C.green, pants: C.greyDark, skin: C.skinC, cap: C.green, pose: "wave" }), tree(1380, 760, 0.7)),
  ],
  "quezon-sari-sari-restock": rand => [
    join(outdoor({ top: "#c4d6ff", bottom: "#f4f7ff", ground: C.greyDark, horizon: 860, sun: null }), rect(260, 200, 980, 660, C.orangeLight), poly([[220, 200], [1280, 200], [1240, 130], [260, 130]], C.blue),
      rect(380, 300, 740, 380, C.white, 8), storeShelf(400, 670, 700, 360, rand), counter(380, 860, 740, 180), path("M380 300L1120 300", "none", { sw: 10 }),
      person(760, 690, 0.8, { shirt: C.red, pants: C.blue, skin: C.skinB, hair: C.hairGrey, pose: "wave" })),
    flatLay(C.paper, C.yellowLight, riceSack(340, 820, 1.3), can(560, 820, 1.1), can(660, 820, 1.1, C.green), can(610, 700, 1.1, C.yellow), noodles(820, 820, 1.1), noodles(820, 700, 1.1, C.orange),
      freezer(1120, 820, 0.9), padlock(1120, 520, 1)),
    join(indoor({ wall: C.orangeLight, floor: C.line }), storeShelf(160, 760, 560, 520, rand), freezer(1050, 840, 1.1), can(980, 640, 0.6, C.red), can(1060, 640, 0.6, C.green),
      person(820, 880, 1.15, { shirt: C.red, pants: C.blue, skin: C.skinB, hair: C.hairGrey, pose: "hold" }), sparkle(1250, 300, 1.1)),
  ],
  "penjaringan-elderly-meals": () => [
    join(indoor({ wall: C.yellowLight, floor: C.line }), person(900, 900, 1.05, { shirt: C.pink, scarf: C.green, pants: C.blue, skirt: true, skin: C.skinB, pose: "hold" }),
      counter(180, 920, 1140, 170, C.white), stove(540, 750, 1.1), pot(540, 690, 1), steam(540, 520, 0.9),
      mealBox(1150, 750, 0.6), mealBox(1170, 690, 0.6), mealBox(300, 750, 0.6)),
    flatLay(C.greenLight, C.yellowLight, mealBox(560, 620, 1.9), egg(1040, 520, 1.2), banana(1080, 700, 1.1, -10), bowl(340, 860, 0.9), circle(1150, 830, 40, C.orange)),
    join(outdoor({ top: "#ffe2cc", bottom: "#fff8f0", ground: C.line, horizon: 820, sun: null }), house(700, 820, 520, 380, { wall: C.blueLight, roof: C.terracotta }),
      seated(1040, 900, 1.1, { shirt: C.white, pants: C.greyDark, skin: C.skinB, hair: C.hairGrey, facing: -1 }), rect(980, 900, 140, 90, C.wood),
      person(560, 920, 1.1, { shirt: C.pink, scarf: C.green, skirt: true, pants: C.blue, skin: C.skinB, pose: "reach" }), mealBox(700, 740, 0.45)),
  ],
  "cianjur-toddler-breakfast": () => [
    join(indoor({ wall: C.greenLight, floor: C.sand }), rect(180, 180, 1140, 120, C.white, 16), rect(220, 210, 180, 60, C.green, 8, { sw: 4 }),
      rect(300, 660, 900, 30, C.wood, 6), bowl(480, 660, 0.7), bowl(760, 660, 0.7), bowl(1040, 660, 0.7),
      seated(420, 880, 1, { child: true, shirt: C.yellow, pants: C.blue, skin: C.skinB }), seated(700, 880, 1, { child: true, shirt: C.red, pants: C.greyDark, skin: C.skinB }),
      person(1180, 900, 1.05, { shirt: C.blue, scarf: C.pink, skirt: true, pants: C.green, skin: C.skinB, pose: "hold", facing: -1 })),
    flatLay(C.yellowLight, C.greenLight, bowl(460, 700, 1.8, C.greenLight), egg(840, 560, 1.4), egg(950, 600, 1.2), banana(960, 800, 1.3, -8), pot(1200, 560, 0.6), stove(1200, 820, 0.7)),
    join(indoor({ wall: C.bluePale, floor: C.line }), babyScale(560, 760, 1.2), seated(560, 700, 0.9, { child: true, shirt: C.yellow, pants: C.blue, skin: C.skinB }),
      person(900, 880, 1.1, { shirt: C.white, scarf: C.blue, skirt: true, pants: C.green, skin: C.skinB, pose: "reach", facing: -1 }), rect(1080, 300, 220, 280, C.white, 12),
      ...[0, 1, 2, 3].map(index => rect(1110, 340 + index * 56, 60 + index * 30, 26, index === 3 ? C.green : C.line, 6, { sw: 3 }))),
  ],
  "gianyar-dog-sterilisation": () => [
    join(outdoor({ top: "#ffd7b5", bottom: "#fff4e8", ground: "#d9c4a3", hills: "#a7d39a", sun: C.orange }), gateway(750, 760, 1), tree(200, 720, 0.8), palm(1330, 760, 0.9, 6),
      dog(430, 900, 0.9, C.sand), dog(980, 910, 0.8, C.white, { facing: -1 }), dog(700, 940, 0.6, C.woodDark),
      person(1180, 920, 1, { shirt: C.green, pants: C.blue, skin: C.skinC, pose: "reach", facing: -1 })),
    flatLay(C.bluePale, C.greenLight, syringe(420, 400, 1.3), vial(700, 500, 1.2), vial(800, 500, 1.2, C.green), vial(900, 500, 1.2, C.blue), cone(1140, 520, 1.3),
      petBag(420, 860, 1.1, C.orange), bowl(760, 860, 1, C.soil), firstAid(1080, 860, 0.9)),
    join(outdoor({ top: "#bcd3ff", bottom: "#eef3ff", ground: "#d9c4a3", hills: C.greenLight }), doghouse(380, 860, 1), doghouse(1120, 860, 1, C.orangeLight),
      dog(700, 900, 0.9, C.sand, { cone: true }), dog(420, 940, 0.55, C.white, { cone: true, facing: -1 }), bowl(900, 900, 0.6, C.soil), sparkle(760, 300, 1.1)),
  ],
  "mandaue-rescued-cats": () => [
    join(indoor({ wall: C.orangeLight, floor: C.wood }), rect(980, 180, 320, 240, C.bluePale, 16), seated(700, 820, 1.25, { shirt: C.blue, pants: C.greyDark, skin: C.skinB, hair: C.hairGrey }),
      cat(500, 900, 0.9, C.orange), cat(380, 880, 0.7, C.greyDark, { sitting: true }), cat(980, 900, 0.8, C.white, { facing: -1 }), cat(1150, 890, 0.7, C.sand, { sitting: true }), cat(820, 700, 0.55, C.greyDark, { sitting: true })),
    flatLay(C.greenLight, C.yellowLight, petBag(380, 840, 1.3, C.green), petBag(620, 840, 1.1, C.orange), carrier(1020, 840, 1.1), vial(880, 520, 1.1), vial(980, 520, 1.1, C.blue), bowl(1180, 520, 0.8, C.soil)),
    join(indoor({ wall: C.yellowLight, floor: C.line }), rect(260, 560, 220, 300, C.wood, 12), rect(240, 540, 260, 30, C.woodDark, 8), cat(370, 540, 0.6, C.orange, { sitting: true }),
      cat(760, 900, 1, C.white), cat(1040, 900, 0.9, C.greyDark, { facing: -1 }), bowl(900, 900, 0.6, C.soil), circle(620, 880, 22, C.pink), sparkle(1200, 320, 1)),
  ],
  "surabaya-river-cleanup": rand => [
    join(outdoor({ top: "#bcd3ff", bottom: "#eef3ff", ground: C.greenLight, horizon: 600, sun: undefined }), house(80, 600, 240, 150, { wall: C.orangeLight }), house(1180, 600, 240, 150, { wall: C.blueLight }),
      waves(700, "#8fb4d9", rand), canalBank(640), trash(500, 820, 1, rand), trash(1000, 860, 1, rand), boat(760, 790, 0.7, C.orange),
      person(720, 740, 0.75, { shirt: C.orange, pants: C.blue, skin: C.skinC, pose: "reach" }), net(820, 760, 0.8, 30),
      person(300, 700, 0.9, { shirt: C.green, pants: C.greyDark, skin: C.skinC, cap: C.blue, pose: "work" }), person(1180, 700, 0.9, { shirt: C.yellow, pants: C.blue, skin: C.skinB, pose: "carry", facing: -1 })),
    flatLay(C.paper, C.bluePale, glove(320, 560, 1), glove(450, 560, 1), glove(380, 820, 1, C.yellow), net(650, 900, 1, -10), rake(820, 900, 1, 10),
      bag(980, 820, 160, 180, C.white, C.green), lifeJacket(1200, 820, 1), bag(1040, 560, 140, 150, C.white, C.green)),
    join(outdoor({ top: "#c9dcff", bottom: "#f3f7ff", ground: C.greenLight, horizon: 600 }), waves(720, C.water, rand), canalBank(660),
      bag(300, 760, 140, 150, C.white, C.green), bag(430, 760, 140, 150, C.white, C.green), bag(360, 640, 140, 130, C.white, C.green),
      person(700, 760, 1, { shirt: C.green, pants: C.blue, skin: C.skinC, pose: "wave" }), person(860, 760, 1, { shirt: C.orange, pants: C.greyDark, skin: C.skinB, scarf: C.blue }),
      person(1020, 760, 1, { shirt: C.yellow, pants: C.blue, skin: C.skinC, pose: "hold" }), sparkle(1250, 300, 1.2)),
  ],
  "davao-first-aid-volunteers": () => [
    join(indoor({ wall: C.bluePale, floor: C.line }), rect(160, 180, 1180, 90, C.white, 16), rect(200, 205, 60, 40, C.red, 8, { sw: 4 }), rect(-10, 860, W + 20, 40, C.blue, 0, { sw: 0 }),
      manikin(760, 860, 1.1), person(560, 860, 1, { shirt: C.orange, pants: C.blue, skin: C.skinC, pose: "work" }),
      person(1080, 860, 1.05, { shirt: C.white, pants: C.green, skin: C.skinB, pose: "reach", facing: -1 }), person(1260, 860, 0.95, { shirt: C.orange, pants: C.greyDark, skin: C.skinC, scarf: C.blue, facing: -1 })),
    flatLay(C.greenLight, C.bluePale, firstAid(400, 600, 1.3), firstAid(420, 860, 0.9), bpMonitor(760, 560, 1), manikin(1060, 860, 0.9), rect(700, 680, 220, 40, C.white, 8),
      rect(700, 760, 220, 40, C.white, 8), glove(1180, 520, 0.8, C.blueLight)),
    join(outdoor({ top: "#bcd3ff", bottom: "#eef3ff", ground: C.line, hills: C.greenLight }), house(160, 700, 300, 200, { wall: C.white, roof: C.blue }),
      ...[0, 1, 2, 3, 4].map(index => join(person(560 + index * 170, 900, 1, { shirt: C.blue, pants: C.greyDark, skin: index % 2 ? C.skinB : C.skinC, pose: index === 2 ? "wave" : "down", scarf: index === 3 ? C.white : undefined }),
        vest(560 + index * 170, 770, 0.5))), firstAid(1350, 900, 0.5)),
  ],
  "yogyakarta-wayang-comic": () => [
    join(indoor({ wall: C.yellowLight, floor: C.wood }), rect(980, 170, 320, 240, C.bluePale, 16), rect(220, 640, 1060, 30, C.wood, 6), rect(260, 670, 24, 190, C.woodDark), rect(1216, 670, 24, 190, C.woodDark),
      drawingBoard(560, 640, 1.1), seated(1000, 770, 1.05, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, facing: -1 }), pencil(800, 600, 0.6, 40), comic(1180, 640, 0.5, C.orange)),
    flatLay(C.bluePale, C.yellowLight, comic(380, 820, 1.2, C.yellow, -6), comic(700, 820, 1.2, C.orange, 4), comic(1010, 820, 1.2, C.green, -3), pencil(1220, 500, 1, 30), pencil(1270, 520, 1, 20, C.blue)),
    join(indoor({ wall: C.orangeLight, floor: C.line }), poly([[200, 200], [1300, 200], [1260, 140], [240, 140]], C.blue), counter(260, 880, 980, 220, C.white),
      comic(420, 660, 0.55, C.yellow), comic(560, 660, 0.55, C.orange), comic(700, 660, 0.55, C.green), comic(840, 660, 0.55, C.yellow),
      person(1080, 660, 0.85, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, pose: "wave" }), sparkle(340, 320, 1)),
  ],
  "gialam-ceramics-studio": rand => [
    join(indoor({ wall: C.orangeLight, floor: C.line }), shelf(1040, 600, 300, 360, rand).replace(/fill="#(?:335cff|f6b51e|1fc16b|fa7319|e8574a|7f9cff)"/g, `fill="${C.white}"`),
      wheel(600, 860, 1.1), seated(800, 760, 1.1, { shirt: C.green, pants: C.blue, skin: C.skinA, facing: -1 }), ceramicBowl(340, 860, 0.7, C.blueMid), ceramicBowl(420, 860, 0.6, C.green)),
    flatLay(C.paper, C.orangeLight, kilnShelf(420, 520, 1.2), kilnShelf(420, 780, 1.2), glazeJar(860, 560, 1.2), glazeJar(1000, 560, 1.2, C.blue), glazeJar(1140, 560, 1.2, C.terracotta),
      box(860, 840, 200, 140), box(1080, 840, 180, 120, C.sand)),
    join(indoor({ wall: C.yellowLight, floor: C.line }), kiln(560, 880, 1.1), ceramicBowl(470, 600, 0.45, C.blueMid), ceramicBowl(570, 600, 0.45, C.green), ceramicBowl(670, 600, 0.45, C.terracotta),
      ceramicBowl(500, 720, 0.45, C.green), ceramicBowl(620, 720, 0.45, C.blueMid), person(1000, 880, 1.1, { shirt: C.green, pants: C.blue, skin: C.skinA, pose: "reach", facing: -1 }), sparkle(1250, 300, 1.1)),
  ],
  "pekalongan-raised-floor": () => [
    join(indoor({ wall: C.orangeLight, floor: C.line }), waterLine(800, 0.75), rect(980, 640, 300, 140, C.wood, 6), rect(1000, 600, 260, 40, C.blueLight, 10),
      seated(1100, 640, 0.9, { child: true, shirt: C.yellow, pants: C.blue, skin: C.skinB }), person(560, 900, 1.15, { shirt: C.blue, scarf: C.green, skirt: true, pants: C.orange, skin: C.skinB, pose: "hold" }),
      bucket(760, 900, 0.8), ruler(300, 900, 240)),
    flatLay(C.paper, C.yellowLight, sandPile(400, 820, 1.2), bag(640, 820, 170, 150, C.paper, C.blue), bag(830, 820, 170, 150, C.paper, C.blue), tiles(1120, 820, 1), rods(560, 520, 1),
      ruler(1180, 560, 300, 1).replace(/translate\(([\d.]+) ([\d.]+)\)/, "translate(1180 560) rotate(90)")),
    join(indoor({ wall: C.orangeLight, floor: C.white, floorY: 700 }), rect(-10, 700, W + 20, 120, C.line), ...Array.from({ length: 10 }, (_, index) => line(index * 160, 700, index * 160 - 40, 820, { sw: 3, opacity: 0.3 })),
      waterLine(900, 0.6), ruler(300, 900, 240), person(700, 760, 1.1, { shirt: C.blue, scarf: C.green, skirt: true, pants: C.orange, skin: C.skinB, pose: "wave" }),
      person(900, 770, 1, { child: true, shirt: C.yellow, pants: C.blue, skin: C.skinB }), sparkle(1200, 300, 1.2)),
  ],
  "gunungkidul-new-roof": rand => {
    const frame = (x: number, y: number) => join(rect(x, y - 240, 600, 240, C.white), rect(x + 250, y - 160, 100, 160, C.wood, 4),
      line(x - 30, y - 240, x + 300, y - 440, { sw: 14 }), line(x + 630, y - 240, x + 300, y - 440, { sw: 14 }), ...[1, 2, 3, 4, 5].map(index => line(x + index * 100, y - 240, x + 300, y - 440, { sw: 9, stroke: C.woodDark })));
    return [
      join(outdoor({ top: "#ffd9a8", bottom: "#fff5e6", ground: "#c9b48c", hills: "#b7cf98", sun: C.orange }), frame(420, 860), ladder(1080, 860, 420, 12),
        person(1150, 520, 0.8, { shirt: C.orange, pants: C.blue, skin: C.skinC, cap: C.yellow, pose: "reach", facing: -1 }), person(300, 880, 1, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, hair: C.hairGrey, pose: "wave" }),
        roofTiles(1350, 860, 0.7)),
      flatLay(C.yellowLight, C.orangeLight, plank(220, 420, 560, 50), plank(220, 500, 560, 50, C.woodDark), plank(220, 580, 560, 50), roofTiles(1000, 640, 1.3), hammer(420, 860, 1, -60), box(760, 860, 180, 120, C.greyDark)),
      join(outdoor({ top: "#8c9cc9", bottom: "#dfe6f7", ground: "#a9c78e", hills: "#93b37f", sun: null }), cloud(400, 160, 1.2, C.grey), raindrops(0, 200, W, 360, rand, 40),
        house(460, 860, 580, 280, { wall: C.white }), person(380, 900, 1, { shirt: C.blue, pants: C.greyDark, skin: C.skinC, hair: C.hairGrey }),
        person(1140, 900, 0.95, { shirt: C.green, scarf: C.orange, skirt: true, pants: C.blue, skin: C.skinC, hair: C.hairGrey, pose: "wave", facing: -1 }), tree(1360, 880, 0.7)),
    ];
  },
  "bandung-home-compost": () => [
    join(outdoor({ top: "#c9dcff", bottom: "#f3f7ff", ground: C.greenLight, hills: "#9cc9a8" }), house(140, 720, 320, 210, { wall: C.blueLight }), house(1060, 720, 320, 200, { wall: C.orangeLight }),
      compostBucket(560, 880, 1), seedling(760, 880, 1), seedling(860, 880, 0.9, C.blue), seedling(950, 880, 0.8),
      person(420, 900, 1, { shirt: C.green, scarf: C.yellow, skirt: true, pants: C.blue, skin: C.skinB, pose: "reach" }), person(1180, 910, 0.95, { shirt: C.orange, pants: C.greyDark, skin: C.skinB, pose: "carry", facing: -1 })),
    flatLay(C.greenLight, C.yellowLight, compostBucket(400, 820, 1.4), bag(680, 820, 180, 170, C.sand, C.green), bag(880, 820, 180, 170, C.sand, C.green), seedling(1140, 620, 1.2), seedling(1180, 860, 1, C.blue), seedling(1040, 860, 0.9)),
    join(outdoor({ top: "#ffe8c8", bottom: "#fff8ee", ground: C.greenLight, sun: C.yellow }), rect(380, 700, 740, 30, C.wood, 6), rect(420, 730, 24, 150, C.woodDark), rect(1056, 730, 24, 150, C.woodDark),
      compostBucket(620, 700, 0.6), seedling(860, 700, 0.7), person(300, 900, 1, { shirt: C.blue, scarf: C.pink, skirt: true, pants: C.green, skin: C.skinB, pose: "wave" }),
      person(1220, 900, 1, { shirt: C.yellow, pants: C.blue, skin: C.skinB, facing: -1 }), person(760, 940, 1, { child: true, shirt: C.red, pants: C.blue, skin: C.skinB })),
  ],
  "camau-mangrove-planting": rand => {
    const shore = () => join(outdoor({ top: "#bcd3ff", bottom: "#eef3ff", ground: C.mud, horizon: 600 }), waves(600, C.waterLight, rand), `<rect x="-10" y="740" width="${W + 20}" height="270" fill="${C.mud}"/>`,
      path(`M-10 740Q400 700 800 740T1510 730L1510 760L-10 760Z`, C.soilDark, { sw: 0 }));
    return [
      join(shore(), boat(1180, 690, 0.5, C.blue), ...[300, 420, 540].map(x => join(stake(x, 860, 140), mangrove(x + 20, 860, 0.5))),
        person(760, 900, 1, { shirt: C.yellow, pants: C.blue, skin: C.skinA, cap: C.green, pose: "work" }), seedling(830, 900, 0.6, INK),
        person(1000, 910, 1, { shirt: C.green, pants: C.greyDark, skin: C.skinA, pose: "hold", facing: -1 }), seedling(1000, 760, 0.5, INK)),
      flatLay(C.sand, C.greenLight, ...[0, 1, 2, 3].map(index => seedling(320 + index * 130, 560, 0.9, INK)), ...[0, 1, 2].map(index => seedling(380 + index * 130, 820, 0.9, INK)),
        ...[0, 1, 2, 3, 4].map(index => stake(900 + index * 40, 860, 380)), jerrycan(1200, 860, 0.9, C.orange)),
      join(outdoor({ top: "#ffe2c4", bottom: "#fff6ea", ground: C.mud, horizon: 600, sun: C.orange }), waves(600, C.waterLight, rand), `<rect x="-10" y="760" width="${W + 20}" height="250" fill="${C.mud}"/>`,
        ...Array.from({ length: 9 }, (_, index) => mangrove(140 + index * 150, 860 + (index % 2) * 40, 1 + (index % 3) * 0.2)), sparkle(760, 300, 1.2)),
    ];
  },
  "bentre-rainwater-jars": rand => [
    join(outdoor({ top: "#ffe0b8", bottom: "#fff6ea", ground: "#b8d79a", horizon: 720, sun: C.orange }), waves(860, "#9fbfc8", rand), house(420, 720, 520, 260, { wall: C.white, roof: C.blueMid }),
      gutter(400, 980, 440), waterJar(1060, 760, 1), palm(220, 760, 1, 10), palm(1350, 760, 0.8, -8), person(780, 760, 0.9, { shirt: C.blue, pants: C.greyDark, skin: C.skinA, pose: "reach", facing: -1 })),
    flatLay(C.bluePale, C.yellowLight, waterJar(460, 820, 1.2), waterJar(800, 820, 1, C.grey), gutter(980, 1260, 400), bucket(1180, 820, 0.9)),
    join(outdoor({ top: "#bcd3ff", bottom: "#eef3ff", ground: "#b8d79a", horizon: 700 }), waves(700, "#9fbfc8", rand), boat(760, 820, 1.2, C.green), waterJar(640, 760, 0.45), waterJar(780, 760, 0.45, C.grey), waterJar(900, 760, 0.45),
      person(560, 760, 0.6, { shirt: C.white, pants: C.blue, skin: C.skinA, cap: C.yellow }), palm(1300, 720, 0.8, 6)),
  ],
  "sumba-school-water": () => [
    join(outdoor({ top: "#a9c4ff", bottom: "#eef3ff", ground: "#d8c39a", hills: "#b9d39c" }), rect(140, 520, 760, 260, C.white), poly([[110, 520], [520, 380], [930, 520]], C.terracotta),
      ...[200, 380, 560, 740].map(x => rect(x, 580, 110, 90, C.bluePale, 6, { sw: 4 })), tankStand(1150, 780, 220), tank(1150, 532, 0.8),
      path("M1150 560L1150 700Q1150 760 1080 760L960 760", "none", { sw: 14 }), tap(940, 880, 1, true), tap(1060, 880, 1, true),
      person(860, 900, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinD, pose: "reach" }), person(1240, 910, 1, { child: true, shirt: C.white, pants: C.red, skin: C.skinD, pose: "wave", facing: -1 })),
    flatLay(C.yellowLight, C.bluePale, tank(400, 860, 1.1), pipeCoil(760, 840, 1.3), solarPanel(1100, 600, 1.1), tap(1020, 860, 1), tap(1160, 860, 1), rect(1220, 760, 60, 100, C.orange, 10)),
    join(outdoor({ top: "#ffe0b8", bottom: "#fff6ea", ground: "#d8c39a", hills: "#c7d9a3", horizon: 640, sun: C.yellow }), path("M-10 1000L-10 760Q500 700 760 600T1510 520L1510 1000Z", "#c9b07f", { sw: 0 }),
      solarPanel(320, 900, 1), rect(420, 820, 120, 80, C.greyDark, 10), ellipse(300, 950, 200, 40, C.water), path("M540 860C800 820 1000 700 1300 560", "none", { sw: 16 }),
      tankStand(1300, 560, 120, 200), tank(1300, 440, 0.5), person(760, 880, 1, { shirt: C.blue, pants: C.greyDark, skin: C.skinD, pose: "wave" })),
  ],
};

export function causeCoverSvgs(slug: string): [string, string, string] {
  const scene = scenes[slug];
  if (!scene) throw new Error(`No cover scene for ${slug}`);
  return scene(seeded(slug)).map(svg) as [string, string, string];
}

export const coverSlugs = () => Object.keys(scenes);
void [ellipse, flip, g, mud, at, rays, vest, kennel];
