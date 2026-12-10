import {
  commitR3Reroll,
  confirmPlayerTurn,
  getLaneDiceForPlayer,
  nextUid,
  placeHandDie,
  rollDieValue,
  toggleRerollSelection,
} from './gameMachine';
import {
  compareHandsForTerrain,
  evaluateBestHandForLane,
  evaluateHandForTerrain,
  resolveLaneOutcome,
} from './terrains';
import {
  DieItem,
  DieValue,
  EvaluatedHand,
  GameState,
  HandRank,
  LaneIndex,
  LaneState,
  TerrainId,
} from './types';

/**
 * Monotonic scalar utility for an evaluated hand under a terrain,
 * strictly aligned with compareHandsForTerrain.
 */
function scoreEvaluatedHand(hand: EvaluatedHand, terrain: TerrainId): number {
  switch (terrain) {
    case 'SUM_SHOWDOWN':
      return hand.rawDiceSum * 300;

    case 'REVERSED_VALLEY': {
      if (hand.rank === HandRank.INVALID) return -1000;
      return (
        (9 - hand.rank) * 1000 +
        (35 - hand.primaryValue) * 25 +
        (10 - hand.secondaryValue)
      );
    }

    case 'THREE_IS_KING': {
      const w = hand.rank === HandRank.THREE_OF_A_KIND ? 9 : hand.rank;
      return w * 1000 + hand.primaryValue * 25 + hand.secondaryValue;
    }

    case 'HEAVY_FORTRESS': {
      if (hand.totalDiceCount >= 5 && hand.rawDiceSum >= 23) {
        return 12000 + hand.rawDiceSum * 150;
      }
      // Partial-hand encouragement toward >= 23
      const avgBonus = hand.rawDiceSum * 45;
      return hand.rank * 800 + hand.primaryValue * 20 + avgBonus;
    }

    case 'LIGHT_ALTAR': {
      if (hand.totalDiceCount >= 5 && hand.rawDiceSum <= 12) {
        return 12000 + (30 - hand.rawDiceSum) * 150;
      }
      // Partial-hand encouragement toward <= 12
      const lowBonus = Math.max(0, (hand.totalDiceCount * 5 - hand.rawDiceSum) * 55);
      return hand.rank * 700 + hand.primaryValue * 18 + lowBonus;
    }

    default:
      return hand.rank * 1000 + hand.primaryValue * 25 + hand.secondaryValue;
  }
}

/**
 * Returns the terrain known to AI (never peeks at unrevealed mystery terrain in R1!).
 */
function getKnownTerrain(lane: LaneState): TerrainId {
  return lane.terrainRevealed ? lane.terrain : 'NORMAL';
}

/**
 * Returns only P1's ALREADY LOCKED dice from previous rounds (never peeks at P1's secret current-round dice!).
 */
function getVisibleOpponentDice(lane: LaneState): DieItem[] {
  const lockedSlots = lane.slots.P1.filter(
    (d): d is DieItem => d !== null && Boolean(d.locked)
  );
  return [...lane.publicDice, ...lockedSlots];
}

function getCurrentAIDice(lane: LaneState): DieItem[] {
  const slots = lane.slots.P2.filter((d): d is DieItem => d !== null);
  return [...lane.publicDice, ...slots];
}

function getEmptySlotCount(lane: LaneState): number {
  return lane.slots.P2.filter((d) => d === null).length;
}

/**
 * Easy AI (適合小朋友):
 * Recognizes basic pairs with public dice, mixes ~55% randomness,
 * doesn't aggressively min-max special terrains.
 */
