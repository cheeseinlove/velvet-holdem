(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  const DIFF_LABELS = {
    easy: '休闲局',
    medium: '常规局',
    gto: 'GTO 职业局',
    none: '纯真人局',
  };

  function createDigitalCard(cardId, opts = {}) {
    const C = VH.Cards;
    const suit = C.cardSuit(cardId);
    const rankStr = C.RANK_DISPLAY[C.cardRank(cardId)];
    const sym = C.SUIT_SYMBOLS[suit];
    const el = document.createElement('div');
    const cls = ['digital-card', `suit-${suit}`];
    if (opts.highlight) cls.push('win-highlight');
    if (opts.dimmed) cls.push('dimmed');
    el.className = cls.join(' ');
    el.innerHTML = `<span class="dc-rank">${rankStr}</span><span class="dc-suit">${sym}</span>`;
    return el;
  }

  function createFirstPersonCard(cardId, slotIdx) {
    const C = VH.Cards;
    const suit = C.cardSuit(cardId);
    const rankStr = C.RANK_DISPLAY[C.cardRank(cardId)];
    const sym = C.SUIT_SYMBOLS[suit];
    const el = document.createElement('div');
    el.className = 'fp-card';
    el.dataset.slot = String(slotIdx);
    el.dataset.cardId = String(cardId);
    el.innerHTML = `
      <div class="fp-card-face suit-${suit}">
        <div class="fp-corner">
          <span class="fp-rank">${rankStr}</span>
          <span class="fp-suit-sm">${sym}</span>
        </div>
        <div class="fp-center-box">
          <span class="fp-suit-big">${sym}</span>
        </div>
        <div class="fp-corner fp-corner-br">
          <span class="fp-rank">${rankStr}</span>
          <span class="fp-suit-sm">${sym}</span>
        </div>
      </div>
      <div class="fp-card-back"></div>
    `;
    return el;
  }

  class PokerAppController {
    constructor() {
      this.engine = null;
      this.network = new VH.OnlineRoomManager();
      this.table3d = new VH.FirstPersonTableRenderer(document.getElementById('table3d-canvas'));

      this.mode = 'solo'; // 'solo' | 'host' | 'guest'
      this.currentView = null;
      this.prevHandNumber = 0;
      this.thinkingSeat = -1;
      this.aiTimer = null;
      this.runoutTimer = null;
      this.fourColorDeck = false;

      // Purely experiential Look / Cover state (拿起看牌 ↔ 扣回桌面)
      this.dealFaceDown = true;
      this.cardsOpen = false;
      this.quickPeeking = false;

      // Live Action Prompt Feed (最新 3 条逐人操作播报 + 每位玩家名牌旁独立 3.2 秒气泡)
      this.actionFeed = [];
      this.seatCalloutTimers = new Map();
      this.nextFeedId = 1;

      // Single-player AI Pacing ('relaxed' 舒适 | 'normal' 标准 | 'fast' 快速)
      this.paceMode = 'relaxed';
      this.pendingTransitionPause = 0;

      this.setup = {
        seatCount: 6,
        difficulty: 'gto',
        sb: 10,
        bb: 20,
        bbMult: 100,
        aiAutoRebuy: true,
        nickname: '玩家',
      };

      this.els = {
        tableMeta: document.getElementById('hud-table-meta'),
        handBadge: document.getElementById('hud-hand-badge'),
        roomBadge: document.getElementById('hud-room-badge'),
        netPl: document.getElementById('hud-net-pl'),
        btnRebuy: document.getElementById('btn-rebuy'),
        btnHistory: document.getElementById('btn-history'),
        btnDeckColor: document.getElementById('btn-deck-color'),
        btnPace: document.getElementById('btn-pace'),
        btnAmbience: document.getElementById('btn-ambience'),
        btnSfx: document.getElementById('btn-sfx'),
        btnLobby: document.getElementById('btn-lobby'),

        tableStage: document.getElementById('table-stage'),
        potAmount: document.getElementById('pot-amount'),
        sidePotsRow: document.getElementById('side-pots-row'),
        boardCards: document.getElementById('board-cards'),
        streetTag: document.getElementById('digital-street-tag'),
        actionFeedEl: document.getElementById('action-feed'),
        feltBanner: document.getElementById('felt-banner'),
        seatsLayer: document.getElementById('seats-layer'),
        calloutsLayer: document.getElementById('callouts-layer'),

        heroStackDock: document.getElementById('hero-stack-dock'),
        heroPosTag: document.getElementById('hero-pos-tag'),
        heroName: document.getElementById('hero-name'),
        heroHandRank: document.getElementById('hero-hand-rank'),
        heroStack: document.getElementById('hero-stack'),
        heroQueuedRebuy: document.getElementById('hero-queued-rebuy'),
        heroCommitLine: document.getElementById('hero-commit-line'),

        heroWrap: document.getElementById('hero-pov-wrap'),
        heroHandRig: document.getElementById('hero-hand-rig'),
        heroCardsStage: document.getElementById('hero-cards-stage'),
        btnPeekToggle: document.getElementById('btn-peek-toggle'),
        btnPeekLabel: document.getElementById('btn-peek-label'),
        btnAutoPeekMode: document.getElementById('btn-auto-peek-mode'),
        heroActionBadge: document.getElementById('hero-action-badge'),

        dockStatus: document.getElementById('dock-status'),
        dockStatusText: document.getElementById('dock-status-text'),
        btnNextHand: document.getElementById('btn-next-hand'),
        dockControls: document.getElementById('dock-controls'),
        sizingBar: document.getElementById('sizing-bar'),
        presetBtns: document.getElementById('preset-btns'),
        betSlider: document.getElementById('bet-slider'),
        betInput: document.getElementById('bet-input'),
        btnBetMinus: document.getElementById('btn-bet-minus'),
        btnBetPlus: document.getElementById('btn-bet-plus'),
        btnFold: document.getElementById('btn-fold'),
        btnCall: document.getElementById('btn-call'),
        btnCallLabel: document.getElementById('btn-call-label'),
        btnRaise: document.getElementById('btn-raise'),
        btnRaiseLabel: document.getElementById('btn-raise-label'),

        historyDrawer: document.getElementById('history-drawer'),
        historyList: document.getElementById('history-list'),
        btnCloseHistory: document.getElementById('btn-close-history'),

        modalLobby: document.getElementById('modal-lobby'),
        btnCloseLobby: document.getElementById('btn-close-lobby'),
        soloNickname: document.getElementById('solo-nickname'),
        seatCountDisplay: document.getElementById('seat-count-display'),
        soloAiRebuy: document.getElementById('solo-ai-rebuy'),
        btnStartSolo: document.getElementById('btn-start-solo'),

        hostNickname: document.getElementById('host-nickname'),
        hostSecurityCode: document.getElementById('host-security-code'),
        hostRoomCode: document.getElementById('host-room-code'),
        hostRoomPass: document.getElementById('host-room-pass'),
        hostSeats: document.getElementById('host-seats'),
        hostAiDiff: document.getElementById('host-ai-diff'),
        btnCreateRoom: document.getElementById('btn-create-room'),
        joinNickname: document.getElementById('join-nickname'),
        joinRoomCode: document.getElementById('join-room-code'),
        joinRoomPass: document.getElementById('join-room-pass'),
        btnJoinRoom: document.getElementById('btn-join-room'),
        onlineRoomStatus: document.getElementById('online-room-status'),
        roomStatusTitle: document.getElementById('room-status-title'),
        roomStatusSub: document.getElementById('room-status-sub'),
        roomRoster: document.getElementById('room-roster'),
        btnLeaveRoom: document.getElementById('btn-leave-room'),
        btnHostBegin: document.getElementById('btn-host-begin'),
        onlineFeedback: document.getElementById('online-feedback'),

        modalRebuy: document.getElementById('modal-rebuy'),
        btnCloseRebuy: document.getElementById('btn-close-rebuy'),
        btnCancelRebuy: document.getElementById('btn-cancel-rebuy'),
        btnConfirmRebuy: document.getElementById('btn-confirm-rebuy'),
        rebuyCurrentStack: document.getElementById('rebuy-current-stack'),
        rebuyTotalBuyin: document.getElementById('rebuy-total-buyin'),
        rebuyNetPl: document.getElementById('rebuy-net-pl'),
        rebuyRuleNote: document.getElementById('rebuy-rule-note'),
        rebuySlider: document.getElementById('rebuy-slider'),
        rebuyAmountDisplay: document.getElementById('rebuy-amount-display'),
      };

      this._bindEvents();
      this._bindNetworkCallbacks();
      global.addEventListener('resize', () => {
        if (this.currentView) this._positionOpponentPlates(this.currentView);
      });
    }

    _clearTimers() {
      if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; }
      if (this.runoutTimer) { clearTimeout(this.runoutTimer); this.runoutTimer = null; }
      this.thinkingSeat = -1;
    }

    _bindEvents() {
      // Lobby tabs
      document.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.dataset.tab;
          document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
          document.getElementById('pane-solo').classList.toggle('hidden', tab !== 'solo');
          document.getElementById('pane-online').classList.toggle('hidden', tab !== 'online');
        });
      });

      // Solo setup pills
      document.querySelectorAll('#solo-seat-picker .pill-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setup.seatCount = Number(btn.dataset.seats);
          this.els.seatCountDisplay.textContent = `${this.setup.seatCount} 人桌`;
          document.querySelectorAll('#solo-seat-picker .pill-opt').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      document.querySelectorAll('#solo-diff-grid .diff-card').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setup.difficulty = btn.dataset.diff;
          document.querySelectorAll('#solo-diff-grid .diff-card').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      document.querySelectorAll('#solo-blinds .pill-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setup.sb = Number(btn.dataset.sb);
          this.setup.bb = Number(btn.dataset.bb);
          document.querySelectorAll('#solo-blinds .pill-opt').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      document.querySelectorAll('#solo-depth .pill-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setup.bbMult = Number(btn.dataset.bbmult);
          document.querySelectorAll('#solo-depth .pill-opt').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      // Start Solo Game
      this.els.btnStartSolo.addEventListener('click', () => {
        VH.audio.ensure();
        this.network.disconnect();
        this.mode = 'solo';
        this.els.roomBadge.classList.add('hidden');
        this.setup.nickname = (this.els.soloNickname.value || '玩家').trim().slice(0, 12);
        this.setup.aiAutoRebuy = this.els.soloAiRebuy.checked;

        this._startAuthoritativeGame({
          seatCount: this.setup.seatCount,
          sb: this.setup.sb,
          bb: this.setup.bb,
          buyIn: this.setup.bb * this.setup.bbMult,
          difficulty: this.setup.difficulty,
          aiAutoRebuy: this.setup.aiAutoRebuy,
          heroName: this.setup.nickname,
        });
        this.els.modalLobby.classList.add('hidden');
        this.els.btnCloseLobby.classList.remove('hidden');
      });

      // Topbar controls
      this.els.btnLobby.addEventListener('click', () => this.els.modalLobby.classList.remove('hidden'));
      this.els.btnCloseLobby.addEventListener('click', () => this.els.modalLobby.classList.add('hidden'));

      this.els.btnDeckColor.addEventListener('click', () => {
        this.fourColorDeck = !this.fourColorDeck;
        document.body.classList.toggle('four-color-deck', this.fourColorDeck);
        this.els.btnDeckColor.textContent = this.fourColorDeck ? '四色牌' : '双色牌';
        this.table3d.setState(this.currentView, { fourColor: this.fourColorDeck });
      });

      const paceCycle = [
        { id: 'relaxed', label: '节奏: 舒适' },
        { id: 'normal',  label: '节奏: 标准' },
        { id: 'fast',    label: '节奏: 快速' },
      ];
      this.els.btnPace.addEventListener('click', () => {
        const curIdx = paceCycle.findIndex((p) => p.id === this.paceMode);
        const next = paceCycle[(curIdx + 1) % paceCycle.length];
        this.paceMode = next.id;
        this.els.btnPace.textContent = next.label;
      });

      this.els.btnSfx.addEventListener('click', () => {
        const on = VH.audio.toggleSfx();
        this.els.btnSfx.classList.toggle('muted', !on);
        this.els.btnSfx.setAttribute('aria-pressed', String(on));
      });

      this.els.btnAmbience.addEventListener('click', () => {
        const on = VH.audio.toggleAmbience();
        this.els.btnAmbience.classList.toggle('muted', !on);
        this.els.btnAmbience.setAttribute('aria-pressed', String(on));
        this.els.btnAmbience.textContent = on ? '氛围乐 ●' : '氛围乐';
      });

      this.els.btnHistory.addEventListener('click', () => this.els.historyDrawer.classList.toggle('hidden'));
      this.els.btnCloseHistory.addEventListener('click', () => this.els.historyDrawer.classList.add('hidden'));

      this.els.roomBadge.addEventListener('click', () => {
        if (!this.network.roomCode) return;
        const txt = `房间号: ${this.network.roomCode} 密码: ${this.network.password}`;
        if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(() => {});
        const orig = this.els.roomBadge.textContent;
        this.els.roomBadge.textContent = '已复制房号密码 ✓';
        setTimeout(() => (this.els.roomBadge.textContent = orig), 1500);
      });

      // Simple, direct First-Person Look / Cover + Human Hand Touch & Wrist Parallax!
      this.els.heroCardsStage.addEventListener('click', () => this.toggleLookCover());
      this.els.btnPeekToggle.addEventListener('click', () => this.toggleLookCover());

      this.els.heroCardsStage.addEventListener('pointerenter', () => {
        const view = this.currentView;
        const hero = view && view.seats[view.viewerSeat];
        if (!hero || hero.folded || hero.holeCards.length !== 2) return;
        if (!this.cardsOpen && !this.quickPeeking) {
          this.els.heroHandRig.classList.add('hand-hover-touch');
          VH.audio.cardSqueeze();
        }
      });

      this.els.heroCardsStage.addEventListener('pointerleave', () => {
        this.els.heroHandRig.classList.remove('hand-hover-touch');
      });

      // Subtle natural wrist tilt following player's gaze/cursor when holding cards up
      this.els.tableStage.addEventListener('pointermove', (e) => {
        if (!this.cardsOpen && !this.quickPeeking) return;
        const rect = this.els.tableStage.getBoundingClientRect();
        const nx = (e.clientX - rect.left) / Math.max(1, rect.width) - 0.5;  // -0.5..+0.5
        const ny = (e.clientY - rect.top) / Math.max(1, rect.height) - 0.5;
        this.els.heroHandRig.style.setProperty('--wrist-ry', `${(nx * 10).toFixed(1)}deg`);
        this.els.heroHandRig.style.setProperty('--wrist-rx', `${(-ny * 6).toFixed(1)}deg`);
        this.els.heroHandRig.style.setProperty('--wrist-tx', `${(nx * 14).toFixed(1)}px`);
      });

      this.els.tableStage.addEventListener('pointerleave', () => {
        this.els.heroHandRig.style.setProperty('--wrist-ry', '0deg');
        this.els.heroHandRig.style.setProperty('--wrist-rx', '0deg');
        this.els.heroHandRig.style.setProperty('--wrist-tx', '0px');
      });

      this.els.btnAutoPeekMode.addEventListener('click', () => {
        this.dealFaceDown = !this.dealFaceDown;
        this.els.btnAutoPeekMode.textContent = this.dealFaceDown ? '发牌盖牌' : '自动看牌';
        this.els.btnAutoPeekMode.classList.toggle('accent-btn', this.dealFaceDown);
        if (!this.dealFaceDown && !this.cardsOpen) {
          this.setCardsOpen(true);
        }
      });

      // Betting Action Buttons
      this.els.btnFold.addEventListener('click', () => this._submitHeroAction({ type: 'fold' }));
      this.els.btnCall.addEventListener('click', () => {
        const legal = this.currentView && this.currentView.legalActions;
        if (!legal) return;
        this._submitHeroAction({ type: legal.canCheck ? 'check' : 'call' });
      });
      this.els.btnRaise.addEventListener('click', () => {
        const amt = Number(this.els.betInput.value);
        this._submitHeroAction({ type: 'raise', amount: amt });
      });

      this.els.betSlider.addEventListener('input', () => {
        this.els.betInput.value = this.els.betSlider.value;
        this._updateRaiseButtonText();
      });
      this.els.betInput.addEventListener('input', () => {
        const val = Number(this.els.betInput.value) || Number(this.els.betSlider.min);
        this.els.betSlider.value = String(Math.max(Number(this.els.betSlider.min), Math.min(Number(this.els.betSlider.max), val)));
        this._updateRaiseButtonText();
      });
      this.els.btnBetMinus.addEventListener('click', () => this._stepBet(-1));
      this.els.btnBetPlus.addEventListener('click', () => this._stepBet(1));

      this.els.btnNextHand.addEventListener('click', () => {
        if (this.mode === 'guest' || !this.engine) return;
        const hero = this.engine.seats[0];
        if (hero && hero.stack + hero.pendingRebuy <= 0) {
          this.openRebuyModal();
          return;
        }
        this._dealNextHand();
      });

      // Rebuy Modal
      this.els.btnRebuy.addEventListener('click', () => this.openRebuyModal());
      this.els.btnCloseRebuy.addEventListener('click', () => this.els.modalRebuy.classList.add('hidden'));
      this.els.btnCancelRebuy.addEventListener('click', () => this.els.modalRebuy.classList.add('hidden'));

      document.querySelectorAll('#rebuy-presets .pill-opt').forEach((btn) => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('#rebuy-presets .pill-opt').forEach((b) => b.classList.toggle('active', b === btn));
          this._applyRebuyPreset(btn.dataset.rebuy);
        });
      });

      this.els.rebuySlider.addEventListener('input', () => {
        this.els.rebuyAmountDisplay.textContent = Number(this.els.rebuySlider.value).toLocaleString();
      });

      this.els.btnConfirmRebuy.addEventListener('click', () => {
        const amt = Number(this.els.rebuySlider.value) || 0;
        if (amt <= 0) return;
        VH.audio.chipClack(3);
        if (this.mode === 'guest') {
          this.network.sendGuestRebuy(amt);
        } else if (this.engine) {
          const res = this.engine.requestRebuy(0, amt);
          if (res.ok) this._broadcastAndRender();
        }
        this.els.modalRebuy.classList.add('hidden');
      });

      // Online Room Controls
      this.els.btnCreateRoom.addEventListener('click', async () => {
        VH.audio.ensure();
        this._setOnlineFeedback('正在连接点对点联机信令服务...', true);
        try {
          const summary = await this.network.createRoom({
            roomCode: this.els.hostRoomCode.value,
            password: this.els.hostRoomPass.value,
            securityCode: this.els.hostSecurityCode.value,
            nickname: this.els.hostNickname.value,
            maxSeats: Number(this.els.hostSeats.value),
            aiDiff: this.els.hostAiDiff.value,
          });
          this.mode = 'host';
          this._setOnlineFeedback(`房间「${summary.roomCode}」已创建！把房间号和密码发给好友即可入桌。`, true);
        } catch (err) {
          this._setOnlineFeedback(err.message || '创建房间失败', false);
        }
      });

      this.els.btnJoinRoom.addEventListener('click', async () => {
        VH.audio.ensure();
        this._setOnlineFeedback('正在验证房间号与密码...', true);
        try {
          const summary = await this.network.joinRoom({
            roomCode: this.els.joinRoomCode.value,
            password: this.els.joinRoomPass.value,
            nickname: this.els.joinNickname.value,
          });
          this.mode = 'guest';
          this._setOnlineFeedback(`已成功加入房间「${summary.roomCode}」，等待房主发牌开局。`, true);
        } catch (err) {
          this._setOnlineFeedback(err.message || '加入房间失败', false);
        }
      });

      this.els.btnLeaveRoom.addEventListener('click', () => {
        this.network.disconnect();
        this.mode = 'solo';
        this.els.onlineRoomStatus.classList.add('hidden');
        this.els.roomBadge.classList.add('hidden');
        this._setOnlineFeedback('已退出联机房间。', true);
      });

      this.els.btnHostBegin.addEventListener('click', () => {
        if (this.network.role !== 'host') return;
        const summary = this.network.getRoomSummary();
        const fillAI = summary.aiDiff !== 'none';
        const humanCount = summary.roster.length;

        if (!fillAI && humanCount < 2) {
          this._setOnlineFeedback('纯真人局至少需要 2 位玩家加入后才能开局，或选择 AI 补位。', false);
          return;
        }

        const totalSeats = fillAI ? summary.maxSeats : humanCount;
        const customSeats = [];
        let aiNameIdx = 0;
        for (let i = 0; i < totalSeats; i++) {
          const human = summary.roster.find((r) => r.seat === i);
          if (human) customSeats.push({ name: human.name, isAI: false });
          else customSeats.push({ name: `${VH.AI_NAMES[aiNameIdx++ % VH.AI_NAMES.length]} (AI)`, isAI: true });
        }

        this.network.started = true;
        this.els.roomBadge.textContent = `房号: ${summary.roomCode}`;
        this.els.roomBadge.classList.remove('hidden');

        this._startAuthoritativeGame({
          seatCount: totalSeats,
          sb: this.setup.sb,
          bb: this.setup.bb,
          buyIn: this.setup.bb * this.setup.bbMult,
          difficulty: fillAI ? summary.aiDiff : 'gto',
          aiAutoRebuy: true,
          customSeats,
        });
        this.els.modalLobby.classList.add('hidden');
        this.els.btnCloseLobby.classList.remove('hidden');
      });

      // Keyboard Shortcuts
      global.addEventListener('keydown', (e) => {
        if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
        if (!this.els.modalLobby.classList.contains('hidden')) return;

        if (e.code === 'KeyB') { e.preventDefault(); this.openRebuyModal(); return; }
        if (e.code === 'KeyH') { e.preventDefault(); this.els.historyDrawer.classList.toggle('hidden'); return; }
        if (e.code === 'KeyM') { this.els.btnSfx.click(); return; }
        if (!this.els.modalRebuy.classList.contains('hidden')) {
          if (e.code === 'Escape') this.els.modalRebuy.classList.add('hidden');
          return;
        }

        const view = this.currentView;
        if (!view) return;

        if (e.code === 'KeyV' && !e.repeat) {
          e.preventDefault();
          this.toggleLookCover();
          return;
        }
        if (e.code === 'KeyQ' && !e.repeat) {
          e.preventDefault();
          this.setQuickPeek(true);
          return;
        }
        if (e.code === 'Space' && !this.els.btnNextHand.classList.contains('hidden')) {
          e.preventDefault();
          this.els.btnNextHand.click();
          return;
        }
        if (view.legalActions) {
          if (e.code === 'KeyF') { e.preventDefault(); this.els.btnFold.click(); }
          else if (e.code === 'KeyC') { e.preventDefault(); this.els.btnCall.click(); }
          else if (e.code === 'KeyR' && !this.els.btnRaise.disabled) { e.preventDefault(); this.els.btnRaise.click(); }
        }
      });

      global.addEventListener('keyup', (e) => {
        if (e.code === 'KeyQ' && this.quickPeeking) {
          this.setQuickPeek(false);
        }
      });
    }

    _bindNetworkCallbacks() {
      this.network.setCallbacks({
        rosterUpdated: (summary) => {
          this.els.onlineRoomStatus.classList.remove('hidden');
          this.els.roomStatusTitle.textContent =
            summary.role === 'host'
              ? `房间「${summary.roomCode}」已就绪（你是房主）`
              : `已加入房间「${summary.roomCode}」`;
          this.els.roomStatusSub.textContent = `当前真人 ${summary.roster.length} / ${summary.maxSeats} 人 · 空位策略：${DIFF_LABELS[summary.aiDiff] || 'GTO'}`;
          this.els.btnHostBegin.classList.toggle('hidden', summary.role !== 'host');
          this.els.roomRoster.innerHTML = summary.roster
            .map((r) => `<span class="roster-pill">${r.isHost ? '👑 ' : ''}${r.name} (座位 ${r.seat + 1})</span>`)
            .join('');
        },
        guestAction: ({ seat, action }) => {
          if (this.mode !== 'host' || !this.engine) return;
          this.engine.applyAction(seat, action);
        },
        guestRebuy: ({ seat, amount }) => {
          if (this.mode !== 'host' || !this.engine) return;
          this.engine.requestRebuy(seat, amount);
          this._broadcastAndRender();
        },
        guestDisconnected: ({ seat, name }) => {
          if (!this.engine || !this.engine.seats[seat]) return;
          const s = this.engine.seats[seat];
          s.isAI = true;
          s.name = `${name} (托管)`;
          s.aiPersona = { aggression: 0, looseness: 0 };
          if (this.engine.turnSeat === seat) this._scheduleAITurn(seat);
          this._broadcastAndRender();
        },
        remoteState: ({ view, soundEvent, feedEvent }) => {
          this.els.modalLobby.classList.add('hidden');
          this.els.btnCloseLobby.classList.remove('hidden');
          this.els.roomBadge.textContent = `房号: ${this.network.roomCode}`;
          this.els.roomBadge.classList.remove('hidden');
          if (soundEvent) this._playSoundEvent(soundEvent);
          if (feedEvent) this._pushActionFeed(feedEvent);
          this.renderView(view);
        },
        hostDisconnected: () => {
          this._setOnlineFeedback('房主已断开连接，牌局结束。', false);
          this.els.modalLobby.classList.remove('hidden');
        },
      });
    }

    _setOnlineFeedback(text, ok) {
      this.els.onlineFeedback.textContent = text;
      this.els.onlineFeedback.classList.toggle('ok', Boolean(ok));
    }

    _startAuthoritativeGame(config) {
      this._clearTimers();
      this.engine = new VH.PokerEngine(config);

      this.engine.onEvent((type, payload) => {
        if (type === 'handStarted') {
          this.actionFeed = [];
          this._clearAllSeatCallouts();
          this.pendingTransitionPause = 950; // Natural pause after dealing cards before first AI acts
          const feedEv = {
            kind: 'street',
            text: `第 ${payload.handNumber} 局开始 · 翻牌前`,
          };
          this._pushActionFeed(feedEv);
          this._playSoundEvent('deal');
          this._broadcastAndRender('deal', feedEv);
          this.table3d.triggerDealAnimation();
        } else if (type === 'actionTaken') {
          if (payload.type === 'fold') {
            this.table3d.triggerFoldMuck(payload.seat);
          } else if (payload.amount > 0) {
            this.table3d.triggerBetPush(payload.seat, payload.amount, this.engine.config.bb);
          }
          const actor = this.engine.seats[payload.seat];
          const label = actor ? actor.lastAction : '';
          const feedEv = actor
            ? {
                kind: 'action',
                seat: payload.seat,
                name: actor.name,
                pos: actor.positionName,
                actionType: payload.type,
                label,
              }
            : null;
          if (feedEv) this._pushActionFeed(feedEv);
          const snd = payload.type === 'fold' ? 'fold' : payload.type === 'check' ? 'check' : payload.type === 'allin' ? 'allin' : 'chip';
          this._playSoundEvent(snd);
          this._broadcastAndRender(snd, feedEv);
        } else if (type === 'streetDealt') {
          this.pendingTransitionPause = 1150; // Give Hero clear time to read Flop/Turn/River cards!
          const streetLabels = { flop: '翻牌圈', turn: '转牌圈', river: '河牌圈' };
          const cardsTxt = payload.board.map(VH.Cards.formatCard).join(' ');
          const feedEv = {
            kind: 'street',
            text: `${streetLabels[payload.stage] || payload.stage} · ${cardsTxt}`,
          };
          this._pushActionFeed(feedEv);
          this._playSoundEvent('street');
          this._broadcastAndRender('street', feedEv);
          this.table3d.triggerStreetDealAnimation(payload.board.length);
        } else if (type === 'turnChanged') {
          this.thinkingSeat = -1;
          this._broadcastAndRender();
          const actor = this.engine.seats[payload.seat];
          if (actor && actor.isAI) this._scheduleAITurn(payload.seat);
        } else if (type === 'allInRunoutStart') {
          this._broadcastAndRender();
          this._scheduleRunoutStep();
        } else if (type === 'handEnded') {
          this._clearTimers();
          this._playSoundEvent('pot');
          if (payload.winners && payload.winners.includes(0)) VH.audio.showdownWin();
          if (payload.winners) {
            payload.winners.forEach((w) => {
              this.table3d.triggerPotAward(w, (payload.payouts && payload.payouts[w]) || 100, this.engine.config.bb);
            });
          }
          this._broadcastAndRender('pot');
        } else if (type === 'cannotStart') {
          this._broadcastAndRender();
          this.els.dockStatusText.textContent = payload.reason;
        }
      });

      this._dealNextHand();
    }

    _dealNextHand() {
      this._clearTimers();
      if (!this.engine) return;
      this.engine.startHand();
    }

    _getPaceScale() {
      if (this.paceMode === 'fast') return 0.45;
      if (this.paceMode === 'normal') return 0.72;
      return 1.0; // 'relaxed' comfortable human reading pace
    }

    _scheduleAITurn(seatIdx) {
      if (this.aiTimer) clearTimeout(this.aiTimer);
      this.thinkingSeat = seatIdx;
      this.renderView(this.engine.getViewForSeat(0));

      const scale = this._getPaceScale();
      const transitionExtra = Math.round(this.pendingTransitionPause * scale);
      this.pendingTransitionPause = 0;

      const isPreflop = this.engine.stage === 'preflop';
      const facingBet = this.engine.streetBet > (this.engine.seats[seatIdx] ? this.engine.seats[seatIdx].bet : 0);
      const baseDelay = isPreflop ? (facingBet ? 1350 : 1200) : (facingBet ? 1700 : 1450);
      const jitter = Math.floor(Math.random() * 620);
      const delay = Math.round((baseDelay + jitter) * scale) + transitionExtra;

      this.aiTimer = setTimeout(() => {
        this.aiTimer = null;
        if (!this.engine || this.engine.turnSeat !== seatIdx) return;
        this.thinkingSeat = -1;
        const decision = VH.GTO.decideAction(this.engine, seatIdx);
        if (decision) this.engine.applyAction(seatIdx, decision);
      }, delay);
    }

    _scheduleRunoutStep() {
      if (this.runoutTimer) clearTimeout(this.runoutTimer);
      const runoutMs = Math.round(1350 * this._getPaceScale());
      this.runoutTimer = setTimeout(() => {
        this.runoutTimer = null;
        if (!this.engine || !this.engine.allInRunout || this.engine.stage === 'showdown') return;
        const more = this.engine.advanceRunoutStep();
        if (more) this._scheduleRunoutStep();
      }, runoutMs);
    }

    _broadcastAndRender(soundEvent = null, feedEvent = null) {
      if (!this.engine) return;
      const hostView = this.engine.getViewForSeat(0);
      this.renderView(hostView);
      if (this.mode === 'host') {
        this.network.broadcastEngineViews(this.engine, soundEvent, feedEvent);
      }
    }

    _pushActionFeed(ev) {
      const entry = Object.assign({ id: this.nextFeedId++ }, ev);
      if (ev.kind === 'street' && ev.text && ev.text.startsWith('第 ')) {
        this.actionFeed = [entry];
      } else {
        this.actionFeed.unshift(entry);
        if (this.actionFeed.length > 3) this.actionFeed.length = 3;
      }

      if (ev.kind === 'action') {
        this._spawnSeatSideCallout(ev);
      }
      this._renderActionFeed();
    }

    _clearAllSeatCallouts() {
      for (const timer of this.seatCalloutTimers.values()) clearTimeout(timer);
      this.seatCalloutTimers.clear();
      if (this.els.calloutsLayer) this.els.calloutsLayer.innerHTML = '';
    }

    _spawnSeatSideCallout(ev) {
      const layer = this.els.calloutsLayer;
      if (!layer) return;

      // Remove any previous callout for THIS seat so rapid re-actions stay crisp
      const prevEl = layer.querySelector(`.seat-action-callout[data-seat="${ev.seat}"]`);
      if (prevEl) prevEl.remove();
      if (this.seatCalloutTimers.has(ev.seat)) {
        clearTimeout(this.seatCalloutTimers.get(ev.seat));
        this.seatCalloutTimers.delete(ev.seat);
      }

      const stageW = this.table3d.width;
      const stageH = this.table3d.height;
      const viewerSeat = this.currentView ? this.currentView.viewerSeat : 0;

      const bubble = document.createElement('div');
      bubble.dataset.seat = String(ev.seat);

      let posCls = 'pos-top';
      let leftPx = stageW * 0.5;
      let topPx = stageH * 0.5;

      if (ev.seat === viewerSeat) {
        // Right beside Hero's name in the bottom-left stack dock!
        const dockRect = this.els.heroStackDock.getBoundingClientRect();
        const stageRect = this.els.tableStage.getBoundingClientRect();
        posCls = 'pos-right';
        leftPx = dockRect.right - stageRect.left + 12;
        topPx = dockRect.top - stageRect.top + 18;
      } else {
        const anchor = this.table3d.getSeatScreenAnchor(ev.seat);
        const world = this.table3d.getSeatWorldPos(ev.seat);
        const plateX = Math.max(74, Math.min(stageW - 74, anchor.x));
        const plateBottomY = world.wz > 0.78 ? Math.max(134, anchor.y - 26) : Math.max(150, anchor.y - 34);
        const plateHalfW = 71;

        if (world.wz < 0.72) {
          // Side seats -> pop inward onto the wide open felt right beside their name!
          if (world.wx < 0) {
            posCls = 'pos-right';
            leftPx = plateX + plateHalfW + 10;
          } else {
            posCls = 'pos-left';
            leftPx = plateX - plateHalfW - 10;
          }
          topPx = plateBottomY - 40;
        } else if (world.wx < -0.35 && plateX > 185) {
          // Far-left seat -> pop to its left into open space (zero collision with center seat!)
          posCls = 'pos-left';
          leftPx = plateX - plateHalfW - 10;
          topPx = plateBottomY - 40;
        } else if (world.wx > 0.35 && plateX < stageW - 185) {
          // Far-right seat -> pop to its right into open space!
          posCls = 'pos-right';
          leftPx = plateX + plateHalfW + 10;
          topPx = plateBottomY - 40;
        } else {
          // Far-center seat -> pop cleanly above name with clear arrow gap, below Digital Board HUD
          posCls = 'pos-top';
          leftPx = plateX;
          topPx = Math.max(106, plateBottomY - 78);
        }
      }

      bubble.className = `seat-action-callout ${posCls} act-${ev.actionType || 'call'}`;
      bubble.style.left = `${Math.round(leftPx)}px`;
      bubble.style.top = `${Math.round(topPx)}px`;
      bubble.innerHTML = `<span class="sac-name">${ev.name}</span><span>${ev.label}</span>`;
      layer.appendChild(bubble);

      const timer = setTimeout(() => {
        bubble.remove();
        this.seatCalloutTimers.delete(ev.seat);
      }, 3250);
      this.seatCalloutTimers.set(ev.seat, timer);
    }

    _renderActionFeed() {
      const el = this.els.actionFeedEl;
      if (!el) return;
      el.innerHTML = this.actionFeed
        .map((item, idx) => {
          const ageCls = idx === 1 ? ' is-older-1' : idx >= 2 ? ' is-older-2' : '';
          if (item.kind === 'street') {
            return `<div class="action-toast act-street${ageCls}">${item.text}</div>`;
          }
          const posHtml = item.pos ? `<span class="at-pos">${item.pos}</span>` : '';
          return `
            <div class="action-toast act-${item.actionType || 'call'}${ageCls}">
              <span class="at-who">${posHtml}<span>${item.name}</span></span>
              <span class="at-act">${item.label}</span>
            </div>
          `;
        })
        .join('');
    }

    _submitHeroAction(action) {
      VH.audio.ensure();
      if (action && action.type === 'fold') {
        this._playHandAnimation('hand-folding', 500);
      }
      if (this.mode === 'guest') {
        this.network.sendGuestAction(action);
      } else if (this.engine) {
        this.engine.applyAction(0, action);
      }
    }

    _playHandAnimation(cls, durationMs) {
      const rig = this.els.heroHandRig;
      if (!rig) return;
      rig.classList.remove('hand-covering', 'hand-folding', 'hand-hover-touch');
      void rig.offsetWidth;
      rig.classList.add(cls);
      if (this._handAnimTimer) clearTimeout(this._handAnimTimer);
      this._handAnimTimer = setTimeout(() => {
        rig.classList.remove(cls);
      }, durationMs);
    }

    _playSoundEvent(ev) {
      if (ev === 'deal') { VH.audio.dealCard(0); VH.audio.dealCard(0.11); }
      else if (ev === 'street') { VH.audio.dealCard(0); VH.audio.dealCard(0.08); VH.audio.dealCard(0.16); }
      else if (ev === 'chip') VH.audio.chipClack(2);
      else if (ev === 'check') VH.audio.checkTap();
      else if (ev === 'fold') VH.audio.foldWhoosh();
      else if (ev === 'allin') VH.audio.allInSting();
      else if (ev === 'pot') VH.audio.potSweep();
    }

    // ==================== RENDER VIEW ====================
    renderView(view) {
      this.currentView = view;
      const viewerSeat = view.viewerSeat;
      const hero = view.seats[viewerSeat];
      const cfg = view.config;
      const winCardSet = new Set((view.lastShowdown && view.lastShowdown.winningCards) || []);
      const winnersSet = new Set((view.lastShowdown && view.lastShowdown.winners) || []);
      const isShowdown = view.stage === 'showdown';
      const isNewHand = view.handNumber !== this.prevHandNumber;

      // Sync 3D first-person tabletop canvas!
      this.table3d.setState(view, {
        fourColor: this.fourColorDeck,
        thinkingSeat: this.thinkingSeat,
        heroCovered: !this.cardsOpen,
      });

      // 1. Topbar Metadata & P/L
      this.els.tableMeta.textContent = `${cfg.seatCount}人桌 · 盲注 ${cfg.sb}/${cfg.bb} · ${DIFF_LABELS[cfg.difficulty] || 'GTO 职业局'}`;
      this.els.handBadge.textContent = `第 ${view.handNumber} 局`;
      this.els.streetTag.textContent = view.stageName || '等待发牌';

      if (hero) {
        const net = hero.stack - hero.totalBuyIn;
        this.els.netPl.textContent = `${net >= 0 ? '+' : ''}${net.toLocaleString()}`;
        this.els.netPl.className = `bankroll-val ${net > 0 ? 'pos' : net < 0 ? 'neg' : ''}`;
      }

      // 2. Top-Center Digital Board & Pot HUD (数显公共牌池)
      this.els.potAmount.textContent = view.totalPot.toLocaleString();
      const hasAllIn = view.seats.some((s) => !s.folded && s.allIn);
      if (hasAllIn && view.pots.length > 1) {
        this.els.sidePotsRow.innerHTML = view.pots
          .map((p) => `<span class="side-pot-tag">${p.label}:${p.amount.toLocaleString()}</span>`)
          .join('');
      } else {
        this.els.sidePotsRow.innerHTML = '';
      }

      const slots = this.els.boardCards.querySelectorAll('.digital-slot');
      for (let i = 0; i < 5; i++) {
        const slot = slots[i];
        const cardId = view.board[i];
        if (cardId === undefined) {
          slot.innerHTML = '';
          slot.classList.remove('filled');
          slot.dataset.cardId = '';
        } else {
          const highlight = isShowdown && !view.lastShowdown.byFold && winCardSet.has(cardId);
          const dimmed = isShowdown && !view.lastShowdown.byFold && winCardSet.size > 0 && !highlight;
          if (slot.dataset.cardId !== String(cardId) || isNewHand) {
            slot.innerHTML = '';
            slot.appendChild(createDigitalCard(cardId, { highlight, dimmed }));
            slot.classList.add('filled');
            slot.dataset.cardId = String(cardId);
          } else if (slot.firstElementChild) {
            slot.firstElementChild.classList.toggle('win-highlight', highlight);
            slot.firstElementChild.classList.toggle('dimmed', dimmed);
          }
        }
      }

      // Showdown / All-In Banner
      if (isShowdown && view.lastShowdown) {
        this.els.feltBanner.textContent = view.lastShowdown.summary;
        this.els.feltBanner.classList.remove('hidden');
      } else if (view.allInRunout) {
        this.els.feltBanner.textContent = 'ALL-IN 亮牌跑马中...';
        this.els.feltBanner.classList.remove('hidden');
      } else {
        this.els.feltBanner.classList.add('hidden');
      }

      // 3. Opponent Nameplates anchored neatly above their 3D chip towers
      this._positionOpponentPlates(view);

      // 4. Hero Foreground Stack Dock + Hand-Held Cards
      if (hero) {
        this.els.heroName.textContent = hero.name;
        this.els.heroStack.textContent = hero.stack.toLocaleString();
        this.els.heroStackDock.classList.toggle('active-turn', view.turnSeat === viewerSeat);
        this.els.heroStackDock.classList.toggle('winner', winnersSet.has(viewerSeat));

        if (hero.positionName) {
          this.els.heroPosTag.textContent = hero.positionName;
          this.els.heroPosTag.classList.remove('hidden');
        } else {
          this.els.heroPosTag.classList.add('hidden');
        }

        if (hero.pendingRebuy > 0) {
          this.els.heroQueuedRebuy.textContent = `+${hero.pendingRebuy.toLocaleString()} 下局到账`;
          this.els.heroQueuedRebuy.classList.remove('hidden');
        } else {
          this.els.heroQueuedRebuy.classList.add('hidden');
        }

        if (hero.totalCommit > 0) {
          const streetPart = hero.bet > 0 && hero.bet !== hero.totalCommit
            ? `<span class="street-bet-mini">本轮 ${hero.bet.toLocaleString()}</span>`
            : '';
          this.els.heroCommitLine.innerHTML = `<span>本局已下 <strong>${hero.totalCommit.toLocaleString()}</strong></span>${streetPart}`;
          this.els.heroCommitLine.classList.remove('hidden');
        } else {
          this.els.heroCommitLine.classList.add('hidden');
        }

        if (isNewHand) {
          this.quickPeeking = false;
          this.cardsOpen = !this.dealFaceDown;
        }

        const forceShowdownReveal = isShowdown && view.lastShowdown && !view.lastShowdown.byFold && !hero.folded;
        if (forceShowdownReveal) {
          this.cardsOpen = true;
          this.quickPeeking = false;
        } else if (hero.folded) {
          this.cardsOpen = false;
          this.quickPeeking = false;
        }

        const heroCardsKey = `${view.handNumber}:${hero.holeCards.join(',')}`;
        if (this.els.heroCardsStage.dataset.key !== heroCardsKey) {
          this.els.heroCardsStage.innerHTML = '';
          this.els.heroCardsStage.dataset.key = heroCardsKey;
          if (hero.holeCards.length === 2) {
            hero.holeCards.forEach((cid, idx) => {
              this.els.heroCardsStage.appendChild(createFirstPersonCard(cid, idx));
            });
          }
        }

        this._syncHeroCardsVisuals(view, hero, winCardSet, winnersSet, forceShowdownReveal);

        if (hero.lastAction && view.turnSeat !== viewerSeat) {
          this.els.heroActionBadge.textContent = hero.lastAction;
          this.els.heroActionBadge.classList.remove('hidden');
        } else {
          this.els.heroActionBadge.classList.add('hidden');
        }
      }

      // 5. Floating Betting Dock & Hand History
      this._renderActionDock(view);
      this._renderHistory(view.history);
      this.prevHandNumber = view.handNumber;
    }

    _positionOpponentPlates(view) {
      const n = view.seats.length;
      const viewerSeat = view.viewerSeat;
      const winnersSet = new Set((view.lastShowdown && view.lastShowdown.winners) || []);
      const isShowdown = view.stage === 'showdown';
      const stageW = this.table3d.width;

      this.els.seatsLayer.innerHTML = '';

      for (let rel = 1; rel < n; rel++) {
        const seatIdx = (viewerSeat + rel) % n;
        const s = view.seats[seatIdx];
        const anchor = this.table3d.getSeatScreenAnchor(seatIdx);
        const world = this.table3d.getSeatWorldPos(seatIdx);

        // Position nameplate cleanly above opponent's physical chip stacks & clear of Digital Board HUD!
        const x = Math.max(74, Math.min(stageW - 74, anchor.x));
        const y = world.wz > 0.78 ? Math.max(134, anchor.y - 26) : Math.max(150, anchor.y - 34);

        let tagText = s.lastAction || '';
        let tagCls = s.lastActionType ? `act-${s.lastActionType}` : '';
        if (this.thinkingSeat === seatIdx && view.turnSeat === seatIdx) {
          tagText = '思考中…';
          tagCls = 'act-think';
        }

        const evalInfo = isShowdown && view.lastShowdown && view.lastShowdown.handEvals[seatIdx];
        const plate = document.createElement('div');
        plate.className = 'opp-plate';
        if (view.turnSeat === seatIdx) plate.classList.add('active-turn');
        if (s.folded) plate.classList.add('folded');
        if (s.stack === 0 && !s.allIn && isShowdown) plate.classList.add('busted');
        if (winnersSet.has(seatIdx)) plate.classList.add('winner');
        plate.style.left = `${x}px`;
        plate.style.top = `${y}px`;
        const commitHtml = s.totalCommit > 0
          ? `<div class="seat-commit-row">
              <span>本局已下 <strong>${s.totalCommit.toLocaleString()}</strong></span>
              ${s.bet > 0 && s.bet !== s.totalCommit ? `<span class="street-bet-mini">本轮 ${s.bet.toLocaleString()}</span>` : ''}
            </div>`
          : '';
        plate.innerHTML = `
          <div class="seat-top-row">
            <span class="seat-name">${s.name}</span>
            ${s.positionName ? `<span class="seat-pos">${s.positionName}</span>` : ''}
          </div>
          <div class="seat-stack-row">
            <span class="seat-stack">${s.stack.toLocaleString()}</span>
            ${tagText ? `<span class="seat-tag ${tagCls}">${tagText}</span>` : ''}
          </div>
          ${commitHtml}
          ${evalInfo && !s.folded ? `<div class="seat-hand-label">${evalInfo.name}</div>` : ''}
        `;
        this.els.seatsLayer.appendChild(plate);
      }
    }

    // ==================== NATURAL LOOK / COVER CARDS ====================
    _syncHeroCardsVisuals(view, hero, winCardSet, winnersSet, forceShowdown) {
      const fan = this.els.heroCardsStage;
      const hasCards = hero.holeCards.length === 2;
      const isOpen = this.cardsOpen;
      const isPeeking = !isOpen && this.quickPeeking;

      fan.classList.toggle('is-open', hasCards && !hero.folded && isOpen);
      fan.classList.toggle('is-covered', hasCards && !hero.folded && !isOpen && !isPeeking);
      fan.classList.toggle('is-peeking', hasCards && !hero.folded && isPeeking);
      fan.classList.toggle('is-folded', Boolean(hero.folded));

      // Sync First-Person Hand Rig pose cleanly with cards!
      const rig = this.els.heroHandRig;
      if (rig) {
        rig.classList.toggle('hand-holding', hasCards && !hero.folded && isOpen);
        rig.classList.toggle('hand-peeking', hasCards && !hero.folded && isPeeking);
        if (isOpen || isPeeking || hero.folded) {
          rig.classList.remove('hand-hover-touch');
        }
        if (!isOpen && !isPeeking) {
          rig.style.setProperty('--wrist-ry', '0deg');
          rig.style.setProperty('--wrist-rx', '0deg');
          rig.style.setProperty('--wrist-tx', '0px');
        }
      }

      const cardEls = fan.querySelectorAll('.fp-card');
      cardEls.forEach((el, idx) => {
        const cid = hero.holeCards[idx];
        const hi = forceShowdown && winCardSet.has(cid) && winnersSet.has(view.viewerSeat);
        el.classList.toggle('win-highlight', Boolean(hi));
      });

      const canToggle = hasCards && !hero.folded && !forceShowdown;
      this.els.btnPeekToggle.disabled = !canToggle;
      this.els.btnPeekToggle.classList.toggle('is-open', isOpen);
      this.els.btnPeekLabel.textContent = isOpen ? '盖牌' : '看牌';

      // Non-spoiler hand rank badge (only shows when cards are lifted into hand or at showdown!)
      if (!hasCards || hero.folded) {
        this.els.heroHandRank.classList.add('hidden');
      } else if (isOpen || isPeeking || forceShowdown) {
        const ev = VH.Cards.evaluateCards([...hero.holeCards, ...view.board]);
        this.els.heroHandRank.textContent = ev.name;
        this.els.heroHandRank.classList.remove('hidden', 'is-hidden-hand');
      } else {
        this.els.heroHandRank.textContent = '已盖牌';
        this.els.heroHandRank.classList.remove('hidden');
        this.els.heroHandRank.classList.add('is-hidden-hand');
      }

      this.table3d.setState(view, { heroCovered: !isOpen });
    }

    toggleLookCover() {
      const view = this.currentView;
      const hero = view && view.seats[view.viewerSeat];
      if (!hero || hero.folded || hero.holeCards.length !== 2) return;
      if (view.stage === 'showdown' && view.lastShowdown && !view.lastShowdown.byFold) return;
      VH.audio.ensure();
      this.quickPeeking = false;
      this.setCardsOpen(!this.cardsOpen);
    }

    setCardsOpen(open) {
      const changed = this.cardsOpen !== open;
      this.cardsOpen = Boolean(open);
      if (changed) {
        if (this.cardsOpen) {
          VH.audio.cardFlipOpen();
        } else {
          VH.audio.cardCoverDown();
          this._playHandAnimation('hand-covering', 580);
        }
      }
      if (this.currentView) {
        const view = this.currentView;
        const hero = view.seats[view.viewerSeat];
        const winCardSet = new Set((view.lastShowdown && view.lastShowdown.winningCards) || []);
        const winnersSet = new Set((view.lastShowdown && view.lastShowdown.winners) || []);
        const forceShowdown = view.stage === 'showdown' && view.lastShowdown && !view.lastShowdown.byFold && !hero.folded;
        this._syncHeroCardsVisuals(view, hero, winCardSet, winnersSet, forceShowdown);
      }
    }

    setQuickPeek(active) {
      const view = this.currentView;
      const hero = view && view.seats[view.viewerSeat];
      if (!hero || hero.folded || hero.holeCards.length !== 2 || this.cardsOpen) return;
      VH.audio.ensure();
      this.quickPeeking = Boolean(active);
      if (this.quickPeeking) VH.audio.cardSqueeze();
      else VH.audio.cardCoverDown();

      const winCardSet = new Set((view.lastShowdown && view.lastShowdown.winningCards) || []);
      const winnersSet = new Set((view.lastShowdown && view.lastShowdown.winners) || []);
      this._syncHeroCardsVisuals(view, hero, winCardSet, winnersSet, false);
    }

    // ==================== BETTING DOCK ====================
    _renderActionDock(view) {
      const legal = view.legalActions;
      const hero = view.seats[view.viewerSeat];

      if (legal) {
        this.els.dockStatus.classList.add('hidden');
        this.els.dockControls.classList.remove('hidden');

        if (legal.canCheck) {
          this.els.btnCallLabel.textContent = '过牌';
        } else {
          const allInCall = hero && legal.toCall >= hero.stack;
          this.els.btnCallLabel.textContent = allInCall
            ? `ALL-IN ${legal.toCall.toLocaleString()}`
            : `跟注 ${legal.toCall.toLocaleString()}`;
        }

        this.els.btnRaise.disabled = !legal.canRaise;
        this.els.sizingBar.classList.toggle('hidden', !legal.canRaise);

        if (legal.canRaise) {
          this.els.betSlider.min = String(legal.minRaiseTo);
          this.els.betSlider.max = String(legal.maxRaiseTo);
          this.els.betSlider.step = String(Math.max(1, Math.floor(legal.bb / 2)));
          this.els.betSlider.value = String(legal.minRaiseTo);
          this.els.betInput.min = String(legal.minRaiseTo);
          this.els.betInput.max = String(legal.maxRaiseTo);
          this.els.betInput.value = String(legal.minRaiseTo);
          this._buildSizingPresets(view, legal);
          this._updateRaiseButtonText();
        } else {
          this.els.btnRaiseLabel.textContent = '无法加注';
        }
        return;
      }

      this.els.dockControls.classList.add('hidden');
      this.els.dockStatus.classList.remove('hidden');

      if (view.stage === 'showdown') {
        const heroBusted = hero && hero.stack + hero.pendingRebuy <= 0;
        if (heroBusted) {
          this.els.dockStatusText.textContent = '筹码已归零，请补充筹码继续。';
          this.els.btnNextHand.textContent = '补充筹码';
          this.els.btnNextHand.classList.remove('hidden');
        } else if (this.mode === 'guest') {
          this.els.dockStatusText.textContent = '本局已结算，等待房主发下一局...';
          this.els.btnNextHand.classList.add('hidden');
        } else {
          this.els.dockStatusText.textContent = '本局结算完成';
          this.els.btnNextHand.textContent = '开始下一局 (Space)';
          this.els.btnNextHand.classList.remove('hidden');
        }
      } else if (view.turnSeat >= 0) {
        const actor = view.seats[view.turnSeat];
        this.els.dockStatusText.textContent = `等待 ${actor ? actor.name : '对手'} 行动...`;
        this.els.btnNextHand.classList.add('hidden');
      } else if (view.allInRunout) {
        this.els.dockStatusText.textContent = '全下亮牌发牌中...';
        this.els.btnNextHand.classList.add('hidden');
      } else {
        this.els.dockStatusText.textContent = '点击开始下一局继续发牌。';
        this.els.btnNextHand.classList.toggle('hidden', this.mode === 'guest');
      }
    }

    _buildSizingPresets(view, legal) {
      const pot = legal.pot;
      const bb = legal.bb;
      const candidates = view.stage === 'preflop'
        ? [
            { label: '2.5BB', val: Math.round(bb * 2.5) },
            { label: '3BB', val: bb * 3 },
            { label: '4BB', val: bb * 4 },
            { label: '底池', val: pot + legal.toCall * 2 },
            { label: 'ALL-IN', val: legal.maxRaiseTo },
          ]
        : [
            { label: '1/3 池', val: Math.round(view.streetBet + pot * 0.33) },
            { label: '1/2 池', val: Math.round(view.streetBet + pot * 0.5) },
            { label: '2/3 池', val: Math.round(view.streetBet + pot * 0.67) },
            { label: '底池', val: Math.round(view.streetBet + pot + legal.toCall) },
            { label: 'ALL-IN', val: legal.maxRaiseTo },
          ];

      this.els.presetBtns.innerHTML = '';
      const seen = new Set();
      candidates.forEach((p) => {
        const v = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, p.val));
        if (p.label !== 'ALL-IN' && (v >= legal.maxRaiseTo || seen.has(v))) return;
        seen.add(v);
        const btn = document.createElement('button');
        btn.className = 'preset-btn';
        btn.textContent = p.label;
        btn.addEventListener('click', () => {
          this.els.betSlider.value = String(v);
          this.els.betInput.value = String(v);
          this._updateRaiseButtonText();
        });
        this.els.presetBtns.appendChild(btn);
      });
    }

    _stepBet(dir) {
      const legal = this.currentView && this.currentView.legalActions;
      if (!legal) return;
      const cur = Number(this.els.betInput.value) || legal.minRaiseTo;
      const next = Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, cur + dir * legal.bb));
      this.els.betSlider.value = String(next);
      this.els.betInput.value = String(next);
      this._updateRaiseButtonText();
    }

    _updateRaiseButtonText() {
      const legal = this.currentView && this.currentView.legalActions;
      if (!legal || !legal.canRaise) return;
      const val = Number(this.els.betInput.value) || legal.minRaiseTo;
      if (val >= legal.maxRaiseTo) {
        this.els.btnRaiseLabel.textContent = `ALL-IN ${legal.maxRaiseTo.toLocaleString()}`;
      } else {
        this.els.btnRaiseLabel.textContent = `${legal.isBet ? '下注' : '加注至'} ${val.toLocaleString()}`;
      }
    }

    _renderHistory(history) {
      if (!history || history.length === 0) return;
      this.els.historyList.innerHTML = history
        .map((h) => {
          const boardStr = h.board.length ? h.board.map(VH.Cards.formatCard).join(' ') : '翻前结束';
          return `
            <div class="history-entry">
              <div class="history-entry-head">
                <span>第 ${h.handNumber} 局</span>
                <span>底池 ${h.totalPot.toLocaleString()}</span>
              </div>
              <div class="history-entry-board">公共牌：${boardStr}</div>
              <div class="history-entry-lines">${h.summary}</div>
            </div>
          `;
        })
        .join('');
    }

    // ==================== REBUY MODAL ====================
    openRebuyModal() {
      const view = this.currentView;
      if (!view) return;
      const hero = view.seats[view.viewerSeat];
      if (!hero) return;
      const bb = view.config.bb;
      const buyIn = view.config.buyIn;
      const net = hero.stack - hero.totalBuyIn;

      this.els.rebuyCurrentStack.textContent = hero.stack.toLocaleString();
      this.els.rebuyTotalBuyin.textContent = hero.totalBuyIn.toLocaleString();
      this.els.rebuyNetPl.textContent = `${net >= 0 ? '+' : ''}${net.toLocaleString()}`;

      const inHand = view.stage !== 'idle' && view.stage !== 'showdown';
      this.els.rebuyRuleNote.textContent = inHand
        ? '当前牌局正在进行中：按正规桌面筹码规则，补充的筹码将在下一局发牌前自动计入你的座位。'
        : '当前处于局间休整：补充的筹码将立即计入你的座位！';

      this.els.rebuySlider.min = String(bb * 10);
      this.els.rebuySlider.max = String(bb * 400);
      this.els.rebuySlider.step = String(bb * 5);
      this._applyRebuyPreset('100bb');

      document.querySelectorAll('#rebuy-presets .pill-opt').forEach((b) => {
        b.classList.toggle('active', b.dataset.rebuy === '100bb');
      });

      this.els.modalRebuy.classList.remove('hidden');
    }

    _applyRebuyPreset(kind) {
      const view = this.currentView;
      if (!view) return;
      const hero = view.seats[view.viewerSeat];
      const bb = view.config.bb;
      const buyIn = view.config.buyIn;
      let val = bb * 100;
      if (kind === 'topup') val = Math.max(bb * 10, buyIn - hero.stack);
      else if (kind === '50bb') val = bb * 50;
      else if (kind === '100bb') val = bb * 100;
      else if (kind === '200bb') val = bb * 200;
      val = Math.min(Number(this.els.rebuySlider.max), Math.max(Number(this.els.rebuySlider.min), val));
      this.els.rebuySlider.value = String(val);
      this.els.rebuyAmountDisplay.textContent = val.toLocaleString();
    }
  }

  VH.PokerAppController = PokerAppController;
})(window);
