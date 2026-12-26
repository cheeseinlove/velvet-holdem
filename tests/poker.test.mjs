import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// Load browser modules into a shared context
const ctx = vm.createContext({
  console,
  Math,
  Date,
  setTimeout,
  clearTimeout,
  crypto: globalThis.crypto,
});
ctx.globalThis = ctx;
ctx.window = ctx;

for (const file of ['src/cards.js', 'src/pots.js', 'src/gto.js', 'src/engine.js']) {
  const code = fs.readFileSync(path.join(root, file), 'utf8');
  vm.runInContext(code, ctx, { filename: file });
}

const VH = ctx.VelvetHoldem;
const { parseCard, evaluateCards } = VH.Cards;

function evalStr(str) {
  return evaluateCards(str.split(' ').map(parseCard));
}

// 1. Hand Evaluator Hierarchy & Edge Cases
const hands = [
  evalStr('As Ks Qs Js Ts 2d 3c'), // Royal Flush
  evalStr('9h 8h 7h 6h 5h Ad Kc'), // Straight Flush
  evalStr('Ah Ad Ac As Kh 2c 3d'), // Quads
  evalStr('Kh Kd Kc Qh Qd 2s 9c'), // Full House K over Q
  evalStr('Qh Qd Qc Kh Kd 2s 9c'), // Full House Q over K
  evalStr('As 9s 7s 4s 2s Kc Qd'), // Flush
  evalStr('6s 5d 4h 3c 2s Kd Qc'), // 6-high Straight
  evalStr('As 2d 3h 4c 5s Kd Qc'), // Wheel A-2-3-4-5 Straight
  evalStr('Ts Td Tc Ah 9s 4d 2c'), // Trips
  evalStr('As Ad Ks Kd Qc 2h 3c'), // Two Pair A-K with Q kicker
  evalStr('As Ad Ks Kd Jc 2h 3c'), // Two Pair A-K with J kicker
  evalStr('As Ad 9h 7c 5d 2s 3h'), // One Pair
  evalStr('As Kd Jh 9c 4d 2s 3h'), // High Card
];

for (let i = 0; i < hands.length - 1; i++) {
  assert.ok(
    hands[i].score > hands[i + 1].score,
    `Expected ${hands[i].name} > ${hands[i + 1].name}`
  );
}
assert.equal(hands[0].category, 9, 'Royal Flush category should be 9');
assert.equal(hands[7].category, 4, 'Wheel straight category should be 4');
console.log('✓ Test 1 passed: 7-card evaluator hierarchy, wheel straight, and kicker ties');

// 2. Side Pots & Odd-Chip Rule
const players = [
  { seat: 0, totalCommit: 100, folded: false }, // short stack all-in (strongest hand!)
  { seat: 1, totalCommit: 300, folded: false }, // medium stack (2nd hand)
  { seat: 2, totalCommit: 300, folded: false }, // big stack (weakest hand)
  { seat: 3, totalCommit: 50, folded: true },   // dead money
];
const evalMap = new Map([
  [0, { score: 900, name: '三条 A' }],
  [1, { score: 500, name: '两对' }],
  [2, { score: 200, name: '一对' }],
]);
const sd = VH.Pots.resolveShowdown(players, evalMap, 0, 4);
assert.equal(sd.pots.length, 2, 'Should produce Main Pot + Side Pot 1');
assert.equal(sd.pots[0].amount, 350, 'Main pot = 100*3 + 50 dead = 350');
assert.equal(sd.pots[1].amount, 400, 'Side pot 1 = 200*2 = 400');
assert.equal(sd.payouts.get(0), 350, 'Short stack wins Main Pot 350');
assert.equal(sd.payouts.get(1), 400, 'Medium stack wins Side Pot 400');

// Odd chip tie: 101 split between seat 0 (BTN) and seat 1 (left of BTN) -> seat 1 gets 51!
const tiePlayers = [
  { seat: 0, totalCommit: 51, folded: false },
  { seat: 1, totalCommit: 50, folded: false },
];
const tieEvals = new Map([
  [0, { score: 500, name: '同花' }],
  [1, { score: 500, name: '同花' }],
]);
const oddRes = VH.Pots.resolveShowdown(
  [{ seat: 0, totalCommit: 50, folded: false }, { seat: 1, totalCommit: 50, folded: false }, { seat: 2, totalCommit: 1, folded: true }],
  tieEvals,
  0,
  3
);
assert.equal(oddRes.payouts.get(1), 51, 'First seat clockwise from BTN receives odd chip');
assert.equal(oddRes.payouts.get(0), 50);
console.log('✓ Test 2 passed: Multi-way side pots, dead money, and odd-chip tiebreak');

