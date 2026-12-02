const FONT = '"Outfit Variable", system-ui, sans-serif';
const WIDTH = 350;
const OUTPUT_WIDTH = 1080;
const OUTPUT_HEIGHT = 1920;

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
  const stageHeight = story ? 240 : 192;
  const bodyHeight = stageHeight + 125;
  const top = story ? (height - bodyHeight - 48) / 2 : 8;
  const pictureTop = top + (story ? 48 : 0);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_WIDTH;
  canvas.height = story ? OUTPUT_HEIGHT : Math.round(height * OUTPUT_WIDTH / WIDTH);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.scale(OUTPUT_WIDTH / WIDTH, OUTPUT_WIDTH / WIDTH);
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
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