function runEasyAI(state: GameState, rng: () => number): GameState {
  let working = state;

  if (working.phase === 'R3_TURN' && !working.players.P2.rerollDone) {
    // Randomly reroll 0..2 low unpaired dice
    const hand = working.players.P2.hand;
    const freq = new Map<number, number>();
    for (const d of hand) freq.set(d.value, (freq.get(d.value) ?? 0) + 1);
    const singletons = hand.filter((d) => (freq.get(d.value) ?? 0) === 1 && d.value <= 4);
    const rerollCount = Math.min(singletons.length, Math.floor(rng() * 3));
    for (let i = 0; i < rerollCount; i++) {
      working = toggleRerollSelection(working, 'P2', singletons[i].id);
    }
    working = commitR3Reroll(working, 'P2', rerollCount === 0, rng);
  }

  if (working.phase === 'SUDDEN_DEATH_PLACE') {
    const die = working.players.P2.hand[0];
    if (die) {
      const laneIdx = Math.floor(rng() * 3) as LaneIndex;
      working = placeHandDie(working, 'P2', die.id, laneIdx, 'SD');
    }
    return confirmPlayerTurn(working, 'P2');
  }

  const countNeeded =
    working.phase === 'R1_PLACE' || working.phase === 'R2_PLACE' ? 2 : 5;

  for (let step = 0; step < countNeeded; step++) {
    const hand = working.players.P2.hand;
    if (hand.length === 0) break;

    const availableLanes = ([0, 1, 2] as LaneIndex[]).filter(
      (idx) => getEmptySlotCount(working.lanes[idx]) > 0
    );
    if (availableLanes.length === 0) break;

    // 45% chance to pick a die matching an available lane's public/own die; 55% random
    let chosenDie = hand[Math.floor(rng() * hand.length)];
    let chosenLane =
      availableLanes[Math.floor(rng() * availableLanes.length)];

    if (rng() < 0.45) {
      let bestScore = -Infinity;
      for (const lIdx of availableLanes) {
        const lane = working.lanes[lIdx];
        const existing = getCurrentAIDice(lane);
        for (const d of hand) {
          const evalRes = evaluateHandForTerrain([...existing, d], 'NORMAL');
          const sc = evalRes.rank * 100 + evalRes.primaryValue + rng() * 25;
          if (sc > bestScore) {
            bestScore = sc;
            chosenDie = d;
            chosenLane = lIdx;
          }
        }
      }
    }

    working = placeHandDie(working, 'P2', chosenDie.id, chosenLane);
  }

  return confirmPlayerTurn(working, 'P2');
}

/**
 * Generates all distinct ways to select and partition dice from `hand` into `[s0, s1, s2]` slot counts
 * during R3 (choosing 5 out of 6 dice -> at most 180 combinations).
 */
function enumerateR3Partitions(
  hand: DieItem[],
  needs: [number, number, number]
): [DieItem[], DieItem[], DieItem[]][] {
  const results: [DieItem[], DieItem[], DieItem[]][] = [];
  const totalNeeded = needs[0] + needs[1] + needs[2];
  if (totalNeeded !== 5 || hand.length < 5) return results;

  const bucket0: DieItem[] = [];
  const bucket1: DieItem[] = [];
  const bucket2: DieItem[] = [];

  const backtrack = (idx: number, remUnused: number) => {
    if (idx === hand.length) {
      if (
        bucket0.length === needs[0] &&
        bucket1.length === needs[1] &&
        bucket2.length === needs[2]
      ) {
        results.push([[...bucket0], [...bucket1], [...bucket2]]);
      }
      return;
    }

    const d = hand[idx];
    if (bucket0.length < needs[0]) {
      bucket0.push(d);
      backtrack(idx + 1, remUnused);
      bucket0.pop();
    }
    if (bucket1.length < needs[1]) {
      bucket1.push(d);
      backtrack(idx + 1, remUnused);
      bucket1.pop();
    }
    if (bucket2.length < needs[2]) {
      bucket2.push(d);
      backtrack(idx + 1, remUnused);
      bucket2.pop();
    }
    if (remUnused > 0) {
      backtrack(idx + 1, remUnused - 1);
    }
  };

  backtrack(0, hand.length - totalNeeded);
  return results;
}

/**
 * Evaluates the best achievable 3-lane score for a 6-dice R3 hand against sampled opponent completions.
 */
