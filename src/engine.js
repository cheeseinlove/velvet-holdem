(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  const AI_NAMES = [
    '林澈', '陆沉', '苏晚', '顾言', '沈墨', '唐宁', '纪川', '叶岚',
  ];

  const STREET_NAMES = {
    preflop: '翻牌前',
    flop: '翻牌圈',
    turn: '转牌圈',
    river: '河牌圈',
    showdown: '摊牌',
  };

  class PokerEngine {
    constructor(config = {}) {
      this.config = Object.assign(
        {
          seatCount: 6,
          sb: 10,
          bb: 20,
          buyIn: 2000,
          difficulty: 'gto', // 'easy' | 'medium' | 'gto'
          aiAutoRebuy: true,
          heroName: '玩家',
        },
        config
      );

      this.seats = [];
      this.handNumber = 0;
      this.stage = 'idle'; // 'idle' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown'
      this.deck = [];
      this.board = [];
      this.buttonSeat = -1;
      this.sbSeat = -1;
      this.bbSeat = -1;
      this.turnSeat = -1;

      this.streetBet = 0;
      this.minRaiseDelta = this.config.bb;
      this.actedSinceFullRaise = new Set();
      this.preflopRaises = 0;
      this.lastAggressorSeat = -1;
      this.allInRunout = false;

      this.lastShowdown = null;
      this.handLog = []; // actions in current hand
      this.history = []; // archive of past hands
      this.listeners = [];

      this._initSeats(config.customSeats || null);
    }

    _initSeats(customSeats) {
      const n = Math.max(2, Math.min(9, Number(this.config.seatCount) || 6));
      this.config.seatCount = n;
      this.seats = [];

      if (customSeats && customSeats.length === n) {
        customSeats.forEach((s, i) => {
          this.seats.push(this._makeSeat(i, s.name, s.isAI, s.peerId || null));
        });
      } else {
        for (let i = 0; i < n; i++) {
          const isHero = i === 0;
          const name = isHero ? (this.config.heroName || '玩家') : AI_NAMES[(i - 1) % AI_NAMES.length];
          this.seats.push(this._makeSeat(i, name, !isHero, null));
        }
      }
    }

    _makeSeat(seat, name, isAI, peerId) {
      return {
        seat,
        name,
        isAI,
        peerId,
        stack: this.config.buyIn,
        totalBuyIn: this.config.buyIn,
        pendingRebuy: 0,
        holeCards: [],
        bet: 0,           // committed on current street
        totalCommit: 0,   // committed across entire hand
        folded: false,
        allIn: false,
        sittingOut: false,
        lastAction: '',
        lastActionType: '',
        positionName: '',
        // Subtle per-AI style variance around GTO baseline
        aiPersona: isAI ? { aggression: (Math.random() - 0.5) * 0.14, looseness: (Math.random() - 0.5) * 0.1 } : null,
      };
    }

    onEvent(fn) {
      this.listeners.push(fn);
    }

    emit(type, payload) {
      for (const fn of this.listeners) {
        try {
          fn(type, payload);
        } catch (err) {
          console.error('[PokerEngine listener error]', err);
        }
      }
    }

    getTotalPot() {
      return this.seats.reduce((sum, s) => sum + s.totalCommit, 0);
    }

    getLivePots() {
      return VH.Pots.buildPots(this.seats);
    }

    getSeatedActiveForNextHand() {
      return this.seats.filter((s) => !s.sittingOut && (s.stack + s.pendingRebuy > 0));
    }

    requestRebuy(seatIdx, amount) {
      const p = this.seats[seatIdx];
      if (!p) return { ok: false, reason: '无效座位' };
      const add = Math.max(0, Math.floor(Number(amount) || 0));
      if (add <= 0) return { ok: false, reason: '补码金额必须大于 0' };

      const inHand = this.stage !== 'idle' && this.stage !== 'showdown';
      if (!inHand || p.sittingOut || (p.stack === 0 && p.folded)) {
        p.stack += add;
        p.totalBuyIn += add;
        p.sittingOut = false;
        this.emit('rebuyApplied', { seat: seatIdx, amount: add, immediate: true });
        return { ok: true, immediate: true, stack: p.stack };
      }

      // Table stakes rule: mid-hand rebuy arrives cleanly before next hand!
      p.pendingRebuy += add;
      this.emit('rebuyQueued', { seat: seatIdx, amount: add, pendingRebuy: p.pendingRebuy });
      return { ok: true, immediate: false, pendingRebuy: p.pendingRebuy };
    }

    startHand() {
      // 1. Apply pending rebuys & optional AI auto-rebuy
      for (const s of this.seats) {
        if (s.pendingRebuy > 0) {
          s.stack += s.pendingRebuy;
          s.totalBuyIn += s.pendingRebuy;
          s.pendingRebuy = 0;
          s.sittingOut = false;
        }
        if (s.isAI && this.config.aiAutoRebuy && s.stack < this.config.bb * 20) {
          const topUp = Math.max(this.config.buyIn - s.stack, this.config.buyIn);
          if (s.stack === 0) {
            s.stack += this.config.buyIn;
            s.totalBuyIn += this.config.buyIn;
          } else if (topUp > 0 && s.stack < this.config.bb * 15) {
            const add = this.config.buyIn - s.stack;
            s.stack += add;
            s.totalBuyIn += add;
          }
        }
      }

      const activeSeats = this.seats.filter((s) => !s.sittingOut && s.stack > 0);
      if (activeSeats.length < 2) {
        this.stage = 'idle';
        this.emit('cannotStart', { reason: activeSeats.length === 0 ? '牌桌无人持有筹码' : '至少需要 2 位持有筹码的玩家才能发牌' });
        return false;
      }

      // 2. Reset hand state
      this.handNumber++;
      this.stage = 'preflop';
      this.deck = VH.Cards.createShuffledDeck();
      this.board = [];
      this.lastShowdown = null;
      this.allInRunout = false;
      this.preflopRaises = 0;
      this.lastAggressorSeat = -1;
      this.handLog = [];

      for (const s of this.seats) {
        s.holeCards = [];
        s.bet = 0;
        s.totalCommit = 0;
        s.folded = s.sittingOut || s.stack <= 0;
        s.allIn = false;
        s.lastAction = '';
        s.lastActionType = '';
        s.positionName = '';
      }

      // 3. Rotate Button clockwise among active seats
      this.buttonSeat = this._nextActiveSeat(this.buttonSeat < 0 ? this.seats.length - 1 : this.buttonSeat);

      // 4. Assign SB / BB & Position names (Exact Heads-Up vs 3+ rules!)
      const activeOrdered = this._getActiveOrderFrom(this.buttonSeat);
      const isHeadsUp = activeOrdered.length === 2;

      if (isHeadsUp) {
        this.sbSeat = activeOrdered[0]; // BTN posts SB in Heads-Up!
        this.bbSeat = activeOrdered[1];
      } else {
        this.sbSeat = activeOrdered[1];
        this.bbSeat = activeOrdered[2];
      }

      this._assignPositionNames(activeOrdered, isHeadsUp);

      // 5. Deal 2 private hole cards to every active player
      for (const seatIdx of activeOrdered) {
        this.seats[seatIdx].holeCards = [this.deck.pop(), this.deck.pop()];
      }

      // 6. Post blinds
      this.streetBet = 0;
      this.minRaiseDelta = this.config.bb;
      this.actedSinceFullRaise = new Set();

      const sbPosted = this._commitChips(this.sbSeat, this.config.sb);
      this.seats[this.sbSeat].lastAction = `小盲 ${sbPosted}`;
      this.seats[this.sbSeat].lastActionType = 'blind';

      const bbPosted = this._commitChips(this.bbSeat, this.config.bb);
      this.seats[this.bbSeat].lastAction = `大盲 ${bbPosted}`;
      this.seats[this.bbSeat].lastActionType = 'blind';

      this.streetBet = Math.max(sbPosted, bbPosted, this.config.bb);
      this.minRaiseDelta = this.config.bb;
      this.handLog.push(`第 ${this.handNumber} 局开始 · 庄家 ${this.seats[this.buttonSeat].name} · 盲注 ${this.config.sb}/${this.config.bb}`);

      // 7. First to act preflop: Heads-Up => BTN/SB; 3+ => UTG (left of BB)
      const startFrom = isHeadsUp ? this.bbSeat : this.bbSeat;
      // _nextActionableSeat(startFrom):
      // In HU, activeOrdered = [BTN/SB, BB], next after BB is BTN/SB!
      // In 3+, activeOrdered = [BTN, SB, BB, UTG, ...], next after BB is UTG!
      this.turnSeat = this._nextActionableSeat(startFrom);

      this.emit('handStarted', { handNumber: this.handNumber });

      // Rare case: blinds already put everyone all-in
      if (this._shouldSkipToRunout()) {
        this._enterAllInRunout();
      } else {
        this.emit('turnChanged', { seat: this.turnSeat });
      }
      return true;
    }

    _assignPositionNames(activeOrdered, isHeadsUp) {
      const count = activeOrdered.length;
      let labels;
      if (isHeadsUp) {
        labels = ['BTN/SB', 'BB'];
      } else if (count === 3) {
        labels = ['BTN', 'SB', 'BB'];
      } else if (count === 4) {
        labels = ['BTN', 'SB', 'BB', 'UTG'];
      } else if (count === 5) {
        labels = ['BTN', 'SB', 'BB', 'UTG', 'CO'];
      } else if (count === 6) {
        labels = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'CO'];
      } else if (count === 7) {
        labels = ['BTN', 'SB', 'BB', 'UTG', 'MP', 'HJ', 'CO'];
      } else if (count === 8) {
        labels = ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'HJ', 'CO'];
      } else {
        labels = ['BTN', 'SB', 'BB', 'UTG', 'UTG+1', 'MP', 'MP+1', 'HJ', 'CO'];
      }
      activeOrdered.forEach((seatIdx, i) => {
        this.seats[seatIdx].positionName = labels[i] || '';
      });
    }

    _nextActiveSeat(fromSeat) {
      const n = this.seats.length;
      for (let step = 1; step <= n; step++) {
        const idx = (fromSeat + step) % n;
        const s = this.seats[idx];
        if (!s.sittingOut && s.stack > 0) return idx;
      }
      return -1;
    }

    _getActiveOrderFrom(startSeat) {
      const n = this.seats.length;
      const out = [];
      for (let step = 0; step < n; step++) {
        const idx = (startSeat + step) % n;
        const s = this.seats[idx];
        if (!s.sittingOut && s.stack > 0) out.push(idx);
      }
      return out;
    }

    _nextActionableSeat(fromSeat) {
      const n = this.seats.length;
      for (let step = 1; step <= n; step++) {
        const idx = (fromSeat + step) % n;
        const s = this.seats[idx];
        if (!s.folded && !s.allIn && s.stack > 0) return idx;
      }
      return -1;
    }

    _commitChips(seatIdx, amount) {
      const s = this.seats[seatIdx];
      const actual = Math.min(s.stack, Math.max(0, Math.floor(amount)));
      s.stack -= actual;
      s.bet += actual;
      s.totalCommit += actual;
      if (s.stack === 0) s.allIn = true;
      return actual;
    }

    /**
     * Returns legal actions and exact bet bounds for a seat.
     */
    getLegalActions(seatIdx) {
      if (this.stage === 'idle' || this.stage === 'showdown' || this.turnSeat !== seatIdx) {
        return null;
      }
      const s = this.seats[seatIdx];
      if (!s || s.folded || s.allIn) return null;

      const toCall = Math.max(0, this.streetBet - s.bet);
      const canCheck = toCall === 0;
      const maxTotalBet = s.bet + s.stack;

      // Did this player already act since the last full raise? (Short all-in rule!)
      const alreadyActedFull = this.actedSinceFullRaise.has(seatIdx);
      const minRaiseTo = this.streetBet === 0
        ? this.config.bb
        : this.streetBet + this.minRaiseDelta;

      // Can raise if they haven't been locked out by a short all-in AND have chips beyond toCall
      const canRaise = !alreadyActedFull && s.stack > toCall;

      return {
        canFold: true,
        canCheck,
        toCall: Math.min(toCall, s.stack),
        fullCallNeeded: toCall,
        canRaise,
        isBet: this.streetBet === 0,
        minRaiseTo: Math.min(minRaiseTo, maxTotalBet),
        maxRaiseTo: maxTotalBet,
        pot: this.getTotalPot(),
        bb: this.config.bb,
      };
    }

    /**
     * Apply a player's decision:
     * action: { type: 'fold' | 'check' | 'call' | 'raise', amount?: number (total street bet target) }
     */
    applyAction(seatIdx, action) {
      const legal = this.getLegalActions(seatIdx);
      if (!legal) return { ok: false, reason: '当前未轮到该座位行动' };

      const s = this.seats[seatIdx];
      const type = action.type;

      if (type === 'fold') {
        s.folded = true;
        s.lastAction = '弃牌';
        s.lastActionType = 'fold';
        this.actedSinceFullRaise.add(seatIdx);
        this.handLog.push(`${s.name} 弃牌`);
        this.emit('actionTaken', { seat: seatIdx, type: 'fold', amount: 0 });
      } else if (type === 'check') {
        if (!legal.canCheck) return { ok: false, reason: '面对下注无法过牌' };
        s.lastAction = '过牌';
        s.lastActionType = 'check';
        this.actedSinceFullRaise.add(seatIdx);
        this.handLog.push(`${s.name} 过牌`);
        this.emit('actionTaken', { seat: seatIdx, type: 'check', amount: 0 });
      } else if (type === 'call') {
        const pay = legal.toCall;
        if (pay === 0) {
          s.lastAction = '过牌';
          s.lastActionType = 'check';
          this.actedSinceFullRaise.add(seatIdx);
          this.handLog.push(`${s.name} 过牌`);
          this.emit('actionTaken', { seat: seatIdx, type: 'check', amount: 0 });
        } else {
          const paid = this._commitChips(seatIdx, pay);
          s.lastAction = s.allIn ? `ALL-IN ${s.bet}` : `跟注 ${paid}`;
          s.lastActionType = s.allIn ? 'allin' : 'call';
          this.actedSinceFullRaise.add(seatIdx);
          this.handLog.push(`${s.name} ${s.allIn ? `全下跟注 (${s.bet})` : `跟注 ${paid}`}`);
          this.emit('actionTaken', { seat: seatIdx, type: s.allIn ? 'allin' : 'call', amount: paid });
        }
      } else if (type === 'raise') {
        if (!legal.canRaise) {
          // Fallback to call if player cannot legally raise
          return this.applyAction(seatIdx, { type: 'call' });
        }
        let target = Math.floor(Number(action.amount) || legal.minRaiseTo);
        if (target >= legal.maxRaiseTo) {
          target = legal.maxRaiseTo; // All-In
        } else if (target < legal.minRaiseTo) {
          target = legal.minRaiseTo;
        }
        const need = target - s.bet;
        const paid = this._commitChips(seatIdx, need);
        const newBet = s.bet;
        const prevStreetBet = this.streetBet;
        const raiseDiff = newBet - prevStreetBet;

        const isFullRaise = prevStreetBet === 0
          ? newBet >= this.config.bb
          : raiseDiff >= this.minRaiseDelta;

        if (newBet > this.streetBet) {
          this.streetBet = newBet;
        }
        if (isFullRaise) {
          this.minRaiseDelta = Math.max(this.config.bb, raiseDiff);
          this.actedSinceFullRaise = new Set([seatIdx]);
          this.lastAggressorSeat = seatIdx;
          if (this.stage === 'preflop') this.preflopRaises++;
        } else {
          // Short all-in: does NOT re-open raising for players who already acted
          this.actedSinceFullRaise.add(seatIdx);
        }

        const verb = prevStreetBet === 0 ? '下注' : '加注至';
        s.lastAction = s.allIn ? `ALL-IN ${newBet}` : `${verb} ${newBet}`;
        s.lastActionType = s.allIn ? 'allin' : 'raise';
        this.handLog.push(`${s.name} ${s.allIn ? `ALL-IN ${newBet}` : `${verb} ${newBet}`}`);
        this.emit('actionTaken', { seat: seatIdx, type: s.allIn ? 'allin' : 'raise', amount: paid, totalBet: newBet });
      } else {
        return { ok: false, reason: '未知动作' };
      }

      this._advanceAfterAction(seatIdx);
      return { ok: true };
    }

    _advanceAfterAction(lastActorSeat) {
      // 1. Check if everyone else folded -> immediate single winner!
      const contenders = this.seats.filter((s) => !s.folded);
      if (contenders.length === 1) {
        this._finishByFold(contenders[0].seat);
        return;
      }

      // 2. Check if betting round is complete
      if (this._isBettingRoundComplete()) {
        this._returnUncalledExcess();
        if (this._shouldSkipToRunout()) {
          this._enterAllInRunout();
        } else {
          this._advanceStreet();
        }
        return;
      }

      // 3. Move to next actionable player clockwise
      const next = this._nextActionableSeat(lastActorSeat);
      if (next < 0) {
        this._returnUncalledExcess();
        this._enterAllInRunout();
        return;
      }
      this.turnSeat = next;
      this.emit('turnChanged', { seat: this.turnSeat });
    }

    _isBettingRoundComplete() {
      const canAct = this.seats.filter((s) => !s.folded && !s.allIn && s.stack > 0);
      if (canAct.length === 0) return true;
      for (const s of canAct) {
        if (!this.actedSinceFullRaise.has(s.seat)) return false;
        if (s.bet < this.streetBet) return false;
      }
      return true;
    }

    _shouldSkipToRunout() {
      const contenders = this.seats.filter((s) => !s.folded);
      if (contenders.length <= 1) return false;
      const withChips = contenders.filter((s) => !s.allIn && s.stack > 0);
      if (withChips.length > 1) return false;
      // If 1 player has chips, make sure they have already matched the highest bet
      if (withChips.length === 1 && withChips[0].bet < this.streetBet) return false;
      return true;
    }

    _returnUncalledExcess() {
      // If one player bet more than everyone else's totalCommit on this street, refund uncalled excess cleanly
      const active = this.seats.filter((s) => s.bet > 0);
      if (active.length === 0) return;
      const sorted = active.slice().sort((a, b) => b.bet - a.bet);
      const top = sorted[0];
      const secondBet = sorted.length > 1 ? sorted[1].bet : 0;
      if (top.bet > secondBet && !top.folded) {
        const excess = top.bet - secondBet;
        top.bet -= excess;
        top.totalCommit -= excess;
        top.stack += excess;
        if (top.stack > 0) top.allIn = false;
      }
    }

    _clearStreetBets() {
      this.streetBet = 0;
      this.minRaiseDelta = this.config.bb;
      this.actedSinceFullRaise = new Set();
      for (const s of this.seats) {
        s.bet = 0;
        if (!s.folded && !s.allIn) {
          s.lastAction = '';
          s.lastActionType = '';
        }
      }
    }

    _advanceStreet() {
      this._clearStreetBets();

      if (this.stage === 'preflop') {
        this.deck.pop(); // burn card
        this.board.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
        this.stage = 'flop';
        this.handLog.push(`--- 翻牌: ${this.board.map(VH.Cards.formatCard).join(' ')} ---`);
      } else if (this.stage === 'flop') {
        this.deck.pop();
        this.board.push(this.deck.pop());
        this.stage = 'turn';
        this.handLog.push(`--- 转牌: ${VH.Cards.formatCard(this.board[3])} ---`);
      } else if (this.stage === 'turn') {
        this.deck.pop();
        this.board.push(this.deck.pop());
        this.stage = 'river';
        this.handLog.push(`--- 河牌: ${VH.Cards.formatCard(this.board[4])} ---`);
      } else if (this.stage === 'river') {
        this._resolveShowdown();
        return;
      }

      this.emit('streetDealt', { stage: this.stage, board: this.board.slice() });

      // Postflop action ALWAYS starts immediately left of Button!
      // (In Heads-Up, left of BTN/SB is BB!)
      const firstPostflop = this._nextActionableSeat(this.buttonSeat);
      if (firstPostflop < 0 || this._shouldSkipToRunout()) {
        this._enterAllInRunout();
        return;
      }
      this.turnSeat = firstPostflop;
      this.emit('turnChanged', { seat: this.turnSeat });
    }

    _enterAllInRunout() {
      this.allInRunout = true;
      this.turnSeat = -1;
      this._clearStreetBets();
      this.emit('allInRunoutStart', { stage: this.stage });
    }

    /**
     * Called step-by-step by UI/Host timer during All-In runout for suspenseful dealing
     * (or synchronously in tests via advanceRunoutStep()).
     */
    advanceRunoutStep() {
      if (!this.allInRunout || this.stage === 'showdown' || this.stage === 'idle') return false;
      if (this.stage === 'preflop') {
        this.deck.pop();
        this.board.push(this.deck.pop(), this.deck.pop(), this.deck.pop());
        this.stage = 'flop';
        this.handLog.push(`--- 翻牌: ${this.board.map(VH.Cards.formatCard).join(' ')} ---`);
        this.emit('streetDealt', { stage: this.stage, board: this.board.slice() });
        return true;
      }
      if (this.stage === 'flop') {
        this.deck.pop();
        this.board.push(this.deck.pop());
        this.stage = 'turn';
        this.handLog.push(`--- 转牌: ${VH.Cards.formatCard(this.board[3])} ---`);
        this.emit('streetDealt', { stage: this.stage, board: this.board.slice() });
        return true;
      }
      if (this.stage === 'turn') {
        this.deck.pop();
        this.board.push(this.deck.pop());
        this.stage = 'river';
        this.handLog.push(`--- 河牌: ${VH.Cards.formatCard(this.board[4])} ---`);
        this.emit('streetDealt', { stage: this.stage, board: this.board.slice() });
        return true;
      }
      this._resolveShowdown();
      return false;
    }

    _finishByFold(winnerSeat) {
      this._returnUncalledExcess();
      const total = this.getTotalPot();
      const winner = this.seats[winnerSeat];
      winner.stack += total;
      this.turnSeat = -1;
      this.stage = 'showdown';

      const summary = `${winner.name} 赢得底池 ${total}（其余玩家弃牌）`;
      this.handLog.push(summary);

      this.lastShowdown = {
        byFold: true,
        winners: [winnerSeat],
        payouts: { [winnerSeat]: total },
        potResults: [{ label: '主池', amount: total, winners: [winnerSeat], payouts: { [winnerSeat]: total }, handName: '不战而胜' }],
        handEvals: {},
        winningCards: [],
        summary,
      };
      this._archiveHand(summary, total);
      this.emit('handEnded', this.lastShowdown);
    }

    _resolveShowdown() {
      this.turnSeat = -1;
      this.stage = 'showdown';
      const contenders = this.seats.filter((s) => !s.folded);
      const evalMap = new Map();
      const evalObj = {};

      for (const s of contenders) {
        const ev = VH.Cards.evaluateCards([...s.holeCards, ...this.board]);
        evalMap.set(s.seat, ev);
        evalObj[s.seat] = ev;
      }

      const { payouts, potResults } = VH.Pots.resolveShowdown(
        this.seats,
        evalMap,
        this.buttonSeat,
        this.seats.length
      );

      const winners = [];
      const payoutObj = {};
      const winCardSet = new Set();

      for (const [seatIdx, amt] of payouts.entries()) {
        this.seats[seatIdx].stack += amt;
        winners.push(seatIdx);
        payoutObj[seatIdx] = amt;
        const ev = evalMap.get(seatIdx);
        if (ev && ev.bestFive) ev.bestFive.forEach((c) => winCardSet.add(c));
      }

      const summaryParts = potResults.map((pr) => {
        const names = pr.winners.map((w) => this.seats[w].name).join(' & ');
        return `${pr.label}(${pr.amount}): ${names} [${pr.handName}]`;
      });
      const summary = summaryParts.join(' · ');
      this.handLog.push(`摊牌结果：${summary}`);

      this.lastShowdown = {
        byFold: false,
        winners,
        payouts: payoutObj,
        potResults,
        handEvals: evalObj,
        winningCards: Array.from(winCardSet),
        summary,
      };

      this._archiveHand(summary, this.getTotalPot());
      this.emit('handEnded', this.lastShowdown);
    }

    _archiveHand(summary, totalPot) {
      this.history.unshift({
        handNumber: this.handNumber,
        board: this.board.slice(),
        totalPot,
        summary,
        log: this.handLog.slice(),
      });
      if (this.history.length > 30) this.history.pop();
    }

    /**
     * Build a sanitized snapshot strictly scoped to viewerSeat so remote peers NEVER see opponents' hidden cards!
     */
    getViewForSeat(viewerSeat) {
      const revealAllContenders =
        this.allInRunout || (this.stage === 'showdown' && this.lastShowdown && !this.lastShowdown.byFold);

      return {
        viewerSeat,
        handNumber: this.handNumber,
        stage: this.stage,
        stageName: STREET_NAMES[this.stage] || '',
        config: {
          seatCount: this.config.seatCount,
          sb: this.config.sb,
          bb: this.config.bb,
          buyIn: this.config.buyIn,
          difficulty: this.config.difficulty,
        },
        board: this.board.slice(),
        totalPot: this.getTotalPot(),
        pots: this.getLivePots(),
        buttonSeat: this.buttonSeat,
        sbSeat: this.sbSeat,
        bbSeat: this.bbSeat,
        turnSeat: this.turnSeat,
        streetBet: this.streetBet,
        allInRunout: this.allInRunout,
        legalActions: this.getLegalActions(viewerSeat),
        lastShowdown: this.lastShowdown,
        history: this.history.slice(0, 15),
        seats: this.seats.map((s) => {
          const canSeeCards =
            s.seat === viewerSeat || (revealAllContenders && !s.folded);
          return {
            seat: s.seat,
            name: s.name,
            isAI: s.isAI,
            stack: s.stack,
            totalBuyIn: s.totalBuyIn,
            pendingRebuy: s.pendingRebuy,
            bet: s.bet,
            totalCommit: s.totalCommit,
            folded: s.folded,
            allIn: s.allIn,
            sittingOut: s.sittingOut,
            lastAction: s.lastAction,
            lastActionType: s.lastActionType,
            positionName: s.positionName,
            hasCards: s.holeCards.length === 2,
            holeCards: canSeeCards ? s.holeCards.slice() : [],
          };
        }),
      };
    }
  }

  VH.PokerEngine = PokerEngine;
  VH.AI_NAMES = AI_NAMES;
})(typeof window !== 'undefined' ? window : globalThis);
