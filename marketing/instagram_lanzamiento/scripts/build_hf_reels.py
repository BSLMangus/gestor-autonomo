import json
import shutil
from pathlib import Path

BASE = Path("marketing/instagram_lanzamiento")


def load_words(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))["words"]


def build_reel2_captions(raw_words):
    """Map exact Whisper word indices to verbatim corrected Spanish display tokens."""
    out = []
    i = 0
    while i < len(raw_words):
        w = raw_words[i]
        t = w["word"]
        s = w["start"]
        e = w["end"]

        if i == 17:
            out.append({"text": "Gestor", "start": s, "end": e})
        elif i == 18:
            out.append({"text": "Autónomo", "start": s, "end": e})
        elif i == 36:
            out.append({"text": "Morales:", "start": s, "end": e})
        elif i == 40:
            mid = round((s + e) / 2, 3)
            out.append({"text": "termo", "start": s, "end": mid})
            out.append({"text": "eléctrico", "start": mid, "end": e})
        elif i == 45 and i + 1 < len(raw_words):
            out.append({"text": "290 €,", "start": s, "end": raw_words[i + 1]["end"]})
            i += 1
        elif i == 52 and i + 1 < len(raw_words):
            out.append({"text": "35 €", "start": s, "end": raw_words[i + 1]["end"]})
            i += 1
        elif i == 61 and i + 1 < len(raw_words):
            out.append({"text": "110 €,", "start": s, "end": raw_words[i + 1]["end"]})
            i += 1
        elif i == 63:
            out.append({"text": "IVA", "start": s, "end": e})
        elif i == 65:
            # Cap trailing pause merged by whisper on '21%.'
            out.append({"text": "21%.", "start": s, "end": min(e, 24.18)})
        elif i == 88:
            out.append({"text": "7", "start": s, "end": e})
        elif i == 93:
            out.append({"text": "Pruébala", "start": s, "end": e})
        else:
            out.append({"text": t, "start": s, "end": e})
        i += 1
    return out


def build_reel4_captions(raw_words):
    """Map exact Whisper word indices to verbatim corrected Spanish display tokens."""
    out = []
    for i, w in enumerate(raw_words):
        t = w["word"]
        s = w["start"]
        e = w["end"]

        if i == 25:
            out.append({"text": "sin", "start": s, "end": e})
        elif i == 26:
            out.append({"text": "conexión", "start": s, "end": e})
        elif i == 28:
            out.append({"text": "verdad.", "start": s, "end": e})
        elif i == 29:
            out.append({"text": "Cero", "start": s, "end": e})
        elif i == 34:
            out.append({"text": "Hucha", "start": s, "end": e})
        elif i == 35:
            out.append({"text": "Fiscal,", "start": s, "end": e})
        elif i == 49:
            out.append({"text": "total,", "start": s, "end": e})
        elif i == 85:
            # Cap trailing pause merged before 'Todo'
            out.append({"text": "nube.", "start": s, "end": min(e, 28.45)})
        elif i == 86:
            out.append({"text": "Todo", "start": max(s, 28.85), "end": e})
        else:
            out.append({"text": t, "start": s, "end": e})
    return out


def font_face_css() -> str:
    rules = []
    for w in ["400", "500", "600", "700", "800"]:
        rules.append(
            f"""@font-face {{
  font-family: "InterLocal";
  src: url("assets/fonts/inter-latin-ext-{w}-normal.woff2") format("woff2");
  font-weight: {w};
  font-style: normal;
  font-display: block;
  unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF;
}}
@font-face {{
  font-family: "InterLocal";
  src: url("assets/fonts/inter-latin-{w}-normal.woff2") format("woff2");
  font-weight: {w};
  font-style: normal;
  font-display: block;
  unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD;
}}"""
        )
    for w in ["500", "700"]:
        rules.append(
            f"""@font-face {{
  font-family: "JetBrainsMonoLocal";
  src: url("assets/fonts/jetbrains-mono-latin-{w}-normal.woff2") format("woff2");
  font-weight: {w};
  font-style: normal;
  font-display: block;
}}"""
        )
    return "\n".join(rules)


def make_caption_groups(words, max_words=4, pause_gap=0.22):
    groups = []
    cur = []
    for i, w in enumerate(words):
        cur.append(w)
        nxt = words[i + 1] if i + 1 < len(words) else None
        has_punct = w["text"].endswith((".", ",", "?", "!", ":"))
        big_gap = (nxt is not None) and ((nxt["start"] - w["end"]) >= pause_gap)
        char_len = sum(len(x["text"]) for x in cur) + len(cur) - 1
        if len(cur) >= max_words or char_len >= 25 or has_punct or big_gap or nxt is None:
            groups.append(
                {
                    "words": cur,
                    "start": cur[0]["start"],
                    "end": cur[-1]["end"],
                }
            )
            cur = []
    return groups