function evaluateR3HandPotential(
  state: GameState,
  candidateHand: DieItem[],
  oppSamples: [DieItem[], DieItem[], DieItem[]][]
): {
  bestScore: number;
  bestPartition: [DieItem[], DieItem[], DieItem[]] | null;
} {
  const needs: [number, number, number] = [
    getEmptySlotCount(state.lanes[0]),
    getEmptySlotCount(state.lanes[1]),
    getEmptySlotCount(state.lanes[2]),
  ];

  const partitions = enumerateR3Partitions(candidateHand, needs);
  if (partitions.length === 0) {
    return { bestScore: -Infinity, bestPartition: null };
  }

  const baseAI: [DieItem[], DieItem[], DieItem[]] = [
    getCurrentAIDice(state.lanes[0]),
    getCurrentAIDice(state.lanes[1]),
    getCurrentAIDice(state.lanes[2]),
  ];
  const terrains: [TerrainId, TerrainId, TerrainId] = [
    getKnownTerrain(state.lanes[0]),
    getKnownTerrain(state.lanes[1]),
    getKnownTerrain(state.lanes[2]),
  ];

  // Pre-evaluate opponent hands per sample & lane
  const oppEvals = oppSamples.map((sample) => [
    evaluateHandForTerrain(sample[0], terrains[0]),
    evaluateHandForTerrain(sample[1], terrains[1]),
    evaluateHandForTerrain(sample[2], terrains[2]),
  ]);

  let bestScore = -Infinity;
  let bestPartition: [DieItem[], DieItem[], DieItem[]] | null = null;

  for (const part of partitions) {
    const aiEvals = [
      evaluateHandForTerrain([...baseAI[0], ...part[0]], terrains[0]),
      evaluateHandForTerrain([...baseAI[1], ...part[1]], terrains[1]),
      evaluateHandForTerrain([...baseAI[2], ...part[2]], terrains[2]),
    ];

    let matchUtility = 0;
    for (const oppLaneEvals of oppEvals) {
      let aiLaneWins = 0;
      let p1LaneWins = 0;
      for (let l = 0; l < 3; l++) {
        const cmp = compareHandsForTerrain(
          aiEvals[l],
          oppLaneEvals[l],
          terrains[l]
        );
        if (cmp > 0) aiLaneWins += 1;
        else if (cmp < 0) p1LaneWins += 1;
      }
      if (aiLaneWins > p1LaneWins) {
        matchUtility += 100 + aiLaneWins * 8;
      } else if (aiLaneWins === p1LaneWins) {
        matchUtility += 35;
      } else {
        matchUtility -= 40;
      }
    }

    // Tie-break with intrinsic hand scores
    const intrinsic =
      (scoreEvaluatedHand(aiEvals[0], terrains[0]) +
        scoreEvaluatedHand(aiEvals[1], terrains[1]) +
        scoreEvaluatedHand(aiEvals[2], terrains[2])) *
      0.001;

    const totalScore = matchUtility + intrinsic;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestPartition = part;
    }
  }

  return { bestScore, bestPartition };
}

/**
 * Strategy AI (適合大人):
 * - R1: Pairs strongly on normal lanes, probes mystery `?` lane cautiously with mid dice.
 * - R2: Adapts directly to revealed special terrain & reserves key dice (like `1`s for Wild Ones).
 * - R3: Evaluates expected gain of rerolling 1..3 low-synergy dice, then exhaustively solves all 180 partitions against opponent Monte Carlo completions to maximize 2-lane match win rate.
 * - Sudden Death: Computes exact game-theoretic best lane across all 18 opponent (die x lane) outcomes.
 */