// 3. Exact Heads-Up (2-player) Blinds & Action Order
const hu = new VH.PokerEngine({ seatCount: 2, sb: 10, bb: 20, buyIn: 2000 });
hu.startHand();
assert.equal(hu.sbSeat, hu.buttonSeat, 'In Heads-Up, BTN must post SB');
assert.equal(hu.turnSeat, hu.buttonSeat, 'In Heads-Up, BTN/SB acts FIRST preflop');
hu.applyAction(hu.turnSeat, { type: 'call' });
hu.applyAction(hu.turnSeat, { type: 'check' });
assert.equal(hu.stage, 'flop');
assert.equal(hu.turnSeat, hu.bbSeat, 'In Heads-Up, BB acts FIRST postflop');
console.log('✓ Test 3 passed: Heads-Up exact blind & preflop/postflop turn order');

// 4. Short All-In Does NOT Re-open Raising Action
const shortTest = new VH.PokerEngine({ seatCount: 3, sb: 10, bb: 20, buyIn: 2000, aiAutoRebuy: false });
shortTest.seats[0].stack = 2000;
shortTest.seats[1].stack = 2000;
shortTest.seats[2].stack = 75; // Short stack!
shortTest.buttonSeat = 2; // So seat 0 = SB, seat 1 = BB, seat 2 = BTN (acts first preflop)
// Start hand: button rotates to seat 0 -> seat 1=SB, seat 2=BB (75), seat 0=BTN acts first!
shortTest.startHand();
assert.equal(shortTest.turnSeat, 0);
shortTest.applyAction(0, { type: 'raise', amount: 60 }); // Raise by +40 (minRaiseDelta=40)
shortTest.applyAction(1, { type: 'call' });              // SB calls 60
// Seat 2 (BB with 75 total) goes all-in for 75 (+15 < 40, NOT a full raise!)
shortTest.applyAction(2, { type: 'raise', amount: 75 });
assert.equal(shortTest.turnSeat, 0);
const legal0 = shortTest.getLegalActions(0);
assert.equal(legal0.toCall, 15, 'Seat 0 faces 15 to call');
assert.equal(legal0.canRaise, false, 'Short all-in must NOT re-open raising for Seat 0');
console.log('✓ Test 4 passed: Short all-in non-reopening rule enforced');

// 5. Mid-hand Rebuy Queuing (Table Stakes Rule)
const reb = new VH.PokerEngine({ seatCount: 4, sb: 10, bb: 20, buyIn: 1000 });
reb.startHand();
const stackBefore = reb.seats[0].stack;
const resMid = reb.requestRebuy(0, 500);
assert.equal(resMid.immediate, false, 'Mid-hand rebuy must be queued');
assert.equal(reb.seats[0].stack, stackBefore, 'Mid-hand stack must remain unchanged');
assert.equal(reb.seats[0].pendingRebuy, 500);
// Fold out to finish hand
while (reb.stage !== 'showdown') {
  reb.applyAction(reb.turnSeat, { type: 'fold' });
}
const buyInBeforeNext = reb.seats[0].totalBuyIn;
reb.startHand();
assert.equal(reb.seats[0].pendingRebuy, 0, 'Queued rebuy applied on next hand');
assert.equal(reb.seats[0].totalBuyIn, buyInBeforeNext + 500);
console.log('✓ Test 5 passed: Table-stakes queued rebuy applied cleanly between hands');

// 6. Full Simulation Stress Test (2, 6, 9 seats x easy, medium, gto — chip conservation invariant!)
for (const [seatCount, diff] of [[2, 'gto'], [6, 'gto'], [9, 'gto'], [6, 'medium'], [6, 'easy']]) {
  const sim = new VH.PokerEngine({ seatCount, sb: 10, bb: 20, buyIn: 2000, difficulty: diff, aiAutoRebuy: true });
  for (let h = 0; h < 12; h++) {
    // Rebuy Hero seat if Hero busted during automated simulation
    if (sim.seats[0].stack === 0) sim.requestRebuy(0, 2000);
    const ok = sim.startHand();
    assert.ok(ok, `Hand ${h + 1} failed to start`);
    let safety = 0;
    while (sim.stage !== 'showdown' && safety++ < 200) {
      if (sim.allInRunout) {
        sim.advanceRunoutStep();
      } else {
        const seat = sim.turnSeat;
        const dec = VH.GTO.decideAction(sim, seat);
        assert.ok(dec, `No AI decision for seat ${seat}`);
        const r = sim.applyAction(seat, dec);
        assert.ok(r.ok, `Illegal AI action: ${JSON.stringify(dec)} -> ${r.reason}`);
      }
    }
    assert.equal(sim.stage, 'showdown', `Hand ${h + 1} did not reach showdown`);

    // Exact Chip Conservation Check!
    const totalStacks = sim.seats.reduce((sum, s) => sum + s.stack, 0);
    const totalBuyIns = sim.seats.reduce((sum, s) => sum + s.totalBuyIn, 0);
    assert.equal(
      totalStacks,
      totalBuyIns,
      `Chip conservation violated (${seatCount}p ${diff} hand ${h + 1}): stacks=${totalStacks} vs buyIns=${totalBuyIns}`
    );
  }
}
console.log('✓ Test 6 passed: 60 simulated hands across 2/6/9-max & Easy/Medium/GTO with 100% chip conservation!');
console.log('ALL POKER ENGINE TESTS PASSED!');