def build_bg_html(total_dur: float) -> str:
    return f"""<template>
  <style>
    {font_face_css()}
    #root {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      background: #F9F7F2;
    }}
    .bg-grid {{
      position: absolute;
      inset: 0;
      background-image: radial-gradient(rgba(44, 38, 33, 0.08) 1.5px, transparent 1.5px);
      background-size: 36px 36px;
      opacity: 0.55;
    }}
    .bg-accent-top {{
      position: absolute;
      top: -120px;
      right: -120px;
      width: 520px;
      height: 520px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(255, 214, 176, 0.42) 0%, rgba(249, 247, 242, 0) 70%);
    }}
    .bg-accent-bottom {{
      position: absolute;
      bottom: -140px;
      left: -130px;
      width: 560px;
      height: 560px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(255, 243, 161, 0.34) 0%, rgba(249, 247, 242, 0) 70%);
    }}
    .bg-accent-mint {{
      position: absolute;
      top: 640px;
      left: -140px;
      width: 420px;
      height: 420px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(212, 237, 218, 0.35) 0%, rgba(249, 247, 242, 0) 70%);
    }}
    .bg-rule-top {{
      position: absolute;
      left: 72px;
      right: 72px;
      top: 76px;
      height: 2px;
      background: linear-gradient(90deg, rgba(229, 223, 210, 0), rgba(229, 223, 210, 0.95) 20%, rgba(229, 223, 210, 0.95) 80%, rgba(229, 223, 210, 0));
    }}
    .bg-paper-clip {{
      position: absolute;
      inset: 0;
    }}
  </style>
  <div id="root" data-composition-id="bg" data-width="1080" data-height="1920">
    <div id="bg-layer" class="clip bg-paper-clip" data-start="0" data-duration="{total_dur:.3f}" data-track-index="0" data-layout-ignore="true">
      <div class="bg-grid"></div>
      <div id="bg-blob-top" class="bg-accent-top"></div>
      <div id="bg-blob-bottom" class="bg-accent-bottom"></div>
      <div id="bg-blob-mint" class="bg-accent-mint"></div>
      <div class="bg-rule-top"></div>
    </div>
  </div>
  <script>
    (function () {{
      const tl = gsap.timeline({{ paused: true }});
      tl.fromTo("#bg-blob-top", {{ x: 0, y: 0 }}, {{ x: -24, y: 30, duration: {total_dur:.3f}, ease: "sine.inOut" }}, 0);
      tl.fromTo("#bg-blob-bottom", {{ x: 0, y: 0 }}, {{ x: 26, y: -26, duration: {total_dur:.3f}, ease: "sine.inOut" }}, 0);
      tl.fromTo("#bg-blob-mint", {{ y: 0 }}, {{ y: -42, duration: {total_dur:.3f}, ease: "sine.inOut" }}, 0);
      tl.seek(0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["bg"] = tl;
    }})();
  </script>
</template>
"""


def build_hook_html(cfg: dict) -> str:
    hook_dur = cfg["hook_dur"]
    return f"""<template>
  <style>
    {font_face_css()}
    #root {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      font-family: "InterLocal", "Inter", system-ui, sans-serif;
    }}
    .hook-clip {{
      position: absolute;
      inset: 0;
    }}
    .hook-wrap {{
      position: absolute;
      left: 110px;
      right: 110px;
      top: 340px;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 28px;
    }}
    .hook-eyebrow {{
      display: inline-flex;
      align-items: center;
      gap: 12px;
      padding: 12px 24px;
      border-radius: 999px;
      background: {cfg['hook_pill_bg']};
      border: 2px solid rgba(44, 38, 33, 0.14);
      box-shadow: 0 8px 20px rgba(44, 38, 33, 0.08);
      font-size: 28px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: #2C2621;
    }}
    .hook-dot {{
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #EA580C;
    }}
    .hook-card {{
      width: 100%;
      background: #FFFDF7;
      border: 2.5px solid #E5DFD2;
      border-radius: 34px;
      padding: 46px 42px;
      box-shadow: 0 26px 60px rgba(44, 38, 33, 0.12), 0 4px 14px rgba(44, 38, 33, 0.06);
      position: relative;
    }}
    .hook-tape {{
      position: absolute;
      top: -16px;
      left: 48px;
      width: 124px;
      height: 30px;
      border-radius: 6px;
      background: rgba(255, 243, 161, 0.88);
      border: 1.5px solid rgba(44, 38, 33, 0.1);
      box-shadow: 0 4px 10px rgba(44, 38, 33, 0.08);
    }}
    .hook-title {{
      font-size: 68px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.035em;
      color: #2C2621;
      margin: 0;
    }}
    .hook-accent {{
      color: #EA580C;
      background: linear-gradient(transparent 62%, {cfg['hook_highlight_bg']} 62%);
      padding: 0 4px;
    }}
    .hook-sub {{
      margin-top: 24px;
      font-size: 34px;
      font-weight: 700;
      line-height: 1.28;
      color: #6B6860;
      margin-bottom: 0;
    }}
    .hook-brand-row {{
      display: flex;
      align-items: center;
      gap: 18px;
      margin-top: 30px;
      padding-top: 24px;
      border-top: 2px dashed #E5DFD2;
    }}
    .hook-icon {{
      width: 58px;
      height: 58px;
      border-radius: 15px;
      box-shadow: 0 6px 14px rgba(44, 38, 33, 0.12);
    }}
    .hook-brand-name {{
      font-size: 32px;
      font-weight: 800;
      color: #2C2621;
      letter-spacing: -0.02em;
    }}
    .hook-brand-meta {{
      font-size: 28px;
      font-weight: 600;
      color: #6B6860;
    }}
  </style>
  <div id="root" data-composition-id="hook" data-width="1080" data-height="1920">
    <div id="hook-clip" class="clip hook-clip" data-start="0" data-duration="{hook_dur:.3f}" data-track-index="0">
      <div id="hook-wrap" class="hook-wrap">
        <div id="hook-eyebrow" class="hook-eyebrow">
          <span class="hook-dot"></span>
          <span>{cfg['hook_eyebrow']}</span>
        </div>
        <div id="hook-card" class="hook-card">
          <div class="hook-tape"></div>
          <h1 class="hook-title">{cfg['hook_html']}</h1>
          <p class="hook-sub">{cfg['hook_sub']}</p>
          <div class="hook-brand-row">
            <img class="hook-icon" src="assets/brand-icon.png" alt="Gestor Autónomo" />
            <div>
              <div class="hook-brand-name">Gestor Autónomo</div>
              <div class="hook-brand-meta">{cfg['hook_meta']}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <script>
    (function () {{
      const tl = gsap.timeline({{ paused: true }});
      // Frame 0 already shows the hook cleanly landed (never blank/invisible at t=0)
      tl.fromTo("#hook-card", {{ y: 12, opacity: 0.96, scale: 0.985 }}, {{ y: 0, opacity: 1, scale: 1, duration: 0.35, ease: "power3.out" }}, 0);
      tl.fromTo("#hook-eyebrow", {{ x: -10, opacity: 0.95 }}, {{ x: 0, opacity: 1, duration: 0.3, ease: "power3.out" }}, 0);
      // Smooth upward exit coordinated with phone spring entrance
      tl.to("#hook-wrap", {{ y: -96, opacity: 0, scale: 0.95, duration: 0.48, ease: "power3.in" }}, {hook_dur - 0.50:.3f});
      tl.seek(0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["hook"] = tl;
    }})();
  </script>
</template>
"""


