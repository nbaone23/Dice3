import {
  applyTimeoutAutoFill,
  confirmPlayerTurn,
  isPlacementPhase,
  placeHandDie,
} from '../engine/gameMachine';
import {
  DieItem,
  GameState,
  LaneIndex,
  LaneState,
} from '../engine/types';

export interface PlacedSlotEntry {
  lane: LaneIndex;
  slot: 0 | 1 | 2 | 'SD';
  dieId: string;
}

export type HostToGuestMessage =
  | {
      type: 'HOST_FULL_SYNC';
      state: GameState;
    }
  | {
      type: 'HOST_META_UPDATE';
      p1Confirmed: boolean;
      timerSecondsLeft: number;
      timerTotalSeconds: number;
      timerPaused: boolean;
      untimedMode: boolean;
    }
  | {
      type: 'HOST_TIMER_EXPIRED';
    };

export type GuestToHostMessage =
  | {
      type: 'GUEST_HELLO';
      guestName: string;
    }
  | {
      type: 'GUEST_R3_REROLL';
      selectedIds: string[];
      skip: boolean;
    }
  | {
      type: 'GUEST_PLACEMENT_COMMIT';
      placements: PlacedSlotEntry[];
      isTimeout: boolean;
    }
  | {
      type: 'GUEST_UI_ACTION';
      action: 'ADVANCE_REVEAL' | 'TOGGLE_PAUSE' | 'TOGGLE_UNTIMED' | 'REMATCH';
    };

export type OnlineWireMessage = HostToGuestMessage | GuestToHostMessage;

export const PEER_ID_PREFIX = 'dice-trio-hk-v2-';

export function roomCodeToPeerId(code: string): string {
  return `${PEER_ID_PREFIX}${code.trim().toUpperCase()}`;
}

export function generateRoomCode(): string {
  // 4-digit numeric room code (1000..9999) - super fast to type on iPad / phone!
  return String(Math.floor(1000 + Math.random() * 9000));
}

/**
 * Strips all secret P1 information (P1's private hand values, P1's unlocked current-round dice,
 * P1's reroll records, and unrevealed `?` mystery terrain identity) before sending state to Guest.
 */
export function sanitizeStateForGuest(authState: GameState): GameState {
  const hideSecrets = isPlacementPhase(authState.phase);

  const sanitizedLanes = authState.lanes.map((lane): LaneState => {
    const p1Slots = lane.slots.P1.map((d) =>
      hideSecrets && d && !d.locked ? null : d
    ) as [DieItem | null, DieItem | null, DieItem | null];

    const p1Sd =
      hideSecrets && lane.suddenDeathSlot.P1 && !lane.suddenDeathSlot.P1.locked
        ? null
        : lane.suddenDeathSlot.P1;

    return {
      ...lane,
      terrain: lane.terrainRevealed ? lane.terrain : 'NORMAL',
      slots: {
        P1: p1Slots,
        P2: [...lane.slots.P2] as [DieItem | null, DieItem | null, DieItem | null],
      },
      suddenDeathSlot: {
        P1: p1Sd,
        P2: lane.suddenDeathSlot.P2,
      },
    };
  }) as [LaneState, LaneState, LaneState];

  const maskedP1Hand: DieItem[] = authState.players.P1.hand.map((d) => ({
    id: d.id,
    value: authState.phase === 'GAME_OVER' ? d.value : 1,
  }));

  return {
    ...authState,
    lanes: sanitizedLanes,
    players: {
      P1: {
        ...authState.players.P1,
        hand: maskedP1Hand,
        selectedRerollIds: [],
      },
      P2: {
        ...authState.players.P2,
      },
    },
    lastRerollRecords: authState.lastRerollRecords.filter(
      (r) => r.player === 'P2'
    ),
  };
}

/**
 * Extracts a player's unlocked current-round placements from local UI state
 * so Guest can transmit them cleanly upon confirmation or timeout.
 */
export function extractUnlockedPlacements(
  state: GameState,
  player: 'P1' | 'P2'
): PlacedSlotEntry[] {
  const entries: PlacedSlotEntry[] = [];
  for (const lane of state.lanes) {
    if (state.phase === 'SUDDEN_DEATH_PLACE') {
      const sd = lane.suddenDeathSlot[player];
      if (sd && !sd.locked) {
        entries.push({ lane: lane.index, slot: 'SD', dieId: sd.id });
      }
    } else {
      ([0, 1, 2] as const).forEach((sIdx) => {
        const d = lane.slots[player][sIdx];
        if (d && !d.locked) {
          entries.push({ lane: lane.index, slot: sIdx, dieId: d.id });
        }
      });
    }
  }
  return entries;
}

/**
 * Applies Guest's submitted placements onto Host's authoritative state,
 * validating every move through `placeHandDie` and finalizing via confirm or timeout autofill.
 */
export function applyGuestCommitOnHost(
  authState: GameState,
  placements: PlacedSlotEntry[],
  isTimeout: boolean
): GameState {
  if (!isPlacementPhase(authState.phase)) return authState;
  if (authState.players.P2.confirmed) return authState;

  let working = authState;
  if (working.phase === 'R3_TURN' && !working.players.P2.rerollDone) {
    working = {
      ...working,
      players: {
        ...working.players,
        P2: {
          ...working.players.P2,
          rerollDone: true,
          selectedRerollIds: [],
        },
      },
    };
  }

  for (const entry of placements) {
    working = placeHandDie(
      working,
      'P2',
      entry.dieId,
      entry.lane,
      entry.slot
    );
  }

  if (isTimeout) {
    return applyTimeoutAutoFill(working, 'P2');
  }

  return confirmPlayerTurn(working, 'P2');
}
