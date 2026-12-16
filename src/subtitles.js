// Picture-in-Picture with subtitles for streaming sites.
//
// Sites such as Disney+ and Netflix draw subtitles as page elements on top of
// the video, and the ordinary Picture-in-Picture window shows only the video.
// On those sites this script opens a Document Picture-in-Picture window
// instead, moves the video into it, and draws the page's subtitle text over
// it, with playback controls and a panel for restyling the subtitles.
// Closing the window puts the video back where it was.

if (!window.__pipSubtitles) {
  window.__pipSubtitles = (() => {
    const SITES = [
      {
        host: /(^|\.)disneyplus\.com$/,
        cues: [".hive-subtitle-renderer-cue", ".dss-subtitle-renderer-cue"],
        canSeek: true,
      },
      {
        host: /(^|\.)netflix\.com$/,
        cues: [".player-timedtext-text-container"],
        canSeek: true,
        // Netflix's player stops with an error when the video's time is set
        // directly, so seeking goes through the player's own interface,
        // which only the background script can reach (see background.js).
        seekThroughPlayer: true,
      },
    ];
    const WINDOW_WIDTH = 480;
    const SEEK_STEP = 10; // Seconds.
    const SEEK_PATIENCE = 8000; // Milliseconds to wait for a seek to land.
    const STORAGE_KEY = "subtitleStyle";
    const PREVIEW_TEXT = "Subtitle preview";

    const FONTS = {
      sans: { label: "Sans", family: 'Arial, Helvetica, sans-serif' },
      serif: { label: "Serif", family: 'Georgia, "Times New Roman", serif' },
      mono: { label: "Mono", family: 'Consolas, "Courier New", monospace' },
      casual: { label: "Casual", family: '"Comic Sans MS", "Segoe Print", cursive' },
    };
    const TEXT_COLORS = ["#ffffff", "#ffe14d", "#66e0ff", "#7dff8a", "#ff9ecb", "#000000"];
    const BACKGROUND_COLORS = ["#000000", "#333333", "#1d3557", "#ffffff"];
    const DEFAULT_STYLE = {
      font: "sans",
      size: 100, // Percent of the default size.
      bold: false,
      color: "#ffffff",
      background: "#000000",
      opacity: 0, // Percent; 0 means no background.
      position: "bottom",
      align: "center",
    };

    const ICONS = {
      play: "M8 5v14l11-7z",
      pause: "M6 19h4V5H6v14zm8-14v14h4V5h-4z",
      skip: "M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z",
      volume: "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z",
      muted: "M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z",
      down: "M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z",
      subtitles: "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM4 12h4v2H4v-2zm10 6H4v-2h10v2zm6 0h-4v-2h4v2zm0-4H10v-2h10v2z",
    };

    const STYLE = `
      html, body { margin: 0; height: 100%; background: #000; overflow: hidden; }
      body {
        font: 12px/1.3 "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
        color: #fff; -webkit-font-smoothing: antialiased; user-select: none;
      }
      video {
        position: absolute; inset: 0; width: 100%; height: 100%;
        object-fit: contain; background: #000;
      }

      #subtitles {
        position: absolute; left: 4%; right: 4%; bottom: max(6%, 26px);
        text-align: center; white-space: pre-line; pointer-events: none;
        font-family: var(--sub-font);
        font-size: calc(clamp(12px, 4.2vw, 40px) * var(--sub-scale));
        font-weight: var(--sub-weight); line-height: 1.45;
        color: var(--sub-color);
        transition: bottom 0.2s ease, top 0.2s ease;
      }
      #subtitles[data-position="top"] { bottom: auto; top: 6%; }
      #subtitles span {
        padding: 0.1em 0.45em; border-radius: 0.25em;
        background: var(--sub-bg);
        -webkit-box-decoration-break: clone; box-decoration-break: clone;
      }
      #subtitles.outlined span {
        text-shadow: 0 0 4px #000, 0 0 4px #000, 0 1px 2px #000;
      }
      body.controls-visible #subtitles[data-position="bottom"] { bottom: 96px; }

      /* The controls lie straight on the picture: no box, only a dark fade
         rising from the bottom edge so they stay readable. */
      #controls {
        position: absolute; left: 0; right: 0; bottom: 0;
        display: flex; flex-wrap: wrap; align-items: center; gap: 2px;
        box-sizing: border-box; padding: 40px 14px 8px;
        background: linear-gradient(
          to top, rgba(0, 0, 0, 0.78), rgba(0, 0, 0, 0.4) 50%, transparent
        );
        opacity: 0; transform: translateY(100%); pointer-events: none;
        transition: transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.2s ease;
      }
      body.controls-visible #controls {
        opacity: 1; transform: none; pointer-events: auto;
      }

      /* The handle is a tab stuck to the bottom edge of the window. It
         swells on hover, dips when pressed, and sinks below the edge while
         the controls are up. */
      #handle {
        position: absolute; left: 50%; bottom: 0; width: 64px; height: 14px;
        margin-left: -32px; padding: 0; border: 0;
        border-radius: 10px 10px 0 0;
        display: grid; place-items: center; overflow: hidden;
        background: rgba(0, 0, 0, 0.45); color: rgba(255, 255, 255, 0.7);
        transition:
          height 0.24s cubic-bezier(0.2, 0.8, 0.2, 1),
          width 0.24s cubic-bezier(0.2, 0.8, 0.2, 1),
          margin 0.24s cubic-bezier(0.2, 0.8, 0.2, 1),
          transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1),
          background 0.2s ease, color 0.2s ease;
      }
      /* A short rounded bar marks the tab as something to pull up. */
      #handle .grip {
        width: 26px; height: 3px; border-radius: 2px; background: currentColor;
        transition: width 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      #handle:hover {
        height: 24px; width: 84px; margin-left: -42px;
        background: rgba(0, 0, 0, 0.7); color: #fff;
      }
      #handle:hover .grip { width: 38px; }
      #handle:active { height: 18px; transition-duration: 0.08s; }
      body.controls-visible #handle {
        transform: translateY(100%); pointer-events: none;
      }

      /* Play/pause mark in the middle of the picture: it stays while the
         video is paused and bursts outward when it starts again. */
      #center {
        position: absolute; left: 50%; top: 50%; width: 68px; height: 68px;
        margin: -34px 0 0 -34px; border-radius: 50%;
        display: grid; place-items: center; pointer-events: none;
        background: rgba(0, 0, 0, 0.4); opacity: 0; transform: scale(0.8);
        transition: opacity 0.2s ease, transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      #center svg { width: 34px; height: 34px; fill: #fff; }
      #center.paused { opacity: 1; transform: none; }
      #center.flash { animation: center-flash 0.5s ease-out; }
      @keyframes center-flash {
        from { opacity: 1; transform: scale(1); }
        to { opacity: 0; transform: scale(1.6); }
      }

      #controls .timeline {
        flex: 1 0 100%; display: flex; align-items: center; gap: 10px;
        box-sizing: border-box; padding: 0 2px; margin-bottom: 4px;
      }
      #controls .track {
        position: relative; flex: 1; display: flex; align-items: center; height: 16px;
      }
      /* Played part in amber, downloaded part in light grey, rest dark. */
      #controls .seek {
        flex: 1; height: 3px; border-radius: 2px;
        background:
          linear-gradient(#ffb020, #ffb020) 0 / var(--fill, 0%) 100% no-repeat,
          linear-gradient(rgba(255, 255, 255, 0.4), rgba(255, 255, 255, 0.4))
            0 / var(--buffer, 0%) 100% no-repeat,
          rgba(255, 255, 255, 0.18);
      }
      #controls .track:hover .seek { height: 5px; }
      /* The playhead dot only shows while the pointer is on the bar. */
      #controls .seek::-webkit-slider-thumb {
        width: 12px; height: 12px; background: #fff;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
        transform: scale(0);
      }
      #controls .track:hover .seek::-webkit-slider-thumb,
      #controls .seek:active::-webkit-slider-thumb { transform: scale(1); }
      #controls .tooltip {
        position: absolute; bottom: 18px; transform: translateX(-50%);
        padding: 2px 6px; border-radius: 4px; background: rgba(255, 255, 255, 0.95);
        color: #111; font-size: 10px; font-weight: 600; font-variant-numeric: tabular-nums;
        white-space: nowrap; opacity: 0; pointer-events: none;
        transition: opacity 0.12s;
      }
      #controls .track:hover .tooltip { opacity: 1; }
      /* Times at either end of the bar, as plain text: current time bright,
         time left (or the length) dimmed. */
      #controls .time {
        flex: none; min-width: 36px; padding: 0; border: 0; background: none;
        font-size: 11px; font-weight: 500; font-variant-numeric: tabular-nums;
        letter-spacing: 0.03em; color: #fff;
      }
      #controls .time:empty { visibility: hidden; }
      #controls button.time {
        text-align: right; color: rgba(255, 255, 255, 0.55);
        transition: color 0.15s;
      }
      #controls button.time:hover { color: #fff; }
      #controls .group { display: flex; align-items: center; gap: 4px; }
      #controls .group.left { flex: 1; justify-content: flex-start; }
      #controls .group.right { flex: 1; justify-content: flex-end; }
      #controls .group.center { gap: 14px; }
      #controls .spacer { flex: 1; }
      #controls .volume { display: flex; align-items: center; }
      #controls .volume input {
        width: 0; opacity: 0; margin: 0;
        transition: width 0.18s ease, opacity 0.18s ease, margin 0.18s ease;
      }
      #controls .volume:hover input,
      #controls .volume:focus-within input,
      #controls .volume input:active {
        width: 64px; opacity: 1; margin: 0 8px 0 6px;
      }

      button { font: inherit; color: inherit; cursor: pointer; }
      button:focus-visible, input:focus-visible {
        outline: 2px solid #8ab4ff; outline-offset: 2px;
      }
      .icon-button {
        position: relative; width: 36px; height: 36px; padding: 6px;
        border: 0; background: transparent; color: rgba(255, 255, 255, 0.7);
        transition: color 0.15s, transform 0.12s;
      }
      .icon-button:hover { color: #fff; transform: scale(1.08); }
      .icon-button:active { transform: scale(0.9); }
      .icon-button.on { color: #ffb020; }
      .icon-button.primary {
        width: 40px; height: 40px; padding: 9px; border-radius: 50%;
        background: #fff; color: #111;
      }
      .icon-button.primary:hover { color: #111; }
      .icon-button svg { width: 100%; height: 100%; fill: currentColor; display: block; }
      .icon-button.forward svg { transform: scaleX(-1); }
      .icon-button .badge {
        position: absolute; inset: 0; display: grid; place-items: center;
        padding-top: 3px; font-size: 8px; font-weight: 700;
      }

      input[type="range"] {
        -webkit-appearance: none; appearance: none;
        height: 4px; margin: 0; border-radius: 2px; cursor: pointer;
        background: linear-gradient(
          to right,
          var(--fill-color, #fff) var(--fill, 0%),
          rgba(255, 255, 255, 0.22) var(--fill, 0%)
        );
        transition: height 0.12s;
      }
      input[type="range"]::-webkit-slider-thumb {
        -webkit-appearance: none; appearance: none;
        width: 12px; height: 12px; border-radius: 50%; background: #fff;
        box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
        transition: transform 0.12s;
      }

      /* Subtitle style panel: tabs on top, one compact row per setting. */
      #panel {
        position: absolute; right: 8px; bottom: 92px; width: 276px;
        max-width: calc(100% - 16px); max-height: calc(100% - 100px);
        box-sizing: border-box; overflow-y: auto; border-radius: 14px;
        background: #121214; border: 1px solid rgba(255, 255, 255, 0.08);
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.55);
        animation: panel-in 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
        transform-origin: bottom right;
        scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent;
      }
      #panel[hidden] { display: none; }
      @keyframes panel-in {
        from { opacity: 0; transform: translateY(8px) scale(0.96); }
      }
      #panel .tabs {
        display: flex; align-items: center; gap: 2px; padding: 6px 8px 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      }
      #panel .tab {
        position: relative; padding: 7px 8px 9px; border: 0; background: none;
        font-size: 12px; font-weight: 600; color: rgba(255, 255, 255, 0.55);
        transition: color 0.15s;
      }
      #panel .tab:hover { color: #fff; }
      #panel .tab.on { color: #ffb020; }
      #panel .tab::after {
        content: ""; position: absolute; left: 8px; right: 8px; bottom: -1px;
        height: 2px; border-radius: 2px; background: #ffb020;
        transform: scaleX(0); transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      #panel .tab.on::after { transform: none; }
      #panel .tabs .spacer { flex: 1; }
      #panel .page { padding: 10px 12px 12px; }
      #panel .page[hidden] { display: none; }
      #panel .row {
        display: flex; align-items: center; gap: 10px; min-height: 30px;
      }
      #panel .row + .row { margin-top: 6px; }
      #panel .label {
        flex: none; width: 58px; font-size: 11px; color: rgba(255, 255, 255, 0.6);
      }
      #panel .options {
        flex: 1; min-width: 0; display: flex; align-items: center; gap: 7px;
      }
      #panel .options.segmented {
        gap: 2px; padding: 2px; border-radius: 9px;
        background: rgba(255, 255, 255, 0.07);
      }
      #panel .value {
        flex: none; width: 34px; text-align: right; font-size: 11px;
        font-weight: 600; font-variant-numeric: tabular-nums; color: #ffb020;
      }
      #panel .value:empty { display: none; }
      #panel input[type="range"] { flex: 1; min-width: 0; --fill-color: #ffb020; }
      #panel input[type="range"]::-webkit-slider-thumb { background: #ffb020; }
      .chip {
        flex: 1; min-width: 0; padding: 5px 2px; border: 0; border-radius: 7px;
        background: transparent; font-size: 11px; white-space: nowrap;
        color: rgba(255, 255, 255, 0.75);
        transition: background 0.15s, color 0.15s;
      }
      .chip:hover { color: #fff; }
      .chip.on {
        background: rgba(255, 176, 32, 0.18); color: #ffb020; font-weight: 600;
        box-shadow: inset 0 0 0 1px rgba(255, 176, 32, 0.45);
      }
      .swatch {
        flex: none; width: 22px; height: 22px; padding: 0; border-radius: 50%;
        border: 1px solid rgba(255, 255, 255, 0.3);
        transition: transform 0.12s, box-shadow 0.12s;
      }
      .swatch:hover { transform: scale(1.12); }
      .swatch.on { box-shadow: 0 0 0 2px #121214, 0 0 0 4px #ffb020; }
      .link {
        padding: 4px 8px; margin-bottom: 4px; border: 0; border-radius: 7px;
        background: none; font-size: 11px; color: rgba(255, 255, 255, 0.55);
      }
      .link:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
    `;

    const site = SITES.find(({ host }) => host.test(location.hostname));
    const supported = Boolean(site) && "documentPictureInPicture" in window;
    // { video, pipWindow, placeholder, style, subtitles, text, observer,
    //   controls, panel, subtitleStyle }
    let active = null;

    // querySelectorAll that also looks inside open shadow roots.
    function queryAllDeep(selector, root = document) {
      const found = Array.from(root.querySelectorAll(selector));
      for (const element of root.querySelectorAll("*")) {
        if (element.shadowRoot) {
          found.push(...queryAllDeep(selector, element.shadowRoot));
        }
      }
      return found;
    }

    function readSubtitleText() {
      const selector = site.cues.join(",");
      return queryAllDeep(selector)
        .filter((cue) => !cue.parentElement?.closest(selector))
        .map((cue) => cue.innerText.trim())
        .filter(Boolean)
        .join("\n");
    }

    function update() {
      if (!active) {
        return;
      }
      // While the style panel is open, sample text stands in for silence so
      // that changes are visible.
      const text =
        readSubtitleText() || (active.panel.element.hidden ? "" : PREVIEW_TEXT);
      if (text !== active.text.textContent) {
        active.text.textContent = text;
      }
    }

    // ---- Subtitle style ----

    async function loadSubtitleStyle() {
      try {
        const stored = await chrome.storage.local.get(STORAGE_KEY);
        return { ...DEFAULT_STYLE, ...stored[STORAGE_KEY] };
      } catch (error) {
        return { ...DEFAULT_STYLE };
      }
    }

    function saveSubtitleStyle(subtitleStyle) {
      try {
        chrome.storage.local.set({ [STORAGE_KEY]: subtitleStyle });
      } catch (error) {
        // The style still applies to this window.
      }
    }

    function hexToRgba(hex, opacity) {
      const value = parseInt(hex.slice(1), 16);
      return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
    }

    function applySubtitleStyle() {
      const { subtitles, subtitleStyle } = active;
      const font = FONTS[subtitleStyle.font] || FONTS[DEFAULT_STYLE.font];
      subtitles.style.setProperty("--sub-font", font.family);
      subtitles.style.setProperty("--sub-scale", subtitleStyle.size / 100);
      subtitles.style.setProperty("--sub-weight", subtitleStyle.bold ? 700 : 500);
      subtitles.style.setProperty("--sub-color", subtitleStyle.color);
      subtitles.style.setProperty(
        "--sub-bg",
        hexToRgba(subtitleStyle.background, subtitleStyle.opacity / 100)
      );
      subtitles.style.textAlign = subtitleStyle.align;
      subtitles.dataset.position = subtitleStyle.position;
      // The dark outline keeps text readable on the picture; on a solid
      // background it only smudges the letters.
      subtitles.classList.toggle("outlined", subtitleStyle.opacity < 50);
    }

    function buildPanel(pipDocument) {
      const element = pipDocument.createElement("div");
      element.id = "panel";
      element.hidden = true;
      const refreshers = [];
      const tabs = pipDocument.createElement("div");
      tabs.className = "tabs";
      element.append(tabs);
      const pages = [];
      let page = null; // The tab page that new rows go into.

      const change = (key, value) => {
        active.subtitleStyle[key] = value;
        applySubtitleStyle();
        saveSubtitleStyle(active.subtitleStyle);
        refresh();
      };
      const refresh = () => refreshers.forEach((refresher) => refresher());

      const showPage = (shown) => {
        for (const entry of pages) {
          entry.page.hidden = entry !== shown;
          entry.tab.classList.toggle("on", entry === shown);
        }
      };

      const tab = (title) => {
        const button = pipDocument.createElement("button");
        button.className = "tab";
        button.textContent = title;
        page = pipDocument.createElement("div");
        page.className = "page";
        const entry = { tab: button, page };
        button.addEventListener("click", () => showPage(entry));
        pages.push(entry);
        tabs.append(button);
        element.append(page);
      };

      const row = (labelText) => {
        const container = pipDocument.createElement("div");
        container.className = "row";
        const label = pipDocument.createElement("span");
        label.className = "label";
        label.textContent = labelText;
        const options = pipDocument.createElement("div");
        options.className = "options";
        const value = pipDocument.createElement("span");
        value.className = "value";
        container.append(label, options, value);
        page.append(container);
        return { options, value };
      };

      const choices = (labelText, key, entries, decorate, segmented = true) => {
        const { options } = row(labelText);
        options.classList.toggle("segmented", segmented);
        for (const [value, text] of entries) {
          const button = pipDocument.createElement("button");
          button.className = "chip";
          button.textContent = text;
          decorate?.(button, value);
          button.addEventListener("click", () => change(key, value));
          refreshers.push(() =>
            button.classList.toggle("on", active.subtitleStyle[key] === value)
          );
          options.append(button);
        }
      };

      const swatches = (labelText, key, colors) => {
        choices(labelText, key, colors.map((color) => [color, ""]), (button, color) => {
          button.className = "swatch";
          button.style.background = color;
          button.title = color;
        }, false);
      };

      const slider = (labelText, key, min, max, step, format) => {
        const { options, value } = row(labelText);
        const input = pipDocument.createElement("input");
        input.type = "range";
        input.min = min;
        input.max = max;
        input.step = step;
        input.addEventListener("input", () => change(key, Number(input.value)));
        refreshers.push(() => {
          input.value = active.subtitleStyle[key];
          const fill = ((active.subtitleStyle[key] - min) / (max - min)) * 100;
          input.style.setProperty("--fill", fill + "%");
          value.textContent = format(active.subtitleStyle[key]);
        });
        options.append(input);
      };

      tab("Text");
      choices(
        "Font",
        "font",
        Object.entries(FONTS).map(([key, { label }]) => [key, label]),
        (button, key) => {
          button.style.fontFamily = FONTS[key].family;
        }
      );
      choices("Weight", "bold", [[false, "Regular"], [true, "Bold"]]);
      slider("Size", "size", 50, 250, 10, (size) => size + "%");
      swatches("Colour", "color", TEXT_COLORS);

      tab("Background");
      swatches("Colour", "background", BACKGROUND_COLORS);
      slider("Opacity", "opacity", 0, 100, 5, (opacity) =>
        opacity ? opacity + "%" : "Off"
      );

      tab("Layout");
      choices("Position", "position", [["top", "Top"], ["bottom", "Bottom"]]);
      choices("Align", "align", [
        ["left", "Left"],
        ["center", "Centre"],
        ["right", "Right"],
      ]);

      const spacer = pipDocument.createElement("span");
      spacer.className = "spacer";
      const reset = pipDocument.createElement("button");
      reset.className = "link";
      reset.textContent = "Reset";
      reset.title = "Restore the default subtitle style";
      reset.addEventListener("click", () => {
        active.subtitleStyle = { ...DEFAULT_STYLE };
        applySubtitleStyle();
        saveSubtitleStyle(active.subtitleStyle);
        refresh();
      });
      tabs.append(spacer, reset);
      showPage(pages[0]);

      return { element, refresh };
    }

    // ---- Playback controls ----

    function formatTime(seconds) {
      if (!Number.isFinite(seconds)) {
        return "0:00";
      }
      const total = Math.max(0, Math.floor(seconds));
      const hours = Math.floor(total / 3600);
      const minutes = Math.floor((total % 3600) / 60);
      const rest = String(total % 60).padStart(2, "0");
      return hours
        ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
        : `${minutes}:${rest}`;
    }

    // Finds the page's own seek bar: an element that reports its position
    // through aria-valuenow and aria-valuemax.
    function findPageSeekBar() {
      let best = null;
      for (const element of queryAllDeep("[aria-valuenow][aria-valuemax]")) {
        const max = parseFloat(element.getAttribute("aria-valuemax"));
        const name = `${element.className} ${element.getAttribute("aria-label")}`;
        if (/volume/i.test(name) || !(max > 100)) {
          continue; // A volume slider, or too short to be a video.
        }
        if (!best || max > best.max) {
          best = { element, max };
        }
      }
      return best?.element;
    }

    // The page only keeps its seek bar while its controls are showing, so a
    // pretend pointer movement brings them up for a moment.
    function nudgePageControls() {
      const target = active.placeholder.parentElement || document.body;
      const rect = target.getBoundingClientRect();
      for (const type of ["pointermove", "mousemove"]) {
        target.dispatchEvent(
          new MouseEvent(type, {
            bubbles: true,
            clientX: rect.left + rect.width / 2,
            clientY: rect.top + rect.height / 2,
          })
        );
      }
    }

    // Reads the video's position from the page's seek bar. The page removes
    // or stops updating the bar while its controls are hidden, so the last
    // reading is kept and carried forward with the video's own clock.
    function readPageTimeline(video) {
      const state = active.pageTimeline;
      if (!state.element?.isConnected && Date.now() - state.lastSearch > 2000) {
        state.lastSearch = Date.now();
        state.element = findPageSeekBar();
        state.lastNow = null;
        if (!state.element && !state.known) {
          nudgePageControls();
        }
      }
      if (state.element?.isConnected) {
        const read = (name) => parseFloat(state.element.getAttribute(name));
        let now = read("aria-valuenow");
        let end = read("aria-valuemax");
        let start = read("aria-valuemin") || 0;
        if (Number.isFinite(now) && end > start) {
          if (end > 86400) {
            // Longer than a day in seconds, so the page counts in milliseconds.
            now /= 1000;
            end /= 1000;
            start /= 1000;
          }
          state.start = start;
          state.end = end;
          if (now !== state.lastNow) {
            state.lastNow = now;
            const predicted = video.currentTime + state.offset;
            if (!state.known || !(Math.abs(predicted - now) <= 1.5)) {
              state.offset = now - video.currentTime;
            }
          }
          state.known = true;
        }
      }
      if (!state.known) {
        return null;
      }
      const { start, end } = state;
      const current = Math.min(end, Math.max(start, video.currentTime + state.offset));
      return { current, start, end };
    }

    // Where the video is, as { current, start, end } in seconds, or null when
    // that cannot be told. Streaming players often report an endless
    // duration on the video itself, hence the other sources.
    function getTimeline(video) {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        return { current: video.currentTime, start: 0, end: video.duration };
      }
      // The video's seekable range is no substitute: on these players it
      // covers only the part downloaded so far.
      return readPageTimeline(video);
    }

    // How far past the current position the video is already downloaded.
    function bufferedAhead(video) {
      for (let index = 0; index < video.buffered.length; index++) {
        const start = video.buffered.start(index);
        const end = video.buffered.end(index);
        if (start <= video.currentTime && video.currentTime <= end) {
          return end - video.currentTime;
        }
      }
      return 0;
    }

    function seekBy(seconds) {
      if (!active || !site.canSeek) {
        return;
      }
      if (site.seekThroughPlayer) {
        chrome.runtime.sendMessage({ type: "seekThroughPlayer", seconds });
        return;
      }
      const { video } = active;
      const end = Number.isFinite(video.duration) ? video.duration : Infinity;
      video.currentTime = Math.min(end, Math.max(0, video.currentTime + seconds));
    }

    function togglePlayback() {
      if (!active) {
        return;
      }
      if (active.video.paused) {
        active.video.play();
      } else {
        active.video.pause();
      }
    }

    function setPanelOpen(open) {
      active.panel.element.hidden = !open;
      active.controls.subtitlesButton.classList.toggle("on", open);
      refreshControlsVisibility();
      update();
    }

    function setControlsOpen(open) {
      active.controlsOpen = open;
      if (!open) {
        active.panel.element.hidden = true;
        active.controls.subtitlesButton.classList.remove("on");
        update();
      }
      refreshControlsVisibility();
    }

    function refreshControlsVisibility() {
      const { pipWindow, panel, controlsOpen } = active;
      pipWindow.document.body.classList.toggle(
        "controls-visible",
        controlsOpen || !panel.element.hidden
      );
    }

    function createIcon(pipDocument, name) {
      const namespace = "http://www.w3.org/2000/svg";
      const svg = pipDocument.createElementNS(namespace, "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      const path = pipDocument.createElementNS(namespace, "path");
      path.setAttribute("d", ICONS[name]);
      svg.append(path);
      svg.setIcon = (other) => path.setAttribute("d", ICONS[other]);
      return svg;
    }

    function buildControls(pipDocument, video) {
      const element = pipDocument.createElement("div");
      element.id = "controls";
      const button = (icon, title, onClick, className = "") => {
        const control = pipDocument.createElement("button");
        control.className = "icon-button " + className;
        control.title = title;
        control.icon = createIcon(pipDocument, icon);
        control.append(control.icon);
        control.addEventListener("click", onClick);
        element.append(control);
        return control;
      };
      const skipButton = (seconds, title, className) => {
        const control = button("skip", title, () => seekBy(seconds), className);
        const badge = pipDocument.createElement("span");
        badge.className = "badge";
        badge.textContent = SEEK_STEP;
        control.append(badge);
        return control;
      };

      // The handle is all that shows while the controls are folded away;
      // the arrow at the end of the row folds them again.
      const handle = pipDocument.createElement("button");
      handle.id = "handle";
      handle.title = "Show controls";
      const grip = pipDocument.createElement("span");
      grip.className = "grip";
      handle.append(grip);
      const center = pipDocument.createElement("div");
      center.id = "center";
      center.icon = createIcon(pipDocument, "play");
      center.append(center.icon);
      const onPause = () => {
        center.icon.setIcon("play");
        center.classList.remove("flash");
        center.classList.add("paused");
      };
      const onPlay = () => {
        center.icon.setIcon("pause");
        center.classList.remove("paused", "flash");
        void center.offsetWidth; // Restarts the animation.
        center.classList.add("flash");
      };
      video.addEventListener("pause", onPause);
      video.addEventListener("play", onPlay);
      if (video.paused) {
        onPause();
      }
      handle.addEventListener("click", () => setControlsOpen(true));
      const grabber = pipDocument.createElement("button");
      grabber.className = "icon-button";
      grabber.title = "Hide controls";
      grabber.append(createIcon(pipDocument, "down"));
      grabber.addEventListener("click", () => setControlsOpen(false));

      let slider = null;
      let back = null;
      let forward = null;
      let elapsed = null;
      let remaining = null;
      let showTotal = false;
      let dragging = false;
      let pending = null; // Where the last seek is heading: { target, expires }.
      let queued = false; // A newer position is waiting for the video.
      let onSeeked = null;
      if (site.canSeek) {
        const timelineRow = pipDocument.createElement("div");
        timelineRow.className = "timeline";
        const track = pipDocument.createElement("div");
        track.className = "track";
        const tooltip = pipDocument.createElement("span");
        tooltip.className = "tooltip";
        elapsed = pipDocument.createElement("span");
        elapsed.className = "time";
        remaining = pipDocument.createElement("button");
        remaining.className = "time";
        remaining.title = "Switch between time left and total length";
        remaining.addEventListener("click", () => {
          showTotal = !showTotal;
          refresh();
        });
        slider = pipDocument.createElement("input");
        slider.type = "range";
        slider.className = "seek";
        slider.min = 0;
        slider.max = 1000;
        // The bubble shows the time under the pointer.
        slider.addEventListener("pointermove", (event) => {
          const timeline = getTimeline(video);
          if (!timeline) {
            return;
          }
          const fraction = Math.min(1, Math.max(0, event.offsetX / slider.offsetWidth));
          tooltip.textContent = formatTime(fraction * (timeline.end - timeline.start));
          tooltip.style.left = fraction * 100 + "%";
        });
        slider.addEventListener("pointerdown", () => (dragging = true));
        slider.addEventListener("pointerup", () => (dragging = false));
        slider.addEventListener("pointercancel", () => (dragging = false));
        const seekToSlider = () => {
          const timeline = getTimeline(video);
          if (!timeline) {
            return;
          }
          const { current, start, end } = timeline;
          const target = start + (slider.value / 1000) * (end - start);
          // The bar stays where the user put it until the video gets there.
          pending = { target, expires: Date.now() + SEEK_PATIENCE };
          if (video.seeking && dragging) {
            // The video is still busy with the previous seek. Asking again
            // now would only pile seeks up and freeze the picture, so the
            // newest position is taken when that seek ends.
            queued = true;
            return;
          }
          queued = false;
          if (Math.abs(target - current) < 0.5) {
            return; // Already there; a second seek would only stutter.
          }
          // Moving by the difference works whatever clock the video uses.
          seekBy(target - current);
        };
        onSeeked = () => {
          if (queued) {
            seekToSlider();
          }
        };
        video.addEventListener("seeked", onSeeked);
        slider.addEventListener("input", () => {
          slider.style.setProperty("--fill", slider.value / 10 + "%");
          // A seek through the player is slow, so it waits for the release.
          if (!site.seekThroughPlayer) {
            seekToSlider();
          }
          refresh();
        });
        slider.addEventListener("change", () => {
          dragging = false;
          seekToSlider();
        });
        track.append(slider, tooltip);
        timelineRow.append(elapsed, track, remaining);
        element.append(timelineRow);
        back = skipButton(-SEEK_STEP, "Back 10 seconds", "back");
      }
      const play = button("play", "Play or pause", togglePlayback, "primary");
      if (site.canSeek) {
        forward = skipButton(SEEK_STEP, "Forward 10 seconds", "forward");
      }
      // The volume slider stays folded away until the pointer is on the
      // speaker button, which itself mutes and unmutes.
      const volumeGroup = pipDocument.createElement("span");
      volumeGroup.className = "volume";
      const mute = button("volume", "Mute or unmute", () => {
        video.muted = !video.muted;
      });
      const volume = pipDocument.createElement("input");
      volume.type = "range";
      volume.min = 0;
      volume.max = 100;
      volume.title = "Volume";
      volume.addEventListener("input", () => {
        video.volume = volume.value / 100;
        video.muted = video.volume === 0;
      });
      volumeGroup.append(mute, volume);
      const subtitlesButton = button("subtitles", "Subtitle style", () =>
        setPanelOpen(active.panel.element.hidden)
      );

      // Second row: volume on the left, playback in the middle, the rest on
      // the right. The outer groups share the spare width equally, which
      // keeps the playback buttons in the centre.
      const group = (name, ...controls) => {
        const container = pipDocument.createElement("div");
        container.className = "group " + name;
        container.append(...controls.filter(Boolean));
        element.append(container);
      };
      group("left", volumeGroup);
      group("center", back, play, forward);
      group("right", subtitlesButton, grabber);

      const refresh = () => {
        play.icon.setIcon(video.paused ? "play" : "pause");
        const level = video.muted ? 0 : Math.round(video.volume * 100);
        mute.icon.setIcon(level === 0 ? "muted" : "volume");
        if (pipDocument.activeElement !== volume) {
          volume.value = level;
        }
        volume.style.setProperty("--fill", level + "%");
        const timeline = slider && getTimeline(video);
        if (timeline) {
          const { start, end } = timeline;
          let { current } = timeline;
          if (
            pending &&
            !dragging &&
            (Date.now() > pending.expires ||
              (!video.seeking && Math.abs(current - pending.target) < 2))
          ) {
            pending = null;
          }
          if (dragging || pending) {
            // Show the time under the handle, not where the video still is.
            current = start + (slider.value / 1000) * (end - start);
          } else {
            slider.value = ((current - start) / (end - start)) * 1000;
            slider.style.setProperty("--fill", slider.value / 10 + "%");
          }
          const buffered = Math.min(end, current + bufferedAhead(video));
          slider.style.setProperty(
            "--buffer",
            ((buffered - start) / (end - start)) * 100 + "%"
          );
          elapsed.textContent = formatTime(current - start);
          remaining.textContent = showTotal
            ? formatTime(end - start)
            : "-" + formatTime(end - current);
        }
      };
      const events = [
        "play",
        "pause",
        "timeupdate",
        "seeking",
        "seeked",
        "volumechange",
        "durationchange",
      ];
      for (const name of events) {
        video.addEventListener(name, refresh);
      }
      refresh();
      return {
        element,
        handle,
        center,
        subtitlesButton,
        remove: () => {
          video.removeEventListener("pause", onPause);
          video.removeEventListener("play", onPlay);
          if (onSeeked) {
            video.removeEventListener("seeked", onSeeked);
          }
          for (const name of events) {
            video.removeEventListener(name, refresh);
          }
        },
      };
    }

    function onVideoClick() {
      if (!active) {
        return;
      }
      if (!active.panel.element.hidden) {
        setPanelOpen(false);
        return;
      }
      togglePlayback();
    }

    // ---- Window ----

    async function open(video) {
      if (active) {
        return;
      }
      const ratio = video.videoWidth / video.videoHeight || 16 / 9;
      // Opening the window must come first: it needs the user's key press or
      // click, which Chrome forgets after a short while.
      const pipWindow = await documentPictureInPicture.requestWindow({
        width: WINDOW_WIDTH,
        height: Math.round(WINDOW_WIDTH / ratio),
      });
      const wasPlaying = !video.paused;
      const pipDocument = pipWindow.document;
      const style = pipDocument.createElement("style");
      style.textContent = STYLE;
      const subtitles = pipDocument.createElement("div");
      subtitles.id = "subtitles";
      const text = pipDocument.createElement("span");
      subtitles.append(text);

      // The placeholder marks where the video goes back to.
      const placeholder = document.createComment("picture-in-picture video");
      video.replaceWith(placeholder);
      active = {
        video,
        pipWindow,
        placeholder,
        subtitles,
        text,
        style: video.getAttribute("style"),
        subtitleStyle: { ...DEFAULT_STYLE },
        controlsOpen: false,
        pageTimeline: {
          element: null,
          lastNow: null,
          lastSearch: 0,
          known: false,
          start: 0,
          end: 0,
          offset: 0,
        },
      };
      video.removeAttribute("style");
      active.controls = buildControls(pipDocument, video);
      active.panel = buildPanel(pipDocument);
      pipDocument.head.append(style);
      pipDocument.body.append(
        video,
        subtitles,
        active.controls.center,
        active.controls.handle,
        active.controls.element,
        active.panel.element
      );
      applySubtitleStyle();
      active.panel.refresh();
      if (wasPlaying) {
        video.play();
      }

      // The page changes its subtitle elements as the video plays; timeupdate
      // also covers players that keep them inside a shadow root.
      active.observer = new MutationObserver(update);
      active.observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      video.addEventListener("timeupdate", update);
      video.addEventListener("click", onVideoClick);
      pipDocument.addEventListener("keydown", (event) => {
        if (event.code === "Space") {
          event.preventDefault();
          togglePlayback();
        } else if (event.code === "ArrowLeft") {
          seekBy(-SEEK_STEP);
        } else if (event.code === "ArrowRight") {
          seekBy(SEEK_STEP);
        } else if (event.code === "Escape" && active) {
          setPanelOpen(false);
        }
      });
      pipWindow.addEventListener("pagehide", restore, { once: true });
      update();

      const opened = active;
      const subtitleStyle = await loadSubtitleStyle();
      if (active === opened) {
        active.subtitleStyle = subtitleStyle;
        applySubtitleStyle();
        active.panel.refresh();
      }
    }

    function restore() {
      if (!active) {
        return;
      }
      const { video, observer, placeholder, style, controls } = active;
      active = null;
      observer.disconnect();
      controls.remove();
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("click", onVideoClick);
      const wasPlaying = !video.paused;
      if (style === null) {
        video.removeAttribute("style");
      } else {
        video.setAttribute("style", style);
      }
      if (placeholder.isConnected) {
        placeholder.replaceWith(video);
        if (wasPlaying) {
          video.play();
        }
      }
    }

    // These sites' players switch Picture-in-Picture off on their video,
    // which would make the extension skip it.
    function allowPictureInPicture() {
      if (!site) {
        return;
      }
      for (const video of queryAllDeep("video")) {
        video.disablePictureInPicture = false;
      }
    }

    function close() {
      active?.pipWindow.close();
    }

    return {
      supported,
      allowPictureInPicture,
      open,
      close,
      isOpen: () => Boolean(active),
    };
  })();
}
