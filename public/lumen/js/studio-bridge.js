/* Paper Shaders Studio bridge for LUMEN Shaders (same-origin iframe). */
(function () {
  var isEmbed = location.search.indexOf("embed=1") !== -1;
  if (!isEmbed) return;

  var style = document.createElement("style");
  style.textContent = [
    "body.studio-embed:not(.studio-native-ui) .topbar,",
    "body.studio-embed:not(.studio-native-ui) .rail,",
    "body.studio-embed:not(.studio-native-ui) .stage-meta {",
    "  display: none !important;",
    "}",
    "body.studio-embed:not(.studio-native-ui) .app {",
    "  height: 100vh !important;",
    "}",
    "body.studio-embed:not(.studio-native-ui) .stage {",
    "  background: #090e18 !important;",
    "}",
    "body.studio-embed:not(.studio-native-ui) .canvas-frame {",
    "  padding: 0 !important;",
    "}",
    "body.studio-embed:not(.studio-native-ui) .canvas-shell {",
    "  width: 100vw !important;",
    "  height: 100vh !important;",
    "}",
    "body.studio-embed:not(.studio-native-ui) #view,",
    "body.studio-embed:not(.studio-native-ui) .canvas-boot {",
    "  width: 100vw !important;",
    "  height: 100vh !important;",
    "  max-width: none !important;",
    "  max-height: none !important;",
    "  border-radius: 0 !important;",
    "  box-shadow: none !important;",
    "}",
    "body.studio-embed .canvas-boot {",
    "  background: radial-gradient(circle at 40% 40%, #102a52 0%, #090e18 75%) !important;",
    "}"
  ].join("\n");
  document.head.appendChild(style);
  document.body.classList.add("studio-embed");

  var urlParams = new URLSearchParams(location.search);
  var exportMode = urlParams.get("export") === "1";
  var exportWidth = Number(urlParams.get("width")) || 0;
  var exportHeight = Number(urlParams.get("height")) || 0;
  var nativeUI = false;
  var baseLoop = 7.5;
  var bridgeActive = null;
  var currentSpeed = 0.8;
  var pendingApply = null;
  var appliedPresetId = null;
  var studioBaselineId = null;
  var studioBaseline = null;

  var SYNC_PARAM_KEYS = [
    "scale", "complex", "warp", "flow", "stretch",
    "light", "gloss", "lightAngle", "irid", "glow",
    "grain", "cell", "lines", "ca", "vig", "soft",
    "contrast", "sat", "travel", "seed", "loop"
  ];

  var origFitCanvas = window.fitCanvas;

  function resizeFullBleed() {
    var canvas = document.getElementById("view");
    var boot = document.getElementById("canvas-boot");
    var w = exportMode && exportWidth > 0 ? exportWidth : Math.max(320, window.innerWidth);
    var h = exportMode && exportHeight > 0 ? exportHeight : Math.max(180, window.innerHeight);
    if (canvas) {
      canvas.style.width = w + "px";
      canvas.style.height = h + "px";
    }
    if (boot) {
      boot.style.width = w + "px";
      boot.style.height = h + "px";
    }
    if (window.Engine && Engine.isReady() && !Engine.isLost()) {
      var dpr = exportMode ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      var bufW = exportMode && exportWidth > 0 ? exportWidth : 2 * Math.round((w * dpr) / 2);
      var bufH = exportMode && exportHeight > 0 ? exportHeight : 2 * Math.round((h * dpr) / 2);
      Engine.setMaxFps(60);
      Engine.setSize(bufW, bufH);
      if (typeof updateMeta === "function") updateMeta();
    }
  }

  window.fitCanvas = function (preview) {
    if (isEmbed && !nativeUI) {
      resizeFullBleed();
      return;
    }
    if (typeof origFitCanvas === "function") {
      origFitCanvas(preview);
    }
  };

  window.addEventListener("resize", function () {
    if (isEmbed && !nativeUI) {
      resizeFullBleed();
    }
  });

  // Arrow navigation belongs to the parent studio unless a native LUMEN
  // editor control has focus. This keeps iframe focus consistent with canvas.
  window.addEventListener("keydown", function (event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    var el = event.target;
    var editing = el && el.closest && el.closest("input,textarea,select,[contenteditable=\"true\"],[role=\"slider\"]");
    if (editing || nativeUI) return;
    event.preventDefault();
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: "LUMEN_ARROW_NAV", direction: event.key === "ArrowLeft" ? "prev" : "next" }, location.origin);
    }
  });

  function mapColorsToFourSlots(colors) {
    if (!Array.isArray(colors) || colors.length < 2) return null;
    if (colors.length === 2) {
      return [colors[0], colors[1], colors[0], colors[1]];
    }
    if (colors.length === 3) {
      return [colors[0], colors[1], colors[2], colors[0]];
    }
    return [colors[0], colors[1], colors[2], colors[3]];
  }

  function applyState(cfg) {
    if (!window.P) {
      pendingApply = cfg;
      return;
    }
    if (typeof cfg.presetId === "string" && cfg.presetId) {
      appliedPresetId = cfg.presetId;
    }
    if (typeof cfg.mode === "number") {
      P.mode = cfg.mode;
      P.genomeOn = false;
      P.synthOn = false;
    }
    if (cfg.params && typeof cfg.params === "object") {
      Object.keys(cfg.params).forEach(function (k) {
        if (k === "loop") {
          baseLoop = cfg.params[k];
        } else {
          P[k] = cfg.params[k];
        }
      });
    }
    var mapped = mapColorsToFourSlots(cfg.colors);
    if (mapped) {
      P.c1 = mapped[0];
      P.c2 = mapped[1];
      P.c3 = mapped[2];
      P.c4 = mapped[3];
      P.hue = 0;
    }
    if (typeof cfg.bg === "string") {
      P.bg = cfg.bg;
    }
    if (typeof cfg.speed === "number") {
      currentSpeed = Math.max(0.1, cfg.speed);
    }
    P.loop = Math.max(3.0, Math.min(45, baseLoop / Math.max(0.1, currentSpeed)));
    if (typeof cfg.playing === "boolean" && window.Engine) {
      if (typeof setPlayingUI === "function") {
        setPlayingUI(cfg.playing);
      } else {
        Engine.setPlaying(cfg.playing);
      }
    }
    if (window.Engine && typeof cfg.playing === "boolean") {
      var active = cfg.playing && !exportMode;
      if (active !== bridgeActive) {
        bridgeActive = active;
        if (active) Engine.resume();
        else { Engine.suspend(); Engine.renderAt(Engine.currentPhase()); }
      }
    }
    if (typeof refreshAll === "function") {
      try {
        refreshAll();
      } catch (_e) {}
    }
    if (window.Engine && Engine.isReady() && !Engine.isPlaying()) {
      Engine.renderAt(Engine.currentPhase());
    }
  }

  function snapshotState(cfg) {
    return {
      mode: cfg.mode,
      params: cfg.params && Object.assign({}, cfg.params),
      colors: mapColorsToFourSlots(cfg.colors),
      bg: cfg.bg,
      speed: typeof cfg.speed === "number" ? cfg.speed : currentSpeed
    };
  }

  function setStudioBaseline(cfg) {
    if (cfg && cfg.presetId && cfg.presetId !== studioBaselineId) {
      studioBaselineId = cfg.presetId;
      studioBaseline = snapshotState(cfg);
    }
  }

  function valuesEqual(a, b) {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.0001;
    return a === b;
  }

  function isStudioModified() {
    if (!studioBaseline || !window.P) return false;
    if (typeof studioBaseline.mode === "number" && P.mode !== studioBaseline.mode) return true;
    if (studioBaseline.params) {
      for (var key in studioBaseline.params) {
        if (key === "loop") continue;
        if (!valuesEqual(P[key], studioBaseline.params[key])) return true;
      }
    }
    if (studioBaseline.colors && [P.c1, P.c2, P.c3, P.c4].some(function (value, i) { return value !== studioBaseline.colors[i]; })) return true;
    if (studioBaseline.bg && P.bg !== studioBaseline.bg) return true;
    if (typeof studioBaseline.speed === "number" && Math.abs(currentSpeed - studioBaseline.speed) > 0.0001) return true;
    return false;
  }

  function readLiveParams() {
    if (!window.P) return null;
    var out = {};
    for (var i = 0; i < SYNC_PARAM_KEYS.length; i++) {
      var k = SYNC_PARAM_KEYS[i];
      if (k === "loop") {
        out.loop = baseLoop;
      } else if (typeof P[k] === "number" || typeof P[k] === "boolean") {
        out[k] = P[k];
      }
    }
    return {
      mode: P.mode,
      colors: [P.c1, P.c2, P.c3, P.c4],
      bg: P.bg,
      params: out
    };
  }

  window.LUMEN_STUDIO = {
    applyPreset: function (cfg) {
      setStudioBaseline(cfg || {});
      applyState(cfg || {});
    },
    resetPreset: function (cfg) {
      studioBaselineId = null;
      setStudioBaseline(cfg || {});
      applyState(cfg || {});
    },
    isModified: function () {
      return isStudioModified();
    },
    getLiveState: function () {
      return readLiveParams();
    },
    setColors: function (colors, bg) {
      applyState({ colors: colors, bg: bg });
    },
    setSpeed: function (speed) {
      applyState({ speed: speed });
    },
    setPlaying: function (playing) {
      applyState({ playing: playing });
    },
    setNativeUI: function (show) {
      nativeUI = !!show;
      document.body.classList.toggle("studio-native-ui", nativeUI);
      setTimeout(function () {
        window.fitCanvas(false);
      }, 20);
    },
    openNativeExport: function (kind) {
      if (window.Modals && typeof Modals.openExport === "function") {
        Modals.openExport(kind || "video");
      }
    },
    getCanvas: function () {
      return document.getElementById("view");
    },
    renderAt: function (phase) {
      Engine.suspend();
      Engine.renderAt(((phase % 1) + 1) % 1);
      var gl = document.getElementById("view").getContext("webgl2");
      if (gl) gl.finish();
    },
    currentPhase: function () { return Engine.currentPhase(); },
    isReady: function (expectedPresetId) {
      if (!(window.Engine && Engine.isReady())) return false;
      if (expectedPresetId && appliedPresetId !== expectedPresetId) return false;
      return true;
    }
  };

  /* Poll briefly for Engine ready so full-bleed sizing & pending preset apply cleanly */
  var readyTimer = setInterval(function () {
    if (window.Engine && Engine.isReady()) {
      clearInterval(readyTimer);
      if (pendingApply) {
        applyState(pendingApply);
        pendingApply = null;
      }
      if (!nativeUI) {
        resizeFullBleed();
      }
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: "LUMEN_STUDIO_READY" }, location.origin);
      }
    }
  }, 80);
  window.addEventListener("pagehide", function () {
    clearInterval(readyTimer);
    if (window.Engine) Engine.suspend();
  });
})();
