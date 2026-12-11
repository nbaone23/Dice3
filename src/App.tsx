import React, { useCallback, useEffect, useRef, useState } from 'react';
import { soundEngine } from './audio/soundEngine';
import { ActionGuideBanner } from './components/ActionGuideBanner';
import { DieView } from './components/DieView';
import { HandTray } from './components/HandTray';
import { DragOrigin, LaneCard } from './components/LaneCard';
import { OnlineRoomModal } from './components/OnlineRoomModal';
import { PassCurtain } from './components/PassCurtain';
import { RankReferenceDrawer } from './components/RankReferenceDrawer';
import { RerollModal } from './components/RerollModal';
import { StartLobby } from './components/StartLobby';
import { TopBar } from './components/TopBar';
import { computeAIMove } from './engine/ai';
import {
  advanceFromReveal,
  applyTimeoutAutoFill,
  commitR3Reroll,
  confirmPlayerTurn,
  createNewGame,
  dismissPassCurtain,
  getCurrentRoundTag,
  getLaneDiceForPlayer,
  getPlacedCountThisRound,
  getRequiredPlacements,
  getRoundPlacedEntries,
  isPlacementPhase,
  moveOrSwapBoardDie,
  placeHandDie,
  returnBoardDieToHand,
  toggleRerollSelection,
} from './engine/gameMachine';
import { evaluateBestHandForLane } from './engine/terrains';
import {
  DieItem,
  GameMode,
  GameState,
  HandRank,
  LaneIndex,
  PlayerId,
} from './engine/types';
import {
  applyGuestCommitOnHost,
  extractUnlockedPlacements,
  OnlineWireMessage,
  sanitizeStateForGuest,
} from './network/onlineProtocol';
import {
  ConnectionStatus,
  OnlineRole,
  PeerRoomSession,
} from './network/peerSession';

interface ActiveDragState {
  origin: DragOrigin;
  x: number;
  y: number;
}

const DRAG_THRESHOLD_PX = 6;

function getInitialInvitedRoom(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('room') ?? '').trim();
}

