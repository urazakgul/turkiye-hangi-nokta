// Certificate: drawn on a canvas and downloaded as PNG. Texts and values come from the caller.
// The layout is designed on a 1754×1240 grid and scaled to the output size from game.config.json.
const DESIGN_W = 1754, DESIGN_H = 1240;

// ---- Document number ----
// SHA-256(country | name | round scores (3 decimals) | end time) -> first 60 bits -> Crockford base32 (12 chars).
// Format: TR-20261204-7K2M-9QXD-3FWA (country code - date - 12-char digest).
// It is a checksum: it shows whether the results were edited afterwards, but without a server or secret
// it cannot prove the certificate came from the game.
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export async function certificateId({ country, name, scores, date }) {
  const text = [country, name, scores.map(s => s.toFixed(3)).join(","), date.toISOString()].join("|");
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let bits = "";
  for (let i = 0; i < 8; i++) bits += bytes[i].toString(2).padStart(8, "0");
  let code = "";
  for (let i = 0; i < 12; i++) code += B32[parseInt(bits.slice(i * 5, i * 5 + 5), 2)];
  const ymd = date.toISOString().slice(0, 10).replace(/-/g, "");
  return `${country}-${ymd}-${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`;
}

const SERIF = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const C = { ink: "#14213d", sub: "#5b6475", faint: "#9aa3b2", rule: "#d5d9e0", blue: "#257de0", navy: "#14213d", orange: "#f47230", paper: "#ffffff" };

export function drawCertificate(canvas, c) {
  canvas.width = c.width; canvas.height = c.height;
  const g = canvas.getContext("2d");
  g.scale(c.width / DESIGN_W, c.height / DESIGN_H);
  const W = DESIGN_W, H = DESIGN_H, cx = W / 2;
  const font = (px, w = 400, fam = SANS, style = "") => `${style} ${w} ${px}px ${fam}`.trim();
  // letter spacing also trails the last glyph, so the text is shifted right by half of it to stay centered
  const spaced = (px, fn) => { if ("letterSpacing" in g) g.letterSpacing = px + "px"; fn(px / 2); if ("letterSpacing" in g) g.letterSpacing = "0px"; };
  const line = (x1, y1, x2, y2, col, w = 2) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };

  g.fillStyle = C.paper; g.fillRect(0, 0, W, H);

  // Frame: thick outer line, thin inner line, corner ornaments
  g.strokeStyle = C.navy; g.lineWidth = 10; g.strokeRect(38, 38, W - 76, H - 76);
  g.strokeStyle = C.blue; g.lineWidth = 2; g.strokeRect(62, 62, W - 124, H - 124);
  g.strokeStyle = C.rule; g.lineWidth = 1.5; g.strokeRect(74, 74, W - 148, H - 148);
  const corner = (x, y, sx, sy) => {
    g.save(); g.translate(x, y); g.scale(sx, sy);
    g.strokeStyle = C.blue; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, 44, 0, Math.PI / 2); g.stroke();
    g.beginPath(); g.arc(0, 0, 28, 0, Math.PI / 2); g.stroke();
    g.fillStyle = C.orange; g.beginPath(); g.arc(14, 14, 5, 0, Math.PI * 2); g.fill();
    g.restore();
  };
  corner(74, 74, 1, 1); corner(W - 74, 74, -1, 1); corner(74, H - 74, 1, -1); corner(W - 74, H - 74, -1, -1);

  // Emblem: scatter plot badge
  const ey = 178, er = 56;
  g.fillStyle = C.paper; g.beginPath(); g.arc(cx, ey, er, 0, Math.PI * 2); g.fill();
  g.strokeStyle = C.navy; g.lineWidth = 5; g.beginPath(); g.arc(cx, ey, er, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = C.blue; g.lineWidth = 2; g.beginPath(); g.arc(cx, ey, er - 9, 0, Math.PI * 2); g.stroke();
  line(cx - 26, ey + 24, cx + 28, ey + 24, C.sub, 3); line(cx - 26, ey - 28, cx - 26, ey + 24, C.sub, 3);
  g.fillStyle = C.blue;
  for (const [dx, dy] of [[-12, 12], [-2, 2], [12, 10], [0, 16]]) { g.beginPath(); g.arc(cx + dx, ey + dy, 5, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = C.orange; g.beginPath(); g.arc(cx + 16, ey - 14, 7.5, 0, Math.PI * 2); g.fill();

  g.textAlign = "center";
  g.fillStyle = C.sub; g.font = font(24, 600);
  spaced(7, dx => g.fillText(c.kicker.toLocaleUpperCase(c.locale), cx + dx, 296));
  g.fillStyle = C.navy; g.font = font(84, 700, SERIF);
  g.fillText(c.title, cx, 392);
  line(cx - 330, 432, cx - 22, 432, C.blue, 2); line(cx + 22, 432, cx + 330, 432, C.blue, 2);
  g.fillStyle = C.orange; g.save(); g.translate(cx, 432); g.rotate(Math.PI / 4); g.fillRect(-8, -8, 16, 16); g.restore();

  g.fillStyle = C.sub; g.font = font(38, 400, SERIF, "italic");
  g.fillText(c.lead, cx, 500);
  // Name (shrinks when long)
  let namePx = 92; g.font = font(namePx, 700, SERIF);
  const maxNameW = W - 420;
  while (g.measureText(c.name).width > maxNameW && namePx > 40) { namePx -= 2; g.font = font(namePx, 700, SERIF); }
  g.fillStyle = c.nameIsPlaceholder ? C.faint : C.ink;
  g.fillText(c.name, cx, 590);
  g.fillStyle = C.sub; g.font = font(38, 400, SERIF, "italic");
  g.fillText(c.body, cx, 684);

  // Summary figures in equal columns
  const left = 200, right = W - 200, top = 734, hgt = 160;
  line(left, top, right, top, C.rule, 1.5); line(left, top + hgt, right, top + hgt, C.rule, 1.5);
  const colW = (right - left) / c.stats.length;
  c.stats.forEach((s, i) => {
    const x = left + colW * (i + 0.5);
    g.fillStyle = C.navy; g.font = font(76, 700, SERIF); g.fillText(s.value, x, top + 88);
    g.fillStyle = C.sub; g.font = font(26, 500); g.fillText(s.label, x, top + 130);
  });

  // Tier block
  g.textAlign = "center";
  g.fillStyle = C.orange; g.font = font(24, 700);
  spaced(6, dx => g.fillText("UNVAN", cx + dx, top + hgt + 40));
  g.fillStyle = C.navy; g.font = font(58, 700, SERIF);
  g.fillText(c.tierName, cx, top + hgt + 98);
  g.fillStyle = C.sub; g.font = font(26, 400, SERIF, "italic");
  g.fillText(c.tierLine, cx, top + hgt + 140);

  // Footer: date, issuer, document number
  line(left, 1082, right, 1082, C.rule, 1.5);
  g.fillStyle = C.sub; g.font = font(22, 500);
  g.textAlign = "left"; g.fillText(c.dateText, left, 1118);
  g.textAlign = "center"; g.fillText(c.issuer, cx, 1118);
  g.textAlign = "right"; g.fillText(`${c.idLabel}: ${c.id}`, right, 1118);
  g.fillStyle = C.faint; g.font = font(17);
  g.textAlign = "center"; g.fillText(c.note, cx, 1148);
}
