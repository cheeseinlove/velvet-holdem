(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  /**
   * Compute exact Main Pot and Side Pots from all players' totalCommit in the hand.
   * Each player record: { seat, totalCommit, folded }
   * Returns: [{ amount, eligibleSeats: number[], label: string }]
   */
  function buildPots(players) {
    const contributors = players.filter((p) => p.totalCommit > 0);
    if (contributors.length === 0) return [];

    // Distinct positive contribution thresholds
    const levels = Array.from(new Set(contributors.map((p) => p.totalCommit))).sort((a, b) => a - b);
    const rawPots = [];
    let prev = 0;

    for (const lvl of levels) {
      const slice = lvl - prev;
      if (slice <= 0) continue;

      let sliceTotal = 0;
      const eligible = [];

      for (const p of contributors) {
        if (p.totalCommit >= lvl) {
          sliceTotal += slice;
          if (!p.folded) eligible.push(p.seat);
        }
      }

      if (sliceTotal > 0) {
        rawPots.push({ amount: sliceTotal, eligibleSeats: eligible });
      }
      prev = lvl;
    }

    // Merge consecutive slices with identical eligible seat sets
    // (Also fold any dead-money slice with 0 eligible into the previous pot if possible)
    const merged = [];
    for (const pot of rawPots) {
      if (pot.eligibleSeats.length === 0 && merged.length > 0) {
        merged[merged.length - 1].amount += pot.amount;
        continue;
      }
      const key = pot.eligibleSeats.join(',');
      if (merged.length > 0 && merged[merged.length - 1]._key === key) {
        merged[merged.length - 1].amount += pot.amount;
      } else {
        merged.push({ amount: pot.amount, eligibleSeats: pot.eligibleSeats, _key: key });
      }
    }

    return merged.map((p, i) => ({
      amount: p.amount,
      eligibleSeats: p.eligibleSeats,
      label: i === 0 ? '主池' : `边池 ${i}`,
    }));
  }

  /**
   * Distribute all pots at showdown using evaluated hands and exact NLHE odd-chip rule
   * (odd chips go clockwise starting from the first seat left of buttonSeat).
   *
   * handEvals: Map<seat, { score, name, bestFive }>
   */
  function resolveShowdown(players, handEvals, buttonSeat, seatCount) {
    const pots = buildPots(players);
    const payouts = new Map(); // seat -> total won
    const potResults = [];

    for (const pot of pots) {
      if (pot.eligibleSeats.length === 0) continue;

      let bestScore = -1;
      let winners = [];
      for (const seat of pot.eligibleSeats) {
        const ev = handEvals.get(seat);
        const sc = ev ? ev.score : -1;
        if (sc > bestScore) {
          bestScore = sc;
          winners = [seat];
        } else if (sc === bestScore) {
          winners.push(seat);
        }
      }

      // Order winners clockwise starting immediately left of Button for odd-chip rule
      winners.sort((a, b) => {
        const da = (a - buttonSeat - 1 + seatCount * 2) % seatCount;
        const db = (b - buttonSeat - 1 + seatCount * 2) % seatCount;
        return da - db;
      });

      const share = Math.floor(pot.amount / winners.length);
      let rem = pot.amount % winners.length;

      const potPayouts = {};
      for (const w of winners) {
        const amt = share + (rem > 0 ? 1 : 0);
        if (rem > 0) rem--;
        potPayouts[w] = amt;
        payouts.set(w, (payouts.get(w) || 0) + amt);
      }

      potResults.push({
        label: pot.label,
        amount: pot.amount,
        winners,
        payouts: potPayouts,
        handName: handEvals.get(winners[0]) ? handEvals.get(winners[0]).name : '',
      });
    }

    return { pots, payouts, potResults };
  }

  VH.Pots = { buildPots, resolveShowdown };
})(typeof window !== 'undefined' ? window : globalThis);