export const App: React.FC = () => {
  const initialRoomParam = useRef<string>(getInitialInvitedRoom());

  const [inLobby, setInLobby] = useState<boolean>(true);
  const [tutorialModalOpen, setTutorialModalOpen] = useState<boolean>(false);
  const [onlineModalOpen, setOnlineModalOpen] = useState<boolean>(() =>
    Boolean(initialRoomParam.current)
  );

  // Online Multiplayer Session State
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('IDLE');
  const [onlineRole, setOnlineRole] = useState<OnlineRole | null>(null);
  const [roomCode, setRoomCode] = useState<string>('');
  const [connError, setConnError] = useState<string | undefined>(undefined);
  const [onlineUntimedPref, setOnlineUntimedPref] = useState<boolean>(false);

  const [gameState, setGameState] = useState<GameState>(() =>
    createNewGame({ mode: 'AI_EASY' })
  );
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [refDrawerOpen, setRefDrawerOpen] = useState<boolean>(false);
  const [selectedHandDieId, setSelectedHandDieId] = useState<string | null>(
    null
  );
  const [shownRerollSeq, setShownRerollSeq] = useState<number>(0);

  const [revealChoreo, setRevealChoreo] = useState<{
    key: string;
    revealedOpponentIds: string[];
    activePlacingDieId: string | null;
    mysteryTerrainFlipped: boolean;
    revealedLanes: [boolean, boolean, boolean];
  }>({
    key: '',
    revealedOpponentIds: [],
    activePlacingDieId: null,
    mysteryTerrainFlipped: true,
    revealedLanes: [false, false, false],
  });

  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [hoverTarget, setHoverTarget] = useState<{
    lane: LaneIndex;
    slot?: 0 | 1 | 2 | 'SD';
  } | null>(null);
  const [isHandDropHovered, setIsHandDropHovered] = useState<boolean>(false);

  const pendingDragRef = useRef<{
    origin: DragOrigin;
    startX: number;
    startY: number;
    dragging: boolean;
  } | null>(null);
  const suppressClickRef = useRef<boolean>(false);

  // Refs for fresh state inside async WebRTC callbacks
  const peerSessionRef = useRef<PeerRoomSession | null>(null);
  const gameStateRef = useRef<GameState>(gameState);
  gameStateRef.current = gameState;
  const onlineRoleRef = useRef<OnlineRole | null>(onlineRole);
  onlineRoleRef.current = onlineRole;
  const hostNameRef = useRef<string>('房主 (P1)');
  const untimedPrefRef = useRef<boolean>(onlineUntimedPref);
  untimedPrefRef.current = onlineUntimedPref;

  const sendFullSyncToGuest = useCallback((nextAuth: GameState) => {
    peerSessionRef.current?.send({
      type: 'HOST_FULL_SYNC',
      state: sanitizeStateForGuest(nextAuth),
    });
  }, []);

  const sendMetaToGuest = useCallback((nextAuth: GameState) => {
    peerSessionRef.current?.send({
      type: 'HOST_META_UPDATE',
      p1Confirmed: nextAuth.players.P1.confirmed,
      timerSecondsLeft: nextAuth.timerSecondsLeft,
      timerTotalSeconds: nextAuth.timerTotalSeconds,
      timerPaused: nextAuth.timerPaused,
      untimedMode: nextAuth.untimedMode,
    });
  }, []);

  const updateHostGameState = useCallback(
    (
      updater: (prev: GameState) => GameState,
      syncMode: 'FULL' | 'META' | 'AUTO' | 'NONE' = 'AUTO'
    ) => {
      const prev = gameStateRef.current;
      const next = updater(prev);
      gameStateRef.current = next;
      setGameState(next);

      if (next.mode !== 'ONLINE' || onlineRoleRef.current !== 'HOST') return;

      if (syncMode === 'FULL') {
        sendFullSyncToGuest(next);
      } else if (syncMode === 'META') {
        sendMetaToGuest(next);
      } else if (syncMode === 'AUTO') {
        if (next.phase !== prev.phase || next.rerollSeq !== prev.rerollSeq) {
          sendFullSyncToGuest(next);
        } else if (
          next.players.P1.confirmed !== prev.players.P1.confirmed ||
          next.timerPaused !== prev.timerPaused ||
          next.untimedMode !== prev.untimedMode ||
          next.timerSecondsLeft !== prev.timerSecondsLeft
        ) {
          sendMetaToGuest(next);
        }
      }
    },
    [sendFullSyncToGuest, sendMetaToGuest]
  );

  // Handle incoming PeerJS messages (both Host and Guest)
  const handleOnlineMessage = useCallback(
    (msg: OnlineWireMessage) => {
      const role = onlineRoleRef.current;

      if (role === 'HOST') {
        if (msg.type === 'GUEST_HELLO') {
          soundEngine.playDiceRoll();
          setShownRerollSeq(0);
          const fresh = createNewGame({
            mode: 'ONLINE',
            untimedMode: untimedPrefRef.current,
            p1Name: hostNameRef.current,
            p2Name: msg.guestName || '連線好友 (P2)',
            scoreboard: { p1Wins: 0, p2Wins: 0, draws: 0 },
          });
          gameStateRef.current = fresh;
          setGameState(fresh);
          setOnlineModalOpen(false);
          setInLobby(false);
          sendFullSyncToGuest(fresh);
          return;
        }

        if (msg.type === 'GUEST_R3_REROLL') {
          updateHostGameState((prev) => {
            if (prev.phase !== 'R3_TURN' || prev.players.P2.rerollDone) {
              return prev;
            }
            const withSelection: GameState = {
              ...prev,
              players: {
                ...prev.players,
                P2: {
                  ...prev.players.P2,
                  selectedRerollIds: msg.selectedIds.slice(0, 3),
                },
              },
            };
            return commitR3Reroll(withSelection, 'P2', msg.skip);
          }, 'FULL');
          return;
        }

        if (msg.type === 'GUEST_PLACEMENT_COMMIT') {
          updateHostGameState(
            (prev) =>
              applyGuestCommitOnHost(prev, msg.placements, msg.isTimeout),
            'AUTO'
          );
          return;
        }

        if (msg.type === 'GUEST_UI_ACTION') {
          if (msg.action === 'ADVANCE_REVEAL') {
            updateHostGameState((prev) => advanceFromReveal(prev), 'FULL');
          } else if (msg.action === 'TOGGLE_PAUSE') {
            updateHostGameState(
              (prev) => ({ ...prev, timerPaused: !prev.timerPaused }),
              'META'
            );
          } else if (msg.action === 'TOGGLE_UNTIMED') {
            updateHostGameState(
              (prev) => ({
                ...prev,
                untimedMode: !prev.untimedMode,
                timerPaused: false,
              }),
              'META'
            );
          } else if (msg.action === 'REMATCH') {
            soundEngine.playDiceRoll();
            setShownRerollSeq(0);
            updateHostGameState(
              (prev) =>
                createNewGame({
                  mode: 'ONLINE',
                  untimedMode: prev.untimedMode,
                  p1Name: prev.players.P1.name,
                  p2Name: prev.players.P2.name,
                  scoreboard: prev.scoreboard,
                }),
              'FULL'
            );
          }
          return;
        }
      }

      if (role === 'GUEST') {
        if (msg.type === 'HOST_FULL_SYNC') {
          const prevPhase = gameStateRef.current.phase;
          const prevScoreTotal =
            gameStateRef.current.scoreboard.p1Wins +
            gameStateRef.current.scoreboard.p2Wins +
            gameStateRef.current.scoreboard.draws;
          const nextScoreTotal =
            msg.state.scoreboard.p1Wins +
            msg.state.scoreboard.p2Wins +
            msg.state.scoreboard.draws;

          // If starting a fresh match/rematch where rerollSeq reset to 0, reset shownRerollSeq
          if (msg.state.rerollSeq === 0) {
            setShownRerollSeq(0);
          }

          if (msg.state.phase === 'SUDDEN_DEATH_PLACE' && prevPhase !== 'SUDDEN_DEATH_PLACE') {
            soundEngine.playSuddenDeath();
            window.setTimeout(() => soundEngine.playDiceRoll(), 180);
          } else if (
            msg.state.phase === 'GAME_OVER' &&
            nextScoreTotal > prevScoreTotal &&
            msg.state.matchWinner === 'P2'
          ) {
            soundEngine.playVictory();
          }

          gameStateRef.current = msg.state;
          setGameState(msg.state);
          setOnlineModalOpen(false);
          setInLobby(false);
          // Clear `?room=` query param cleanly once connected
          if (typeof window !== 'undefined' && window.location.search.includes('room=')) {
            window.history.replaceState({}, '', window.location.pathname);
            initialRoomParam.current = '';
          }
          return;
        }

        if (msg.type === 'HOST_META_UPDATE') {
          setGameState((prev) => {
            if (
              !msg.untimedMode &&
              !msg.timerPaused &&
              msg.timerSecondsLeft < prev.timerSecondsLeft &&
              msg.timerSecondsLeft <= 5 &&
              msg.timerSecondsLeft >= 1
            ) {
              soundEngine.playTick(msg.timerSecondsLeft <= 2);
            }
            return {
              ...prev,
              timerSecondsLeft: msg.timerSecondsLeft,
              timerTotalSeconds: msg.timerTotalSeconds,
              timerPaused: msg.timerPaused,
              untimedMode: msg.untimedMode,
              players: {
                ...prev.players,
                P1: {
                  ...prev.players.P1,
                  confirmed: msg.p1Confirmed,
                },
              },
            };
          });
          return;
        }

        if (msg.type === 'HOST_TIMER_EXPIRED') {
          // Immediately submit whatever unlocked dice Guest has placed so far
          const cur = gameStateRef.current;
          if (!cur.players.P2.confirmed && isPlacementPhase(cur.phase)) {
            soundEngine.playPlace();
            const partial = extractUnlockedPlacements(cur, 'P2');
            peerSessionRef.current?.send({
              type: 'GUEST_PLACEMENT_COMMIT',
              placements: partial,
              isTimeout: true,
            });
          }
          return;
        }
      }
    },
    [sendFullSyncToGuest, updateHostGameState]
  );

  // Cleanup peer connection on unmount
  useEffect(() => {
    return () => {
      peerSessionRef.current?.destroy();
    };
  }, []);

  const ensurePeerSession = () => {
    if (!peerSessionRef.current) {
      peerSessionRef.current = new PeerRoomSession({
        onStatusChange: (status, info) => {
          setConnStatus(status);
          if (info?.roomCode) setRoomCode(info.roomCode);
          setConnError(info?.errorMessage);
        },
        onMessage: (msg) => handleOnlineMessage(msg),
      });
    }
    return peerSessionRef.current;
  };

  const handleCreateOnlineRoom = (hostName: string) => {
    hostNameRef.current = hostName;
    setConnError(undefined);
    setOnlineRole('HOST');
    onlineRoleRef.current = 'HOST';
    const session = ensurePeerSession();
    session.startHost();
  };

  const handleJoinOnlineRoom = (code: string, guestName: string) => {
    setConnError(undefined);
    setOnlineRole('GUEST');
    onlineRoleRef.current = 'GUEST';
    const session = ensurePeerSession();
    session.joinRoom(code, guestName);
  };

  const handleCloseOnlineSession = () => {
    peerSessionRef.current?.destroy();
    peerSessionRef.current = null;
    setConnStatus('IDLE');
    setOnlineRole(null);
    onlineRoleRef.current = null;
    setRoomCode('');
    setConnError(undefined);
    setOnlineModalOpen(false);
  };

  // Active bottom viewer ('P1' normally; 'P2' on Guest device in ONLINE mode; activePassPlayer in PASS_AND_PLAY)
  const viewer: PlayerId =
    gameState.mode === 'ONLINE'
      ? onlineRole === 'GUEST'
        ? 'P2'
        : 'P1'
      : gameState.mode === 'PASS_AND_PLAY' && isPlacementPhase(gameState.phase)
      ? gameState.activePassPlayer
      : 'P1';
  const opponent: PlayerId = viewer === 'P1' ? 'P2' : 'P1';
  const viewerState = gameState.players[viewer];
  const opponentState = gameState.players[opponent];

  const viewerRerollRecords = gameState.lastRerollRecords.filter(
    (r) => r.player === viewer
  );
  const rerollModalVisible =
    !inLobby &&
    !gameState.passCurtainOpen &&
    gameState.rerollSeq > shownRerollSeq &&
    viewerRerollRecords.length > 0;

  const handleCloseRerollModal = useCallback(() => {
    setShownRerollSeq(gameState.rerollSeq);
  }, [gameState.rerollSeq]);

  const isOnlineDisconnected =
    gameState.mode === 'ONLINE' && connStatus === 'DISCONNECTED';

  const canInteract =
    !inLobby &&
    !tutorialModalOpen &&
    !rerollModalVisible &&
    !isOnlineDisconnected &&
    isPlacementPhase(gameState.phase) &&
    !viewerState.confirmed &&
    !gameState.passCurtainOpen &&
    !(gameState.phase === 'R3_TURN' && !viewerState.rerollDone);

  useEffect(() => {
    setSelectedHandDieId(null);
  }, [gameState.phase, viewer]);

  // Background AI move scheduler (only for offline AI modes)
  useEffect(() => {
    if (inLobby) return;
    if (gameState.mode === 'PASS_AND_PLAY' || gameState.mode === 'ONLINE') return;
    if (!isPlacementPhase(gameState.phase)) return;
    if (gameState.players.P2.confirmed) return;

    const timer = window.setTimeout(() => {
      setGameState((prev) => {
        if (
          prev.mode === 'PASS_AND_PLAY' ||
          prev.mode === 'ONLINE' ||
          !isPlacementPhase(prev.phase) ||
          prev.players.P2.confirmed
        ) {
          return prev;
        }
        return computeAIMove(prev);
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [inLobby, gameState.mode, gameState.phase, gameState.players.P2.confirmed]);

  // 1-second Countdown Timer effect (in ONLINE mode, ONLY Host runs the authoritative clock!)
  useEffect(() => {
    if (inLobby || tutorialModalOpen || rerollModalVisible || isOnlineDisconnected) {
      return;
    }
    if (gameState.mode === 'ONLINE' && onlineRole !== 'HOST') {
      return;
    }
    if (!isPlacementPhase(gameState.phase)) return;
    if (
      gameState.untimedMode ||
      gameState.timerPaused ||
      gameState.passCurtainOpen
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      if (gameStateRef.current.mode === 'ONLINE') {
        const cur = gameStateRef.current;
        if (
          !isPlacementPhase(cur.phase) ||
          cur.untimedMode ||
          cur.timerPaused
        ) {
          return;
        }

        if (cur.timerSecondsLeft > 1) {
          const nextSec = cur.timerSecondsLeft - 1;
          if (nextSec <= 5) {
            soundEngine.playTick(nextSec <= 2);
          }
          updateHostGameState(
            (prev) => ({ ...prev, timerSecondsLeft: nextSec }),
            'META'
          );
          return;
        }

        // Host timer hit 0 in ONLINE mode!
        soundEngine.playPlace();
        if (!cur.players.P2.confirmed) {
          peerSessionRef.current?.send({ type: 'HOST_TIMER_EXPIRED' });
        }
        updateHostGameState(
          (prev) =>
            prev.players.P1.confirmed ? prev : applyTimeoutAutoFill(prev, 'P1'),
          'AUTO'
        );
        // 650ms safety fallback if Guest hasn't sent partial placements yet
        window.setTimeout(() => {
          const afterWait = gameStateRef.current;
          if (
            afterWait.mode === 'ONLINE' &&
            isPlacementPhase(afterWait.phase) &&
            !afterWait.players.P2.confirmed
          ) {
            updateHostGameState(
              (prev) => applyTimeoutAutoFill(prev, 'P2'),
              'FULL'
            );
          }
        }, 650);
        return;
      }

      // Offline timer tick
      setGameState((prev) => {
        if (
          !isPlacementPhase(prev.phase) ||
          prev.untimedMode ||
          prev.timerPaused ||
          prev.passCurtainOpen
        ) {
          return prev;
        }

        if (prev.timerSecondsLeft > 1) {
          const nextSec = prev.timerSecondsLeft - 1;
          if (nextSec <= 5) {
            soundEngine.playTick(nextSec <= 2);
          }
          return {
            ...prev,
            timerSecondsLeft: nextSec,
          };
        }

        soundEngine.playPlace();
        const activeP: PlayerId =
          prev.mode === 'PASS_AND_PLAY' ? prev.activePassPlayer : 'P1';
        let next = prev;
        if (prev.mode !== 'PASS_AND_PLAY' && !next.players.P2.confirmed) {
          next = computeAIMove(next);
        }
        next = applyTimeoutAutoFill(next, activeP);
        return next;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [
    inLobby,
    tutorialModalOpen,
    rerollModalVisible,
    isOnlineDisconnected,
    onlineRole,
    gameState.mode,
    gameState.phase,
    gameState.untimedMode,
    gameState.timerPaused,
    gameState.passCurtainOpen,
    updateHostGameState,
  ]);

  const isRevealPhase =
    gameState.phase === 'R1_REVEAL' ||
    gameState.phase === 'R2_REVEAL' ||
    gameState.phase === 'FINAL_REVEAL' ||
    gameState.phase === 'SUDDEN_DEATH_REVEAL';

  const currentRevealKey = `${gameState.lanes[0].publicDice[0].id}:${gameState.phase}:${viewer}`;
  const isChoreoSynced = revealChoreo.key === currentRevealKey;

  const effectiveRevealedOpponentIds: string[] | undefined = isRevealPhase
    ? isChoreoSynced
      ? revealChoreo.revealedOpponentIds
      : []
    : undefined;

  const effectiveActivePlacingDieId: string | null =
    isRevealPhase && isChoreoSynced ? revealChoreo.activePlacingDieId : null;

  const effectiveMysteryFlipped: boolean =
    gameState.phase === 'R1_REVEAL'
      ? isChoreoSynced
        ? revealChoreo.mysteryTerrainFlipped
        : false
      : true;

  const effectiveRevealedLanes: [boolean, boolean, boolean] =
    gameState.phase === 'GAME_OVER'
      ? [true, true, true]
      : gameState.phase === 'FINAL_REVEAL' ||
        gameState.phase === 'SUDDEN_DEATH_REVEAL'
      ? isChoreoSynced
        ? revealChoreo.revealedLanes
        : [false, false, false]
      : [false, false, false];

  // Reveal choreography from each player's own perspective (both Host & Guest animate opponent's newly played dice landing one by one!)
  useEffect(() => {
    if (inLobby) return;
    if (!isRevealPhase) return;

    const timers: number[] = [];
    const phaseAtStart = gameStateRef.current.phase;
    const lanesAtStart = gameStateRef.current.lanes;
    const isAuthoritativeAdvancer =
      gameStateRef.current.mode !== 'ONLINE' || onlineRole === 'HOST';

    setRevealChoreo({
      key: currentRevealKey,
      revealedOpponentIds: [],
      activePlacingDieId: null,
      mysteryTerrainFlipped: phaseAtStart !== 'R1_REVEAL',
      revealedLanes: [false, false, false],
    });

    const roundTag = getCurrentRoundTag(phaseAtStart);
    const oppEntries = getRoundPlacedEntries(lanesAtStart, opponent, roundTag);

    const firstDropMs = phaseAtStart === 'FINAL_REVEAL' ? 220 : 260;
    const dropStepMs = phaseAtStart === 'FINAL_REVEAL' ? 340 : 460;

    oppEntries.forEach((entry, idx) => {
      const dropAt = firstDropMs + idx * dropStepMs;
      timers.push(
        window.setTimeout(() => {
          soundEngine.playPlace();
          setRevealChoreo((prev) =>
            prev.key !== currentRevealKey
              ? prev
              : {
                  ...prev,
                  revealedOpponentIds: [...prev.revealedOpponentIds, entry.die.id],
                  activePlacingDieId: entry.die.id,
                }
          );
        }, dropAt)
      );
    });

    const lastDropMs =
      oppEntries.length > 0
        ? firstDropMs + (oppEntries.length - 1) * dropStepMs
        : 200;

    // Clear active landing highlight once the last die finishes its drop-in bounce
    timers.push(
      window.setTimeout(() => {
        setRevealChoreo((prev) =>
          prev.key !== currentRevealKey
            ? prev
            : { ...prev, activePlacingDieId: null }
        );
      }, lastDropMs + 480)
    );

    if (phaseAtStart === 'R1_REVEAL') {
      const flipAt = lastDropMs + 520;
      timers.push(
        window.setTimeout(() => {
          soundEngine.playTerrainReveal();
          setRevealChoreo((prev) =>
            prev.key !== currentRevealKey
              ? prev
              : { ...prev, mysteryTerrainFlipped: true }
          );
        }, flipAt)
      );

      if (isAuthoritativeAdvancer) {
        timers.push(
          window.setTimeout(() => {
            const cur = gameStateRef.current;
            if (cur.phase !== 'R1_REVEAL' || cur.untimedMode || cur.timerPaused) {
              return;
            }
            if (cur.mode === 'ONLINE') {
              updateHostGameState(
                (prev) =>
                  prev.phase === 'R1_REVEAL' ? advanceFromReveal(prev) : prev,
                'FULL'
              );
            } else {
              setGameState((prev) =>
                prev.phase === 'R1_REVEAL' ? advanceFromReveal(prev) : prev
              );
            }
          }, flipAt + 5200)
        );
      }
    } else if (phaseAtStart === 'R2_REVEAL') {
      if (isAuthoritativeAdvancer) {
        timers.push(
          window.setTimeout(() => {
            const cur = gameStateRef.current;
            if (cur.phase !== 'R2_REVEAL' || cur.untimedMode || cur.timerPaused) {
              return;
            }
            if (cur.mode === 'ONLINE') {
              updateHostGameState(
                (prev) =>
                  prev.phase === 'R2_REVEAL' ? advanceFromReveal(prev) : prev,
                'FULL'
              );
            } else {
              setGameState((prev) =>
                prev.phase === 'R2_REVEAL' ? advanceFromReveal(prev) : prev
              );
            }
          }, lastDropMs + 4800)
        );
      }
    } else if (
      phaseAtStart === 'FINAL_REVEAL' ||
      phaseAtStart === 'SUDDEN_DEATH_REVEAL'
    ) {
      const outcomeStartMs = lastDropMs + 540;
      const laneStepMs = 540;

      ([0, 1, 2] as LaneIndex[]).forEach((lIdx, step) => {
        timers.push(
          window.setTimeout(() => {
            setRevealChoreo((prev) => {
              if (prev.key !== currentRevealKey) return prev;
              const copy = [...prev.revealedLanes] as [boolean, boolean, boolean];
              copy[lIdx] = true;
              return { ...prev, revealedLanes: copy };
            });

            const lane = lanesAtStart[lIdx];
            const p1Eval = evaluateBestHandForLane(
              getLaneDiceForPlayer(lane, 'P1'),
              lane.terrain
            );
            const p2Eval = evaluateBestHandForLane(
              getLaneDiceForPlayer(lane, 'P2'),
              lane.terrain
            );
            if (
              p1Eval.rank >= HandRank.FULL_HOUSE ||
              p2Eval.rank >= HandRank.FULL_HOUSE ||
              p1Eval.thresholdTriggered ||
              p2Eval.thresholdTriggered
            ) {
              soundEngine.playHighHandSparkle();
            } else {
              soundEngine.playRevealFlip();
            }
          }, outcomeStartMs + step * laneStepMs)
        );
      });

      if (isAuthoritativeAdvancer) {
        timers.push(
          window.setTimeout(() => {
            const runAdvance = (prev: GameState): GameState => {
              if (
                prev.phase !== 'FINAL_REVEAL' &&
                prev.phase !== 'SUDDEN_DEATH_REVEAL'
              ) {
                return prev;
              }
              const next = advanceFromReveal(prev);
              if (next.phase === 'SUDDEN_DEATH_PLACE') {
                soundEngine.playSuddenDeath();
                window.setTimeout(() => soundEngine.playDiceRoll(), 180);
              } else if (next.phase === 'GAME_OVER') {
                if (
                  next.matchWinner === 'P1' ||
                  (next.mode === 'PASS_AND_PLAY' && next.matchWinner === 'P2')
                ) {
                  soundEngine.playVictory();
                }
              }
              return next;
            };

            if (gameStateRef.current.mode === 'ONLINE') {
              updateHostGameState(runAdvance, 'FULL');
            } else {
              setGameState(runAdvance);
            }
          }, outcomeStartMs + 2 * laneStepMs + 1600)
        );
      }
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [
    inLobby,
    isRevealPhase,
    currentRevealKey,
    opponent,
    onlineRole,
    updateHostGameState,
  ]);

  // Unified Pointer Drag & Drop
  const detectDropTarget = useCallback((clientX: number, clientY: number) => {
    const el = document.elementFromPoint(clientX, clientY);
    if (!el) {
      return { slotTarget: null, onHand: false };
    }

    const handContainer = el.closest('[data-drop-hand="true"]');
    if (handContainer) {
      return { slotTarget: null, onHand: true };
    }

    const slotEl = el.closest('[data-drop-slot]') as HTMLElement | null;
    if (slotEl) {
      const laneAttr = Number(slotEl.getAttribute('data-drop-lane')) as LaneIndex;
      const rawSlot = slotEl.getAttribute('data-drop-slot');
      const parsedSlot: 0 | 1 | 2 | 'SD' =
        rawSlot === 'SD' ? 'SD' : (Number(rawSlot) as 0 | 1 | 2);
      return {
        slotTarget: { lane: laneAttr, slot: parsedSlot },
        onHand: false,
      };
    }

    const laneEl = el.closest('[data-drop-lane]') as HTMLElement | null;
    if (laneEl) {
      const laneAttr = Number(laneEl.getAttribute('data-drop-lane')) as LaneIndex;
      return {
        slotTarget: { lane: laneAttr },
        onHand: false,
      };
    }

    return { slotTarget: null, onHand: false };
  }, []);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending) return;

      const dist = Math.hypot(
        e.clientX - pending.startX,
        e.clientY - pending.startY
      );
      if (!pending.dragging && dist >= DRAG_THRESHOLD_PX) {
        pending.dragging = true;
      }

      if (pending.dragging) {
        setActiveDrag({
          origin: pending.origin,
          x: e.clientX,
          y: e.clientY,
        });
        const hit = detectDropTarget(e.clientX, e.clientY);
        setHoverTarget(hit.slotTarget);
        setIsHandDropHovered(
          hit.onHand && pending.origin.source === 'BOARD'
        );
      }
    };

    const handlePointerUp = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      pendingDragRef.current = null;

      if (!pending || !pending.dragging) {
        setActiveDrag(null);
        setHoverTarget(null);
        setIsHandDropHovered(false);
        return;
      }

      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);

      const hit = detectDropTarget(e.clientX, e.clientY);
      const { origin } = pending;

      setGameState((prev) => {
        const curViewer: PlayerId =
          prev.mode === 'ONLINE'
            ? onlineRoleRef.current === 'GUEST'
              ? 'P2'
              : 'P1'
            : prev.mode === 'PASS_AND_PLAY' && isPlacementPhase(prev.phase)
            ? prev.activePassPlayer
            : 'P1';

        let next = prev;
        if (origin.source === 'HAND' && hit.slotTarget) {
          const targetSlot =
            prev.phase === 'SUDDEN_DEATH_PLACE'
              ? 'SD'
              : hit.slotTarget.slot;
          next = placeHandDie(
            prev,
            curViewer,
            origin.die.id,
            hit.slotTarget.lane,
            targetSlot
          );
          if (next !== prev) {
            soundEngine.playPlace();
            setSelectedHandDieId(null);
          }
        } else if (origin.source === 'BOARD') {
          if (hit.slotTarget) {
            const targetSlot =
              prev.phase === 'SUDDEN_DEATH_PLACE'
                ? 'SD'
                : hit.slotTarget.slot;
            next = moveOrSwapBoardDie(
              prev,
              curViewer,
              origin.fromLane!,
              origin.fromSlot!,
              hit.slotTarget.lane,
              targetSlot
            );
            if (next !== prev) {
              soundEngine.playPlace();
            }
          } else if (hit.onHand) {
            next = returnBoardDieToHand(
              prev,
              curViewer,
              origin.fromLane!,
              origin.fromSlot!
            );
            if (next !== prev) {
              soundEngine.playReturn();
            }
          }
        }

        gameStateRef.current = next;
        return next;
      });

      setActiveDrag(null);
      setHoverTarget(null);
      setIsHandDropHovered(false);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [detectDropTarget]);

  const handleStartFromLobby = (mode: GameMode, untimedMode: boolean) => {
    if (mode === 'ONLINE') {
      setOnlineUntimedPref(untimedMode);
      setOnlineModalOpen(true);
      return;
    }
    handleCloseOnlineSession();
    soundEngine.playDiceRoll();
    setShownRerollSeq(0);
    setGameState(
      createNewGame({
        mode,
        untimedMode,
        scoreboard: { p1Wins: 0, p2Wins: 0, draws: 0 },
      })
    );
    setInLobby(false);
  };

  const handleHandDiePointerDown = (e: React.PointerEvent, die: DieItem) => {
    if (!canInteract) return;
    pendingDragRef.current = {
      origin: { source: 'HAND', die },
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  const handleBoardDiePointerDown = (
    e: React.PointerEvent,
    die: DieItem,
    laneIndex: LaneIndex,
    slotIndex: 0 | 1 | 2 | 'SD'
  ) => {
    if (!canInteract || die.locked) return;
    e.stopPropagation();
    pendingDragRef.current = {
      origin: {
        source: 'BOARD',
        die,
        fromLane: laneIndex,
        fromSlot: slotIndex,
      },
      startX: e.clientX,
      startY: e.clientY,
      dragging: false,
    };
  };

  const handleSelectHandDie = (dieId: string) => {
    if (suppressClickRef.current) return;
    setSelectedHandDieId((prev) => (prev === dieId ? null : dieId));
  };

  const handleLaneClick = (laneIndex: LaneIndex) => {
    if (suppressClickRef.current || !canInteract) return;
    const dieIdToPlace =
      selectedHandDieId ??
      (gameState.phase === 'SUDDEN_DEATH_PLACE' && viewerState.hand.length === 1
        ? viewerState.hand[0].id
        : null);
    if (!dieIdToPlace) return;

    setGameState((prev) => {
      const next = placeHandDie(
        prev,
        viewer,
        dieIdToPlace,
        laneIndex,
        prev.phase === 'SUDDEN_DEATH_PLACE' ? 'SD' : undefined
      );
      if (next !== prev) {
        soundEngine.playPlace();
        setSelectedHandDieId(null);
      }
      gameStateRef.current = next;
      return next;
    });
  };

  const handleSlotClick = (
    laneIndex: LaneIndex,
    slotIndex: 0 | 1 | 2 | 'SD'
  ) => {
    if (suppressClickRef.current || !canInteract) return;

    const lane = gameState.lanes[laneIndex];
    const existing =
      slotIndex === 'SD'
        ? lane.suddenDeathSlot[viewer]
        : lane.slots[viewer][slotIndex];

    if (existing && existing.locked) {
      soundEngine.playLockedBump();
      return;
    }

    const effectiveHandDieId =
      selectedHandDieId ??
      (gameState.phase === 'SUDDEN_DEATH_PLACE' &&
      slotIndex === 'SD' &&
      !existing &&
      viewerState.hand.length === 1
        ? viewerState.hand[0].id
        : null);

    if (effectiveHandDieId) {
      setGameState((prev) => {
        const next = placeHandDie(
          prev,
          viewer,
          effectiveHandDieId,
          laneIndex,
          slotIndex
        );
        if (next !== prev) {
          soundEngine.playPlace();
          setSelectedHandDieId(null);
        }
        gameStateRef.current = next;
        return next;
      });
      return;
    }

    if (existing && !existing.locked) {
      setGameState((prev) => {
        const next = returnBoardDieToHand(prev, viewer, laneIndex, slotIndex);
        if (next !== prev) {
          soundEngine.playReturn();
        }
        gameStateRef.current = next;
        return next;
      });
    }
  };

  const handleToggleRerollDie = (dieId: string) => {
    if (suppressClickRef.current) return;
    setGameState((prev) => {
      const next = toggleRerollSelection(prev, viewer, dieId);
      gameStateRef.current = next;
      return next;
    });
  };

  const handleCommitReroll = (skip: boolean) => {
    if (!skip) {
      soundEngine.playDiceRoll();
    } else {
      soundEngine.playPlace();
    }

    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        updateHostGameState(
          (prev) => commitR3Reroll(prev, 'P1', skip),
          'META'
        );
      } else {
        // Guest requests authoritative R3 reroll from Host
        peerSessionRef.current?.send({
          type: 'GUEST_R3_REROLL',
          selectedIds: viewerState.selectedRerollIds,
          skip,
        });
      }
      return;
    }

    setGameState((prev) => commitR3Reroll(prev, viewer, skip));
  };

  const handleConfirmTurn = () => {
    soundEngine.playPlace();
    setSelectedHandDieId(null);

    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        updateHostGameState((prev) => confirmPlayerTurn(prev, 'P1'), 'AUTO');
      } else {
        // Guest locks local UI immediately and sends placements to Host
        const placements = extractUnlockedPlacements(gameStateRef.current, 'P2');
        setGameState((prev) => {
          const next: GameState = {
            ...prev,
            players: {
              ...prev.players,
              P2: {
                ...prev.players.P2,
                confirmed: true,
              },
            },
          };
          gameStateRef.current = next;
          return next;
        });
        peerSessionRef.current?.send({
          type: 'GUEST_PLACEMENT_COMMIT',
          placements,
          isTimeout: false,
        });
      }
      return;
    }

    setGameState((prev) => {
      let next = prev;
      if (prev.mode !== 'PASS_AND_PLAY' && !next.players.P2.confirmed) {
        next = computeAIMove(next);
      }
      return confirmPlayerTurn(next, viewer);
    });
  };

  const handleAdvanceReveal = () => {
    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        updateHostGameState((prev) => advanceFromReveal(prev), 'FULL');
      } else {
        peerSessionRef.current?.send({
          type: 'GUEST_UI_ACTION',
          action: 'ADVANCE_REVEAL',
        });
      }
      return;
    }
    setGameState((prev) => advanceFromReveal(prev));
  };

  const handleTogglePause = () => {
    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        updateHostGameState(
          (prev) => ({ ...prev, timerPaused: !prev.timerPaused }),
          'META'
        );
      } else {
        peerSessionRef.current?.send({
          type: 'GUEST_UI_ACTION',
          action: 'TOGGLE_PAUSE',
        });
      }
      return;
    }
    setGameState((prev) => ({ ...prev, timerPaused: !prev.timerPaused }));
  };

  const handleToggleUntimed = () => {
    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        updateHostGameState(
          (prev) => ({
            ...prev,
            untimedMode: !prev.untimedMode,
            timerPaused: false,
          }),
          'META'
        );
      } else {
        peerSessionRef.current?.send({
          type: 'GUEST_UI_ACTION',
          action: 'TOGGLE_UNTIMED',
        });
      }
      return;
    }
    setGameState((prev) => ({
      ...prev,
      untimedMode: !prev.untimedMode,
      timerPaused: false,
    }));
  };

  const handleChangeMode = (newMode: GameMode) => {
    handleCloseOnlineSession();
    setShownRerollSeq(0);
    setGameState((prev) =>
      createNewGame({
        mode: newMode,
        untimedMode: prev.untimedMode,
        scoreboard: { p1Wins: 0, p2Wins: 0, draws: 0 },
      })
    );
  };

  const handleRestart = () => {
    if (gameState.mode === 'ONLINE') {
      if (onlineRole === 'HOST') {
        soundEngine.playDiceRoll();
        setShownRerollSeq(0);
        updateHostGameState(
          (prev) =>
            createNewGame({
              mode: 'ONLINE',
              untimedMode: prev.untimedMode,
              p1Name: prev.players.P1.name,
              p2Name: prev.players.P2.name,
              scoreboard: prev.scoreboard,
            }),
          'FULL'
        );
      } else {
        peerSessionRef.current?.send({
          type: 'GUEST_UI_ACTION',
          action: 'REMATCH',
        });
      }
      return;
    }

    soundEngine.playDiceRoll();
    setShownRerollSeq(0);
    setGameState((prev) =>
      createNewGame({
        mode: prev.mode,
        untimedMode: prev.untimedMode,
        scoreboard: prev.scoreboard,
      })
    );
  };

  const handleBackToLobby = () => {
    handleCloseOnlineSession();
    setInLobby(true);
  };

  const handleToggleMute = () => {
    const nextMute = !muted;
    soundEngine.setMuted(nextMute);
    setMuted(nextMute);
  };

  // 0. Opening Title + 3-Card Tutorial + Mode Picker Lobby
  if (inLobby) {
    return (
      <>
        <StartLobby
          defaultUntimed={gameState.untimedMode}
          onStartGame={handleStartFromLobby}
          onOpenOnlineRoom={(u) => {
            setOnlineUntimedPref(u);
            setOnlineModalOpen(true);
          }}
        />
        {onlineModalOpen && (
          <OnlineRoomModal
            status={connStatus}
            role={onlineRole}
            roomCode={roomCode}
            errorMessage={connError}
            initialJoinCode={initialRoomParam.current}
            untimedMode={onlineUntimedPref}
            onToggleUntimed={setOnlineUntimedPref}
            onCreateRoom={handleCreateOnlineRoom}
            onJoinRoom={handleJoinOnlineRoom}
            onCancel={handleCloseOnlineSession}
          />
        )}
      </>
    );
  }

  const placedCount = getPlacedCountThisRound(gameState, viewer);
  const requiredCount = getRequiredPlacements(gameState.phase);
  const effectiveSelectedForHint =
    Boolean(selectedHandDieId) ||
    (gameState.phase === 'SUDDEN_DEATH_PLACE' && viewerState.hand.length === 1);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* 1. Top Status & Timer Bar */}
      <TopBar
        mode={gameState.mode}
        phase={gameState.phase}
        timerSecondsLeft={gameState.timerSecondsLeft}
        timerTotalSeconds={gameState.timerTotalSeconds}
        timerPaused={gameState.timerPaused}
        untimedMode={gameState.untimedMode}
        muted={muted}
        scoreboard={gameState.scoreboard}
        p1Label={gameState.players.P1.name}
        p2Label={gameState.players.P2.name}
        onlineRoomCode={roomCode}
        onChangeMode={handleChangeMode}
        onTogglePause={handleTogglePause}
        onToggleUntimed={handleToggleUntimed}
        onToggleMute={handleToggleMute}
        onOpenTutorial={() => setTutorialModalOpen(true)}
        onOpenLobby={handleBackToLobby}
        onOpenReference={() => setRefDrawerOpen(true)}
        onRestart={handleRestart}
      />

      {/* 2. Centered Battlefield Stage + Tight Hand Proximity + Compact Right Reference */}
      <main className="w-full max-w-[1380px] mx-auto px-2.5 sm:px-5 py-3 sm:py-4 flex justify-center items-start gap-4">
        <div className="flex-1 max-w-5xl w-full flex flex-col gap-3">
          {/* Online Disconnect Banner if opponent dropped */}
          {isOnlineDisconnected && (
            <div className="w-full rounded-2xl px-4 py-3 bg-rose-600 text-white shadow-md flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm sm:text-base font-black">
                ⚠️ {connError ?? '好友已離開房間或網絡連線中斷'}
              </span>
              <button
                type="button"
                onClick={handleBackToLobby}
                className="px-4 py-1.5 rounded-xl bg-white text-rose-700 font-black text-xs sm:text-sm cursor-pointer"
              >
                返回主選單重新開房
              </button>
            </div>
          )}

          {/* Prominent Eye-Level "What To Do Right Now" Command Banner */}
          <ActionGuideBanner
            phase={gameState.phase}
            viewer={viewer}
            viewerName={viewerState.name}
            rerollDone={viewerState.rerollDone}
            selectedRerollCount={viewerState.selectedRerollIds.length}
            placedCount={placedCount}
            requiredCount={requiredCount}
            hasSelectedHandDie={effectiveSelectedForHint}
            matchWinner={gameState.matchWinner}
            p1Name={gameState.players.P1.name}
            p2Name={gameState.players.P2.name}
            opponentName={opponentState.name}
            lanes={gameState.lanes}
            revealedOpponentDieIds={effectiveRevealedOpponentIds}
            mysteryTerrainFlipped={effectiveMysteryFlipped}
          />

          {/* 3 Centered Large Battlefield Lanes */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {gameState.lanes.map((lane, idx) => (
              <LaneCard
                key={lane.index}
                lane={lane}
                phase={gameState.phase}
                viewer={viewer}
                viewerName={viewerState.name}
                opponentName={opponentState.name}
                wasSuddenDeath={gameState.wasSuddenDeath}
                canInteract={canInteract}
                hasSelectedHandDie={effectiveSelectedForHint}
                dragOrigin={activeDrag?.origin ?? null}
                hoverTarget={hoverTarget}
                lastAnimatedDieIds={gameState.lastAnimatedDieIds}
                showOutcomeBadge={effectiveRevealedLanes[idx]}
                revealedOpponentDieIds={effectiveRevealedOpponentIds}
                activePlacingDieId={effectiveActivePlacingDieId}
                mysteryTerrainFlipped={effectiveMysteryFlipped}
                onLaneClick={handleLaneClick}
                onSlotClick={handleSlotClick}
                onBoardDiePointerDown={handleBoardDiePointerDown}
              />
            ))}
          </div>

          {/* Enlarged Hand Tray Docked Right Below the 3 Battlefields */}
          <HandTray
            phase={gameState.phase}
            viewer={viewer}
            viewerState={viewerState}
            opponentName={opponentState.name}
            opponentConfirmed={opponentState.confirmed}
            placedCount={placedCount}
            requiredCount={requiredCount}
            selectedHandDieId={selectedHandDieId}
            dragOrigin={activeDrag?.origin ?? null}
            isHandDropHovered={isHandDropHovered}
            lastAnimatedDieIds={gameState.lastAnimatedDieIds}
            lastRerollRecords={gameState.lastRerollRecords}
            matchWinner={gameState.matchWinner}
            p1Name={gameState.players.P1.name}
            p2Name={gameState.players.P2.name}
            wasSuddenDeath={gameState.wasSuddenDeath}
            lanes={gameState.lanes}
            mysteryTerrainFlipped={effectiveMysteryFlipped}
            onSelectHandDie={handleSelectHandDie}
            onHandDiePointerDown={handleHandDiePointerDown}
            onToggleRerollDie={handleToggleRerollDie}
            onCommitReroll={handleCommitReroll}
            onConfirmTurn={handleConfirmTurn}
            onAdvanceReveal={handleAdvanceReveal}
            onRestart={handleRestart}
          />
        </div>

        {/* Compact Right Rank Reference Sidebar */}
        <RankReferenceDrawer
          openMobile={refDrawerOpen}
          onCloseMobile={() => setRefDrawerOpen(false)}
          lanes={gameState.lanes}
        />
      </main>

      {/* Mid-Game Reusable Quick Tutorial Modal */}
      {tutorialModalOpen && (
        <StartLobby
          defaultUntimed={gameState.untimedMode}
          onStartGame={(m, u) => {
            setTutorialModalOpen(false);
            handleStartFromLobby(m, u);
          }}
          asModal
          onCloseModal={() => setTutorialModalOpen(false)}
        />
      )}

      {/* Center Enlarged Reroll Animation & Old -> New Value Comparison Modal */}
      {rerollModalVisible && (
        <RerollModal
          records={viewerRerollRecords}
          theme={viewer}
          isSuddenDeathReroll={gameState.phase === 'SUDDEN_DEATH_PLACE'}
          onClose={handleCloseRerollModal}
        />
      )}

      {/* Pass & Play Anti-Peek Privacy Curtain */}
      {gameState.mode === 'PASS_AND_PLAY' && gameState.passCurtainOpen && (
        <PassCurtain
          nextPlayer={gameState.activePassPlayer}
          nextPlayerName={gameState.players[gameState.activePassPlayer].name}
          phase={gameState.phase}
          onContinue={() =>
            setGameState((prev) => dismissPassCurtain(prev))
          }
        />
      )}

      {/* Floating Pointer-Drag Ghost Overlay */}
      {activeDrag && (
        <div
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 scale-110 drop-shadow-xl"
          style={{ left: activeDrag.x, top: activeDrag.y }}
        >
          <DieView
            value={activeDrag.origin.die.value}
            theme={viewer}
            size="lg"
          />
        </div>
      )}
    </div>
  );
};

export default App;
