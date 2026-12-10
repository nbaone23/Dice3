import { describe, expect, it } from 'vitest';
import {
  confirmPlayerTurn,
  createNewGame,
  placeHandDie,
} from '../gameMachine';
import {
  applyGuestCommitOnHost,
  extractUnlockedPlacements,
  sanitizeStateForGuest,
} from '../../network/onlineProtocol';

describe('onlineProtocol - 異地連線防偷看過濾與同步確認測試', () => {
  it('R1 暗放期間：過濾房主未公開暗骰、房主手牌及未揭曉特殊地形', () => {
    let hostState = createNewGame({
      mode: 'ONLINE',
      forcedMysteryLane: 1,
      forcedSpecialTerrain: 'WILD_ONES',
    });

    // 房主 P1 暗放 2 粒骰到左路及中路
    const p1d0 = hostState.players.P1.hand[0];
    const p1d1 = hostState.players.P1.hand[1];
    hostState = placeHandDie(hostState, 'P1', p1d0.id, 0, 0);
    hostState = placeHandDie(hostState, 'P1', p1d1.id, 1, 0);
    hostState = confirmPlayerTurn(hostState, 'P1');

    const guestView = sanitizeStateForGuest(hostState);

    // 訪客知道房主已準備就緒 (confirmed = true)，但睇唔到房主放咗邊條線或點數
    expect(guestView.players.P1.confirmed).toBe(true);
    expect(guestView.lanes[0].slots.P1[0]).toBeNull();
    expect(guestView.lanes[1].slots.P1[0]).toBeNull();
    // 未揭曉神秘地形喺封包內必須隱藏為 NORMAL，防止偷看
    expect(guestView.lanes[1].terrain).toBe('NORMAL');

    // 訪客 P2 喺自己手機放 2 粒骰並傳回封包俾房主
    let guestLocal = guestView;
    guestLocal = placeHandDie(
      guestLocal,
      'P2',
      guestLocal.players.P2.hand[0].id,
      0,
      0
    );
    guestLocal = placeHandDie(
      guestLocal,
      'P2',
      guestLocal.players.P2.hand[0].id,
      2,
      0
    );
    const placements = extractUnlockedPlacements(guestLocal, 'P2');
    expect(placements.length).toBe(2);

    // 房主套用訪客封包 -> 雙方皆確認，立即進入 R1_REVEAL 並同步公開雙方骰子與特殊地形！
    hostState = applyGuestCommitOnHost(hostState, placements, false);
    expect(hostState.phase).toBe('R1_REVEAL');

    const revealedGuestView = sanitizeStateForGuest(hostState);
    expect(revealedGuestView.lanes[0].slots.P1[0]?.id).toBe(p1d0.id);
    expect(revealedGuestView.lanes[1].terrain).toBe('WILD_ONES');
  });
});
