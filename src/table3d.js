(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  // Authentic casino clay chip denominations
  const DENOMS = [
    { val: 1000, body: '#c98a22', side: '#8f5e10', stripe: '#1c1814', text: '#1b1409', label: '1K' },
    { val: 500,  body: '#6e2f82', side: '#4a1c59', stripe: '#f2e4c9', text: '#2a1233', label: '500' },
    { val: 100,  body: '#26282e', side: '#15171b', stripe: '#d9a44e', text: '#1c1d22', label: '100' },
    { val: 50,   body: '#1d6f4e', side: '#114731', stripe: '#e5d4b3', text: '#103b29', label: '50' },
    { val: 25,   body: '#2a8559', side: '#185739', stripe: '#f5efe0', text: '#13422b', label: '25' },
    { val: 10,   body: '#2b558f', side: '#1b375e', stripe: '#d9b578', text: '#183254', label: '10' },
    { val: 5,    body: '#a3352b', side: '#6e2019', stripe: '#efe4cf', text: '#5c1812', label: '5' },
  ];

  // World-space seat positions (wx in [-1, 1], wz in [0.1..0.92]) for 1..8 opponents clockwise from Hero's left!
  const OPP_WORLD_SLOTS = {
    1: [{ wx: 0.0, wz: 0.90 }],
    2: [{ wx: -0.52, wz: 0.88 }, { wx: 0.52, wz: 0.88 }],
    3: [{ wx: -0.84, wz: 0.56 }, { wx: 0.0, wz: 0.91 }, { wx: 0.84, wz: 0.56 }],
    4: [{ wx: -0.86, wz: 0.52 }, { wx: -0.44, wz: 0.90 }, { wx: 0.44, wz: 0.90 }, { wx: 0.86, wz: 0.52 }],
    5: [{ wx: -0.88, wz: 0.44 }, { wx: -0.58, wz: 0.88 }, { wx: 0.0, wz: 0.92 }, { wx: 0.58, wz: 0.88 }, { wx: 0.88, wz: 0.44 }],
    6: [{ wx: -0.90, wz: 0.42 }, { wx: -0.68, wz: 0.82 }, { wx: -0.24, wz: 0.92 }, { wx: 0.24, wz: 0.92 }, { wx: 0.68, wz: 0.82 }, { wx: 0.90, wz: 0.42 }],
    7: [{ wx: -0.90, wz: 0.38 }, { wx: -0.78, wz: 0.74 }, { wx: -0.40, wz: 0.91 }, { wx: 0.0, wz: 0.93 }, { wx: 0.40, wz: 0.91 }, { wx: 0.78, wz: 0.74 }, { wx: 0.90, wz: 0.38 }],
    8: [{ wx: -0.90, wz: 0.36 }, { wx: -0.80, wz: 0.70 }, { wx: -0.50, wz: 0.89 }, { wx: -0.17, wz: 0.93 }, { wx: 0.17, wz: 0.93 }, { wx: 0.50, wz: 0.89 }, { wx: 0.80, wz: 0.70 }, { wx: 0.90, wz: 0.36 }],
  };

  /**
   * Break a chip amount into realistic casino denomination towers (tangible visual stacks!).
   * Returns array of { denom, count } ordered left-to-right (small -> large for Hero, like the photo!).
   */
  function decomposeStack(amount, bb = 20, maxTowers = 4) {
    if (!amount || amount <= 0) return [];
    // Choose 4 denominations well-matched to the blinds so stacks look rich & playable
    let palette;
    if (bb >= 100) {
      palette = [DENOMS[0], DENOMS[1], DENOMS[2], DENOMS[3]]; // 1K, 500, 100, 50
    } else if (bb >= 50) {
      palette = [DENOMS[1], DENOMS[2], DENOMS[3], DENOMS[4]]; // 500, 100, 50, 25
    } else {
      palette = [DENOMS[2], DENOMS[3], DENOMS[5], DENOMS[6]]; // 100, 50, 10, 5 (matches photo!)
    }

    // Reserve a natural mix of smaller chips so stacks don't collapse into just 1 high-denom tower
    const counts = new Map(palette.map((d) => [d.val, 0]));
    let rem = Math.floor(amount);

    // Seed small/medium working chips naturally if player has a healthy stack
    if (rem >= palette[3].val * 12) {
      const smallTake = Math.min(8, Math.floor((rem * 0.06) / palette[3].val));
      counts.set(palette[3].val, smallTake);
      rem -= smallTake * palette[3].val;
    }
    if (rem >= palette[2].val * 10) {
      const medTake = Math.min(11, Math.floor((rem * 0.14) / palette[2].val));
      counts.set(palette[2].val, medTake);
      rem -= medTake * palette[2].val;
    }
    if (rem >= palette[1].val * 6) {
      const midTake = Math.min(10, Math.floor((rem * 0.28) / palette[1].val));
      counts.set(palette[1].val, midTake);
      rem -= midTake * palette[1].val;
    }

    // Greedy fill the rest from largest -> smallest
    for (const d of palette) {
      if (rem >= d.val) {
        const add = Math.floor(rem / d.val);
        counts.set(d.val, (counts.get(d.val) || 0) + add);
        rem -= add * d.val;
      }
    }
    if (rem > 0) {
      const smallest = palette[palette.length - 1];
      counts.set(smallest.val, (counts.get(smallest.val) || 0) + 1);
    }

    // Build towers ordered small -> large (like 5, 10, 50, 100 left-to-right in the photo!)
    const towers = [];
    for (let i = palette.length - 1; i >= 0; i--) {
      const d = palette[i];
      const c = counts.get(d.val) || 0;
      if (c > 0) {
        // Split very huge top towers if allowed, else cap visual height cleanly at 18 chips
        if (i === 0 && c > 18 && towers.length < maxTowers) {
          towers.push({ denom: d, count: Math.min(18, Math.ceil(c / 2)) });
          towers.push({ denom: d, count: Math.min(18, Math.floor(c / 2)) });
        } else {
          towers.push({ denom: d, count: Math.min(18, c) });
        }
      }
    }
    return towers.slice(0, maxTowers + 1);
  }

  /**
   * Compact decomposition for a single bet or pot pile (1-3 tight stacks)
   */
  function decomposeBet(amount, bb = 20) {
    if (!amount || amount <= 0) return [];
    let rem = Math.floor(amount);
    const stacks = [];
    for (const d of DENOMS) {
      if (d.val > amount * 1.1 && d.val > 5) continue;
      if (rem >= d.val) {
        const c = Math.floor(rem / d.val);
        stacks.push({ denom: d, count: Math.min(10, c) });
        rem -= c * d.val;
        if (stacks.length >= 3) break;
      }
    }
    if (stacks.length === 0) stacks.push({ denom: DENOMS[DENOMS.length - 1], count: 1 });
    return stacks;
  }

  class FirstPersonTableRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.width = 1100;
      this.height = 760;
      this.dpr = 1;
      this.view = null;
      this.fourColor = false;
      this.thinkingSeat = -1;
      this.heroCovered = true;

      // Real-time animated physical cards & chip pushes on the felt!
      this.cardFlights = [];
      this.chipFlights = [];

      this.lastTs = 0;
      this.resize();
      global.addEventListener('resize', () => this.resize());
      this._loop();
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const r = parent.getBoundingClientRect();
      this.width = Math.max(360, Math.floor(r.width));
      this.height = Math.max(320, Math.floor(r.height));
      this.dpr = Math.min(2, global.devicePixelRatio || 1);
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    setState(view, opts = {}) {
      this.view = view;
      if (opts.fourColor !== undefined) this.fourColor = opts.fourColor;
      if (opts.thinkingSeat !== undefined) this.thinkingSeat = opts.thinkingSeat;
      if (opts.heroCovered !== undefined) this.heroCovered = opts.heroCovered;
    }

    /**
     * True first-person seated camera projection:
     * wx: -1 (far left) .. +1 (far right)
     * wz:  0 (your foreground chest edge) .. 1 (far edge of the table)
     */
    project(wx, wz) {
      const W = this.width;
      const H = this.height;
      // Camera look-down geometry tuned to match authentic seated POV photo!
      const nearY = H * 0.99;
      const farY = H * 0.215;
      // Nonlinear perspective depth curve
      const perspZ = Math.pow(wz, 0.84);
      const y = nearY - (nearY - farY) * perspZ;
      const scale = 1.18 - wz * 0.56; // 1.18 at foreground -> 0.62 at far edge!
      const halfSpan = W * 0.49 * scale;
      const x = W * 0.5 + wx * halfSpan;
      return { x, y, scale };
    }

    getSeatWorldPos(seatIdx) {
      if (!this.view) return { wx: 0, wz: 0.1 };
      const n = this.view.seats.length;
      const viewer = this.view.viewerSeat;
      if (seatIdx === viewer) {
        return { wx: 0, wz: 0.14 };
      }
      const rel = (seatIdx - viewer + n) % n; // 1..n-1 clockwise from Hero's left
      const list = OPP_WORLD_SLOTS[n - 1] || OPP_WORLD_SLOTS[5];
      return list[rel - 1] || { wx: 0, wz: 0.9 };
    }

    getSeatScreenAnchor(seatIdx) {
      const w = this.getSeatWorldPos(seatIdx);
      return this.project(w.wx, w.wz);
    }

    // Trigger physical card slide from deck (or from seat to muck)
    animateCardSlide(fromW, toW, delay = 0, dur = 0.34) {
      this.cardFlights.push({
        fromW,
        toW,
        delay,
        t: 0,
        dur,
      });
    }

    // Trigger physical chip push on the table surface!
    animateChipPush(fromW, toW, amount, bb = 20, delay = 0, dur = 0.44) {
      if (!amount || amount <= 0) return;
      const stacks = decomposeBet(amount, bb);
      this.chipFlights.push({
        fromW,
        toW,
        stacks,
        delay,
        t: 0,
        dur,
      });
    }

    triggerDealAnimation() {
      if (!this.view) return;
      const deckW = { wx: 0.82, wz: 0.66 };
      const n = this.view.seats.length;
      let idx = 0;
      for (let round = 0; round < 2; round++) {
        for (let i = 0; i < n; i++) {
          const s = this.view.seats[i];
          if (s.folded && !s.hasCards) continue;
          const target = this.getSeatWorldPos(i);
          const toW = i === this.view.viewerSeat
            ? { wx: round === 0 ? -0.05 : 0.05, wz: 0.12 }
            : { wx: target.wx * 0.86, wz: Math.max(0.28, target.wz - 0.08) };
          this.animateCardSlide(deckW, toW, idx * 0.045, 0.28);
          idx++;
        }
      }
    }

    triggerStreetDealAnimation(boardCount) {
      const deckW = { wx: 0.82, wz: 0.66 };
      const start = boardCount === 3 ? 0 : boardCount - 1;
      for (let i = start; i < boardCount; i++) {
        const slotWx = (i - 2) * 0.165;
        this.animateCardSlide(deckW, { wx: slotWx, wz: 0.56 }, (i - start) * 0.085, 0.3);
      }
    }

    triggerBetPush(seatIdx, amount, bb) {
      if (!this.view) return;
      const sw = this.getSeatWorldPos(seatIdx);
      const fromW = seatIdx === this.view.viewerSeat
        ? { wx: -0.45, wz: 0.11 }
        : { wx: sw.wx * 0.94, wz: sw.wz };
      const toW = seatIdx === this.view.viewerSeat
        ? { wx: -0.04, wz: 0.34 }
        : { wx: sw.wx * 0.62, wz: sw.wz + (0.52 - sw.wz) * 0.42 };
      this.animateChipPush(fromW, toW, amount, bb, 0, 0.36);
    }

    triggerFoldMuck(seatIdx) {
      const sw = this.getSeatWorldPos(seatIdx);
      this.animateCardSlide(
        { wx: sw.wx * 0.86, wz: sw.wz },
        { wx: 0.38, wz: 0.66 },
        0,
        0.34
      );
    }

    triggerPotAward(winnerSeat, amount, bb) {
      const sw = this.getSeatWorldPos(winnerSeat);
      const toW = winnerSeat === (this.view && this.view.viewerSeat)
        ? { wx: -0.48, wz: 0.11 }
        : { wx: sw.wx * 0.92, wz: sw.wz };
      this.animateChipPush({ wx: 0, wz: 0.44 }, toW, amount, bb, 0.08, 0.62);
    }

    _loop() {
      const step = (ts) => {
        const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 0.016;
        this.lastTs = ts;
        this._updateAnimations(dt);
        this._render(ts / 1000);
        global.requestAnimationFrame(step);
      };
      global.requestAnimationFrame(step);
    }

    _updateAnimations(dt) {
      for (let i = this.cardFlights.length - 1; i >= 0; i--) {
        const f = this.cardFlights[i];
        if (f.delay > 0) { f.delay -= dt; continue; }
        f.t += dt / f.dur;
        if (f.t >= 1) this.cardFlights.splice(i, 1);
      }
      for (let i = this.chipFlights.length - 1; i >= 0; i--) {
        const f = this.chipFlights[i];
        if (f.delay > 0) { f.delay -= dt; continue; }
        f.t += dt / f.dur;
        if (f.t >= 1) this.chipFlights.splice(i, 1);
      }
    }

    _render(timeSec) {
      const ctx = this.ctx;
      const W = this.width;
      const H = this.height;
      ctx.clearRect(0, 0, W, H);

      // 1. Dimly lit cozy salon backdrop behind far edge of table
      this._drawRoomBackdrop(ctx, W, H);

      // 2. Full-bleed First-Person Tabletop Surface (Perspective Trapezoid extending past near edges!)
      this._drawTableSurface(ctx, W, H);

      // 3. Printed Betting Line Oval & "NO LIMIT TEXAS HOLD'EM" + 5 Community Card Boxes
      this._drawTableMatPrint(ctx);

      // 4. Physical Card Deck Stack on far-right of table
      this._drawPhysicalDeck(ctx);

      if (!this.view) return;

      // 5. Physical Community Cards lying flat in perspective on the 5 printed table boxes
      this._drawPerspectiveBoardCards(ctx);

      // 6. Physical Dealer / SB / BB Discs lying flat on the mat
      this._drawTableDiscs(ctx);

      // 7. Central Physical Pot Chip Piles inside the oval
      this._drawCenterPotChips(ctx);

      // 8. Opponents (back-to-front sorted by wz descending so closer objects naturally overlap!)
      const n = this.view.seats.length;
      const viewer = this.view.viewerSeat;
      const oppSeats = [];
      for (let i = 0; i < n; i++) {
        if (i === viewer) continue;
        oppSeats.push({ seat: this.view.seats[i], world: this.getSeatWorldPos(i) });
      }
      oppSeats.sort((a, b) => b.world.wz - a.world.wz);

      for (const item of oppSeats) {
        this._drawOpponentTablePresence(ctx, item.seat, item.world, timeSec);
      }

      // 9. Hero's Bet Chips pushed into the betting line
      const hero = this.view.seats[viewer];
      if (hero && hero.bet > 0) {
        this._drawBetCluster(ctx, -0.05, 0.34, hero.bet, this.view.config.bb);
      }

      // 10. Animated sliding cards & pushing chips
      this._drawActiveFlights(ctx);

      // 11. HERO'S TANGIBLE FOREGROUND 3D CHIP TOWERS (Bottom-Left, close to camera!)
      if (hero) {
        this._drawHeroForegroundStacks(ctx, hero.stack, this.view.config.bb);
      }
    }

    _drawRoomBackdrop(ctx, W, H) {
      const bg = ctx.createLinearGradient(0, 0, 0, H * 0.34);
      bg.addColorStop(0, '#090c0b');
      bg.addColorStop(1, '#181412');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H * 0.34);

      // Warm overhead lamp halo
      const lamp = ctx.createRadialGradient(W * 0.5, H * 0.12, 10, W * 0.5, H * 0.44, W * 0.65);
      lamp.addColorStop(0, 'rgba(252, 228, 174, 0.14)');
      lamp.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lamp;
      ctx.fillRect(0, 0, W, H);
    }

    _drawTableSurface(ctx, W, H) {
      // Far table rail edge
      const fl = this.project(-1.38, 1.0);
      const fr = this.project(1.38, 1.0);
      const nl = { x: -W * 0.14, y: H + 12 };
      const nr = { x: W * 1.14, y: H + 12 };

      // Leather padded far rail border
      ctx.save();
      ctx.fillStyle = '#2c1a12';
      ctx.beginPath();
      ctx.moveTo(fl.x - 16, fl.y - 16);
      ctx.lineTo(fr.x + 16, fr.y - 16);
      ctx.lineTo(nr.x, nr.y);
      ctx.lineTo(nl.x, nl.y);
      ctx.closePath();
      ctx.fill();

      // Subtle brass trim strip along far table lip
      ctx.strokeStyle = 'rgba(217, 178, 111, 0.36)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(fl.x - 14, fl.y - 15);
      ctx.lineTo(fr.x + 14, fr.y - 15);
      ctx.stroke();

      // Main Emerald-Pine Velvet Felt Mat filling the foreground POV!
      const feltGrad = ctx.createRadialGradient(
        W * 0.5,
        H * 0.44,
        W * 0.05,
        W * 0.5,
        H * 0.55,
        W * 0.78
      );
      feltGrad.addColorStop(0, '#186446');
      feltGrad.addColorStop(0.45, '#114d35');
      feltGrad.addColorStop(0.82, '#0a3323');
      feltGrad.addColorStop(1, '#072217');

      ctx.beginPath();
      ctx.moveTo(fl.x, fl.y);
      ctx.lineTo(fr.x, fr.y);
      ctx.lineTo(nr.x, nr.y);
      ctx.lineTo(nl.x, nl.y);
      ctx.closePath();
      ctx.fillStyle = feltGrad;
      ctx.fill();

      // Subtle warm table-top vignette near edges for cinematic depth
      const vig = ctx.createLinearGradient(0, fl.y, 0, H);
      vig.addColorStop(0, 'rgba(0,0,0,0.34)');
      vig.addColorStop(0.14, 'rgba(0,0,0,0)');
      vig.addColorStop(0.82, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.44)');
      ctx.fillStyle = vig;
      ctx.fill();
      ctx.restore();
    }

    _drawTableMatPrint(ctx) {
      // Draw the printed perspective betting oval (like the black oval ring in the user's photo, styled in gold/ivory ink!)
      ctx.save();
      ctx.strokeStyle = 'rgba(243, 224, 180, 0.38)';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      const steps = 72;
      for (let i = 0; i <= steps; i++) {
        const a = (Math.PI * 2 * i) / steps;
        const wx = Math.cos(a) * 0.72;
        const wz = 0.56 + Math.sin(a) * 0.25;
        const p = this.project(wx, wz);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();

      // Inner delicate double-line
      ctx.strokeStyle = 'rgba(243, 224, 180, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= steps; i++) {
        const a = (Math.PI * 2 * i) / steps;
        const wx = Math.cos(a) * 0.695;
        const wz = 0.56 + Math.sin(a) * 0.232;
        const p = this.project(wx, wz);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.stroke();

      // Printed "NO LIMIT TEXAS HOLD'EM" below & inverted above community boxes!
      const pBot = this.project(0, 0.425);
      ctx.save();
      ctx.translate(pBot.x, pBot.y);
      ctx.scale(1, 0.66); // perspective foreshortening on flat ink!
      ctx.font = `900 ${Math.round(17 * pBot.scale)}px "SF Pro Display", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(243, 224, 180, 0.28)';
      ctx.fillText("NO LIMIT TEXAS HOLD'EM", 0, 0);
      ctx.restore();

      const pTop = this.project(0, 0.705);
      ctx.save();
      ctx.translate(pTop.x, pTop.y);
      ctx.scale(-1, -0.62); // upside-down for opposite players, just like real poker mats!
      ctx.font = `900 ${Math.round(16 * pTop.scale)}px "SF Pro Display", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(243, 224, 180, 0.22)';
      ctx.fillText("NO LIMIT TEXAS HOLD'EM", 0, 0);
      ctx.restore();

      // 5 Printed Community Card Boxes lying flat in perspective
      for (let i = 0; i < 5; i++) {
        const wx = (i - 2) * 0.165;
        this._drawFlatQuad(ctx, wx, 0.56, 0.068, 0.088, 'rgba(0,0,0,0.12)', 'rgba(243, 224, 180, 0.3)', 1.5);
      }
      ctx.restore();
    }

    _drawFlatQuad(ctx, wx, wz, hw, hz, fill, stroke, lw = 1.5) {
      const tl = this.project(wx - hw, wz + hz);
      const tr = this.project(wx + hw, wz + hz);
      const br = this.project(wx + hw, wz - hz);
      const bl = this.project(wx - hw, wz - hz);
      ctx.beginPath();
      ctx.moveTo(tl.x, tl.y);
      ctx.lineTo(tr.x, tr.y);
      ctx.lineTo(br.x, br.y);
      ctx.lineTo(bl.x, bl.y);
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
      return { tl, tr, br, bl };
    }

    _drawPhysicalDeck(ctx) {
      // Stacked deck of cards resting on right side of mat (just like in the photo!)
      const p = this.project(0.84, 0.67);
      const w = 58 * p.scale;
      const h = 36 * p.scale;
      const thickness = 11 * p.scale;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.14);

      // Shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(-w / 2 + 5, -h / 2 + thickness + 3, w, h);

      // White stacked card sides
      ctx.fillStyle = '#ddd6c7';
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(-w / 2, -h / 2 + 2, w, h + thickness - 2);
      ctx.strokeRect(-w / 2, -h / 2 + 2, w, h + thickness - 2);

      // Fine card-edge lines
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      for (let y = 3; y < thickness; y += 2.5) {
        ctx.beginPath();
        ctx.moveTo(-w / 2 + 1, h / 2 + y);
        ctx.lineTo(w / 2 - 1, h / 2 + y);
        ctx.stroke();
      }

      // Top linen card back
      ctx.fillStyle = '#621d2b';
      ctx.strokeStyle = '#efe2c8';
      ctx.lineWidth = 2;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      ctx.strokeStyle = 'rgba(243, 215, 155, 0.42)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-w / 2 + 4, -h / 2 + 4, w - 8, h - 8);
      ctx.restore();
    }

    _drawPerspectiveBoardCards(ctx) {
      const board = this.view.board || [];
      const winSet = new Set((this.view.lastShowdown && this.view.lastShowdown.winningCards) || []);
      const isShowdown = this.view.stage === 'showdown' && this.view.lastShowdown && !this.view.lastShowdown.byFold;

      for (let i = 0; i < board.length; i++) {
        const cid = board[i];
        const wx = (i - 2) * 0.165;
        const hi = isShowdown && winSet.has(cid);
        this._drawFlatFaceCard(ctx, wx, 0.56, 0.064, 0.083, cid, hi);
      }
    }

    _drawFlatFaceCard(ctx, wx, wz, hw, hz, cardId, highlight = false) {
      const C = VH.Cards;
      const suit = C.cardSuit(cardId);
      const rank = C.RANK_DISPLAY[C.cardRank(cardId)];
      const sym = C.SUIT_SYMBOLS[suit];

      let ink = '#191c22';
      if (suit === 'h') ink = '#c81e30';
      else if (suit === 'd') ink = this.fourColor ? '#1d5fd6' : '#c81e30';
      else if (suit === 'c') ink = this.fourColor ? '#15803d' : '#191c22';

      // Soft cast shadow on felt
      const sh = this._drawFlatQuad(ctx, wx + 0.008, wz - 0.008, hw, hz, 'rgba(0,0,0,0.38)', null);
      const q = this._drawFlatQuad(
        ctx,
        wx,
        wz,
        hw,
        hz,
        '#faf7f0',
        highlight ? '#f3d79b' : 'rgba(0,0,0,0.35)',
        highlight ? 2.8 : 1.2
      );

      // Draw crisp rank & suit foreshortened onto the flat card face (respecting top-left perspective skew!)
      const cx = (q.tl.x + q.tr.x + q.bl.x + q.br.x) * 0.25;
      const cy = (q.tl.y + q.tr.y + q.bl.y + q.br.y) * 0.25;
      const topW = q.tr.x - q.tl.x;
      const cardW = q.br.x - q.bl.x;
      const cardH = q.bl.y - q.tl.y;
      const rankX = q.tl.x + topW * 0.14;
      const rankY = q.tl.y + cardH * 0.08;

      ctx.save();
      ctx.fillStyle = ink;
      ctx.font = `900 ${Math.max(11, Math.round(topW * 0.34))}px "SF Pro Display", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(rank, rankX, rankY);

      ctx.translate(cx, cy + cardH * 0.08);
      ctx.scale(1, Math.max(0.55, cardH / Math.max(1, cardW * 1.38)));
      ctx.font = `${Math.max(15, Math.round(cardW * 0.52))}px "SF Pro Display", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sym, 0, 0);
      ctx.restore();
    }

    _drawFlatBackCard(ctx, wx, wz, hw, hz, rotRad = 0) {
      const p = this.project(wx, wz);
      const w = hw * 2 * this.width * 0.45 * p.scale;
      const h = hz * 2 * this.height * 0.52 * p.scale;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rotRad);
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(-w / 2 + 2, -h / 2 + 3, w, h);

      ctx.fillStyle = '#681f2e';
      ctx.strokeStyle = '#efe2c8';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      ctx.strokeStyle = 'rgba(243, 215, 155, 0.42)';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(-w / 2 + 3, -h / 2 + 3, w - 6, h - 6);
      ctx.restore();
    }

    /**
     * Draw a realistic 3D cylindrical clay poker chip stack at screen point (x, y)
     */
    _drawChipTower(ctx, x, y, denom, count, radius, showLabel = true) {
      const chipH = Math.max(2.6, radius * 0.25);
      const ry = radius * 0.54;

      // Cast shadow on table mat
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
      ctx.beginPath();
      ctx.ellipse(x + radius * 0.26, y + ry * 0.22, radius * 1.06, ry * 1.06, 0, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < count; i++) {
        // Organic hand-stacked micro-jitter
        const jitterX = Math.sin(i * 2.7 + denom.val) * (radius * 0.028);
        const cy = y - i * chipH;
        const cx = x + jitterX;

        // Cylindrical side wall
        ctx.fillStyle = denom.side;
        ctx.beginPath();
        ctx.ellipse(cx, cy, radius, ry, 0, 0, Math.PI);
        ctx.lineTo(cx - radius, cy - chipH);
        ctx.ellipse(cx, cy - chipH, radius, ry, 0, Math.PI, 0, true);
        ctx.closePath();
        ctx.fill();

        // Clay edge stripes wrapping around the side wall (3 signature spots!)
        ctx.fillStyle = denom.stripe;
        const stripeAngles = [0.22, 0.5, 0.78];
        for (const frac of stripeAngles) {
          const sx = cx + Math.cos(Math.PI * frac) * radius * 0.86;
          const sy = cy + Math.sin(Math.PI * frac) * ry * 0.85;
          ctx.fillRect(sx - radius * 0.11, sy - chipH, radius * 0.22, chipH * 0.96);
        }

        // Subtle rim divider line between stacked chips
        ctx.strokeStyle = 'rgba(0,0,0,0.34)';
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.ellipse(cx, cy, radius, ry, 0, 0.06 * Math.PI, 0.94 * Math.PI);
        ctx.stroke();

        // Draw full top face ONLY on the topmost chip
        if (i === count - 1) {
          const topY = cy - chipH;
          ctx.fillStyle = denom.body;
          ctx.beginPath();
          ctx.ellipse(cx, topY, radius, ry, 0, 0, Math.PI * 2);
          ctx.fill();

          // Top edge spots
          ctx.strokeStyle = denom.stripe;
          ctx.lineWidth = Math.max(1.8, radius * 0.14);
          ctx.setLineDash([radius * 0.32, radius * 0.42]);
          ctx.beginPath();
          ctx.ellipse(cx, topY, radius * 0.84, ry * 0.84, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Inner ivory inlay medallion
          ctx.fillStyle = '#f4ebd9';
          ctx.beginPath();
          ctx.ellipse(cx, topY, radius * 0.56, ry * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(0,0,0,0.22)';
          ctx.lineWidth = 0.8;
          ctx.stroke();

          if (showLabel && radius >= 14) {
            ctx.save();
            ctx.translate(cx, topY);
            ctx.scale(1, 0.62);
            ctx.fillStyle = denom.text;
            ctx.font = `900 ${Math.round(radius * 0.54)}px "SF Pro Display", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(denom.label, 0, 1);
            ctx.restore();
          }
        }
      }
      ctx.restore();
    }

    _drawTableDiscs(ctx) {
      const drawDisc = (seatIdx, offsetWx, label, bg, fg, rim) => {
        if (seatIdx < 0) return;
        const sw = this.getSeatWorldPos(seatIdx);
        const isHero = seatIdx === this.view.viewerSeat;
        const wx = isHero ? offsetWx : sw.wx * 0.72 + offsetWx * 0.35;
        const wz = isHero ? 0.35 : sw.wz + (0.56 - sw.wz) * 0.36;
        const p = this.project(wx, wz);
        const r = 17 * p.scale;
        const ry = r * 0.56;

        ctx.save();
        // Shadow
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.ellipse(p.x + 2, p.y + 3, r, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        // Side
        ctx.fillStyle = rim;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 2.5, r, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        // Top
        ctx.fillStyle = bg;
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.translate(p.x, p.y);
        ctx.scale(1, 0.65);
        ctx.fillStyle = fg;
        ctx.font = `900 ${Math.max(8, Math.round(r * 0.52))}px "SF Pro Display", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, 0);
        ctx.restore();
      };

      drawDisc(this.view.buttonSeat, -0.34, 'DEALER', '#f7f1e3', '#19140e', '#a99776');
      if (this.view.sbSeat !== this.view.buttonSeat) {
        drawDisc(this.view.sbSeat, -0.24, 'SB', '#1f70c1', '#ffffff', '#12467a');
      }
      drawDisc(this.view.bbSeat, -0.15, 'BB', '#c98a22', '#1b1306', '#7d520e');
    }

    _drawCenterPotChips(ctx) {
      // Committed chips from previous streets resting inside the central pot!
      const currentStreetTotal = this.view.seats.reduce((sum, s) => sum + s.bet, 0);
      const centerPot = Math.max(0, this.view.totalPot - currentStreetTotal);
      if (centerPot <= 0) return;

      const stacks = decomposeBet(centerPot, this.view.config.bb);
      const baseP = this.project(0, 0.455);
      const r = 13.5 * baseP.scale;
      const spread = r * 2.15;
      stacks.forEach((st, i) => {
        const ox = (i - (stacks.length - 1) / 2) * spread;
        const oy = (i % 2 === 0 ? -2 : 3);
        this._drawChipTower(ctx, baseP.x + ox, baseP.y + oy, st.denom, st.count, r, true);
      });
    }

    _drawBetCluster(ctx, wx, wz, amount, bb) {
      const stacks = decomposeBet(amount, bb);
      const p = this.project(wx, wz);
      const r = 12.5 * p.scale;
      stacks.forEach((st, i) => {
        const ox = (i - (stacks.length - 1) / 2) * (r * 1.9);
        this._drawChipTower(ctx, p.x + ox, p.y, st.denom, st.count, r, p.scale > 0.78);
      });

      // Small clean numeric pill right below the pushed bet stack
      ctx.save();
      ctx.font = `800 ${Math.max(10, Math.round(11.5 * p.scale))}px "SF Pro Display", sans-serif`;
      const txt = amount.toLocaleString();
      const tw = ctx.measureText(txt).width + 12;
      const th = 16;
      const py = p.y + r * 0.72 + 4;
      ctx.fillStyle = 'rgba(10, 14, 12, 0.82)';
      ctx.strokeStyle = 'rgba(243, 215, 155, 0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(p.x - tw / 2, py, tw, th, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff5dc';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, p.x, py + th / 2 + 0.5);
      ctx.restore();
    }

    _drawOpponentTablePresence(ctx, seat, world, timeSec) {
      const bb = this.view.config.bb;

      // 1. Opponent's physical chip towers sitting on the table edge in front of them!
      if (seat.stack > 0) {
        const towers = decomposeStack(seat.stack, bb, 3);
        const p = this.project(world.wx * 0.92, Math.max(0.28, world.wz - 0.04));
        const r = 11.5 * p.scale;
        towers.forEach((tw, i) => {
          const ox = (i - (towers.length - 1) / 2) * (r * 1.85);
          this._drawChipTower(ctx, p.x + ox, p.y, tw.denom, Math.min(11, tw.count), r, false);
        });
      }

      // 2. Opponent's physical cards lying on the felt (or face-up at showdown!)
      if (seat.hasCards && !seat.folded) {
        const cWx = world.wx * 0.78 + (world.wx < 0 ? 0.14 : -0.14);
        const cWz = Math.max(0.32, world.wz - 0.08);
        const isShowdownReveal = seat.holeCards && seat.holeCards.length === 2;
        const winSet = new Set((this.view.lastShowdown && this.view.lastShowdown.winningCards) || []);
        const isThinking = this.thinkingSeat === seat.seat;
        const breath = isThinking ? Math.sin(timeSec * 6) * 0.006 : 0;

        if (isShowdownReveal) {
          this._drawFlatFaceCard(ctx, cWx - 0.036, cWz, 0.044, 0.058, seat.holeCards[0], winSet.has(seat.holeCards[0]));
          this._drawFlatFaceCard(ctx, cWx + 0.036, cWz, 0.044, 0.058, seat.holeCards[1], winSet.has(seat.holeCards[1]));
        } else {
          this._drawFlatBackCard(ctx, cWx - 0.022, cWz + breath, 0.034, 0.042, -0.18);
          this._drawFlatBackCard(ctx, cWx + 0.022, cWz + breath, 0.034, 0.042, 0.16);
        }
      }

      // 3. Opponent's pushed bet chips inside the betting line
      if (seat.bet > 0) {
        const bWx = world.wx * 0.58;
        const bWz = world.wz + (0.55 - world.wz) * 0.44;
        this._drawBetCluster(ctx, bWx, bWz, seat.bet, bb);
      }
    }

    _drawHeroForegroundStacks(ctx, stackAmount, bb) {
      if (!stackAmount || stackAmount <= 0) return;
      const towers = decomposeStack(stackAmount, bb, 4);
      // Positioned prominently at Bottom-Left Foreground — HUGE tactile clay stacks right above stack readout!
      const startX = Math.max(48, this.width * 0.062);
      const baseY = this.height * 0.85;
      const r = Math.max(21, Math.min(29, this.width * 0.0255));
      const gap = r * 2.22;

      towers.forEach((tw, i) => {
        const x = startX + i * gap;
        const y = baseY + (i % 2 === 0 ? 4 : -3);
        this._drawChipTower(ctx, x, y, tw.denom, tw.count, r, true);
      });
    }

    _drawActiveFlights(ctx) {
      for (const f of this.cardFlights) {
        if (f.delay > 0) continue;
        const e = 1 - Math.pow(1 - f.t, 3);
        const wx = f.fromW.wx + (f.toW.wx - f.fromW.wx) * e;
        const wz = f.fromW.wz + (f.toW.wz - f.fromW.wz) * e;
        this._drawFlatBackCard(ctx, wx, wz, 0.038, 0.048, (1 - e) * 1.4);
      }

      for (const f of this.chipFlights) {
        if (f.delay > 0) continue;
        const e = 1 - Math.pow(1 - f.t, 3);
        const wx = f.fromW.wx + (f.toW.wx - f.fromW.wx) * e;
        const wz = f.fromW.wz + (f.toW.wz - f.fromW.wz) * e;
        const p = this.project(wx, wz);
        const r = 12 * p.scale;
        f.stacks.forEach((st, i) => {
          this._drawChipTower(ctx, p.x + i * r * 1.2, p.y - Math.sin(e * Math.PI) * 10, st.denom, Math.min(6, st.count), r, false);
        });
      }
    }
  }

  VH.FirstPersonTableRenderer = FirstPersonTableRenderer;
  VH.decomposeStack = decomposeStack;
})(window);
