import type { AdminStudent } from "../types";

interface PosterTheme {
  label: string;
  bgStart: string;
  bgEnd: string;
  accent: string;
  accentSoft: string;
  badgeText: string;
  motif: "neural" | "circuit" | "hex" | "cloud" | "code";
}

const THEME_PRESETS: Array<{ keywords: string[]; theme: PosterTheme }> = [
  {
    keywords: ["ai/ml", "ml", "pytorch", "tensorflow", "nlp", "llm", "computer vision"],
    theme: {
      label: "AI & MACHINE LEARNING",
      bgStart: "#0B081A",
      bgEnd: "#1D1147",
      accent: "#A855F7",
      accentSoft: "rgba(168, 85, 247, 0.18)",
      badgeText: "#E9D5FF",
      motif: "neural",
    },
  },
  {
    keywords: ["data science", "pandas", "scikit-learn", "power bi", "tableau"],
    theme: {
      label: "DATA SCIENCE & ANALYTICS",
      bgStart: "#061523",
      bgEnd: "#0E334D",
      accent: "#06B6D4",
      accentSoft: "rgba(6, 182, 212, 0.18)",
      badgeText: "#CFFAFE",
      motif: "neural",
    },
  },
  {
    keywords: ["cybersecurity", "security", "penetration"],
    theme: {
      label: "CYBERSECURITY",
      bgStart: "#061712",
      bgEnd: "#0B2E22",
      accent: "#10B981",
      accentSoft: "rgba(16, 185, 129, 0.18)",
      badgeText: "#D1FAE5",
      motif: "hex",
    },
  },
  {
    keywords: ["cloud", "devops", "aws", "kubernetes", "docker", "terraform", "ci/cd"],
    theme: {
      label: "CLOUD & DEVOPS",
      bgStart: "#091326",
      bgEnd: "#122B54",
      accent: "#38BDF8",
      accentSoft: "rgba(56, 189, 248, 0.18)",
      badgeText: "#E0F2FE",
      motif: "cloud",
    },
  },
  {
    keywords: ["embedded", "iot", "c++", "firmware"],
    theme: {
      label: "EMBEDDED & IOT SYSTEMS",
      bgStart: "#181006",
      bgEnd: "#382108",
      accent: "#F59E0B",
      accentSoft: "rgba(245, 158, 11, 0.18)",
      badgeText: "#FEF3C7",
      motif: "circuit",
    },
  },
  {
    keywords: ["full stack", "frontend", "backend", "react", "next.js", "node.js", "mobile", "flutter", "ui/ux"],
    theme: {
      label: "SOFTWARE ENGINEERING",
      bgStart: "#120911",
      bgEnd: "#2B1020",
      accent: "#FB7185",
      accentSoft: "rgba(251, 113, 133, 0.18)",
      badgeText: "#FFE4E6",
      motif: "code",
    },
  },
];

const DEFAULT_THEME: PosterTheme = {
  label: "CAMPUS TALENT SPOTLIGHT",
  bgStart: "#0A0D18",
  bgEnd: "#19223B",
  accent: "#3B82F6",
  accentSoft: "rgba(59, 130, 246, 0.18)",
  badgeText: "#DBEAFE",
  motif: "code",
};