def build_demo_html(cfg: dict) -> str:
    demo_dur = cfg["demo_dur"]
    badges_html = []
    badges_js = []
    first_badge_start = cfg["badges"][0]["start"]
    intro_hide_at = max(cfg["phone_enter_at"] + 0.5, first_badge_start + 0.19)
    badges_html.append(
        f"""<div id="badge-intro" class="dock-badge" style="background:#FFFDF7; border-color:#E5DFD2;">
          <div class="dock-badge-line"><span class="dock-dot" style="background:#EA580C;"></span><span>{cfg['dock_intro']}</span></div>
        </div>"""
    )
    badges_js.append(
        f"""tl.fromTo("#badge-intro", {{ opacity: 0, y: 10, scale: 0.97 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.34, ease: "power3.out" }}, {cfg['phone_enter_at'] + 0.22:.3f});
      tl.to("#badge-intro", {{ opacity: 0, y: -10, duration: 0.24, ease: "power2.in" }}, {intro_hide_at - 0.24:.3f});"""
    )
    for idx, b in enumerate(cfg["badges"]):
        bid = f"badge-{idx}"
        badges_html.append(
            f"""<div id="{bid}" class="dock-badge" style="background:{b['bg']};">
          <div class="dock-badge-title"><span class="dock-dot" style="background:{b['dot']};"></span><span>{b['title']}</span></div>
          <div class="dock-badge-sub">{b['sub']}</div>
        </div>"""
        )
        badges_js.append(
            f"""tl.fromTo("#{bid}", {{ opacity: 0, y: 12, scale: 0.96 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.32, ease: "power3.out" }}, {b['start']:.3f});
      tl.to("#{bid}", {{ opacity: 0, y: -10, duration: 0.24, ease: "power2.in" }}, {b['end'] - 0.24:.3f});"""
        )

    cam_tweens = []
    for mv in cfg["camera_moves"]:
        cam_tweens.append(
            f"""tl.to("#phone-cam", {{ scale: {mv['scale']}, x: {mv['x']}, y: {mv['y']}, duration: {mv['dur']:.3f}, ease: "power2.inOut" }}, {mv['at']:.3f});"""
        )

    dock_exit_at = round(cfg["outro_start"] - 0.40, 3)
    return f"""<template>
  <style>
    {font_face_css()}
    #root {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      font-family: "InterLocal", "Inter", system-ui, sans-serif;
    }}
    /* Centered enlarged mobile stage — completely clean left & right margins */
    .phone-stage {{
      position: absolute;
      left: 0;
      right: 0;
      top: 136px;
      height: 1082px;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      opacity: 0;
      pointer-events: none;
    }}
    .phone-cam {{
      position: relative;
      transform-origin: 50% 40%;
      will-change: transform;
    }}
    .phone-bezel {{
      position: relative;
      width: 514px;
      height: 1082px;
      border-radius: 50px;
      background: #2C2621;
      padding: 13px;
      box-shadow:
        0 32px 68px rgba(44, 38, 33, 0.22),
        0 10px 24px rgba(44, 38, 33, 0.12),
        inset 0 0 0 2px rgba(255, 253, 247, 0.18);
    }}
    .phone-side-btn-l {{
      position: absolute;
      left: -4px;
      top: 168px;
      width: 4px;
      height: 60px;
      border-radius: 3px 0 0 3px;
      background: #463E37;
    }}
    .phone-side-btn-r {{
      position: absolute;
      right: -4px;
      top: 218px;
      width: 4px;
      height: 90px;
      border-radius: 0 3px 3px 0;
      background: #463E37;
    }}
    .phone-screen {{
      position: relative;
      width: 488px;
      height: 1056px;
      border-radius: 38px;
      overflow: hidden;
      background: #F9F7F2;
    }}
    .screen-cam {{
      position: absolute;
      inset: 0;
    }}
    .phone-video {{
      position: absolute;
      left: 0;
      top: 0;
      width: 488px;
      height: 1056px;
      object-fit: cover;
    }}
    /* Compact horizontal bottom dock (brand + step badge) — exits cleanly before CTA/Outro */
    .bottom-dock {{
      position: absolute;
      left: 56px;
      right: 56px;
      top: 1384px;
      height: 96px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 16px;
      opacity: 0;
      z-index: 35;
    }}
    .dock-brand {{
      display: inline-flex;
      align-items: center;
      gap: 12px;
      height: 92px;
      padding: 0 24px 0 18px;
      border-radius: 24px;
      background: #FFFDF7;
      border: 2px solid #E5DFD2;
      box-shadow: 0 12px 26px rgba(44, 38, 33, 0.09);
      flex-shrink: 0;
    }}
    .dock-brand-icon {{
      width: 46px;
      height: 46px;
      border-radius: 12px;
      flex-shrink: 0;
    }}
    .dock-brand-title {{
      font-size: 28px;
      font-weight: 800;
      color: #2C2621;
      letter-spacing: -0.025em;
      white-space: nowrap;
    }}
    .dock-step-slot {{
      position: relative;
      width: 540px;
      height: 92px;
      flex-shrink: 0;
      background: #FFFDF7;
      border-radius: 24px;
    }}
    .dock-badge {{
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 2px;
      padding: 8px 22px;
      border-radius: 24px;
      border: 2px solid rgba(44, 38, 33, 0.16);
      box-shadow: 0 14px 28px rgba(44, 38, 33, 0.12), 0 3px 8px rgba(44, 38, 33, 0.06);
      opacity: 0;
      color: #2C2621;
      text-align: center;
    }}
    .dock-badge-line {{
      display: inline-flex;
      align-items: center;
      gap: 12px;
      font-size: 28px;
      font-weight: 800;
      color: #2C2621;
      letter-spacing: -0.02em;
      white-space: nowrap;
    }}
    .dock-badge-title {{
      display: inline-flex;
      align-items: center;
      gap: 10px;
      font-size: 29px;
      font-weight: 800;
      line-height: 1.08;
      letter-spacing: -0.025em;
      white-space: nowrap;
    }}
    .dock-dot {{
      width: 13px;
      height: 13px;
      border-radius: 50%;
      flex-shrink: 0;
    }}
    .dock-badge-sub {{
      font-family: "JetBrainsMonoLocal", monospace;
      font-size: 28px;
      font-weight: 700;
      color: #463E37;
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
      white-space: nowrap;
    }}
  </style>
  <div id="root" data-composition-id="demo" data-width="1080" data-height="1920">
    <div id="phone-stage" class="phone-stage" data-layout-allow-overflow="true">
      <div id="phone-cam" class="phone-cam" data-layout-allow-overflow="true">
        <div class="phone-bezel">
          <div class="phone-side-btn-l"></div>
          <div class="phone-side-btn-r"></div>
          <div class="phone-screen">
            <div id="screen-cam" class="screen-cam">
              <video id="app-demo" class="clip phone-video" src="assets/demo.mp4" muted playsinline data-start="0" data-duration="{demo_dur:.3f}" data-track-index="0"></video>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div id="bottom-dock" class="bottom-dock" data-layout-allow-safe-zone="true">
      <div class="dock-brand">
        <img class="dock-brand-icon" src="assets/brand-icon.png" alt="Gestor Autónomo" />
        <span class="dock-brand-title">Gestor Autónomo</span>
      </div>
      <div class="dock-step-slot">
        {''.join(badges_html)}
      </div>
    </div>
  </div>
  <script>
    (function () {{
      const tl = gsap.timeline({{ paused: true }});
      // Smooth spring entrance after hook
      tl.fromTo("#phone-stage", {{ opacity: 0, y: 170, scale: 0.90 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.68, ease: "back.out(1.18)" }}, {cfg['phone_enter_at']:.3f});
      tl.fromTo("#bottom-dock", {{ opacity: 0, y: 24 }}, {{ opacity: 1, y: 0, duration: 0.45, ease: "power3.out" }}, {cfg['phone_enter_at'] + 0.15:.3f});
      // Initial camera state on phone bezel wrapper (keeps 100% of app UI intact!)
      tl.set("#phone-cam", {{ scale: 1, x: 0, y: 0 }}, 0);
      // Synced camera servo moves
      {' '.join(cam_tweens)}
      // Horizontal step badges inside bottom dock
      {' '.join(badges_js)}
      // Clean exit of bottom dock so bottom 35% stays clear for CTA / Outro
      tl.to("#bottom-dock", {{ opacity: 0, y: 36, duration: 0.35, ease: "power3.in" }}, {dock_exit_at:.3f});
      tl.seek(0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["demo"] = tl;
    }})();
  </script>
</template>
"""


