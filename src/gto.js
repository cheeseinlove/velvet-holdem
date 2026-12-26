(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  // Chen-inspired + modern solver-calibrated 169-hand preflop percentile strength (0..100)
  // Higher = stronger raw preflop hand; blockers & suitedness handled explicitly for GTO 3-bets!
  function preflopHandScore(c1, c2) {
    const C = VH.Cards;
    let r1 = C.cardRank(c1);
    let r2 = C.cardRank(c2);
    if (r2 > r1) { const t = r1; r1 = r2; r2 = t; }
    const suited = C.cardSuitIdx(c1) === C.cardSuitIdx(c2);
    const pair = r1 === r2;
    const gap = r1 - r2;

    if (pair) {
      // AA=100, KK=97, QQ=94, JJ=90, TT=86, 99=81, 88=76, 77=71, 66=66, 55=61, 44=56, 33=52, 22=48
      const table = {
        14: 100, 13: 97, 12: 94, 11: 90, 10: 86, 9: 81,
        8: 76, 7: 71, 6: 66, 5: 61, 4: 56, 3: 52, 2: 48,
      };
      return table[r1];
    }

    // High card base value
    const valMap = { 14: 48, 13: 41, 12: 36, 11: 32, 10: 28, 9: 24, 8: 21, 7: 18, 6: 16, 5: 14, 4: 12, 3: 10, 2: 8 };
    let score = valMap[r1] + valMap[r2] * 0.88;

    // Suited equity + playability bonus
    if (suited) score += 8.5;

    // Connectivity bonus / gap penalty
    if (gap === 1) score += 5.5;
    else if (gap === 2) score += 2.5;
    else if (gap === 3) score -= 1.0;
    else if (gap >= 4) score -= 4.5;

    // Wheel Ace-low suited playability (A5s, A4s, A3s, A2s)
    if (r1 === 14 && suited && r2 <= 5) score += 6.5;

    // Normalize onto ~10..96 scale
    return Math.max(8, Math.min(96, Math.round(score)));
  }

  // Classic GTO polarized 3-bet / 4-bet bluff blocker candidates
  const GTO_BLUFF_3BET = new Set([
    'A5s', 'A4s', 'A3s', 'A2s', 'K9s', 'K8s', 'Q9s', 'J9s', 'T8s', '98s', '87s', '76s', '65s', 'ATo', 'KJo',
  ]);
  const GTO_BLUFF_4BET = new Set(['A5s', 'A4s', 'AQo', 'KQs', 'AJs']);

  // Position RFI minimum score thresholds (GTO 6-max / 9-max calibrated)
  const POS_RFI_THRESHOLD = {
    'UTG': 62,
    'UTG+1': 59,
    'MP': 56,
    'MP+1': 54,
    'HJ': 52,
    'CO': 46,
    'BTN': 35,
    'SB': 38,
    'BTN/SB': 23, // Heads-up button opens ~78%+
    'BB': 42,
  };

  function analyzeBoard(board) {
    const C = VH.Cards;
    const suits = [0, 0, 0, 0];
    const ranks = [];
    const rankCounts = new Map();

    for (const c of board) {
      const s = C.cardSuitIdx(c);
      const r = C.cardRank(c);
      suits[s]++;
      ranks.push(r);
      rankCounts.set(r, (rankCounts.get(r) || 0) + 1);
    }

    const maxSuitCount = Math.max(...suits);
    const dominantSuit = suits.indexOf(maxSuitCount);
    const paired = Array.from(rankCounts.values()).some((cnt) => cnt >= 2);
    const monotone = maxSuitCount >= 3;
    const twoTone = maxSuitCount === 2;

    const uniq = Array.from(new Set(ranks)).sort((a, b) => a - b);
    let maxWindowSpan = 0;
    for (let i = 0; i < uniq.length; i++) {
      let inSpan = 1;
      for (let j = i + 1; j < uniq.length; j++) {
        if (uniq[j] - uniq[i] <= 4) inSpan++;
      }
      if (inSpan > maxWindowSpan) maxWindowSpan = inSpan;
    }
    const connected = maxWindowSpan >= 3;
    const highCard = Math.max(...ranks);

    // Wetness score 0..1
    let wetness = 0.15;
    if (monotone) wetness += 0.35;
    else if (twoTone) wetness += 0.2;
    if (connected) wetness += 0.32;
    if (!paired && highCard <= 11) wetness += 0.12;
    if (paired) wetness -= 0.12;

    return {
      wetness: Math.max(0.05, Math.min(1, wetness)),
      monotone,
      twoTone,
      dominantSuit,
      maxSuitCount,
      paired,
      connected,
      highCard,
      isDryHigh: !monotone && !connected && highCard >= 12 && wetness < 0.45,
    };
  }

  function analyzeDrawsAndBlockers(hole, board, boardInfo) {
    const C = VH.Cards;
    const all = [...hole, ...board];
    const suitCounts = [0, 0, 0, 0];
    for (const c of all) suitCounts[C.cardSuitIdx(c)]++;

    const hasFlushDraw = board.length < 5 && suitCounts.some((cnt) => cnt === 4);
    const flushSuit = suitCounts.indexOf(4);
    const hasNutFlushDraw =
      hasFlushDraw &&
      hole.some((c) => C.cardSuitIdx(c) === flushSuit && C.cardRank(c) === 14);

    // Nut flush blocker (critical GTO river bluff property!)
    const hasNutFlushBlocker =
      boardInfo.maxSuitCount >= 3 &&
      hole.some((c) => C.cardSuitIdx(c) === boardInfo.dominantSuit && C.cardRank(c) >= 13);

    // Straight draw check (OESD / Gutshot)
    let straightOuts = 0;
    if (board.length < 5) {
      const rankSet = new Set(all.map(C.cardRank));
      if (rankSet.has(14)) rankSet.add(1);
      for (let low = 1; low <= 10; low++) {
        let hits = 0;
        let usesHole = false;
        for (let r = low; r < low + 5; r++) {
          if (rankSet.has(r)) {
            hits++;
            if (hole.some((c) => C.cardRank(c) === r || (r === 1 && C.cardRank(c) === 14))) {
              usesHole = true;
            }
          }
        }
        if (hits === 4 && usesHole) straightOuts += 4;
      }
      straightOuts = Math.min(8, straightOuts);
    }

    const isOESD = straightOuts >= 8;
    const isGutshot = straightOuts === 4;
    const isComboDraw = hasFlushDraw && straightOuts >= 4;

    return {
      hasFlushDraw,
      hasNutFlushDraw,
      hasNutFlushBlocker,
      isOESD,
      isGutshot,
      isComboDraw,
      strongDraw: hasFlushDraw || isOESD,
    };
  }

  /**
   * Fast Monte Carlo postflop equity estimator (~160 rollouts in < 2.5ms)
   */
  function estimateEquity(hole, board, opponentCount, iterations = 160, tightenOpp = 0) {
    const C = VH.Cards;
    const dead = new Set([...hole, ...board]);
    const remaining = [];
    for (let i = 0; i < 52; i++) {
      if (!dead.has(i)) remaining.push(i);
    }

    const needBoard = 5 - board.length;
    const oppN = Math.max(1, Math.min(5, opponentCount));
    let wins = 0;
    let ties = 0;
    const nRem = remaining.length;

    const my7 = new Array(7);
    my7[0] = hole[0];
    my7[1] = hole[1];
    for (let i = 0; i < board.length; i++) my7[2 + i] = board[i];

    const opp7 = new Array(7);
    for (let i = 0; i < board.length; i++) opp7[2 + i] = board[i];

    for (let it = 0; it < iterations; it++) {
      // Partial Fisher-Yates for only the cards we draw this iteration
      const drawCount = needBoard + oppN * 2;
      for (let k = 0; k < drawCount; k++) {
        const swapIdx = k + ((Math.random() * (nRem - k)) | 0);
        const tmp = remaining[k];
        remaining[k] = remaining[swapIdx];
        remaining[swapIdx] = tmp;
      }

      for (let b = 0; b < needBoard; b++) {
        const bc = remaining[b];
        my7[2 + board.length + b] = bc;
        opp7[2 + board.length + b] = bc;
      }

      const myScore = C.evalBestScore(my7);
      let beaten = false;
      let tied = false;

      let cursor = needBoard;
      for (let o = 0; o < oppN; o++) {
        const oc1 = remaining[cursor++];
        const oc2 = remaining[cursor++];

        // In GTO mode, bias opponent range slightly away from total preflop trash when facing raises
        if (tightenOpp > 0 && preflopHandScore(oc1, oc2) < tightenOpp && Math.random() < 0.65) {
          continue;
        }

        opp7[0] = oc1;
        opp7[1] = oc2;
        const oScore = C.evalBestScore(opp7);
        if (oScore > myScore) {
          beaten = true;
          break;
        }
        if (oScore === myScore) tied = true;
      }

      if (!beaten) {
        if (tied) ties++;
        else wins++;
      }
    }

    return (wins + ties * 0.5) / iterations;
  }

  function clampRaise(target, legal) {
    if (!legal.canRaise) return legal.maxRaiseTo;
    const rounded = Math.round(target / Math.max(1, legal.bb / 2)) * Math.max(1, legal.bb / 2);
    if (rounded >= legal.maxRaiseTo * 0.92) return legal.maxRaiseTo;
    return Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, rounded));
  }

  function decidePreflop(engine, seatIdx, legal, difficulty) {
    const s = engine.seats[seatIdx];
    const [c1, c2] = s.holeCards;
    const key = VH.Cards.canonicalHandKey(c1, c2);
    let score = preflopHandScore(c1, c2);

    // Subtle persona variation so AI opponents aren't clones
    const persona = s.aiPersona || { aggression: 0, looseness: 0 };
    const rng = Math.random();
    const bb = engine.config.bb;
    const effBB = (s.stack + s.bet) / bb;
    const toCall = legal.toCall;
    const pot = legal.pot;
    const pos = s.positionName || 'MP';

    // Adjust looseness by difficulty
    const diffLooseShift = difficulty === 'easy' ? -15 : difficulty === 'medium' ? -4 : 0;
    const rfiCutoff = (POS_RFI_THRESHOLD[pos] || 52) + diffLooseShift + persona.looseness * 28;

    const facingOpen = engine.preflopRaises === 1 && toCall > 0;
    const facing3Bet = engine.preflopRaises === 2 && toCall > 0;
    const facing4BetPlus = engine.preflopRaises >= 3 && toCall > 0;
    const unopened = engine.preflopRaises === 0;

    // 1. Unopened Pot (or facing limpers)
    if (unopened) {
      if (legal.canCheck) {
        // BB option: raise strong value + occasional polarized steal, else check
        if (score >= (difficulty === 'gto' ? 70 : 76) && legal.canRaise) {
          return { type: 'raise', amount: clampRaise(bb * 3.5, legal) };
        }
        return { type: 'check' };
      }

      if (score >= rfiCutoff) {
        // Easy AI sometimes limps instead of raising
        if (difficulty === 'easy' && score < 70 && rng < 0.55) {
          return { type: 'call' };
        }
        // Short stack (<14 BB) GTO Push/Fold shove!
        if (difficulty === 'gto' && effBB <= 14 && score >= rfiCutoff + 6 && legal.canRaise) {
          return { type: 'raise', amount: legal.maxRaiseTo };
        }
        if (legal.canRaise) {
          const openMult = pos === 'BTN' || pos === 'BTN/SB' ? 2.4 : pos === 'SB' ? 3.0 : 2.6;
          return { type: 'raise', amount: clampRaise(bb * openMult, legal) };
        }
        return { type: 'call' };
      }

      // SB discounted complete occasionally on easy/medium
      if ((pos === 'SB' || pos === 'BTN/SB') && toCall <= bb * 0.6 && score >= rfiCutoff - 10 && rng < 0.4) {
        return { type: 'call' };
      }
      return { type: 'fold' };
    }

    // 2. Facing Single Open Raise
    if (facingOpen) {
      const potOdds = toCall / Math.max(1, pot + toCall);
      const isBB = pos === 'BB';
      const isIP = pos === 'BTN' || pos === 'CO';

      // GTO Polarized 3-Bet (Value + Blocker Bluffs!)
      const value3Bet = score >= (isIP ? 80 : 83);
      const bluff3Bet =
        difficulty === 'gto' &&
        GTO_BLUFF_3BET.has(key) &&
        effBB >= 30 &&
        rng < (isIP ? 0.42 : 0.28) + persona.aggression;

      if ((value3Bet || (difficulty === 'medium' && score >= 85) || bluff3Bet) && legal.canRaise) {
        const sizeMult = isIP ? 3.0 : 3.6;
        return { type: 'raise', amount: clampRaise(engine.streetBet * sizeMult, legal) };
      }

      // Call defense threshold (BB defends much wider due to already-posted 1BB!)
      let callFloor = isBB ? 46 : isIP ? 56 : 64;
      if (potOdds > 0.34) callFloor += 12; // Huge open raise -> tighten up
      if (difficulty === 'easy') callFloor -= 14;
      if (score >= callFloor) {
        return { type: 'call' };
      }
      return { type: 'fold' };
    }

    // 3. Facing 3-Bet
    if (facing3Bet) {
      const value4Bet = score >= 91; // QQ+, AKs, AKo
      const bluff4Bet = difficulty === 'gto' && GTO_BLUFF_4BET.has(key) && effBB >= 45 && rng < 0.26;

      if ((value4Bet || bluff4Bet) && legal.canRaise) {
        const amt = effBB <= 42 ? legal.maxRaiseTo : clampRaise(engine.streetBet * 2.4, legal);
        return { type: 'raise', amount: amt };
      }
      const call3BetFloor = difficulty === 'easy' ? 62 : 73;
      if (score >= call3BetFloor && toCall <= s.stack * 0.45) {
        return { type: 'call' };
      }
      return { type: 'fold' };
    }

    // 4. Facing 4-Bet+ / All-In Jam
    if (facing4BetPlus) {
      if (score >= 93) {
        return legal.canRaise && rng < 0.7 ? { type: 'raise', amount: legal.maxRaiseTo } : { type: 'call' };
      }
      if (score >= 86 && toCall / Math.max(1, pot + toCall) < 0.34) {
        return { type: 'call' };
      }
      return { type: 'fold' };
    }

    return legal.canCheck ? { type: 'check' } : { type: 'fold' };
  }

  function decidePostflop(engine, seatIdx, legal, difficulty) {
    const s = engine.seats[seatIdx];
    const hole = s.holeCards;
    const board = engine.board;
    const pot = legal.pot;
    const toCall = legal.toCall;
    const contenders = engine.seats.filter((p) => !p.folded).length;
    const oppCount = Math.max(1, contenders - 1);
    const persona = s.aiPersona || { aggression: 0, looseness: 0 };
    const rng = Math.random();

    const boardInfo = analyzeBoard(board);
    const draws = analyzeDrawsAndBlockers(hole, board, boardInfo);
    const iters = difficulty === 'gto' ? 190 : difficulty === 'medium' ? 110 : 60;
    const tighten = difficulty === 'gto' ? (engine.preflopRaises >= 2 ? 58 : engine.preflopRaises === 1 ? 36 : 15) : 0;
    const equity = estimateEquity(hole, board, oppCount, iters, tighten);

    const isAggressor = engine.lastAggressorSeat === seatIdx;
    const isRiver = engine.stage === 'river';
    const isFlop = engine.stage === 'flop';

    // ================= CASE A: FACING NO BET (CHECK OR BET) =================
    if (legal.canCheck) {
      // Easy AI: bets strong hands linearly, rarely bluffs
      if (difficulty === 'easy') {
        if (equity >= 0.68 && legal.canRaise) {
          return { type: 'raise', amount: clampRaise(pot * 0.55, legal) };
        }
        if (draws.strongDraw && rng < 0.25 && legal.canRaise) {
          return { type: 'raise', amount: clampRaise(pot * 0.45, legal) };
        }
        return { type: 'check' };
      }

      // GTO & Medium: Texture-calibrated C-Bet + Polarized Value/Bluff Sizing!
      if (isFlop && isAggressor && boardInfo.isDryHigh && oppCount <= 2) {
        // Range advantage on dry A/K/Q high boards -> high-frequency small 33% C-bet!
        const cbetFreq = difficulty === 'gto' ? 0.72 + persona.aggression : 0.58;
        if ((equity >= 0.46 || rng < cbetFreq) && legal.canRaise) {
          return { type: 'raise', amount: clampRaise(pot * 0.34, legal) };
        }
        return { type: 'check' };
      }

      // Strong Value Bet
      if (equity >= 0.72 && legal.canRaise) {
        // Occasional GTO slow-play trap on dry boards (18%)
        if (difficulty === 'gto' && !isRiver && boardInfo.isDryHigh && equity >= 0.86 && rng < 0.18) {
          return { type: 'check' };
        }
        // Sizing: larger on wet boards / river polarized overbets with nuts
        let frac = boardInfo.wetness > 0.55 ? 0.72 : 0.52;
        if (difficulty === 'gto' && isRiver && equity >= 0.88 && rng < 0.45) {
          frac = 1.05; // Polarized pot/overbet with nuts!
        }
        return { type: 'raise', amount: clampRaise(pot * frac, legal) };
      }

      // Medium Thin Value / Protection (0.56..0.72): mix bet & check-back pot control
      if (equity >= 0.57 && legal.canRaise) {
        const betChance = isRiver ? 0.42 : boardInfo.wetness > 0.5 ? 0.58 : 0.38;
        if (rng < betChance + persona.aggression) {
          return { type: 'raise', amount: clampRaise(pot * 0.48, legal) };
        }
        return { type: 'check' };
      }

      // Semi-Bluff on Flop/Turn with High-Equity Draws!
      if (!isRiver && (draws.isComboDraw || draws.hasNutFlushDraw || draws.strongDraw) && legal.canRaise) {
        const semiBluffFreq = draws.isComboDraw ? 0.78 : difficulty === 'gto' ? 0.54 : 0.36;
        if (rng < semiBluffFreq + persona.aggression) {
          const frac = boardInfo.wetness > 0.5 ? 0.66 : 0.45;
          return { type: 'raise', amount: clampRaise(pot * frac, legal) };
        }
      }

      // GTO Balanced River Bluff (Optimal Bluff-to-Value Ratio B / (P + 2B) using Blockers!)
      if (isRiver && difficulty === 'gto' && equity < 0.28 && legal.canRaise) {
        const bluffFrac = 0.72;
        const optimalBluffRate = bluffFrac / (1 + 2 * bluffFrac); // ~0.295
        const blockerBoost = draws.hasNutFlushBlocker ? 1.55 : 0.45;
        if (rng < optimalBluffRate * blockerBoost + persona.aggression * 0.5) {
          return { type: 'raise', amount: clampRaise(pot * bluffFrac, legal) };
        }
      }

      return { type: 'check' };
    }

    // ================= CASE B: FACING A BET / RAISE =================
    const potOdds = toCall / Math.max(1, pot + toCall);
    const mdf = pot / Math.max(1, pot + toCall); // Minimum Defense Frequency
    const impliedBonus = !isRiver && draws.strongDraw ? 0.11 : !isRiver && draws.isGutshot ? 0.04 : 0;

    // Easy AI: calls too wide, chases draws, rarely check-raises
    if (difficulty === 'easy') {
      if (equity >= 0.78 && legal.canRaise && rng < 0.55) {
        return { type: 'raise', amount: clampRaise(engine.streetBet * 2.3, legal) };
      }
      if (equity + impliedBonus >= potOdds * 0.75 || (draws.strongDraw && !isRiver)) {
        return { type: 'call' };
      }
      return { type: 'fold' };
    }

    // Monster Value Raise / Check-Raise
    if (equity >= 0.80 && legal.canRaise) {
      const raiseFreq = isRiver ? 0.78 : 0.65;
      if (rng < raiseFreq + persona.aggression) {
        const target = engine.streetBet + Math.max(legal.minRaiseTo - engine.streetBet, pot * 0.75);
        return { type: 'raise', amount: clampRaise(target, legal) };
      }
      return { type: 'call' };
    }

    // GTO Polarized Check-Raise Semi-Bluff (Combo Draws / Nut Flush Draw)
    if (
      difficulty === 'gto' &&
      !isRiver &&
      (draws.isComboDraw || draws.hasNutFlushDraw) &&
      legal.canRaise &&
      toCall <= pot * 0.85 &&
      rng < 0.34 + persona.aggression
    ) {
      const target = engine.streetBet * 2.8 + pot * 0.25;
      return { type: 'raise', amount: clampRaise(target, legal) };
    }

    // GTO River Blocker Bluff-Raise (rare, surgical, terrifying!)
    if (
      difficulty === 'gto' &&
      isRiver &&
      draws.hasNutFlushBlocker &&
      equity < 0.24 &&
      legal.canRaise &&
      toCall <= pot * 0.75 &&
      rng < 0.12
    ) {
      const target = engine.streetBet * 2.6;
      return { type: 'raise', amount: clampRaise(target, legal) };
    }

    // MDF + Pot Odds Call Defense
    // Facing a small bet (high MDF), defend wider; facing overbet (low MDF), fold bluff-catchers more
    const mdfThresholdAdjustment = difficulty === 'gto' ? (0.5 - mdf) * 0.14 : 0;
    const requiredEquity = Math.max(0.14, potOdds - impliedBonus + mdfThresholdAdjustment);

    if (equity >= requiredEquity) {
      return { type: 'call' };
    }

    // Occasional GTO bluff-catcher hero call with key blocker on river vs large bet
    if (difficulty === 'gto' && isRiver && equity >= potOdds * 0.82 && draws.hasNutFlushBlocker && rng < 0.32) {
      return { type: 'call' };
    }

    return { type: 'fold' };
  }

  function decideAction(engine, seatIdx) {
    const legal = engine.getLegalActions(seatIdx);
    if (!legal) return null;
    const diff = engine.config.difficulty || 'gto';

    if (engine.stage === 'preflop') {
      return decidePreflop(engine, seatIdx, legal, diff);
    }
    return decidePostflop(engine, seatIdx, legal, diff);
  }

  VH.GTO = {
    preflopHandScore,
    analyzeBoard,
    analyzeDrawsAndBlockers,
    estimateEquity,
    decideAction,
  };
})(typeof window !== 'undefined' ? window : globalThis);
