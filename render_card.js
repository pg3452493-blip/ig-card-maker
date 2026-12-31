const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");

const TOTAL_TEMPLATES = 14;
const NEW_LOGO_URL =
  "https://ccnlogic.com/wp-content/uploads/2026/12/cropped-WhatsApp-Image-2026-12-16-at-12.11.40-AM-1.jpeg";

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function findLogoPath(folderPath) {
  const candidates = [
    "ccn-logo",
    "ccn-logo.jpg",
    "ccn-logo.jpeg",
    "ccn-logo.png",
    "ccn-logo.webp",
    "ccn-logo.jpg.jpeg",
    "ccn-logo.jpeg.jpg"
  ];

  for (const name of candidates) {
    const fullPath = path.join(folderPath, name);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }
  return null;
}

function resolveTemplateId(explicitId) {
  const envVal = explicitId ?? process.env.TEMPLATE_ID ?? process.env.TEMPLATE_INDEX;
  if (envVal !== undefined && String(envVal).trim() !== "") {
    const num = Number(envVal);
    if (!Number.isNaN(num)) {
      return ((((Math.floor(num) - 1) % TOTAL_TEMPLATES) + TOTAL_TEMPLATES) % TOTAL_TEMPLATES) + 1;
    }
  }

  const seed = Number(process.env.GITHUB_RUN_NUMBER) || Math.floor(Date.now() / 1000);
  return (seed % TOTAL_TEMPLATES) + 1;
}

async function generateCard({ imageUrl, heading, quote, outputPath, templateId }) {
  const templatePath = path.join(__dirname, "card.html");
  const logoPath = findLogoPath(__dirname);
  let fallbackLogoUrl = "";

  if (logoPath) {
    const ext = path.extname(logoPath).toLowerCase().replace(".", "");
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    const base64 = fs.readFileSync(logoPath).toString("base64");
    fallbackLogoUrl = `data:${mime};base64,${base64}`;
  }

  const logoUrl = NEW_LOGO_URL || fallbackLogoUrl;
  const chosenTemplateId = resolveTemplateId(templateId);
  const safeImageUrl = (imageUrl && imageUrl.trim()) || logoUrl;
  const safeHeading = (heading && heading.trim()) || "क्रिकेट अपडेट";
  const safeQuote = (quote && quote.trim()) || "ताज़ा मैच हाइलाइट्स और बड़ी खबरें।";

  console.log("Inputs received:", {
    templateId: chosenTemplateId,
    imageUrl: safeImageUrl.startsWith("data:") ? "[base64-fallback]" : safeImageUrl,
    heading: safeHeading,
    quote: safeQuote
  });

  let html = fs.readFileSync(templatePath, "utf8");

  html = html
    .replace(/\{\{template_id\}\}/g, String(chosenTemplateId))
    .replace(/\{\{image_url\}\}/g, escapeHtml(safeImageUrl))
    .replace(/\{\{logo_url\}\}/g, escapeHtml(logoUrl))
    .replace(/\{\{heading\}\}/g, escapeHtml(safeHeading).replace(/\n/g, "<br>"))
    .replace(/\{\{quote\}\}/g, escapeHtml(safeQuote).replace(/\n/g, "<br>"));

  const onerrorSrc = fallbackLogoUrl || NEW_LOGO_URL;
  if (onerrorSrc) {
    html = html.replace(
      /<img\b([^>]*?)>/gi,
      (match, attrs) => {
        if (/onerror=/i.test(attrs)) return match;
        return `<img${attrs} onerror="this.onerror=null;this.src='${onerrorSrc}';">`;
      }
    );
  }

  const browser = await puppeteer.launch({
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
  });

  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    );
    await page.setViewport({ width: 1080, height: 1350, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "domcontentloaded", timeout: 60000 });

    await page.evaluate(async () => {
      const fontsReady = document.fonts && document.fonts.ready
        ? document.fonts.ready
        : Promise.resolve();

      const imgs = Array.from(document.querySelectorAll("img"));
      const imgsReady = Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((res) => {
                img.addEventListener("load", res, { once: true });
                img.addEventListener("error", res, { once: true });
              })
        )
      );

      await Promise.race([
        Promise.all([fontsReady, imgsReady]),
        new Promise((res) => setTimeout(res, 10000))
      ]);
    });

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    await page.screenshot({ path: outputPath, type: "png" });
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  const [, , imageUrl, heading, quote, templateIdArg] = process.argv;
  generateCard({
    imageUrl,
    heading,
    quote,
    templateId: templateIdArg,
    outputPath: path.join(__dirname, "output", "ig_card.png")
  })
    .then(() => console.log("Card generated successfully"))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { generateCard };