def build_captions_html(groups, total_dur: float, outro_start: float) -> str:
    group_divs = []
    js_lines = []
    for gi, g in enumerate(groups):
        g_start = max(0.12, round(g["start"], 3))
        nxt = groups[gi + 1] if gi + 1 < len(groups) else None
        raw_end = min(nxt["start"], g["end"] + 0.24) if nxt else min(total_dur - 0.15, g["end"] + 0.45)
        g_end = max(g_start + 0.18, round(raw_end, 3))
        # Raise caption pill slightly higher on outro? Keep uniform below phone (top: 1296px) -> inside safe band
        # For outro card, outro.html centers at top: 340..1080, so captions at 1296 sit cleanly below outro too!
        spans = []
        for wi, w in enumerate(g["words"]):
            wid = f"cap-w-{gi}-{wi}"
            spans.append(f'<span id="{wid}" class="cap-word">{w["text"]}</span>')
            w_start = max(g_start, round(w["start"] - 0.03, 3))
            w_end = max(w_start + 0.08, round(w["end"], 3))
            # Active word pops cleanly with warm yellow post-it background & terracotta ink!
            js_lines.append(
                f'tl.set("#{wid}", {{ color: "#C2410C", backgroundColor: "#FFF3A1" }}, {w_start:.3f});'
            )
            if wi + 1 < len(g["words"]):
                js_lines.append(
                    f'tl.set("#{wid}", {{ color: "#2C2621", backgroundColor: "transparent" }}, {round(max(w_end, g["words"][wi+1]["start"] - 0.03), 3):.3f});'
                )

        group_divs.append(
            f'<div id="cap-g-{gi}" class="cap-group"><div class="cap-pill">{" ".join(spans)}</div></div>'
        )
        # Group visibility envelope with hard kill after fade
        js_lines.append(
            f'tl.fromTo("#cap-g-{gi}", {{ opacity: 0, y: 12 }}, {{ opacity: 1, y: 0, duration: 0.12, ease: "power3.out" }}, {g_start:.3f});'
        )
        fade_at = max(g_start + 0.08, round(g_end - 0.10, 3))
        js_lines.append(
            f'tl.to("#cap-g-{gi}", {{ opacity: 0, y: -6, duration: 0.10, ease: "power2.in" }}, {fade_at:.3f});'
        )
        js_lines.append(
            f'tl.set("#cap-g-{gi}", {{ opacity: 0, visibility: "hidden" }}, {g_end:.3f});'
        )

    return f"""<template>
  <style>
    {font_face_css()}
    #root {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      font-family: "InterLocal", "Inter", system-ui, sans-serif;
    }}
    .cap-stage {{
      position: absolute;
      left: 72px;
      right: 72px;
      top: 1256px;
      height: 106px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: visible;
    }}
    .cap-group {{
      position: absolute;
      left: 0;
      right: 0;
      display: flex;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      overflow: visible;
    }}
    .cap-pill {{
      max-width: 900px;
      background: rgba(255, 253, 247, 0.98);
      border: 2.5px solid #E5DFD2;
      border-radius: 24px;
      padding: 12px 24px;
      box-shadow: 0 14px 32px rgba(44, 38, 33, 0.14), 0 3px 10px rgba(44, 38, 33, 0.06);
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 4px 6px;
      text-align: center;
      line-height: 1.18;
    }}
    .cap-word {{
      display: inline-block;
      font-size: 40px;
      font-weight: 800;
      letter-spacing: -0.025em;
      color: #2C2621;
      padding: 2px 9px;
      border-radius: 10px;
      background-color: transparent;
      font-variant-numeric: tabular-nums;
    }}
  </style>
  <div id="root" data-composition-id="captions" data-width="1080" data-height="1920">
    <div id="cap-clip" class="clip cap-stage" data-start="0" data-duration="{total_dur:.3f}" data-track-index="0" data-layout-allow-caption-zone="true" data-layout-allow-safe-zone="true">
      {''.join(group_divs)}
    </div>
  </div>
  <script>
    (function () {{
      const tl = gsap.timeline({{ paused: true }});
      tl.set(".cap-group", {{ opacity: 0, visibility: "hidden" }}, 0);
      // Show groups cleanly at their exact word timestamps
      {' '.join(f'tl.set("#cap-g-{gi}", {{ visibility: "visible" }}, {max(0.12, round(g["start"], 3)):.3f});' for gi, g in enumerate(groups))}
      {chr(10).join("      " + line for line in js_lines)}
      tl.seek(0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["captions"] = tl;
    }})();
  </script>
</template>
"""


