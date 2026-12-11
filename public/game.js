(() => {
  "use strict";

  /* =========================================================================
   * 1. CONFIGURATION & CONSTANTS
   * ========================================================================= */
  const CONFIG = {
    canvasWidth: 400,
    canvasHeight: 600,
    groundHeight: 72,
    bird: {
      x: 106,
      startY: 256,
      radius: 11.5, // Slightly forgiving hitbox vs visual size
      gravity: 1450,
      flapVelocity: -435,
      maxFallSpeed: 620,
    },
    pipes: {
      width: 60,
      capHeight: 24,
      capOverhang: 4,
      minTopMargin: 56,
      minBottomMargin: 56,
      baseSpeed: 155,
      maxSpeed: 290,
      speedPerPoint: 2.6,
      baseGap: 158,
      minGap: 108,
      gapShrinkPerPoint: 0.95,
      baseSpacing: 235,
      minSpacing: 196,
      spacingShrinkPerPoint: 0.75,
    },
    gameOverInputCooldownMs: 380,
    maxLeaderboardEntries: 10,
    storageKeys: {
      nickname: "flappy_arcade_nickname",
      personalBest: "flappy_arcade_best",
      leaderboard: "flappy_arcade_leaderboard",
      muted: "flappy_arcade_muted",
    },
  };

  const MEDALS = [
    { id: "platinum", name: "PLATINUM", short: "P", threshold: 50, cssClass: "medal-platinum" },
    { id: "gold", name: "GOLD", short: "G", threshold: 35, cssClass: "medal-gold" },
    { id: "silver", name: "SILVER", short: "S", threshold: 20, cssClass: "medal-silver" },
    { id: "bronze", name: "BRONZE", short: "B", threshold: 10, cssClass: "medal-bronze" },
  ];

  const DIFFICULTY_TIERS = [
    { minScore: 0, label: "LV 1 • CHILL", pipeHue: "#36d977", pipeDark: "#1c8a47", pipeLight: "#7ff5ac" },
    { minScore: 8, label: "LV 2 • BRISK", pipeHue: "#2fd4b5", pipeDark: "#167d6a", pipeLight: "#80fae4" },
    { minScore: 18, label: "LV 3 • TURBO", pipeHue: "#3bb2ff", pipeDark: "#1a649e", pipeLight: "#8dd6ff" },
    { minScore: 30, label: "LV 4 • HYPER", pipeHue: "#a86bff", pipeDark: "#5b2ea3", pipeLight: "#d2b0ff" },
    { minScore: 45, label: "LV 5 • INSANE", pipeHue: "#ff5a7a", pipeDark: "#9e233c", pipeLight: "#ff9cb0" },
  ];

  const STATES = {
    NICKNAME: "NICKNAME",
    READY: "READY",
    PLAYING: "PLAYING",
    PAUSED: "PAUSED",
    DYING: "DYING",
    GAMEOVER: "GAMEOVER",
  };

  /* =========================================================================
   * 2. LOCAL STORAGE SERVICE (Drop-in boundary for future Cloud / Firebase)
   * ========================================================================= */
  const LocalStorageService = {
    isLocalOnly: true,

    getNickname() {
      try {
        return localStorage.getItem(CONFIG.storageKeys.nickname) || "";
      } catch {
        return "";
      }
    },

    setNickname(nickname) {
      try {
        localStorage.setItem(CONFIG.storageKeys.nickname, nickname);
      } catch {
        // Ignore storage quota / privacy mode errors
      }
    },

    getPersonalBest() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKeys.personalBest);
        const parsed = Number.parseInt(raw || "0", 10);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
      } catch {
        return 0;
      }
    },

    setPersonalBest(score) {
      try {
        localStorage.setItem(CONFIG.storageKeys.personalBest, String(score));
      } catch {
        // Ignore storage errors
      }
    },

    getLeaderboard() {
      try {
        const raw = localStorage.getItem(CONFIG.storageKeys.leaderboard);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    },

    submitRun(entry) {
      const current = this.getLeaderboard();
      const updated = [...current, entry]
        .sort((a, b) => b.score - a.score || b.timestamp - a.timestamp)
        .slice(0, CONFIG.maxLeaderboardEntries);
      try {
        localStorage.setItem(CONFIG.storageKeys.leaderboard, JSON.stringify(updated));
      } catch {
        // Ignore storage errors
      }
      return updated;
    },

    clearLeaderboard() {
      try {
        localStorage.removeItem(CONFIG.storageKeys.leaderboard);
      } catch {
        // Ignore storage errors
      }
      return [];
    },

    getMuted() {
      try {
        return localStorage.getItem(CONFIG.storageKeys.muted) === "true";
      } catch {
        return false;
      }
    },

    setMuted(muted) {
      try {
        localStorage.setItem(CONFIG.storageKeys.muted, String(Boolean(muted)));
      } catch {
        // Ignore storage errors
      }
    },
  };

  /* =========================================================================
   * 3. RETRO WEB AUDIO SYNTHESIZER
   * ========================================================================= */
  class SoundEngine {
    constructor(initiallyMuted) {
      this.muted = Boolean(initiallyMuted);
      this.ctx = null;
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(muted) {
      this.muted = Boolean(muted);
    }

    playTone({ freq, endFreq, duration, type = "square", gain = 0.08, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const startTime = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, startTime);
      if (endFreq !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
      }

      amp.gain.setValueAtTime(gain, startTime);
      amp.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

      osc.connect(amp);
      amp.connect(ctx.destination);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.01);
    }

    flap() {
      this.playTone({ freq: 290, endFreq: 520, duration: 0.085, type: "triangle", gain: 0.1 });
    }

    score() {
      this.playTone({ freq: 987.77, duration: 0.065, type: "square", gain: 0.065, delay: 0 });
      this.playTone({ freq: 1318.51, duration: 0.14, type: "square", gain: 0.065, delay: 0.065 });
    }

    milestone() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        this.playTone({ freq, duration: 0.11, type: "square", gain: 0.07, delay: idx * 0.065 });
      });
    }

    hit() {
      this.playTone({ freq: 160, endFreq: 48, duration: 0.18, type: "sawtooth", gain: 0.13 });
    }

    die() {
      this.playTone({ freq: 340, endFreq: 95, duration: 0.28, type: "square", gain: 0.08, delay: 0.08 });
    }

    ui() {
      this.playTone({ freq: 620, endFreq: 760, duration: 0.05, type: "triangle", gain: 0.06 });
    }
  }

  /* =========================================================================
   * 4. HELPERS (MEDALS, TIERS, VALIDATION)
   * ========================================================================= */
  function getMedalForScore(score) {
    for (const medal of MEDALS) {
      if (score >= medal.threshold) return medal;
    }
    return null;
  }

  function getNextMilestoneHint(score) {
    const ascending = [...MEDALS].reverse();
    for (const medal of ascending) {
      if (score < medal.threshold) {
        const remaining = medal.threshold - score;
        return `Next milestone: ${medal.name} at ${medal.threshold} pts (${remaining} to go)`;
      }
    }
    return "Top tier achieved: PLATINUM CROWN!";
  }

  function getDifficultyForScore(score) {
    let activeTier = DIFFICULTY_TIERS[0];
    for (const tier of DIFFICULTY_TIERS) {
      if (score >= tier.minScore) activeTier = tier;
    }
    const speed = Math.min(CONFIG.pipes.maxSpeed, CONFIG.pipes.baseSpeed + score * CONFIG.pipes.speedPerPoint);
    const gap = Math.max(CONFIG.pipes.minGap, CONFIG.pipes.baseGap - score * CONFIG.pipes.gapShrinkPerPoint);
    const spacing = Math.max(
      CONFIG.pipes.minSpacing,
      CONFIG.pipes.baseSpacing - score * CONFIG.pipes.spacingShrinkPerPoint
    );

    return {
      tier: activeTier,
      speed,
      gap,
      spacing,
    };
  }

  function sanitizeNickname(raw) {
    return raw.trim().toUpperCase();
  }

  function validateNickname(name) {
    if (!name) return "Enter a pilot callsign (2-12 characters).";
    if (name.length < 2 || name.length > 12) return "Callsign must be 2 to 12 characters.";
    if (!/^[A-Z0-9_-]+$/.test(name)) return "Use letters, numbers, _ or - only.";
    return "";
  }

  /* =========================================================================
   * 5. GAME ENGINE & RENDERER
   * ========================================================================= */
  class FlappyArcadeGame {
    constructor(dom, storage, sound) {
      this.dom = dom;
      this.storage = storage;
      this.sound = sound;
      this.ctx = dom.canvas.getContext("2d");

      this.nickname = this.storage.getNickname();
      this.personalBest = this.storage.getPersonalBest();
      this.leaderboard = this.storage.getLeaderboard();

      this.state = this.nickname ? STATES.READY : STATES.NICKNAME;
      this.score = 0;
      this.isNewBestRun = false;
      this.gameOverTimestamp = 0;
      this.lastFrameTime = 0;
      this.elapsedTime = 0;

      this.bird = {
        x: CONFIG.bird.x,
        y: CONFIG.bird.startY,
        vy: 0,
        rotation: 0,
        wingPhase: 0,
      };

      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.clouds = this.createClouds();
      this.stars = this.createStars();
      this.groundOffset = 0;
      this.cityOffset = 0;
      this.flashAlpha = 0;
      this.shakeTime = 0;
      this.currentTierLabel = DIFFICULTY_TIERS[0].label;

      this.bindEvents();
      this.syncHeaderAndSidebar();
      this.syncScreens();
      this.updateMuteUI();

      requestAnimationFrame((ts) => this.loop(ts));
    }

    createStars() {
      const stars = [];
      for (let i = 0; i < 34; i += 1) {
        stars.push({
          x: (i * 53 + 17) % CONFIG.canvasWidth,
          y: (i * 37 + 11) % 240,
          size: i % 4 === 0 ? 2 : 1,
          phase: i * 0.7,
        });
      }
      return stars;
    }

    createClouds() {
      return [
        { x: 45, y: 90, w: 66, speed: 12 },
        { x: 190, y: 62, w: 84, speed: 9 },
        { x: 325, y: 122, w: 58, speed: 14 },
      ];
    }

    /* ---------------- Event Binding ---------------- */
    bindEvents() {
      // Nickname form submit
      this.dom.nicknameForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveNickname();
      });

      this.dom.nicknameInput.addEventListener("input", () => {
        this.dom.nicknameError.hidden = true;
      });

      // Header & Overlay Buttons
      this.dom.pilotPillBtn.addEventListener("click", () => {
        this.sound.ui();
        this.openNicknameScreen();
      });

      this.dom.changePilotStartBtn.addEventListener("click", () => {
        this.sound.ui();
        this.openNicknameScreen();
      });

      this.dom.changePilotGameOverBtn.addEventListener("click", () => {
        this.sound.ui();
        this.openNicknameScreen();
      });

      this.dom.startPlayBtn.addEventListener("click", () => {
        this.triggerFlapOrStart();
      });

      this.dom.pauseBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.togglePause();
      });

      this.dom.resumeBtn.addEventListener("click", () => {
        this.togglePause();
      });

      this.dom.restartFromPauseBtn.addEventListener("click", () => {
        this.sound.ui();
        this.resetToReady();
      });

      this.dom.restartBtn.addEventListener("click", () => {
        this.sound.ui();
        this.resetToReady();
      });

      this.dom.muteBtn.addEventListener("click", (e) => {
        e.currentTarget.blur();
        this.toggleMute();
      });

      this.dom.clearLocalBtn.addEventListener("click", (e) => {
        e.currentTarget.blur();
        this.sound.ui();
        this.leaderboard = this.storage.clearLeaderboard();
        this.renderLeaderboard();
      });

      // Canvas Pointer (Mouse + Touch unified)
      this.dom.canvas.addEventListener("pointerdown", (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
        e.preventDefault();
        this.triggerFlapOrStart();
      });

      // Keyboard Controls
      window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : "";
        const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA";

        if (isTyping) {
          if (e.key === "Escape" && this.nickname) {
            this.resetToReady();
          }
          return;
        }

        if (e.code === "KeyM") {
          e.preventDefault();
          this.toggleMute();
          return;
        }

        if (e.code === "KeyP" || e.code === "Escape") {
          if (this.state === STATES.PLAYING || this.state === STATES.PAUSED) {
            e.preventDefault();
            this.togglePause();
          }
          return;
        }

        const isFlapKey = e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW";
        const isConfirmKey = e.code === "Enter";

        if (isFlapKey) {
          // Prevent page scroll or accidental activation of focused header/side buttons
          e.preventDefault();
        }

        if (isFlapKey || isConfirmKey) {
          if (e.repeat) return;

          if (this.state === STATES.READY && (isFlapKey || isConfirmKey)) {
            e.preventDefault();
            this.triggerFlapOrStart();
          } else if (this.state === STATES.PLAYING && isFlapKey) {
            this.triggerFlapOrStart();
          } else if (this.state === STATES.GAMEOVER && (isFlapKey || isConfirmKey)) {
            e.preventDefault();
            if (performance.now() - this.gameOverTimestamp >= CONFIG.gameOverInputCooldownMs) {
              this.sound.ui();
              this.resetToReady();
            }
          }
        }
      });
    }

    /* ---------------- State Transitions ---------------- */
    handleSaveNickname() {
      const cleaned = sanitizeNickname(this.dom.nicknameInput.value);
      const error = validateNickname(cleaned);
      if (error) {
        this.dom.nicknameError.textContent = error;
        this.dom.nicknameError.hidden = false;
        this.dom.nicknameInput.focus();
        return;
      }

      this.nickname = cleaned;
      this.storage.setNickname(cleaned);
      this.sound.ui();
      this.resetToReady();
    }

    openNicknameScreen() {
      if (this.state === STATES.PLAYING) {
        this.state = STATES.PAUSED;
      }
      this.state = STATES.NICKNAME;
      this.dom.nicknameInput.value = this.nickname || "";
      this.dom.nicknameError.hidden = true;
      this.syncScreens();
      setTimeout(() => this.dom.nicknameInput.focus(), 30);
    }

    resetToReady() {
      this.state = STATES.READY;
      this.score = 0;
      this.isNewBestRun = false;
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.flashAlpha = 0;
      this.shakeTime = 0;
      this.currentTierLabel = DIFFICULTY_TIERS[0].label;

      this.bird.y = CONFIG.bird.startY;
      this.bird.vy = 0;
      this.bird.rotation = 0;

      this.syncHeaderAndSidebar();
      this.syncScreens();
    }

    triggerFlapOrStart() {
      if (this.state === STATES.READY) {
        this.state = STATES.PLAYING;
        this.score = 0;
        this.isNewBestRun = false;
        this.pipes = [];
        this.spawnPipe(CONFIG.canvasWidth + 60);
        this.syncScreens();
        this.flap();
      } else if (this.state === STATES.PLAYING) {
        this.flap();
      }
    }

    flap() {
      this.bird.vy = CONFIG.bird.flapVelocity;
      this.bird.wingPhase = 0;
      this.sound.flap();

      // Feather / boost particles
      for (let i = 0; i < 5; i += 1) {
        this.particles.push({
          x: this.bird.x - 10,
          y: this.bird.y + 4 + (Math.random() * 6 - 3),
          vx: -40 - Math.random() * 55,
          vy: 20 + Math.random() * 60,
          size: 3 + Math.random() * 2,
          life: 0.32,
          maxLife: 0.32,
          color: i % 2 === 0 ? "#fff6b3" : "#3bf0ff",
        });
      }
    }

    togglePause() {
      if (this.state === STATES.PLAYING) {
        this.state = STATES.PAUSED;
        this.sound.ui();
        this.syncScreens();
      } else if (this.state === STATES.PAUSED) {
        this.state = STATES.PLAYING;
        this.lastFrameTime = performance.now();
        this.sound.ui();
        this.syncScreens();
      }
    }

    toggleMute() {
      const nextMuted = !this.sound.muted;
      this.sound.setMuted(nextMuted);
      this.storage.setMuted(nextMuted);
      this.updateMuteUI();
      if (!nextMuted) this.sound.ui();
    }

    /* ---------------- Pipe Spawning & Scoring ---------------- */
    spawnPipe(xPosition) {
      const difficulty = getDifficultyForScore(this.score);
      const playableHeight = CONFIG.canvasHeight - CONFIG.groundHeight;
      const minCenter = CONFIG.pipes.minTopMargin + difficulty.gap / 2;
      const maxCenter = playableHeight - CONFIG.pipes.minBottomMargin - difficulty.gap / 2;
      const gapCenter = minCenter + Math.random() * Math.max(1, maxCenter - minCenter);

      this.pipes.push({
        x: xPosition,
        width: CONFIG.pipes.width,
        gapTop: gapCenter - difficulty.gap / 2,
        gapBottom: gapCenter + difficulty.gap / 2,
        passed: false,
      });
    }

    awardPoint() {
      const prevTier = getDifficultyForScore(this.score).tier.label;
      this.score += 1;
      const nextDiff = getDifficultyForScore(this.score);
      this.currentTierLabel = nextDiff.tier.label;

      if (this.score > this.personalBest) {
        if (!this.isNewBestRun && this.personalBest > 0) {
          this.addPopup(this.bird.x, this.bird.y - 34, "NEW BEST!", "#ffd13b");
        }
        this.isNewBestRun = true;
        this.personalBest = this.score;
        this.storage.setPersonalBest(this.personalBest);
        this.dom.headerBest.textContent = String(this.personalBest);
      }

      // Check milestone medals
      const exactMedal = MEDALS.find((m) => m.threshold === this.score);
      if (exactMedal) {
        this.sound.milestone();
        this.addPopup(CONFIG.canvasWidth / 2, 130, `${exactMedal.name} MEDAL!`, "#3bf0ff");
      } else {
        this.sound.score();
        this.addPopup(this.bird.x + 12, this.bird.y - 24, "+1", "#ffffff");
      }

      if (nextDiff.tier.label !== prevTier) {
        this.addPopup(CONFIG.canvasWidth / 2, 162, `SPEED UP! ${nextDiff.tier.label}`, "#ff4d8d");
      }

      this.dom.difficultyBadge.textContent = nextDiff.tier.label;
      this.highlightUnlockedMilestones();
    }

    addPopup(x, y, text, color) {
      this.popups.push({
        x,
        y,
        text,
        color,
        life: 0.95,
        maxLife: 0.95,
      });
    }

    triggerCrash() {
      if (this.state !== STATES.PLAYING) return;
      this.state = STATES.DYING;
      this.flashAlpha = 0.85;
      this.shakeTime = 0.24;
      this.sound.hit();
      this.sound.die();

      for (let i = 0; i < 14; i += 1) {
        const angle = (Math.PI * 2 * i) / 14;
        const speed = 70 + Math.random() * 140;
        this.particles.push({
          x: this.bird.x,
          y: this.bird.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 4,
          life: 0.5,
          maxLife: 0.5,
          color: i % 2 === 0 ? "#ffd13b" : "#ff5a52",
        });
      }
    }

    finishGameOver() {
      this.state = STATES.GAMEOVER;
      this.gameOverTimestamp = performance.now();

      if (this.score > this.personalBest) {
        this.personalBest = this.score;
        this.storage.setPersonalBest(this.personalBest);
        this.isNewBestRun = true;
      }

      const earnedMedal = getMedalForScore(this.score);
      const difficulty = getDifficultyForScore(this.score);

      if (this.score > 0) {
        this.leaderboard = this.storage.submitRun({
          nickname: this.nickname || "PILOT",
          score: this.score,
          medalId: earnedMedal ? earnedMedal.id : "none",
          medalShort: earnedMedal ? earnedMedal.short : "—",
          tierLabel: difficulty.tier.label,
          timestamp: Date.now(),
        });
      }

      this.populateGameOverCard(earnedMedal, difficulty.tier.label);
      this.syncHeaderAndSidebar();
      this.syncScreens();
    }

    /* ---------------- Update Loop ---------------- */
    loop(timestamp) {
      if (!this.lastFrameTime) this.lastFrameTime = timestamp;
      const dt = Math.min(0.05, Math.max(0, (timestamp - this.lastFrameTime) / 1000));
      this.lastFrameTime = timestamp;

      this.update(dt);
      this.render();

      requestAnimationFrame((ts) => this.loop(ts));
    }

    update(dt) {
      this.elapsedTime += dt;

      if (this.flashAlpha > 0) {
        this.flashAlpha = Math.max(0, this.flashAlpha - dt * 3.2);
      }
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      // Clouds drift gently in Ready & Playing
      if (this.state === STATES.READY || this.state === STATES.PLAYING) {
        for (const cloud of this.clouds) {
          cloud.x -= cloud.speed * dt;
          if (cloud.x + cloud.w < -10) {
            cloud.x = CONFIG.canvasWidth + 20;
          }
        }
      }

      // Update particles & popups
      this.particles = this.particles.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 280 * dt;
        p.life -= dt;
        return p.life > 0;
      });

      this.popups = this.popups.filter((pop) => {
        pop.y -= 38 * dt;
        pop.life -= dt;
        return pop.life > 0;
      });

      if (this.state === STATES.READY || this.state === STATES.NICKNAME) {
        this.bird.y = CONFIG.bird.startY + Math.sin(this.elapsedTime * 4.5) * 7;
        this.bird.wingPhase += dt * 10;
        this.bird.rotation = 0;
        this.groundOffset = (this.groundOffset + 90 * dt) % 24;
        this.cityOffset = (this.cityOffset + 18 * dt) % 80;
        return;
      }

      if (this.state === STATES.PAUSED || this.state === STATES.GAMEOVER) {
        return;
      }

      const groundY = CONFIG.canvasHeight - CONFIG.groundHeight;

      if (this.state === STATES.PLAYING) {
        const diff = getDifficultyForScore(this.score);

        // Scroll parallax layers
        this.groundOffset = (this.groundOffset + diff.speed * dt) % 24;
        this.cityOffset = (this.cityOffset + diff.speed * 0.22 * dt) % 80;

        // Bird physics
        this.bird.vy = Math.min(CONFIG.bird.maxFallSpeed, this.bird.vy + CONFIG.bird.gravity * dt);
        this.bird.y += this.bird.vy * dt;
        this.bird.wingPhase += dt * (this.bird.vy < 0 ? 18 : 10);

        const targetRot =
          this.bird.vy < 0
            ? -0.42
            : Math.min(Math.PI / 2.2, ((this.bird.vy - 80) / CONFIG.bird.maxFallSpeed) * 1.45);
        this.bird.rotation += (targetRot - this.bird.rotation) * Math.min(1, dt * 12);

        // Ceiling clamp
        if (this.bird.y - CONFIG.bird.radius < 0) {
          this.bird.y = CONFIG.bird.radius;
          this.bird.vy = 0;
        }

        // Ground collision
        if (this.bird.y + CONFIG.bird.radius >= groundY) {
          this.bird.y = groundY - CONFIG.bird.radius;
          this.triggerCrash();
          this.finishGameOver();
          return;
        }

        // Pipe movement & spawning
        for (const pipe of this.pipes) {
          pipe.x -= diff.speed * dt;

          if (!pipe.passed && pipe.x + pipe.width < this.bird.x) {
            pipe.passed = true;
            this.awardPoint();
          }

          if (this.checkPipeCollision(pipe)) {
            this.triggerCrash();
            return;
          }
        }

        // Remove offscreen pipes & spawn next based on spacing
        this.pipes = this.pipes.filter((pipe) => pipe.x + pipe.width > -20);
        const lastPipe = this.pipes[this.pipes.length - 1];
        if (!lastPipe || CONFIG.canvasWidth - (lastPipe.x + lastPipe.width) >= diff.spacing) {
          const nextX = lastPipe ? lastPipe.x + lastPipe.width + diff.spacing : CONFIG.canvasWidth + 40;
          this.spawnPipe(Math.max(CONFIG.canvasWidth + 10, nextX));
        }
      } else if (this.state === STATES.DYING) {
        this.bird.vy = Math.min(CONFIG.bird.maxFallSpeed, this.bird.vy + CONFIG.bird.gravity * dt);
        this.bird.y += this.bird.vy * dt;
        this.bird.rotation = Math.min(Math.PI / 2, this.bird.rotation + dt * 6);

        if (this.bird.y + CONFIG.bird.radius >= groundY) {
          this.bird.y = groundY - CONFIG.bird.radius;
          this.finishGameOver();
        }
      }
    }

    checkPipeCollision(pipe) {
      const bx = this.bird.x;
      const by = this.bird.y;
      const r = CONFIG.bird.radius;

      // Check top pipe rectangle and bottom pipe rectangle with circle-rect overlap
      const topRect = { x: pipe.x, y: -200, w: pipe.width, h: pipe.gapTop + 200 };
      const bottomRect = {
        x: pipe.x,
        y: pipe.gapBottom,
        w: pipe.width,
        h: CONFIG.canvasHeight - CONFIG.groundHeight - pipe.gapBottom,
      };

      return this.circleIntersectsRect(bx, by, r, topRect) || this.circleIntersectsRect(bx, by, r, bottomRect);
    }

    circleIntersectsRect(cx, cy, r, rect) {
      const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
      const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
      const dx = cx - closestX;
      const dy = cy - closestY;
      return dx * dx + dy * dy < r * r;
    }

    /* ---------------- Rendering ---------------- */
    render() {
      const ctx = this.ctx;
      const w = CONFIG.canvasWidth;
      const h = CONFIG.canvasHeight;
      const groundY = h - CONFIG.groundHeight;

      ctx.save();

      // Impact screen shake
      if (this.shakeTime > 0) {
        const mag = (this.shakeTime / 0.24) * 6;
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      // Sky gradient (retro twilight arcade)
      const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
      skyGrad.addColorStop(0, "#0b1433");
      skyGrad.addColorStop(0.55, "#193066");
      skyGrad.addColorStop(1, "#2a578f");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, groundY);

      // Twinkling stars
      for (const star of this.stars) {
        const alpha = 0.35 + 0.55 * Math.abs(Math.sin(this.elapsedTime * 1.8 + star.phase));
        ctx.fillStyle = `rgba(255, 255, 220, ${alpha.toFixed(2)})`;
        ctx.fillRect(star.x, star.y, star.size, star.size);
      }

      // Retro pixel clouds
      for (const cloud of this.clouds) {
        this.drawPixelCloud(ctx, cloud.x, cloud.y, cloud.w);
      }

      // Distant city silhouette (parallax)
      this.drawCitySilhouette(ctx, groundY);

      // Pipes
      const activeTier = getDifficultyForScore(this.score).tier;
      for (const pipe of this.pipes) {
        this.drawPipePair(ctx, pipe, groundY, activeTier);
      }

      // Scrolling retro ground
      this.drawGround(ctx, groundY, w, CONFIG.groundHeight);

      // Bird
      this.drawBird(ctx);

      // Particles
      for (const p of this.particles) {
        const alpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = alpha;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.globalAlpha = 1;

      // Floating score popups
      for (const pop of this.popups) {
        const alpha = Math.max(0, pop.life / pop.maxLife);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = "900 15px 'Courier New', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#060811";
        ctx.fillText(pop.text, Math.round(pop.x) + 2, Math.round(pop.y) + 2);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
        ctx.restore();
      }

      // Live score counter on canvas while playing / dying
      if (this.state === STATES.PLAYING || this.state === STATES.DYING || this.state === STATES.PAUSED) {
        this.drawLiveScore(ctx);
      }

      // Crash white flash
      if (this.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${this.flashAlpha.toFixed(2)})`;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
    }

    drawPixelCloud(ctx, x, y, width) {
      const rx = Math.round(x);
      const ry = Math.round(y);
      ctx.fillStyle = "rgba(182, 224, 255, 0.22)";
      ctx.fillRect(rx, ry + 8, width, 16);
      ctx.fillRect(rx + 10, ry, width - 20, 12);
      ctx.fillRect(rx + 18, ry - 6, width - 36, 8);
    }

    drawCitySilhouette(ctx, groundY) {
      const buildings = [
        { w: 28, h: 68 },
        { w: 22, h: 46 },
        { w: 30, h: 86 },
        { w: 24, h: 54 },
        { w: 32, h: 74 },
        { w: 24, h: 42 },
      ];
      const patternWidth = 160;
      const startX = -Math.round(this.cityOffset);

      for (let repeat = 0; repeat < 4; repeat += 1) {
        let cursorX = startX + repeat * patternWidth;
        for (let i = 0; i < buildings.length; i += 1) {
          const b = buildings[i];
          const bx = cursorX;
          const by = groundY - b.h;
          ctx.fillStyle = "#101b3d";
          ctx.fillRect(bx, by, b.w - 2, b.h);

          // Tiny lit pixel windows
          ctx.fillStyle = "rgba(255, 214, 92, 0.35)";
          for (let wy = by + 8; wy < groundY - 14; wy += 12) {
            ctx.fillRect(bx + 5, wy, 4, 5);
            if (b.w > 24) ctx.fillRect(bx + 14, wy, 4, 5);
          }
          cursorX += b.w;
        }
      }
    }

    drawPipePair(ctx, pipe, groundY, tier) {
      const px = Math.round(pipe.x);
      const pw = pipe.width;
      const capH = CONFIG.pipes.capHeight;
      const overhang = CONFIG.pipes.capOverhang;

      const drawSinglePipe = (y, height, capAtBottom) => {
        if (height <= 0) return;

        // Main pipe shaft
        ctx.fillStyle = tier.pipeHue;
        ctx.fillRect(px, y, pw, height);

        // Pixel highlight & shadow bands
        ctx.fillStyle = tier.pipeLight;
        ctx.fillRect(px + 6, y, 8, height);
        ctx.fillRect(px + 18, y, 3, height);

        ctx.fillStyle = tier.pipeDark;
        ctx.fillRect(px + pw - 12, y, 12, height);

        // Dark outline
        ctx.strokeStyle = "#081221";
        ctx.lineWidth = 2;
        ctx.strokeRect(px, y, pw, height);

        // Pipe lip cap
        const capY = capAtBottom ? y + height - capH : y;
        const capX = px - overhang;
        const capW = pw + overhang * 2;

        ctx.fillStyle = tier.pipeHue;
        ctx.fillRect(capX, capY, capW, capH);

        ctx.fillStyle = tier.pipeLight;
        ctx.fillRect(capX + 6, capY + 2, 10, capH - 4);

        ctx.fillStyle = tier.pipeDark;
        ctx.fillRect(capX + capW - 14, capY + 2, 14, capH - 4);

        ctx.strokeRect(capX, capY, capW, capH);
      };

      drawSinglePipe(0, pipe.gapTop, true);
      drawSinglePipe(pipe.gapBottom, groundY - pipe.gapBottom, false);
    }

    drawGround(ctx, groundY, width, height) {
      // Top neon grass trim
      ctx.fillStyle = "#36d977";
      ctx.fillRect(0, groundY, width, 14);
      ctx.fillStyle = "#1c8a47";
      ctx.fillRect(0, groundY + 10, width, 4);

      // Diagonal arcade chevrons along top grass
      ctx.fillStyle = "#85ffb4";
      for (let x = -Math.round(this.groundOffset); x < width + 24; x += 24) {
        ctx.fillRect(x, groundY + 2, 12, 4);
      }

      // Earth / soil base
      ctx.fillStyle = "#2b1d2e";
      ctx.fillRect(0, groundY + 14, width, height - 14);

      // Subtle retro grid blocks on ground
      ctx.fillStyle = "#3c2940";
      for (let x = -Math.round(this.groundOffset); x < width + 24; x += 24) {
        ctx.fillRect(x, groundY + 24, 12, 10);
        ctx.fillRect(x + 12, groundY + 42, 12, 10);
      }

      // Crisp border line
      ctx.fillStyle = "#090c18";
      ctx.fillRect(0, groundY, width, 2);
    }

    drawBird(ctx) {
      ctx.save();
      ctx.translate(Math.round(this.bird.x), Math.round(this.bird.y));
      ctx.rotate(this.bird.rotation);

      // Body
      ctx.fillStyle = "#ffd13b";
      ctx.strokeStyle = "#090c18";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Belly highlight
      ctx.fillStyle = "#fff3a6";
      ctx.beginPath();
      ctx.ellipse(-2, -4, 9, 5, -0.2, 0, Math.PI * 2);
      ctx.fill();

      // Animated Wing
      const wingOffset = Math.sin(this.bird.wingPhase) * 4;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.ellipse(-4, 2 + wingOffset * 0.6, 8, 5.5, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Eye
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(7, -4, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#090c18";
      ctx.beginPath();
      ctx.arc(9, -4, 2.2, 0, Math.PI * 2);
      ctx.fill();

      // Beak
      ctx.fillStyle = "#ff6b35";
      ctx.beginPath();
      ctx.moveTo(12, -1);
      ctx.lineTo(22, 2);
      ctx.lineTo(12, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }

    drawLiveScore(ctx) {
      const label = String(this.score);
      ctx.save();
      ctx.font = "900 42px 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#060811";
      ctx.fillText(label, CONFIG.canvasWidth / 2 + 3, 56);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, CONFIG.canvasWidth / 2, 53);
      ctx.restore();
    }

    /* ---------------- DOM / UI Synchronization ---------------- */
    syncScreens() {
      this.dom.nicknameScreen.hidden = this.state !== STATES.NICKNAME;
      this.dom.startScreen.hidden = this.state !== STATES.READY;
      this.dom.pauseScreen.hidden = this.state !== STATES.PAUSED;
      this.dom.gameOverScreen.hidden = this.state !== STATES.GAMEOVER;

      const showHudControls =
        this.state === STATES.PLAYING || this.state === STATES.PAUSED || this.state === STATES.DYING;
      this.dom.playingControls.hidden = !showHudControls;
      this.dom.difficultyBadge.textContent = this.currentTierLabel;
    }

    syncHeaderAndSidebar() {
      this.dom.headerNickname.textContent = this.nickname || "---";
      this.dom.readyPilotName.textContent = this.nickname || "PILOT";
      this.dom.headerBest.textContent = String(this.personalBest);
      this.highlightUnlockedMilestones();
      this.renderLeaderboard();
    }

    highlightUnlockedMilestones() {
      const items = this.dom.milestoneLegend.querySelectorAll(".milestone-item");
      items.forEach((item) => {
        const threshold = Number.parseInt(item.dataset.threshold || "0", 10);
        const unlocked = Math.max(this.personalBest, this.score) >= threshold;
        item.classList.toggle("unlocked", unlocked);
      });
    }

    populateGameOverCard(medal, tierLabel) {
      this.dom.finalScore.textContent = String(this.score);
      this.dom.finalBest.textContent = String(this.personalBest);
      this.dom.finalTier.textContent = tierLabel.split("•")[0].trim();
      this.dom.newBestTag.hidden = !this.isNewBestRun;
      this.dom.milestoneHint.textContent = getNextMilestoneHint(this.score);

      const badge = this.dom.earnedMedalBadge;
      badge.className = "medal-emblem";
      if (medal) {
        badge.classList.add(medal.cssClass);
        badge.textContent = medal.short;
        badge.setAttribute("aria-label", `${medal.name} Medal`);
        this.dom.earnedMedalName.textContent = medal.name;
      } else {
        badge.classList.add("medal-none");
        badge.textContent = "—";
        badge.setAttribute("aria-label", "No medal");
        this.dom.earnedMedalName.textContent = "NONE";
      }
    }

    renderLeaderboard() {
      const tbody = this.dom.leaderboardBody;
      tbody.innerHTML = "";

      if (!this.leaderboard.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = 4;
        td.className = "empty-row";
        td.textContent = "No local runs recorded yet.";
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      this.leaderboard.forEach((entry, idx) => {
        const tr = document.createElement("tr");
        if (this.nickname && entry.nickname === this.nickname) {
          tr.classList.add("is-current-pilot");
        }

        const rankTd = document.createElement("td");
        rankTd.textContent = `#${idx + 1}`;

        const pilotTd = document.createElement("td");
        pilotTd.textContent = entry.nickname;

        const medalTd = document.createElement("td");
        medalTd.textContent = entry.medalShort || "—";

        const scoreTd = document.createElement("td");
        scoreTd.className = "num-col";
        scoreTd.textContent = String(entry.score);

        tr.append(rankTd, pilotTd, medalTd, scoreTd);
        tbody.appendChild(tr);
      });
    }

    updateMuteUI() {
      const muted = this.sound.muted;
      this.dom.muteBtn.setAttribute("aria-pressed", String(muted));
      this.dom.muteIcon.textContent = muted ? "🔇" : "🔊";
      this.dom.muteLabel.textContent = muted ? "SFX OFF" : "SFX ON";
    }
  }

  /* =========================================================================
   * 6. BOOTSTRAP
   * ========================================================================= */
  document.addEventListener("DOMContentLoaded", () => {
    const dom = {
      canvas: document.getElementById("gameCanvas"),
      playingControls: document.getElementById("playingControls"),
      pauseBtn: document.getElementById("pauseBtn"),
      difficultyBadge: document.getElementById("difficultyBadge"),

      headerNickname: document.getElementById("headerNickname"),
      headerBest: document.getElementById("headerBest"),
      pilotPillBtn: document.getElementById("pilotPillBtn"),
      muteBtn: document.getElementById("muteBtn"),
      muteIcon: document.getElementById("muteIcon"),
      muteLabel: document.getElementById("muteLabel"),

      nicknameScreen: document.getElementById("nicknameScreen"),
      nicknameForm: document.getElementById("nicknameForm"),
      nicknameInput: document.getElementById("nicknameInput"),
      nicknameError: document.getElementById("nicknameError"),

      startScreen: document.getElementById("startScreen"),
      readyPilotName: document.getElementById("readyPilotName"),
      startPlayBtn: document.getElementById("startPlayBtn"),
      changePilotStartBtn: document.getElementById("changePilotStartBtn"),

      pauseScreen: document.getElementById("pauseScreen"),
      resumeBtn: document.getElementById("resumeBtn"),
      restartFromPauseBtn: document.getElementById("restartFromPauseBtn"),

      gameOverScreen: document.getElementById("gameOverScreen"),
      earnedMedalBadge: document.getElementById("earnedMedalBadge"),
      earnedMedalName: document.getElementById("earnedMedalName"),
      finalScore: document.getElementById("finalScore"),
      finalBest: document.getElementById("finalBest"),
      finalTier: document.getElementById("finalTier"),
      newBestTag: document.getElementById("newBestTag"),
      milestoneHint: document.getElementById("milestoneHint"),
      restartBtn: document.getElementById("restartBtn"),
      changePilotGameOverBtn: document.getElementById("changePilotGameOverBtn"),

      leaderboardBody: document.getElementById("leaderboardBody"),
      clearLocalBtn: document.getElementById("clearLocalBtn"),
      milestoneLegend: document.getElementById("milestoneLegend"),
    };

    const sound = new SoundEngine(LocalStorageService.getMuted());
    window.flappyArcade = new FlappyArcadeGame(dom, LocalStorageService, sound);
  });
})();
