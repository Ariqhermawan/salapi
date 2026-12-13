const FONT = '"Outfit Variable", system-ui, sans-serif';
const WIDTH = 350;
const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1920;

export const VAULT_POSTER_HEADING = "What the Disaster Vault does";
// The receipt's three points (Remix hand-heart, team and add icons); the last one is worded for people who see the poster.
export const VAULT_POSTER_POINTS = [
  ["M5.00488 9.00268C5.55717 9.00268 6.00488 9.45039 6.00488 10.0027C7.63965 10.0027 9.14352 10.5631 10.3349 11.5022L12.5049 11.5027C13.837 11.5027 15.0339 12.0815 15.8579 13.0014L19.0049 13.0027C20.9972 13.0027 22.7173 14.1679 23.521 15.8541C21.1562 18.9747 17.3268 21.0027 13.0049 21.0027C10.2142 21.0027 7.85466 20.3994 5.944 19.3447C5.80557 19.7283 5.43727 20.0027 5.00488 20.0027H2.00488C1.4526 20.0027 1.00488 19.555 1.00488 19.0027V10.0027C1.00488 9.45039 1.4526 9.00268 2.00488 9.00268H5.00488ZM6.00589 12.0027L6.00488 17.0238L6.05024 17.0572C7.84406 18.3176 10.183 19.0027 13.0049 19.0027C16.0089 19.0027 18.8035 17.847 20.84 15.8732L20.9729 15.7397L20.8537 15.6393C20.3897 15.2763 19.8205 15.051 19.2099 15.0096L19.0049 15.0027L16.8932 15.0017C16.9663 15.3236 17.0049 15.6586 17.0049 16.0027V17.0027H8.00488V15.0027L14.7949 15.0017L14.7605 14.9232C14.38 14.1296 13.593 13.568 12.6693 13.508L12.5049 13.5027L9.57547 13.5025C8.66823 12.5772 7.40412 12.003 6.00589 12.0027ZM4.00488 11.0027H3.00488V18.0027H4.00488V11.0027ZM13.6513 3.57806L14.0046 3.93183L14.3584 3.57806C15.3347 2.60175 16.9177 2.60175 17.894 3.57806C18.8703 4.55437 18.8703 6.13728 17.894 7.11359L14.0049 11.0027L10.1158 7.11359C9.13948 6.13728 9.13948 4.55437 10.1158 3.57806C11.0921 2.60175 12.675 2.60175 13.6513 3.57806ZM11.53 4.99227C11.3564 5.16584 11.3372 5.43526 11.4714 5.62938L11.5289 5.69831L14.0039 8.17368L16.4798 5.69938C16.6533 5.52581 16.6726 5.25639 16.5376 5.06152L16.4798 4.99227C16.3062 4.81871 16.0368 4.79942 15.8417 4.93457L15.7724 4.99249L14.0033 6.76111L12.236 4.9912L12.1679 4.93442C11.973 4.79942 11.7036 4.81871 11.53 4.99227Z", "1% of every cause donation lands here once it is paid out."],
  ["M12 11C14.7614 11 17 13.2386 17 16V22H15V16C15 14.4023 13.7511 13.0963 12.1763 13.0051L12 13C10.4023 13 9.09634 14.2489 9.00509 15.8237L9 16V22H7V16C7 13.2386 9.23858 11 12 11ZM5.5 14C5.77885 14 6.05009 14.0326 6.3101 14.0942C6.14202 14.594 6.03873 15.122 6.00896 15.6693L6 16L6.0007 16.0856C5.88757 16.0456 5.76821 16.0187 5.64446 16.0069L5.5 16C4.7203 16 4.07955 16.5949 4.00687 17.3555L4 17.5V22H2V17.5C2 15.567 3.567 14 5.5 14ZM18.5 14C20.433 14 22 15.567 22 17.5V22H20V17.5C20 16.7203 19.4051 16.0796 18.6445 16.0069L18.5 16C18.3248 16 18.1566 16.03 18.0003 16.0852L18 16C18 15.3343 17.8916 14.694 17.6915 14.0956C17.9499 14.0326 18.2211 14 18.5 14ZM5.5 8C6.88071 8 8 9.11929 8 10.5C8 11.8807 6.88071 13 5.5 13C4.11929 13 3 11.8807 3 10.5C3 9.11929 4.11929 8 5.5 8ZM18.5 8C19.8807 8 21 9.11929 21 10.5C21 11.8807 19.8807 13 18.5 13C17.1193 13 16 11.8807 16 10.5C16 9.11929 17.1193 8 18.5 8ZM5.5 10C5.22386 10 5 10.2239 5 10.5C5 10.7761 5.22386 11 5.5 11C5.77614 11 6 10.7761 6 10.5C6 10.2239 5.77614 10 5.5 10ZM18.5 10C18.2239 10 18 10.2239 18 10.5C18 10.7761 18.2239 11 18.5 11C18.7761 11 19 10.7761 19 10.5C19 10.2239 18.7761 10 18.5 10ZM12 2C14.2091 2 16 3.79086 16 6C16 8.20914 14.2091 10 12 10C9.79086 10 8 8.20914 8 6C8 3.79086 9.79086 2 12 2ZM12 4C10.8954 4 10 4.89543 10 6C10 7.10457 10.8954 8 12 8C13.1046 8 14 7.10457 14 6C14 4.89543 13.1046 4 12 4Z", "When a disaster hits, 20% of the vault goes to two aid groups there, half each."],
  ["M11 11V5H13V11H19V13H13V19H11V13H5V11H11Z", "Anyone can give on salapi.app, or donate straight to a disaster."],
] as const;
const POINT = { padX: 16, icon: 24, gap: 10, line: 16, rowGap: 10 };