def build_outro_html(cfg: dict) -> str:
    dur = cfg["outro_dur"]
    return f"""<template>
  <style>
    {font_face_css()}
    #root {{
      position: absolute;
      inset: 0;
      overflow: hidden;
      font-family: "InterLocal", "Inter", system-ui, sans-serif;
    }}
    .outro-clip {{
      position: absolute;
      inset: 0;
    }}
    .outro-backdrop {{
      position: absolute;
      inset: 0;
      background: rgba(249, 247, 242, 0.94);
    }}
    .outro-card {{
      position: absolute;
      left: 110px;
      right: 110px;
      top: 250px;
      background: #FFFDF7;
      border: 2.5px solid #E5DFD2;
      border-radius: 38px;
      padding: 54px 40px 48px;
      box-shadow: 0 30px 72px rgba(44, 38, 33, 0.14), 0 6px 18px rgba(44, 38, 33, 0.06);
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
    }}
    .outro-tape {{
      position: absolute;
      top: -17px;
      width: 140px;
      height: 32px;
      border-radius: 6px;
      background: rgba(255, 243, 161, 0.92);
      border: 1.5px solid rgba(44, 38, 33, 0.12);
    }}
    .outro-icon {{
      width: 132px;
      height: 132px;
      border-radius: 32px;
      box-shadow: 0 16px 36px rgba(44, 38, 33, 0.16);
      margin-bottom: 24px;
    }}
    .outro-title {{
      font-size: 56px;
      font-weight: 800;
      letter-spacing: -0.035em;
      color: #2C2621;
      margin: 0;
      line-height: 1.08;
    }}
    .outro-tagline {{
      margin-top: 14px;
      font-size: 32px;
      font-weight: 600;
      color: #6B6860;
      line-height: 1.28;
      max-width: 620px;
    }}
    .outro-cta {{
      margin-top: 32px;
      padding: 20px 36px;
      border-radius: 22px;
      background: #EA580C;
      color: #FFFDF7;
      font-size: 34px;
      font-weight: 800;
      letter-spacing: -0.02em;
      box-shadow: 0 14px 30px rgba(234, 88, 12, 0.28);
    }}
    .outro-meta {{
      margin-top: 22px;
      font-size: 29px;
      font-weight: 600;
      color: #6B6860;
      line-height: 1.3;
    }}
    .outro-pills {{
      margin-top: 24px;
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      justify-content: center;
    }}
    .outro-chip {{
      font-size: 28px;
      font-weight: 700;
      padding: 8px 18px;
      border-radius: 999px;
      color: #2C2621;
      border: 1.5px solid rgba(44, 38, 33, 0.12);
    }}
  </style>
  <div id="root" data-composition-id="outro" data-width="1080" data-height="1920">
    <div id="outro-clip" class="clip outro-clip" data-start="0" data-duration="{dur:.3f}" data-track-index="0">
      <div id="outro-backdrop" class="outro-backdrop"></div>
      <div id="outro-card" class="outro-card">
        <div class="outro-tape"></div>
        <img id="outro-icon" class="outro-icon" src="assets/brand-icon.png" alt="Gestor Autónomo" />
        <h2 class="outro-title">Gestor Autónomo</h2>
        <div class="outro-tagline">{cfg['outro_tagline']}</div>
        <div id="outro-cta" class="outro-cta">7 días de prueba gratis</div>
        <div class="outro-meta">Por suscripción<br/>Android y web instalable</div>
        <div class="outro-pills">
          <span class="outro-chip" style="background:#FFF3A1;">Voz → PDF</span>
          <span class="outro-chip" style="background:#D4EDDA;">Sin red</span>
          <span class="outro-chip" style="background:#FFD6B0;">Hucha Fiscal</span>
        </div>
      </div>
    </div>
  </div>
  <script>
    (function () {{
      const tl = gsap.timeline({{ paused: true }});
      tl.fromTo("#outro-backdrop", {{ opacity: 0 }}, {{ opacity: 1, duration: 0.35, ease: "power2.out" }}, 0);
      tl.fromTo("#outro-card", {{ opacity: 0, y: 48, scale: 0.93 }}, {{ opacity: 1, y: 0, scale: 1, duration: 0.52, ease: "back.out(1.2)" }}, 0.08);
      tl.fromTo("#outro-icon", {{ scale: 0.82 }}, {{ scale: 1, duration: 0.45, ease: "back.out(1.5)" }}, 0.14);
      tl.fromTo("#outro-cta", {{ scale: 0.90, opacity: 0 }}, {{ scale: 1, opacity: 1, duration: 0.38, ease: "back.out(1.4)" }}, 0.34);
      tl.seek(0);
      window.__timelines = window.__timelines || {{}};
      window.__timelines["outro"] = tl;
    }})();
  </script>
</template>
"""