function resolveTheme(skills: string[]): PosterTheme {
  const joined = skills.map((s) => s.toLowerCase()).join(" ");
  for (const entry of THEME_PRESETS) {
    if (entry.keywords.some((kw) => joined.includes(kw))) {
      return entry.theme;
    }
  }
  return DEFAULT_THEME;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function drawMotifBackground(ctx: CanvasRenderingContext2D, theme: PosterTheme, w: number, h: number) {
  ctx.save();
  ctx.strokeStyle = theme.accent;
  ctx.fillStyle = theme.accent;

  if (theme.motif === "neural") {
    const nodes = [
      [140, 240], [320, 170], [220, 420], [880, 220], [970, 380],
      [780, 340], [160, 1080], [340, 1210], [860, 1120], [960, 960],
    ];
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 2;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const dx = nodes[i][0] - nodes[j][0];
        const dy = nodes[i][1] - nodes[j][1];
        if (Math.hypot(dx, dy) < 280) {
          ctx.beginPath();
          ctx.moveTo(nodes[i][0], nodes[i][1]);
          ctx.lineTo(nodes[j][0], nodes[j][1]);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 0.25;
    for (const [nx, ny] of nodes) {
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (theme.motif === "circuit") {
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 2.5;
    const traces = [
      [[0, 260], [180, 260], [230, 310], [360, 310]],
      [[1080, 220], [900, 220], [840, 280], [720, 280]],
      [[0, 1120], [200, 1120], [250, 1060], [380, 1060]],
      [[1080, 1180], [880, 1180], [820, 1120], [700, 1120]],
    ];
    for (const trace of traces) {
      ctx.beginPath();
      trace.forEach(([px, py], idx) => (idx === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
      ctx.stroke();
      const [lx, ly] = trace[trace.length - 1];
      ctx.beginPath();
      ctx.arc(lx, ly, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (theme.motif === "hex") {
    ctx.globalAlpha = 0.1;
    ctx.lineWidth = 2;
    const size = 46;
    for (let row = 0; row < 16; row++) {
      for (let col = 0; col < 14; col++) {
        const cx = col * size * 1.7 + (row % 2 ? size * 0.85 : 0);
        const cy = row * size * 1.5;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const angle = (Math.PI / 3) * k + Math.PI / 6;
          const vx = cx + size * 0.55 * Math.cos(angle);
          const vy = cy + size * 0.55 * Math.sin(angle);
          if (k === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (theme.motif === "cloud") {
    ctx.globalAlpha = 0.12;
    ctx.lineWidth = 2;
    for (const [cx, cy, r] of [[180, 250, 90], [910, 290, 110], [200, 1140, 95], [890, 1120, 100]]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else {
    // Subtle developer grid + code brackets
    ctx.globalAlpha = 0.08;
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.12;
    ctx.font = "900 180px monospace";
    ctx.fillText("</>", 730, 310);
    ctx.fillText("{ }", 60, 1240);
  }
  ctx.restore();
}

async function loadAvatarImage(avatarUrl?: string): Promise<HTMLImageElement | null> {
  if (!avatarUrl) return null;
  try {
    const res = await fetch(avatarUrl, { credentials: "same-origin" });
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = objectUrl;
    });
  } catch {
    return null;
  }
}

export async function generateAndDownloadStudentCard(student: AdminStudent): Promise<void> {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const skills = student.specializations || [];
  const theme = resolveTheme(skills);

  // 1. Background gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, theme.bgStart);
  grad.addColorStop(1, theme.bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Ambient glow
  const glow = ctx.createRadialGradient(W / 2, 430, 40, W / 2, 430, 460);
  glow.addColorStop(0, theme.accentSoft);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 2. Skill-based motif artwork
  drawMotifBackground(ctx, theme, W, H);

  // 3. Outer border frame
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 40, 40, W - 80, H - 80, 42);
  ctx.stroke();

  // 4. Header row (SECE / Placely + Domain tag)
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 32px Inter, system-ui, sans-serif";
  ctx.fillText("PLACELY • SECE", 86, 114);

  ctx.font = "800 20px Inter, system-ui, sans-serif";
  const tagWidth = ctx.measureText(theme.label).width + 44;
  ctx.fillStyle = theme.accentSoft;
  drawRoundedRect(ctx, W - 86 - tagWidth, 80, tagWidth, 46, 23);
  ctx.fill();
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = theme.badgeText;
  ctx.fillText(theme.label, W - 86 - tagWidth + 22, 110);

  // 5. Profile Photo Spotlight
  const cx = W / 2;
  const cy = 360;
  const radius = 155;

  // Accent ring
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 12, 0, Math.PI * 2);
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  const avatarImg = await loadAvatarImage(student.avatar_url);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (avatarImg) {
    const scale = Math.max((radius * 2) / avatarImg.width, (radius * 2) / avatarImg.height);
    const dw = avatarImg.width * scale;
    const dh = avatarImg.height * scale;
    ctx.drawImage(avatarImg, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    const initials = student.name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0].toUpperCase())
      .join("");
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 104px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initials || "S", cx, cy + 4);
  }
  ctx.restore();

  // 6. Placement Status Ribbon
  const isPlaced = student.status === "Placed";
  const statusLabel = isPlaced
    ? `PLACED${student.company && student.company !== "N/A" ? ` @ ${student.company.toUpperCase()}` : ""}${student.package_ctc ? ` • ${student.package_ctc} LPA` : ""}`
    : "PLACEMENT READY";
  ctx.font = "900 22px Inter, system-ui, sans-serif";
  const pillW = Math.min(W - 160, ctx.measureText(statusLabel).width + 56);
  ctx.fillStyle = isPlaced ? "#10B981" : theme.accent;
  drawRoundedRect(ctx, cx - pillW / 2, 545, pillW, 48, 24);
  ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.fillText(statusLabel, cx, 577);

  // 7. Student Name & Academic Info
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 56px Inter, system-ui, sans-serif";
  ctx.fillText(student.name, cx, 665, W - 140);

  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = "700 26px Inter, system-ui, sans-serif";
  const deptLine = `${student.dept}${student.section ? ` • ${student.section}` : ""}  |  ${student.year}`;
  ctx.fillText(deptLine, cx, 715, W - 140);

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "700 22px monospace";
  const idLine = `REG: ${student.regNo}${student.rollNo ? `   •   ROLL: ${student.rollNo}` : ""}`;
  ctx.fillText(idLine, cx, 758, W - 140);

  // 8. Stats Cards (CGPA, LeetCode, Arrears)
  const cardY = 805;
  const cardW = 280;
  const cardH = 128;
  const gap = 34;
  const startX = cx - (cardW * 3 + gap * 2) / 2;

  const stats = [
    { label: "CURRENT CGPA", value: Number(student.cgpa || 0).toFixed(2) },
    { label: "LEETCODE SOLVED", value: String(student.leetcode || 0) },
    { label: "ACTIVE ARREARS", value: String(student.active_arrears ?? 0) },
  ];

  stats.forEach((stat, idx) => {
    const x = startX + idx * (cardW + gap);
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    drawRoundedRect(ctx, x, cardY, cardW, cardH, 24);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.12)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = "800 18px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(stat.label, x + cardW / 2, cardY + 42);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "900 44px Inter, system-ui, sans-serif";
    ctx.fillText(stat.value, x + cardW / 2, cardY + 96);
  });

  // 9. Skills Section
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "800 20px Inter, system-ui, sans-serif";
  ctx.fillText("CORE TECHNICAL SKILLS", cx, 995);

  const displaySkills = skills.slice(0, 8);
  if (displaySkills.length === 0) {
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.font = "600 22px Inter, system-ui, sans-serif";
    ctx.fillText("Profile skills pending update", cx, 1055);
  } else {
    ctx.font = "800 22px Inter, system-ui, sans-serif";
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let rowWidth = 0;
    const maxRowW = W - 180;

    for (const sk of displaySkills) {
      const wChip = ctx.measureText(sk).width + 44;
      if (currentRow.length > 0 && rowWidth + wChip + 14 > maxRowW) {
        rows.push(currentRow);
        currentRow = [sk];
        rowWidth = wChip;
      } else {
        currentRow.push(sk);
        rowWidth += (currentRow.length > 1 ? 14 : 0) + wChip;
      }
    }
    if (currentRow.length > 0) rows.push(currentRow);

    rows.slice(0, 3).forEach((row, rIdx) => {
      const totalW =
        row.reduce((acc, sk) => acc + ctx.measureText(sk).width + 44, 0) +
        (row.length - 1) * 14;
      let curX = cx - totalW / 2;
      const chipY = 1028 + rIdx * 62;
      for (const sk of row) {
        const wChip = ctx.measureText(sk).width + 44;
        ctx.fillStyle = theme.accentSoft;
        drawRoundedRect(ctx, curX, chipY, wChip, 46, 23);
        ctx.fill();
        ctx.strokeStyle = theme.accent;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "left";
        ctx.fillText(sk, curX + 22, chipY + 30);
        curX += wChip + 14;
      }
    });
  }

  // 10. Footer
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.45)";
  ctx.font = "700 20px Inter, system-ui, sans-serif";
  ctx.fillText(
    student.email || "Sri Eshwar College of Engineering • Placement Cell",
    cx,
    H - 85
  );

  // Download PNG
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Failed to export card image");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${student.regNo}_Placely_Card.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
