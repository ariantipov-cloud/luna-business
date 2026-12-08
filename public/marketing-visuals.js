const PALETTES = Object.freeze({
  warm: { background: "#f5efe6", card: "#fffaf2", ink: "#27352e", accent: "#9c563d", soft: "#ead8c8" },
  minimal: { background: "#f1f3f2", card: "#ffffff", ink: "#202b2a", accent: "#326b62", soft: "#dce9e5" },
  bold: { background: "#202736", card: "#2d3748", ink: "#fff8ed", accent: "#f0b35b", soft: "#465064" }
});

function safeText(value, maximumLength) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, maximumLength);
}

export function createMarketingCardModel(brief, serviceIndex = 0, palette = "warm") {
  if (!brief || typeof brief !== "object" || !Array.isArray(brief.services)) return undefined;
  if (!Number.isInteger(serviceIndex) || serviceIndex < 0 || serviceIndex >= brief.services.length) return undefined;
  const service = brief.services[serviceIndex];
  if (!service || typeof service !== "object") return undefined;

  const businessName = safeText(brief.businessName, 64);
  const serviceTitle = safeText(service.title, 86);
  const price = safeText(service.price, 40);
  if (!businessName || !serviceTitle || !price) return undefined;

  const discountPercent = Number.isInteger(service.discountPercent) && service.discountPercent >= 1 && service.discountPercent <= 99
    ? service.discountPercent
    : undefined;
  const discountedPrice = discountPercent === undefined ? "" : safeText(service.discountedPrice, 40);
  return Object.freeze({
    businessName,
    serviceTitle,
    price,
    ...(discountPercent === undefined || !discountedPrice ? {} : { discountPercent, discountedPrice }),
    palette: Object.hasOwn(PALETTES, palette) ? palette : "warm"
  });
}

function wrappedLines(context, text, maxWidth, maxLines) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const visible = lines.slice(0, maxLines);
  let last = visible[maxLines - 1];
  while (last && context.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
  visible[maxLines - 1] = `${last}…`;
  return visible;
}

function drawWrappedText(context, text, x, y, maxWidth, lineHeight, maxLines) {
  const lines = wrappedLines(context, text, maxWidth, maxLines);
  lines.forEach((line, index) => context.fillText(line, x, y + index * lineHeight, maxWidth));
  return y + lines.length * lineHeight;
}

export function drawMarketingCard(context, model) {
  if (!context || !model || !Object.hasOwn(PALETTES, model.palette)) return false;
  const colors = PALETTES[model.palette];
  context.clearRect(0, 0, 1080, 1080);
  context.fillStyle = colors.background;
  context.fillRect(0, 0, 1080, 1080);
  context.fillStyle = colors.soft;
  context.beginPath();
  context.arc(1030, 90, 205, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = colors.card;
  context.fillRect(70, 70, 940, 940);
  context.fillStyle = colors.accent;
  context.fillRect(70, 70, 14, 940);

  const left = 135;
  const width = 800;
  context.fillStyle = colors.accent;
  context.font = "700 26px system-ui, sans-serif";
  drawWrappedText(context, model.businessName, left, 190, width, 36, 2);

  context.fillStyle = colors.ink;
  context.font = "700 66px system-ui, sans-serif";
  drawWrappedText(context, model.serviceTitle, left, 360, width, 78, 3);

  context.fillStyle = colors.soft;
  context.fillRect(left, 635, width, 2);
  if (model.discountPercent && model.discountedPrice) {
    context.fillStyle = colors.accent;
    context.font = "700 25px system-ui, sans-serif";
    context.fillText(`${model.discountPercent}% offer`, left, 710, width);
    context.fillStyle = colors.ink;
    context.font = "500 32px system-ui, sans-serif";
    context.fillText(model.price, left, 770, width);
    context.font = "700 58px system-ui, sans-serif";
    context.fillText(model.discountedPrice, left, 850, width);
  } else {
    context.fillStyle = colors.accent;
    context.font = "700 25px system-ui, sans-serif";
    context.fillText("SERVICE", left, 710, width);
    context.fillStyle = colors.ink;
    context.font = "700 58px system-ui, sans-serif";
    context.fillText(model.price, left, 805, width);
  }

  context.fillStyle = colors.ink;
  context.font = "600 27px system-ui, sans-serif";
  context.fillText("Ask about current availability", left, 925, width);
  context.fillStyle = colors.accent;
  context.font = "400 18px system-ui, sans-serif";
  context.fillText("Confirm current price and availability before booking", left, 963, width);
  return true;
}

export const MARKETING_CARD_PALETTES = Object.freeze([
  { value: "warm", label: "Warm" },
  { value: "minimal", label: "Minimal" },
  { value: "bold", label: "Bold" }
]);