def build_index_html(cfg: dict) -> str:
    total = cfg["total_dur"]
    voice_dur = cfg["voice_dur"]
    demo_dur = cfg["demo_dur"]
    hook_dur = cfg["hook_dur"]
    outro_start = cfg["outro_start"]
    outro_dur = cfg["outro_dur"]
    return f"""<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <title>{cfg['title']}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * {{
        margin: 0;
        padding: 0;
        box-sizing: border-box;
      }}
      html,
      body {{
        margin: 0;
        width: 1080px;
        height: 1920px;
        overflow: hidden;
        background: #F9F7F2;
      }}
      #root {{
        position: relative;
        width: 1080px;
        height: 1920px;
        overflow: hidden;
        background: #F9F7F2;
      }}
      .scene-host {{
        position: absolute;
        inset: 0;
      }}
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-start="0"
      data-duration="{total:.3f}"
      data-width="1080"
      data-height="1920"
      data-fps="30"
    >
      <div
        id="bg"
        class="scene-host"
        style="z-index: 1;"
        data-composition-id="bg"
        data-composition-src="compositions/bg.html"
        data-track-kind="graphics"
        data-start="0"
        data-duration="{total:.3f}"
        data-track-index="0"
        data-width="1080"
        data-height="1920"
      ></div>

      <div
        id="demo"
        class="scene-host"
        style="z-index: 10;"
        data-composition-id="demo"
        data-composition-src="compositions/demo.html"
        data-track-kind="graphics"
        data-start="0"
        data-duration="{demo_dur:.3f}"
        data-track-index="1"
        data-width="1080"
        data-height="1920"
      ></div>

      <div
        id="hook"
        class="scene-host"
        style="z-index: 20;"
        data-composition-id="hook"
        data-composition-src="compositions/hook.html"
        data-track-kind="graphics"
        data-start="0"
        data-duration="{hook_dur:.3f}"
        data-track-index="2"
        data-width="1080"
        data-height="1920"
      ></div>

      <div
        id="outro"
        class="scene-host"
        style="z-index: 30;"
        data-composition-id="outro"
        data-composition-src="compositions/outro.html"
        data-track-kind="graphics"
        data-start="{outro_start:.3f}"
        data-duration="{outro_dur:.3f}"
        data-track-index="2"
        data-width="1080"
        data-height="1920"
      ></div>

      <div
        id="captions"
        class="scene-host"
        style="z-index: 40;"
        data-composition-id="captions"
        data-composition-src="compositions/captions.html"
        data-track-kind="captions"
        data-start="0"
        data-duration="{total:.3f}"
        data-track-index="3"
        data-width="1080"
        data-height="1920"
      ></div>

      <audio
        id="voiceover"
        class="clip"
        src="assets/voiceover.wav"
        data-start="0"
        data-duration="{voice_dur:.3f}"
        data-volume="1"
        data-track-index="4"
      ></audio>
    </div>
    <script>
      window.__timelines = window.__timelines || {{}};
      window.__timelines["main"] = gsap.timeline({{ paused: true }});
    </script>
  </body>
</html>
"""


