(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  const SUITS = ['s', 'h', 'd', 'c'];
  const SUIT_SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
  const RANK_CHARS = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8',
    9: '9', 10: 'T', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
  };
  const RANK_DISPLAY = {
    2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8',
    9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A',
  };
  const CATEGORY_NAMES = [
    '高牌',     // 0
    '一对',     // 1
    '两对',     // 2
    '三条',     // 3
    '顺子',     // 4
    '同花',     // 5
    '葫芦',     // 6
    '四条',     // 7
    '同花顺',   // 8
    '皇家同花顺', // 9
  ];

  // Base-15 packing ensures exact integer ordering for all 5-card hands
  const B4 = 15 * 15 * 15 * 15;
  const B3 = 15 * 15 * 15;
  const B2 = 15 * 15;
  const B1 = 15;
  const CAT_MULT = 15 * B4; // 759375

  function cardRank(c) {
    return (c % 13) + 2; // 2..14
  }

  function cardSuitIdx(c) {
    return (c / 13) | 0; // 0..3
  }

  function cardSuit(c) {
    return SUITS[(c / 13) | 0];
  }

  function makeCard(rank, suitChar) {
    const si = SUITS.indexOf(suitChar.toLowerCase());
    if (si < 0 || rank < 2 || rank > 14) throw new Error(`Invalid card: ${rank}${suitChar}`);
    return si * 13 + (rank - 2);
  }

  function parseCard(str) {
    const s = str.trim();
    const suitChar = s.slice(-1).toLowerCase();
    const rStr = s.slice(0, -1).toUpperCase();
    const map = { T: 10, J: 11, Q: 12, K: 13, A: 14 };
    const rank = map[rStr] || Number(rStr);
    return makeCard(rank, suitChar);
  }

  function formatCard(c) {
    const r = RANK_DISPLAY[cardRank(c)];
    const sym = SUIT_SYMBOLS[cardSuit(c)];
    return `${r}${sym}`;
  }

  function canonicalHandKey(c1, c2) {
    let r1 = cardRank(c1);
    let r2 = cardRank(c2);
    if (r2 > r1) {
      const tmp = r1;
      r1 = r2;
      r2 = tmp;
    }
    const ch1 = RANK_CHARS[r1];
    const ch2 = RANK_CHARS[r2];
    if (r1 === r2) return `${ch1}${ch2}`;
    return `${ch1}${ch2}${cardSuitIdx(c1) === cardSuitIdx(c2) ? 's' : 'o'}`;
  }

  function cryptoRandomInt(maxExclusive) {
    if (global.crypto && global.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      const limit = Math.floor(0xffffffff / maxExclusive) * maxExclusive;
      let v = 0;
      do {
        global.crypto.getRandomValues(arr);
        v = arr[0];
      } while (v >= limit);
      return v % maxExclusive;
    }
    return Math.floor(Math.random() * maxExclusive);
  }

  function createShuffledDeck() {
    const deck = new Array(52);
    for (let i = 0; i < 52; i++) deck[i] = i;
    for (let i = 51; i > 0; i--) {
      const j = cryptoRandomInt(i + 1);
      const tmp = deck[i];
      deck[i] = deck[j];
      deck[j] = tmp;
    }
    return deck;
  }

  // Exact 5-card poker hand score
  function eval5Score(c0, c1, c2, c3, c4) {
    const s0 = (c0 / 13) | 0;
    const isFlush =
      s0 === ((c1 / 13) | 0) &&
      s0 === ((c2 / 13) | 0) &&
      s0 === ((c3 / 13) | 0) &&
      s0 === ((c4 / 13) | 0);

    // Extract & sort 5 ranks descending via small insertion sort
    let r0 = (c0 % 13) + 2;
    let r1 = (c1 % 13) + 2;
    let r2 = (c2 % 13) + 2;
    let r3 = (c3 % 13) + 2;
    let r4 = (c4 % 13) + 2;
    const rs = [r0, r1, r2, r3, r4];
    for (let i = 1; i < 5; i++) {
      const cur = rs[i];
      let j = i - 1;
      while (j >= 0 && rs[j] < cur) {
        rs[j + 1] = rs[j];
        j--;
      }
      rs[j + 1] = cur;
    }
    r0 = rs[0]; r1 = rs[1]; r2 = rs[2]; r3 = rs[3]; r4 = rs[4];

    // Check unique ranks for straight
    const allDistinct = r0 !== r1 && r1 !== r2 && r2 !== r3 && r3 !== r4;
    if (allDistinct) {
      let straightHigh = 0;
      if (r0 - r4 === 4) {
        straightHigh = r0;
      } else if (r0 === 14 && r1 === 5 && r2 === 4 && r3 === 3 && r4 === 2) {
        straightHigh = 5; // Wheel A-2-3-4-5
      }

      if (straightHigh > 0) {
        if (isFlush) {
          const cat = straightHigh === 14 ? 9 : 8;
          return cat * CAT_MULT + straightHigh * B4;
        }
        return 4 * CAT_MULT + straightHigh * B4;
      }

      if (isFlush) {
        return 5 * CAT_MULT + r0 * B4 + r1 * B3 + r2 * B2 + r3 * B1 + r4;
      }
      return r0 * B4 + r1 * B3 + r2 * B2 + r3 * B1 + r4;
    }

    // Group duplicates (since sorted descending, equal ranks are adjacent)
    const groups = [];
    let i = 0;
    while (i < 5) {
      let j = i + 1;
      while (j < 5 && rs[j] === rs[i]) j++;
      groups.push([j - i, rs[i]]);
      i = j;
    }
    // Sort by (count desc, rank desc)
    groups.sort((a, b) => (b[0] - a[0]) || (b[1] - a[1]));

    const g0c = groups[0][0];
    const g1c = groups[1][0];

    if (g0c === 4) {
      return 7 * CAT_MULT + groups[0][1] * B4 + groups[1][1] * B3;
    }
    if (g0c === 3 && g1c === 2) {
      return 6 * CAT_MULT + groups[0][1] * B4 + groups[1][1] * B3;
    }
    if (g0c === 3) {
      return 3 * CAT_MULT + groups[0][1] * B4 + groups[1][1] * B3 + groups[2][1] * B2;
    }
    if (g0c === 2 && g1c === 2) {
      return 2 * CAT_MULT + groups[0][1] * B4 + groups[1][1] * B3 + groups[2][1] * B2;
    }
    // One pair
    return (
      1 * CAT_MULT +
      groups[0][1] * B4 +
      groups[1][1] * B3 +
      groups[2][1] * B2 +
      groups[3][1] * B1
    );
  }

  // Fast 7-card score only (zero extra object allocations — used by Monte Carlo!)
  function evalBestScore(cards) {
    const n = cards.length;
    if (n < 5) return 0;
    if (n === 5) return eval5Score(cards[0], cards[1], cards[2], cards[3], cards[4]);
    let best = -1;
    for (let a = 0; a < n - 4; a++) {
      for (let b = a + 1; b < n - 3; b++) {
        for (let c = b + 1; c < n - 2; c++) {
          for (let d = c + 1; d < n - 1; d++) {
            for (let e = d + 1; e < n; e++) {
              const sc = eval5Score(cards[a], cards[b], cards[c], cards[d], cards[e]);
              if (sc > best) best = sc;
            }
          }
        }
      }
    }
    return best;
  }

  function decodeHandDescription(score) {
    const cat = Math.floor(score / CAT_MULT);
    const rem = score % CAT_MULT;
    const k0 = Math.floor(rem / B4);
    const k1 = Math.floor((rem % B4) / B3);
    const r0 = RANK_DISPLAY[k0] || '';
    const r1 = RANK_DISPLAY[k1] || '';

    switch (cat) {
      case 9: return '皇家同花顺';
      case 8: return `同花顺 (${r0}高)`;
      case 7: return `四条 ${r0}`;
      case 6: return `葫芦 (${r0}带${r1})`;
      case 5: return `同花 (${r0}高)`;
      case 4: return `顺子 (${r0}高)`;
      case 3: return `三条 ${r0}`;
      case 2: return `两对 (${r0} & ${r1})`;
      case 1: return `一对 ${r0}`;
      default: return `高牌 ${r0}`;
    }
  }

  // Full evaluation returning score, category, label, and exact winning 5 card IDs
  function evaluateCards(cards) {
    const n = cards.length;
    if (n < 5) {
      // Preflop / partial helper (just pair vs high card)
      if (n === 2) {
        const r1 = cardRank(cards[0]);
        const r2 = cardRank(cards[1]);
        if (r1 === r2) {
          return { score: 1 * CAT_MULT + r1 * B4, category: 1, name: `口袋对 ${RANK_DISPLAY[r1]}`, bestFive: cards.slice() };
        }
        const hi = Math.max(r1, r2);
        return { score: hi * B4, category: 0, name: `高牌 ${RANK_DISPLAY[hi]}`, bestFive: cards.slice() };
      }
      return { score: 0, category: 0, name: '', bestFive: [] };
    }

    let bestScore = -1;
    let bestFive = null;
    for (let a = 0; a < n - 4; a++) {
      for (let b = a + 1; b < n - 3; b++) {
        for (let c = b + 1; c < n - 2; c++) {
          for (let d = c + 1; d < n - 1; d++) {
            for (let e = d + 1; e < n; e++) {
              const sc = eval5Score(cards[a], cards[b], cards[c], cards[d], cards[e]);
              if (sc > bestScore) {
                bestScore = sc;
                bestFive = [cards[a], cards[b], cards[c], cards[d], cards[e]];
              }
            }
          }
        }
      }
    }
    const category = Math.floor(bestScore / CAT_MULT);
    return {
      score: bestScore,
      category,
      categoryName: CATEGORY_NAMES[category],
      name: decodeHandDescription(bestScore),
      bestFive,
    };
  }

  VH.Cards = {
    SUITS,
    SUIT_SYMBOLS,
    RANK_CHARS,
    RANK_DISPLAY,
    CATEGORY_NAMES,
    cardRank,
    cardSuitIdx,
    cardSuit,
    makeCard,
    parseCard,
    formatCard,
    canonicalHandKey,
    createShuffledDeck,
    eval5Score,
    evalBestScore,
    evaluateCards,
    decodeHandDescription,
  };
})(typeof window !== 'undefined' ? window : globalThis);
