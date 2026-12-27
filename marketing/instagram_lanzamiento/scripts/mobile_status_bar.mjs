/**
 * Barra de estado móvil minimalista y unificada para Reel 2 y Reel 4.
 * Mantiene estética clara cálida (#F9F7F2) y empuja los modales 28px hacia abajo para evitar recortes.
 */
export async function injectMobileStatusBar(page, { timeText = "09:41" } = {}) {
  await page.evaluate((time) => {
    if (document.getElementById("demo-network-statusbar")) return;

    const bar = document.createElement("div");
    bar.id = "demo-network-statusbar";
    bar.style.cssText = [
      "position: fixed",
      "top: 0",
      "left: 0",
      "right: 0",
      "height: 28px",
      "z-index: 99999",
      "display: flex",
      "align-items: center",
      "justify-content: space-between",
      "padding: 0 14px",
      "font-family: Inter, system-ui, sans-serif",
      "font-size: 11.5px",
      "font-weight: 700",
      "background: #F9F7F2",
      "color: #2C2621",
      "border-bottom: 1px solid #E5DFD2",
      "transition: background 220ms ease, color 220ms ease, border-color 220ms ease",
      "pointer-events: none",
    ].join(";");

    const batterySvg = `
      <span style="display:inline-flex;align-items:center;gap:1px;">
        <svg width="20" height="10" viewBox="0 0 24 12" fill="none">
          <rect x="1" y="1" width="19" height="10" rx="2.5" stroke="currentColor" stroke-width="1.8"/>
          <rect x="3.5" y="3.2" width="13" height="5.6" rx="1" fill="currentColor"/>
          <rect x="21.2" y="3.8" width="2" height="4.4" rx="0.8" fill="currentColor"/>
        </svg>
      </span>
    `;

    const signalSvg = `
      <svg width="13" height="10" viewBox="0 0 16 12" fill="currentColor">
        <rect x="1" y="8" width="2.4" height="3.5" rx="0.8"/>
        <rect x="4.8" y="5.5" width="2.4" height="6" rx="0.8"/>
        <rect x="8.6" y="3" width="2.4" height="8.5" rx="0.8"/>
        <rect x="12.4" y="0.5" width="2.4" height="11" rx="0.8"/>
      </svg>
    `;

    bar.innerHTML = `
      <span id="demo-sb-time" style="font-variant-numeric:tabular-nums;letter-spacing:-0.01em;">${time}</span>
      <span id="demo-sb-right" style="display:inline-flex;align-items:center;gap:6px;">
        <span id="demo-sb-net" style="display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;color:#2C2621;transition:all 220ms ease;">
          ${signalSvg}
          <span>4G</span>
        </span>
        ${batterySvg}
      </span>
    `;
    document.body.prepend(bar);

    const root = document.getElementById("root");
    if (root) {
      root.style.paddingTop = "28px";
      root.style.boxSizing = "border-box";
    }

    const style = document.createElement("style");
    style.id = "demo-statusbar-offset-style";
    style.textContent = `
      [data-testid="generative-widget-overlay"],
      [data-testid="zoom-editor-dialog"],
      [data-testid="global-voice-overlay"],
      [data-testid="document-preview-modal"] {
        top: 28px !important;
      }
    `;
    document.head.appendChild(style);
  }, timeText);
}

export async function setMobileStatusBarOffline(page) {
  await page.evaluate(() => {
    const bar = document.getElementById("demo-network-statusbar");
    const net = document.getElementById("demo-sb-net");
    if (bar) {
      bar.style.background = "#FFFDF7";
      bar.style.borderBottomColor = "rgba(234, 88, 12, 0.35)";
    }
    if (net) {
      net.style.cssText = [
        "display: inline-flex",
        "align-items: center",
        "gap: 4px",
        "padding: 2px 8px",
        "border-radius: 999px",
        "background: #EA580C",
        "color: #FFFFFF",
        "font-size: 10.5px",
        "font-weight: 700",
        "line-height: 1.2",
        "transition: all 220ms ease",
      ].join(";");
      net.innerHTML = `
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="none">
          <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z"/>
        </svg>
        <span>Sin conexión</span>
      `;
    }
  });
}
