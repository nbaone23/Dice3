import { describe, expect, it } from 'vitest';
import { computeAIMove } from '../ai';
import {
  advanceFromReveal,
  applyTimeoutAutoFill,
  commitR3Reroll,
  confirmPlayerTurn,
  createNewGame,
  getRoundPlacedEntries,
  moveOrSwapBoardDie,
  placeHandDie,
  returnBoardDieToHand,
  toggleRerollSelection,
} from '../gameMachine';
import { DieValue } from '../types';

function makeDeterministicRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('gameMachine - 超時防呆、鎖定操作與破和加時賽流程測試', () => {
  it('超時邏輯測試：保留當回合已放骰子，缺少數量由左至右補齊並自動確認', () => {
    const rng = makeDeterministicRng(7);
    let state = createNewGame({ mode: 'PASS_AND_PLAY', rng });

    // P1 先手動放 1 粒骰到「右場 (Lane 2) slot 1」
    const manualDie = state.players.P1.hand[0];
    state = placeHandDie(state, 'P1', manualDie.id, 2, 1);
    expect(state.lanes[2].slots.P1[1]?.id).toBe(manualDie.id);

    // P1 超時歸零！R1 需放 2 粒，尚缺 1 粒，應補在「左場 (Lane 0) slot 0」且右場原骰不動
    state = applyTimeoutAutoFill(state, 'P1', rng);
    expect(state.players.P1.confirmed).toBe(true);
    expect(state.lanes[2].slots.P1[1]?.id).toBe(manualDie.id);
    expect(state.lanes[0].slots.P1[0]).not.toBeNull();
    expect(state.players.P1.hand.length).toBe(8);

    // P2 完全未放骰超時：2 粒皆應依序填入「左場 slot 0 與 slot 1」，並自動進入 R1_REVEAL
    state = applyTimeoutAutoFill(state, 'P2', rng);
    expect(state.phase).toBe('R1_REVEAL');
    expect(state.lanes[0].slots.P2[0]).not.toBeNull();
    expect(state.lanes[0].slots.P2[1]).not.toBeNull();
    // R1 公開後神秘地形必須同步揭曉
    expect(state.lanes.every((l) => l.terrainRevealed)).toBe(true);
  });

  it('操作與狀態鎖定測試：已公開骰子不可退回或覆蓋；當回合未鎖定骰可自由互換與退回', () => {
    const rng = makeDeterministicRng(99);
    let state = createNewGame({ mode: 'PASS_AND_PLAY', rng });

    // R1 雙方放滿確認並公開鎖定
    state = placeHandDie(state, 'P1', state.players.P1.hand[0].id, 0, 0);
    state = placeHandDie(state, 'P1', state.players.P1.hand[0].id, 1, 0);
    state = confirmPlayerTurn(state, 'P1');
    state = placeHandDie(state, 'P2', state.players.P2.hand[0].id, 0, 0);
    state = placeHandDie(state, 'P2', state.players.P2.hand[0].id, 1, 0);
    state = confirmPlayerTurn(state, 'P2');
    expect(state.phase).toBe('R1_REVEAL');

    const lockedDieId = state.lanes[0].slots.P1[0]!.id;
    expect(state.lanes[0].slots.P1[0]!.locked).toBe(true);

    // 進入 R2_PLACE
    state = advanceFromReveal(state, rng);
    expect(state.phase).toBe('R2_PLACE');

    // 嘗試將 R1 已鎖定骰退回手牌 -> 必須被拒絕
    const afterReturnAttempt = returnBoardDieToHand(state, 'P1', 0, 0);
    expect(afterReturnAttempt.lanes[0].slots.P1[0]?.id).toBe(lockedDieId);

    // 嘗試用手牌覆蓋 R1 已鎖定骰 -> 必須被拒絕
    const r2Candidate = state.players.P1.hand[0];
    const afterOverwriteAttempt = placeHandDie(
      state,
      'P1',
      r2Candidate.id,
      0,
      0
    );
    expect(afterOverwriteAttempt.lanes[0].slots.P1[0]?.id).toBe(lockedDieId);

    // 在 R2 放置兩粒新骰到空位，測試未鎖定骰互相交換 (Swap) 與退回手牌
    const dA = state.players.P1.hand[0];
    const dB = state.players.P1.hand[1];
    state = placeHandDie(state, 'P1', dA.id, 0, 1);
    state = placeHandDie(state, 'P1', dB.id, 2, 0);
    expect(state.lanes[0].slots.P1[1]?.id).toBe(dA.id);
    expect(state.lanes[2].slots.P1[0]?.id).toBe(dB.id);

    // 互換 (0,1) 與 (2,0)
    state = moveOrSwapBoardDie(state, 'P1', 0, 1, 2, 0);
    expect(state.lanes[0].slots.P1[1]?.id).toBe(dB.id);
    expect(state.lanes[2].slots.P1[0]?.id).toBe(dA.id);

    // 嘗試把未鎖定骰拖去跟已鎖定骰 (0,0) 交換 -> 必須被拒絕
    state = moveOrSwapBoardDie(state, 'P1', 0, 1, 0, 0);
    expect(state.lanes[0].slots.P1[0]?.id).toBe(lockedDieId);
    expect(state.lanes[0].slots.P1[1]?.id).toBe(dB.id);

    // 退回未鎖定骰回手牌
    state = returnBoardDieToHand(state, 'P1', 0, 1);
    expect(state.lanes[0].slots.P1[1]).toBeNull();
    expect(state.players.P1.hand.some((d) => d.id === dB.id)).toBe(true);
  });

  it('加時賽測試：強制構造 1 勝 1 負 1 和局，驗證第 10 粒骰重擲、投入戰場及 6 選 5 結算', () => {
    const rng = makeDeterministicRng(123);
    let state = createNewGame({
      mode: 'PASS_AND_PLAY',
      forcedMysteryLane: 1,
      forcedSpecialTerrain: 'SUM_SHOWDOWN',
      rng,
    });

    // 直接構造 R3 結束前的盤面：
    // 左路 (NORMAL): 公共 [6,6] -> P1 [6,6,6] (5條6 勝) vs P2 [2,2,2] (葫蘆) => P1_WIN
    // 中路 (SUM_SHOWDOWN): 公共 [3,3] -> P1 [4,4,4] (總和18) vs P2 [4,4,4] (總和18) => TIE
    // 右路 (NORMAL): 公共 [5,5] -> P1 [1,1,2] (2對) vs P2 [5,5,5] (5條5 勝) => P2_WIN
    const mk = (id: string, value: DieValue, locked = true) => ({
      id,
      value,
      locked,
    });

    state.phase = 'R3_TURN';
    state.lanes[0].terrain = 'NORMAL';
    state.lanes[0].publicDice = [mk('p0a', 6), mk('p0b', 6)];
    state.lanes[0].slots.P1 = [mk('1a', 6), mk('1b', 6), mk('1c', 6, false)];
    state.lanes[0].slots.P2 = [mk('2a', 2), mk('2b', 2), mk('2c', 2, false)];

    state.lanes[1].terrain = 'SUM_SHOWDOWN';
    state.lanes[1].terrainRevealed = true;
    state.lanes[1].publicDice = [mk('p1a', 3), mk('p1b', 3)];
    state.lanes[1].slots.P1 = [mk('1d', 4), mk('1e', 4), mk('1f', 4, false)];
    state.lanes[1].slots.P2 = [mk('2d', 4), mk('2e', 4), mk('2f', 4, false)];

    state.lanes[2].terrain = 'NORMAL';
    state.lanes[2].publicDice = [mk('p2a', 5), mk('p2b', 5)];
    state.lanes[2].slots.P1 = [mk('1g', 1), mk('1h', 1), mk('1i', 2, false)];
    state.lanes[2].slots.P2 = [mk('2g', 5), mk('2h', 5), mk('2i', 5, false)];

    // 補足為「4 粒前兩回合已鎖定 + 5 粒 R3 當回合未鎖定 = 共 9 粒場上私骰」
    state.lanes[1].slots.P1[0]!.locked = false;
    state.lanes[1].slots.P1[1]!.locked = false;
    state.lanes[1].slots.P2[0]!.locked = false;
    state.lanes[1].slots.P2[1]!.locked = false;

    // 雙方手牌各剩最後 1 粒（第 10 粒骰）
    state.players.P1.hand = [{ id: 'p1-10th', value: 1 }];
    state.players.P1.rerollDone = true;
    state.players.P2.hand = [{ id: 'p2-10th', value: 1 }];
    state.players.P2.rerollDone = true;

    state = confirmPlayerTurn(state, 'P1');
    state = confirmPlayerTurn(state, 'P2');
    expect(state.phase).toBe('FINAL_REVEAL');
    expect(state.lanes[0].outcome).toBe('P1_WIN');
    expect(state.lanes[1].outcome).toBe('TIE');
    expect(state.lanes[2].outcome).toBe('P2_WIN');

    // 推進：因為 1 勝 1 負 1 和，必須觸發 SUDDEN_DEATH_PLACE 且強制重擲第 10 粒骰！
    // 注入固定回傳 0.99 -> 重擲出 6 點，第二粒回傳 0.01 -> 重擲出 1 點
    let callIdx = 0;
    const customRng = () => (callIdx++ === 0 ? 0.99 : 0.01);
    state = advanceFromReveal(state, customRng);

    expect(state.phase).toBe('SUDDEN_DEATH_PLACE');
    expect(state.wasSuddenDeath).toBe(true);
    expect(state.players.P1.hand[0].value).toBe(6);
    expect(state.players.P2.hand[0].value).toBe(1);
    expect(state.lastRerollRecords).toEqual([
      { dieId: 'p1-10th', player: 'P1', fromValue: 1, toValue: 6 },
      { dieId: 'p2-10th', player: 'P2', fromValue: 1, toValue: 1 },
    ]);
    expect(state.rerollSeq).toBe(1);

    // P1 將 6 點投入中路 (SUM_SHOWDOWN: [3,3,4,4,4,6] -> 6選5 踢掉 3 得總和 21)
    // P2 將 1 點投入中路 ([3,3,4,4,4,1] -> 6選5 踢掉 1 維持總和 18)
    state = placeHandDie(state, 'P1', 'p1-10th', 1, 'SD');
    state = confirmPlayerTurn(state, 'P1');
    state = placeHandDie(state, 'P2', 'p2-10th', 1, 'SD');
    state = confirmPlayerTurn(state, 'P2');

    expect(state.phase).toBe('SUDDEN_DEATH_REVEAL');
    expect(state.lanes[1].outcome).toBe('P1_WIN');

    state = advanceFromReveal(state);
    expect(state.phase).toBe('GAME_OVER');
    expect(state.matchWinner).toBe('P1');
    expect(state.scoreboard.p1Wins).toBe(1);
  });

  it('策略級與輕鬆級 AI 全流程決策測試：可完整跑完 R1 -> R2 -> R3 無卡死', () => {
    const rng = makeDeterministicRng(2026);
    let state = createNewGame({ mode: 'AI_STRATEGY', rng });

    // R1
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('R1_REVEAL');
    state = advanceFromReveal(state, rng);

    // R2
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('R2_REVEAL');
    state = advanceFromReveal(state, rng);

    // R3：選取 2 粒骰重擲並驗證 lastRerollRecords 新舊點數紀錄
    const r3DieA = state.players.P1.hand[0];
    const r3DieB = state.players.P1.hand[1];
    state = toggleRerollSelection(state, 'P1', r3DieA.id);
    state = toggleRerollSelection(state, 'P1', r3DieB.id);
    state = commitR3Reroll(state, 'P1', false, rng);
    expect(state.lastRerollRecords.length).toBe(2);
    expect(state.lastRerollRecords[0].fromValue).toBe(r3DieA.value);
    expect(state.lastRerollRecords[1].fromValue).toBe(r3DieB.value);
    expect(state.rerollSeq).toBe(1);

    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('FINAL_REVEAL');
  });

  it('回合開牌落骰追蹤測試：getRoundPlacedEntries 準確區分 R1(2粒)、R2(2粒) 與 R3(5粒) 新落骰且互不混淆', () => {
    const rng = makeDeterministicRng(888);
    let state = createNewGame({ mode: 'AI_STRATEGY', rng });

    // R1
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('R1_REVEAL');
    const r1Opp = getRoundPlacedEntries(state.lanes, 'P2', 1);
    expect(r1Opp).toHaveLength(2);
    const r1Ids = new Set(r1Opp.map((e) => e.die.id));

    state = advanceFromReveal(state, rng);

    // R2
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('R2_REVEAL');
    const r2Opp = getRoundPlacedEntries(state.lanes, 'P2', 2);
    expect(r2Opp).toHaveLength(2);
    for (const e of r2Opp) {
      expect(r1Ids.has(e.die.id)).toBe(false);
    }

    state = advanceFromReveal(state, rng);

    // R3
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    expect(state.phase).toBe('FINAL_REVEAL');
    const r3Opp = getRoundPlacedEntries(state.lanes, 'P2', 3);
    expect(r3Opp).toHaveLength(5);
    // Ordered left -> center -> right
    for (let i = 1; i < r3Opp.length; i++) {
      expect(r3Opp[i].laneIndex).toBeGreaterThanOrEqual(r3Opp[i - 1].laneIndex);
    }
  });

  it('限時節奏測試：每個決定（R1、R2、R3重擲、R3放骰、加時賽）均擁有完整 60 秒', () => {
    const rng = makeDeterministicRng(60);
    let state = createNewGame({ mode: 'AI_EASY', rng });
    expect(state.timerSecondsLeft).toBe(60);

    // R1 -> R2
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    state = advanceFromReveal(state, rng);
    expect(state.phase).toBe('R2_PLACE');
    expect(state.timerSecondsLeft).toBe(60);

    // R2 -> R3
    state = applyTimeoutAutoFill(state, 'P1', rng);
    state = computeAIMove(state, rng);
    state = advanceFromReveal(state, rng);
    expect(state.phase).toBe('R3_TURN');
    expect(state.timerSecondsLeft).toBe(60);

    // 模擬玩家思考重擲用咗 25 秒（剩 35 秒），完成重擲決定後，放骰決定應重設為完整 60 秒
    state = { ...state, timerSecondsLeft: 35 };
    state = commitR3Reroll(state, 'P1', true, rng);
    expect(state.timerSecondsLeft).toBe(60);
    expect(state.timerTotalSeconds).toBe(60);
  });
});