def write_project(proj_dir: Path, cfg: dict, captions_words):
    comp_dir = proj_dir / "compositions"
    comp_dir.mkdir(parents=True, exist_ok=True)
    groups = make_caption_groups(captions_words, max_words=4, pause_gap=0.22)

    (proj_dir / "index.html").write_text(build_index_html(cfg), encoding="utf-8")
    (comp_dir / "bg.html").write_text(build_bg_html(cfg["total_dur"]), encoding="utf-8")
    (comp_dir / "hook.html").write_text(build_hook_html(cfg), encoding="utf-8")
    (comp_dir / "demo.html").write_text(build_demo_html(cfg), encoding="utf-8")
    (comp_dir / "outro.html").write_text(build_outro_html(cfg), encoding="utf-8")
    (comp_dir / "captions.html").write_text(
        build_captions_html(groups, cfg["total_dur"], cfg["outro_start"]), encoding="utf-8"
    )
    print(f"Built {proj_dir} ({len(groups)} caption groups, total={cfg['total_dur']:.3f}s)")


def main():
    # Ensure demo.mp4 copied for Reel 4
    shutil.copy2(BASE / "post_04/demo_reel_04_raw.mp4", BASE / "hf_reel_04/assets/demo.mp4")

    r2_words = build_reel2_captions(load_words(BASE / "post_02/voiceover_words.json"))
    r4_words = build_reel4_captions(load_words(BASE / "post_04/voiceover_words.json"))

    r2_voice_dur = 36.754
    r2_total = 37.600
    r2_outro_start = 31.450
    r2_cfg = {
        "title": "Gestor Autónomo · Reel 2 · Dictado a PDF",
        "voice_dur": r2_voice_dur,
        "total_dur": r2_total,
        "hook_dur": 2.400,
        "phone_enter_at": 1.900,
        "demo_dur": r2_outro_start + 0.45,
        "outro_start": r2_outro_start,
        "outro_dur": round(r2_total - r2_outro_start, 3),
        "header_tag": "VOZ → PDF",
        "dock_intro": "Voz → PDF · Al instante",
        "hook_eyebrow": "Oficios · Presupuestos",
        "hook_pill_bg": "#FFF3A1",
        "hook_highlight_bg": "#FFF3A1",
        "hook_html": '¿Tres presupuestos <span class="hook-accent">pendientes</span> al llegar a casa?',
        "hook_sub": "Dicta en obra. PDF listo.",
        "hook_meta": "Presupuestos por voz · IVA al 21%",
        "outro_tagline": "Dicta presupuestos en obra y manda el PDF desde el móvil.",
        "camera_moves": [
            {"at": 10.20, "scale": 1.04, "x": 0, "y": 0, "dur": 0.70},
            {"at": 24.85, "scale": 1.03, "x": 0, "y": 0, "dur": 0.65},
            {"at": 27.45, "scale": 1.00, "x": 0, "y": 0, "dur": 0.55},
        ],
        "badges": [
            {
                "start": 10.55,
                "end": 25.02,
                "top": 540,
                "bg": "#FFF3A1",
                "dot": "#EA580C",
                "rotate": -2.0,
                "title": "Dictado local",
                "sub": "Sin teclear",
            },
            {
                "start": 24.90,
                "end": 27.68,
                "top": 540,
                "bg": "#FFD6B0",
                "dot": "#C2410C",
                "rotate": 1.6,
                "title": "3 partidas",
                "sub": "568,70 € IVA",
            },
            {
                "start": 27.55,
                "end": 31.55,
                "top": 540,
                "bg": "#D4EDDA",
                "dot": "#15803D",
                "rotate": -1.5,
                "title": "PDF al 100%",
                "sub": "Listo para enviar",
            },
        ],
    }

    r4_voice_dur = 36.206
    r4_total = 37.050
    r4_outro_start = 32.500
    r4_cfg = {
        "title": "Gestor Autónomo · Reel 4 · Modo Sin Conexión",
        "voice_dur": r4_voice_dur,
        "total_dur": r4_total,
        "hook_dur": 2.400,
        "phone_enter_at": 1.900,
        "demo_dur": r4_outro_start + 0.45,
        "outro_start": r4_outro_start,
        "outro_dur": round(r4_total - r4_outro_start, 3),
        "header_tag": "SIN RED",
        "dock_intro": "En obra · Sin cobertura",
        "hook_eyebrow": "Oficios · En obra",
        "hook_pill_bg": "#FFD6B0",
        "hook_highlight_bg": "#FFD6B0",
        "hook_html": '¿<span class="hook-accent">Sin cobertura</span> en garaje o sótano?',
        "hook_sub": "Gastos y horas sin cobertura.",
        "hook_meta": "Modo sin conexión · 0 internet",
        "outro_tagline": "Trabaja en garajes, sótanos y cuartos de contadores sin cobertura.",
        "camera_moves": [
            {"at": 7.05, "scale": 1.04, "x": 0, "y": 0, "dur": 0.65},
            {"at": 11.20, "scale": 1.00, "x": 0, "y": 0, "dur": 0.65},
            {"at": 15.65, "scale": 1.035, "x": 0, "y": 0, "dur": 0.60},
            {"at": 19.75, "scale": 1.00, "x": 0, "y": 0, "dur": 0.60},
            {"at": 24.90, "scale": 1.035, "x": 0, "y": 0, "dur": 0.60},
            {"at": 28.80, "scale": 1.00, "x": 0, "y": 0, "dur": 0.60},
        ],
        "badges": [
            {
                "start": 7.25,
                "end": 11.58,
                "top": 540,
                "bg": "#FFD6B0",
                "dot": "#C2410C",
                "rotate": 0,
                "title": "Modo avión",
                "sub": "0 internet",
            },
            {
                "start": 11.45,
                "end": 15.78,
                "top": 540,
                "bg": "#CBE4F9",
                "dot": "#EA580C",
                "rotate": 0,
                "title": "Hucha Fiscal",
                "sub": "Base + IVA en local",
            },
            {
                "start": 15.65,
                "end": 19.98,
                "top": 540,
                "bg": "#FFF3A1",
                "dot": "#EA580C",
                "rotate": 0,
                "title": "Ticket listo",
                "sub": "54,45 €",
            },
            {
                "start": 19.85,
                "end": 25.08,
                "top": 540,
                "bg": "#CBE4F9",
                "dot": "#EA580C",
                "rotate": 0,
                "title": "Agenda de obra",
                "sub": "Horas y nota rápida",
            },
            {
                "start": 24.95,
                "end": 32.60,
                "top": 540,
                "bg": "#D4EDDA",
                "dot": "#15803D",
                "rotate": 0,
                "title": "+1 h extra",
                "sub": "En tu móvil",
            },
        ],
    }

    write_project(BASE / "hf_reel_02", r2_cfg, r2_words)
    write_project(BASE / "hf_reel_04", r4_cfg, r4_words)


if __name__ == "__main__":
    main()
