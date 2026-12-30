// Génère les PNG / ICO de la marque (charte graphique 2026) à partir des SVG de public/brand/. Usage : node scripts/make-brand.cjs
// Sources : icone.svg (tuile verte, favicon), icone-application.svg (carré vert plein + tuile crème : application, maskable, Windows), logo-horizontal.svg (partage).
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const pub = path.join(__dirname, "..", "public"), brand = path.join(pub, "brand");
(async () => {
  const b = await chromium.launch(); const render = async (svgFile, w, h, out, transparent) => {
    const p = await b.newPage({ viewport: { width: w, height: h } }); const svg = fs.readFileSync(path.join(brand, svgFile), "utf8");
    await p.setContent(`<body style="margin:0;background:transparent"><div style="width:${w}px;height:${h}px">${svg.replace(/width="\d+" height="\d+"/, `width="${w}" height="${h}"`)}</div></body>`);
    fs.writeFileSync(out, await p.screenshot({ omitBackground: !!transparent })); await p.close();
  };
  await render("icone-application.svg", 192, 192, path.join(pub, "icon-192.png")); await render("icone-application.svg", 512, 512, path.join(pub, "icon-512.png"));
  await render("icone-application.svg", 512, 512, path.join(pub, "icon-maskable-512.png")); await render("icone-application.svg", 180, 180, path.join(pub, "apple-touch-icon.png"));
  await render("icone-application.svg", 512, 512, path.join(__dirname, "..", "desktop", "build", "icon.png"));
  await render("icone.svg", 32, 32, path.join(pub, "favicon-32.png"), true); await render("icone.svg", 48, 48, path.join(pub, "favicon-48.png"), true);
  await render("logo-horizontal.svg", 1200, 276, path.join(pub, "logo.png"));
  const imgs = [["favicon-32.png", 32], ["favicon-48.png", 48]].map(([f, s]) => [fs.readFileSync(path.join(pub, f)), s]);
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4); let off = 6 + 16 * imgs.length; const dir = [], data = [];
  for (const [buf, s] of imgs) { const d = Buffer.alloc(16); d[0] = s; d[1] = s; d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6); d.writeUInt32LE(buf.length, 8); d.writeUInt32LE(off, 12); off += buf.length; dir.push(d); data.push(buf); }
  fs.writeFileSync(path.join(pub, "favicon.ico"), Buffer.concat([head, ...dir, ...data])); await b.close(); console.log("marque générée");
})();