function runStrategyAI(state: GameState, rng: () => number): GameState {
  let working = state;

  // 1. Sudden Death exact solver
  if (working.phase === 'SUDDEN_DEATH_PLACE') {
    const aiDie = working.players.P2.hand[0];
    if (!aiDie) return confirmPlayerTurn(working, 'P2');

    const baseP1 = ([0, 1, 2] as LaneIndex[]).map((l) =>
      getLaneDiceForPlayer(working.lanes[l], 'P1')
    );
    const baseAI = ([0, 1, 2] as LaneIndex[]).map((l) =>
      getLaneDiceForPlayer(working.lanes[l], 'P2')
    );
    const terrains = ([0, 1, 2] as LaneIndex[]).map(
      (l) => working.lanes[l].terrain
    );

    let bestLane: LaneIndex = 0;
    let bestExpectedWin = -Infinity;

    for (const aiTarget of [0, 1, 2] as LaneIndex[]) {
      let score = 0;
      for (const oppFace of [1, 2, 3, 4, 5, 6] as DieValue[]) {
        const oppFakeDie: DieItem = { id: 'sim-opp-sd', value: oppFace };
        for (const oppTarget of [0, 1, 2] as LaneIndex[]) {
          let aiWins = 0;
          let oppWins = 0;
          for (const l of [0, 1, 2] as LaneIndex[]) {
            const p1Pool =
              l === oppTarget ? [...baseP1[l], oppFakeDie] : baseP1[l];
            const aiPool =
              l === aiTarget ? [...baseAI[l], aiDie] : baseAI[l];
            const res = resolveLaneOutcome(p1Pool, aiPool, terrains[l]);
            if (res.outcome === 'P2_WIN') aiWins += 1;
            else if (res.outcome === 'P1_WIN') oppWins += 1;
          }
          if (aiWins > oppWins) score += 10;
          else if (aiWins === oppWins) score += 3;
          else score -= 6;
        }
      }

      if (score > bestExpectedWin) {
        bestExpectedWin = score;
        bestLane = aiTarget;
      }
    }

    working = placeHandDie(working, 'P2', aiDie.id, bestLane, 'SD');
    return confirmPlayerTurn(working, 'P2');
  }

  // 2. R1 & R2 2-dice placement search
  if (working.phase === 'R1_PLACE' || working.phase === 'R2_PLACE') {
    const hand = working.players.P2.hand;
    let bestPairScore = -Infinity;
    let bestMove: { d1: string; l1: LaneIndex; d2: string; l2: LaneIndex } | null =
      null;

    // Check if any revealed lane is WILD_ONES so we value keeping `1`s for it
    const wildLaneIdx = working.lanes.findIndex(
      (l) => l.terrainRevealed && l.terrain === 'WILD_ONES'
    );

    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        const d1 = hand[i];
        const d2 = hand[j];

        for (const [firstDie, secondDie] of [
          [d1, d2],
          [d2, d1],
        ]) {
          for (const l1 of [0, 1, 2] as LaneIndex[]) {
            for (const l2 of [0, 1, 2] as LaneIndex[]) {
              const neededInSame = l1 === l2 ? 2 : 1;
              if (getEmptySlotCount(working.lanes[l1]) < neededInSame) continue;
              if (getEmptySlotCount(working.lanes[l2]) < 1) continue;

              let totalUtility = 0;
              for (const lIdx of [0, 1, 2] as LaneIndex[]) {
                const lane = working.lanes[lIdx];
                const knownTerrain = getKnownTerrain(lane);
                const added: DieItem[] = [];
                if (l1 === lIdx) added.push(firstDie);
                if (l2 === lIdx) added.push(secondDie);

                const aiDice = [...getCurrentAIDice(lane), ...added];
                const oppDice = getVisibleOpponentDice(lane);

                const aiEval = evaluateHandForTerrain(aiDice, knownTerrain);
                const oppEval = evaluateHandForTerrain(oppDice, knownTerrain);

                let laneScore =
                  scoreEvaluatedHand(aiEval, knownTerrain) -
                  scoreEvaluatedHand(oppEval, knownTerrain) * 0.45;

                // Caution on unrevealed mystery `?` lane during R1: avoid dumping two extreme dice into `?`
                if (!lane.terrainRevealed && added.length > 0) {
                  laneScore -= added.length === 2 ? 950 : 280;
                  for (const ad of added) {
                    if (ad.value === 1 || ad.value === 6) laneScore -= 180;
                  }
                }

                // Avoid wasting invalid parity dice on Odd/Even Zones
                if (knownTerrain === 'ODD_ZONE') {
                  for (const ad of added) {
                    if (ad.value % 2 === 0) laneScore -= 2500;
                  }
                } else if (knownTerrain === 'EVEN_ZONE') {
                  for (const ad of added) {
                    if (ad.value % 2 === 1) laneScore -= 2500;
                  }
                }

                // Save `1`s exclusively for WILD_ONES if revealed
                if (wildLaneIdx !== -1 && lIdx !== wildLaneIdx) {
                  for (const ad of added) {
                    if (ad.value === 1) laneScore -= 1400;
                  }
                }

                totalUtility += laneScore;
              }

              if (totalUtility > bestPairScore) {
                bestPairScore = totalUtility;
                bestMove = { d1: firstDie.id, l1, d2: secondDie.id, l2 };
              }
            }
          }
        }
      }
    }

    if (bestMove) {
      working = placeHandDie(working, 'P2', bestMove.d1, bestMove.l1);
      working = placeHandDie(working, 'P2', bestMove.d2, bestMove.l2);
    }
    return confirmPlayerTurn(working, 'P2');
  }

  // 3. R3 Reroll + Exact 5-of-6 Partition Solver
  if (working.phase === 'R3_TURN') {
    // Generate 8 Monte Carlo samples of P1's completed lanes based on P1's locked dice
    const oppSamples: [DieItem[], DieItem[], DieItem[]][] = Array.from(
      { length: 8 },
      (_, sIdx) => {
        return ([0, 1, 2] as LaneIndex[]).map((lIdx) => {
          const lane = working.lanes[lIdx];
          const vis = getVisibleOpponentDice(lane);
          const missingCount = Math.max(0, 5 - vis.length);
          const simExtra: DieItem[] = Array.from(
            { length: missingCount },
            (__, k) => ({
              id: nextUid(`sim-${sIdx}-${lIdx}-${k}`),
              value: rollDieValue(rng),
            })
          );
          return [...vis, ...simExtra];
        }) as [DieItem[], DieItem[], DieItem[]];
      }
    );

    if (!working.players.P2.rerollDone) {
      const currentHand = working.players.P2.hand;
      const baseline = evaluateR3HandPotential(
        working,
        currentHand,
        oppSamples
      ).bestScore;

      // Test single-die and two-dice reroll subsets (6 + 15 = 21 subsets)
      const candidateSubsets: string[][] = [];
      for (let i = 0; i < currentHand.length; i++) {
        candidateSubsets.push([currentHand[i].id]);
        for (let j = i + 1; j < currentHand.length; j++) {
          candidateSubsets.push([currentHand[i].id, currentHand[j].id]);
        }
      }

      let bestSubset: string[] = [];
      let bestExpected = baseline + 18; // Require clear positive EV to reroll

      for (const subset of candidateSubsets) {
        let sumScore = 0;
        const trials = 4;
        for (let t = 0; t < trials; t++) {
          const simHand = currentHand.map((d) =>
            subset.includes(d.id) ? { ...d, value: rollDieValue(rng) } : d
          );
          sumScore += evaluateR3HandPotential(
            working,
            simHand,
            oppSamples
          ).bestScore;
        }
        const avgScore = sumScore / trials;
        if (avgScore > bestExpected) {
          bestExpected = avgScore;
          bestSubset = subset;
        }
      }

      for (const id of bestSubset) {
        working = toggleRerollSelection(working, 'P2', id);
      }
      working = commitR3Reroll(working, 'P2', bestSubset.length === 0, rng);
    }

    const solved = evaluateR3HandPotential(
      working,
      working.players.P2.hand,
      oppSamples
    );

    if (solved.bestPartition) {
      for (const lIdx of [0, 1, 2] as LaneIndex[]) {
        for (const die of solved.bestPartition[lIdx]) {
          working = placeHandDie(working, 'P2', die.id, lIdx);
        }
      }
    }

    return confirmPlayerTurn(working, 'P2');
  }

  return working;
}

export function computeAIMove(
  state: GameState,
  rng: () => number = Math.random
): GameState {
  if (state.mode === 'PASS_AND_PLAY' || state.mode === 'ONLINE') return state;
  if (state.players.P2.confirmed) return state;

  if (state.mode === 'AI_EASY') {
    return runEasyAI(state, rng);
  }
  return runStrategyAI(state, rng);
}