function wrap(context: CanvasRenderingContext2D, text: string, max: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > max) { lines.push(line); line = word; } else line = next;
  }
  return [...lines, line];
}

async function load(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

export async function drawVaultGiftPoster(amount: string, layout: "compact" | "story", preview = false): Promise<Blob | null> {
  const [stage, mark, pattern] = await Promise.all([
    load("/illustrations/disaster-vault-gift-stage.webp"),
    load("/salapi-mark-prototype.svg"),
    load("/illustrations/home-card-pattern.png"),
    document.fonts.ready,
  ]);
  const story = layout === "story";
  const height = story ? WIDTH * OUTPUT_HEIGHT / OUTPUT_WIDTH : 321;
  const inset = story ? 28 : 8;
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_WIDTH;
  canvas.height = story ? OUTPUT_HEIGHT : Math.round(height * OUTPUT_WIDTH / WIDTH);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.scale(OUTPUT_WIDTH / WIDTH, OUTPUT_WIDTH / WIDTH);
  // The story poster also says what the vault is: a divider, a heading and three points under the amount.
  context.font = `400 12.5px ${FONT}`;
  const pointX = inset + POINT.padX;
  const points = story ? VAULT_POSTER_POINTS.map(([icon, text]) =>
    ({ icon, lines: wrap(context, text, WIDTH - 2 * pointX - POINT.icon - POINT.gap) })) : [];
  const rowsHeight = points.reduce((sum, point) => sum + Math.max(POINT.icon, point.lines.length * POINT.line) + POINT.rowGap, -POINT.rowGap);
  const stageHeight = story ? 212 : 192;
  const bodyHeight = stageHeight + 125 + (story ? 14 + 1 + 14 + 18 + 10 + rowsHeight + 15 : 0);
  const top = story ? (height - bodyHeight - 48) / 2 : 8;
  const pictureTop = top + (story ? 48 : 0);
  const background = context.createLinearGradient(0, 0, WIDTH, height);
  background.addColorStop(0, "#335cff");
  background.addColorStop(1, "#203eaf");
  context.fillStyle = background;
  context.fillRect(0, 0, WIDTH, height);
  context.globalAlpha = story ? 1 : 0.22;
  context.drawImage(pattern, 0, 0, WIDTH, height);
  context.globalAlpha = 1;

  context.save();
  if (story) {
    context.beginPath();
    context.roundRect(inset, pictureTop, WIDTH - inset * 2, bodyHeight, 16);
    context.fillStyle = "#fff";
    context.shadowColor = "#0e121b40";
    context.shadowBlur = 48;
    context.shadowOffsetY = 18;
    context.fill();
    context.shadowColor = "transparent";
    context.beginPath();
    context.roundRect(inset, pictureTop, WIDTH - inset * 2, stageHeight, [16, 16, 0, 0]);
    context.clip();
  }
  // The prototype's drawn stage is a still with 50 units beside the art and 60 above it.
  const drawWidth = Math.max(WIDTH - inset * 2, stageHeight * 1.5);
  const scale = drawWidth / 356;
  context.drawImage(stage, (WIDTH - drawWidth) / 2 - 50 * scale,
    pictureTop + (stageHeight - drawWidth / 1.5) / 2 - 60 * scale, 456 * scale, 403 * scale);
  context.restore();

  context.textBaseline = "top";
  context.font = `600 16px ${FONT}`;
  context.fillStyle = "#fff";
  const brandX = story ? (WIDTH - 30 - context.measureText("Salapi").width) / 2 : 18;
  const brandY = story ? top : top + 10;
  context.drawImage(mark, brandX, brandY, 24, 24);
  context.fillText("Salapi", brandX + 30, brandY + 2);

  const y = pictureTop + stageHeight + 16;
  context.textAlign = "center";
  context.fillStyle = story ? "#0e121b" : "#fff";
  context.font = `600 30px ${FONT}`;
  context.fillText(`I gave ${amount}`, WIDTH / 2, y, WIDTH - 2 * inset - 20);
  context.font = `500 19px ${FONT}`;
  context.fillText("to the Disaster Vault", WIDTH / 2, y + 37);
  context.font = `400 14px ${FONT}`;
  context.fillStyle = story ? "#525866" : "#fff";
  context.fillText("Community disaster relief", WIDTH / 2, y + 70);
  context.font = `500 12px ${FONT}`;
  context.fillText(preview ? "Example contribution" : "Stellar Testnet", WIDTH / 2, y + 90);

  if (story) {
    let pointY = y + 120;
    context.fillStyle = "#ebebeb";
    context.fillRect(pointX, pointY, WIDTH - 2 * pointX, 1);
    pointY += 15;
    context.textAlign = "left";
    context.fillStyle = "#0e121b";
    context.font = `600 13px ${FONT}`;
    context.fillText(VAULT_POSTER_HEADING, pointX, pointY + 2);
    pointY += 28;
    context.font = `400 12.5px ${FONT}`;
    for (const point of points) {
      context.beginPath();
      context.arc(pointX + POINT.icon / 2, pointY + POINT.icon / 2, POINT.icon / 2, 0, Math.PI * 2);
      context.fillStyle = "#476cff1a";
      context.fill();
      context.save();
      context.translate(pointX + 5, pointY + 5);
      context.scale(14 / 24, 14 / 24);
      context.fillStyle = "#335cff";
      context.fill(new Path2D(point.icon));
      context.restore();
      context.fillStyle = "#525866";
      const textY = pointY + (point.lines.length === 1 ? 4 : 0);
      point.lines.forEach((line, index) => context.fillText(line, pointX + POINT.icon + POINT.gap, textY + index * POINT.line));
      pointY += Math.max(POINT.icon, point.lines.length * POINT.line) + POINT.rowGap;
    }
  }
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
