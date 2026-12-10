import React from 'react';
import { getLaneDiceForPlayer } from '../engine/gameMachine';
import { evaluateBestHandForLane, TERRAIN_META } from '../engine/terrains';
import {
  DieItem,
  EvaluatedHand,
  HandRank,
  LaneIndex,
  LaneState,
  PlayerId,
  TerrainId,
  TurnPhase,
} from '../engine/types';
import { DieView } from './DieView';

export interface DragOrigin {
  source: 'HAND' | 'BOARD';
  die: DieItem;
  fromLane?: LaneIndex;
  fromSlot?: 0 | 1 | 2 | 'SD';
}

interface LaneCardProps {
  lane: LaneState;
  phase: TurnPhase;
  viewer: PlayerId;
  viewerName: string;
  opponentName: string;
  wasSuddenDeath: boolean;
  canInteract: boolean;
  hasSelectedHandDie: boolean;
  dragOrigin: DragOrigin | null;
  hoverTarget: { lane: LaneIndex; slot?: 0 | 1 | 2 | 'SD' } | null;
  lastAnimatedDieIds: string[];
  showOutcomeBadge: boolean;
  onLaneClick: (laneIndex: LaneIndex) => void;
  onSlotClick: (laneIndex: LaneIndex, slotIndex: 0 | 1 | 2 | 'SD') => void;
  onBoardDiePointerDown: (
    e: React.PointerEvent,
    die: DieItem,
    laneIndex: LaneIndex,
    slotIndex: 0 | 1 | 2 | 'SD'
  ) => void;
}

function renderStars(count: number): string {
  if (count <= 0) return '—';
  return '★'.repeat(Math.min(8, count));
}

export const LaneCard: React.FC<LaneCardProps> = ({
  lane,
  phase,
  viewer,
  viewerName,
  opponentName,
  wasSuddenDeath,
  canInteract,
  hasSelectedHandDie,
  dragOrigin,
  hoverTarget,
  lastAnimatedDieIds,
  showOutcomeBadge,
  onLaneClick,
  onSlotClick,
  onBoardDiePointerDown,
}) => {
  const opponent: PlayerId = viewer === 'P1' ? 'P2' : 'P1';
  const effectiveTerrain: TerrainId = lane.terrainRevealed
    ? lane.terrain
    : 'NORMAL';
  const terrainInfo = TERRAIN_META[effectiveTerrain];

  const isRevealOrEnd =
    phase === 'R1_REVEAL' ||
    phase === 'R2_REVEAL' ||
    phase === 'FINAL_REVEAL' ||
    phase === 'SUDDEN_DEATH_REVEAL' ||
    phase === 'GAME_OVER';

  const viewerDice = getLaneDiceForPlayer(lane, viewer);
  const viewerEval: EvaluatedHand = evaluateBestHandForLane(
    viewerDice,
    effectiveTerrain
  );

  const oppVisibleDice = getLaneDiceForPlayer(lane, opponent, {
    hideOpponentUnlocked: !isRevealOrEnd,
    viewer,
  });
  const oppEval: EvaluatedHand = evaluateBestHandForLane(
    oppVisibleDice,
    effectiveTerrain
  );

  const showSuddenDeathSlots =
    wasSuddenDeath ||
    phase === 'SUDDEN_DEATH_PLACE' ||
    phase === 'SUDDEN_DEATH_REVEAL';

  const isHighCelebration =
    showOutcomeBadge &&
    (viewerEval.rank >= HandRank.FULL_HOUSE ||
      Boolean(viewerEval.thresholdTriggered)) &&
    ((viewer === 'P1' && lane.outcome === 'P1_WIN') ||
      (viewer === 'P2' && lane.outcome === 'P2_WIN'));

  const isLaneHovered = hoverTarget?.lane === lane.index;

  let outcomeBadge: { text: string; style: string } | null = null;
  if (showOutcomeBadge && lane.outcome) {
    if (lane.outcome === 'TIE') {
      outcomeBadge = {
        text: '🤝 平手',
        style: 'bg-slate-700 text-white border-slate-500',
      };
    } else {
      const viewerWon =
        (viewer === 'P1' && lane.outcome === 'P1_WIN') ||
        (viewer === 'P2' && lane.outcome === 'P2_WIN');
      outcomeBadge = viewerWon
        ? {
            text: `🏆 ${viewerName}勝`,
            style:
              viewer === 'P1'
                ? 'bg-indigo-600 text-white border-indigo-400 shadow-[0_4px_14px_rgba(79,70,229,0.4)]'
                : 'bg-rose-500 text-white border-rose-300 shadow-[0_4px_14px_rgba(244,63,94,0.4)]',
          }
        : {
            text: `${opponentName}勝`,
            style:
              opponent === 'P2'
                ? 'bg-rose-500 text-white border-rose-300'
                : 'bg-indigo-600 text-white border-indigo-400',
          };
    }
  }

  const viewerAccentBorder =
    viewer === 'P1' ? 'hover:border-indigo-400' : 'hover:border-rose-400';

  const cardRing = isLaneHovered
    ? viewer === 'P1'
      ? 'ring-4 ring-indigo-500 border-indigo-400 bg-indigo-50/25'
      : 'ring-4 ring-rose-500 border-rose-400 bg-rose-50/25'
    : isHighCelebration
    ? 'ring-4 ring-amber-400 border-amber-300 shadow-[0_6px_24px_rgba(251,191,36,0.25)]'
    : 'border-slate-200/95';

  return (
    <section
      data-drop-lane={lane.index}
      onClick={() => {
        if (canInteract && hasSelectedHandDie) {
          onLaneClick(lane.index);
        }
      }}
      className={`relative flex flex-col justify-between bg-white rounded-2xl sm:rounded-3xl border-2 shadow-[0_3px_14px_rgba(15,23,42,0.05)] p-2.5 sm:p-4 transition-all duration-200 ${cardRing} ${
        canInteract && hasSelectedHandDie
          ? `cursor-pointer ${viewerAccentBorder}`
          : ''
      }`}
    >
      {/* Top: Lane Header + Opponent Zone */}
      <div>
        <div className="flex items-center justify-between gap-1 mb-2">
          <span className="text-sm sm:text-lg font-black text-slate-800 tracking-tight">
            {lane.title}
          </span>
          {outcomeBadge ? (
            <span
              className={`animate-badge-pop px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full text-xs sm:text-sm font-black border ${outcomeBadge.style}`}
            >
              {outcomeBadge.text}
            </span>
          ) : (
            <span className="text-xs sm:text-sm font-bold text-slate-500 truncate">
              {opponentName}
            </span>
          )}
        </div>

        {/* Opponent Hand Eval Bar */}
        <div
          className={`flex items-center justify-between px-2.5 py-1.5 rounded-xl mb-2 text-xs sm:text-sm border ${
            opponent === 'P2'
              ? 'bg-rose-50 border-rose-200/80 text-rose-950'
              : 'bg-indigo-50 border-indigo-200/80 text-indigo-950'
          }`}
        >
          <span className="font-extrabold truncate">{oppEval.detailLabel}</span>
          <span className="font-black text-amber-500 tracking-tighter text-xs sm:text-sm ml-1 shrink-0">
            {renderStars(oppEval.effectiveStars)}
          </span>
        </div>

        {/* Opponent 3 Slots (+ SD Slot) */}
        <div className="flex items-center justify-center gap-1.5 sm:gap-2.5 py-1.5 px-1.5 rounded-2xl bg-slate-50 border border-slate-200/70">
          {([0, 1, 2] as const).map((sIdx) => {
            const rawDie = lane.slots[opponent][sIdx];
            const visibleDie =
              rawDie && (rawDie.locked || isRevealOrEnd) ? rawDie : null;

            return (
              <div
                key={sIdx}
                className="w-8 h-8 sm:w-14 sm:h-14 rounded-lg sm:rounded-2xl border-2 border-dashed border-slate-200 bg-white/80 flex items-center justify-center"
              >
                {visibleDie && (
                  <DieView
                    value={visibleDie.value}
                    theme={opponent}
                    size="md"
                    locked={Boolean(visibleDie.locked)}
                    invalidated={oppEval.invalidDieIds.includes(visibleDie.id)}
                    wildTarget={oppEval.wildResolutions[visibleDie.id]}
                    droppedInSuddenDeath={oppEval.droppedDieIds.includes(
                      visibleDie.id
                    )}
                    chosenInSuddenDeath={
                      oppVisibleDice.length === 6 &&
                      oppEval.chosenDieIds.includes(visibleDie.id)
                    }
                    rolling={lastAnimatedDieIds.includes(visibleDie.id)}
                  />
                )}
              </div>
            );
          })}

          {showSuddenDeathSlots && (
            <div
              className="w-8 h-8 sm:w-14 sm:h-14 rounded-lg sm:rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50/50 flex items-center justify-center"
              title="對手加時破和骰槽"
            >
              {lane.suddenDeathSlot[opponent] &&
                (lane.suddenDeathSlot[opponent]!.locked || isRevealOrEnd) && (
                  <DieView
                    value={lane.suddenDeathSlot[opponent]!.value}
                    theme={opponent}
                    size="md"
                    locked={Boolean(lane.suddenDeathSlot[opponent]!.locked)}
                    invalidated={oppEval.invalidDieIds.includes(
                      lane.suddenDeathSlot[opponent]!.id
                    )}
                    wildTarget={
                      oppEval.wildResolutions[
                        lane.suddenDeathSlot[opponent]!.id
                      ]
                    }
                    droppedInSuddenDeath={oppEval.droppedDieIds.includes(
                      lane.suddenDeathSlot[opponent]!.id
                    )}
                    chosenInSuddenDeath={
                      oppVisibleDice.length === 6 &&
                      oppEval.chosenDieIds.includes(
                        lane.suddenDeathSlot[opponent]!.id
                      )
                    }
                  />
                )}
            </div>
          )}
        </div>
      </div>

      {/* Middle: Public Dice (2 face-up) + Enlarged Terrain Rule Banner */}
      <div className="my-2.5 sm:my-3.5 py-2.5 px-2 sm:px-3 rounded-2xl bg-slate-50 border border-slate-200/90 flex flex-col items-center gap-2">
        {!lane.terrainRevealed ? (
          <div
            className="w-full py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-amber-100 via-purple-100 to-amber-100 border-2 border-purple-300 text-center animate-mystery-glow"
            title="第 1 回合開牌後將揭曉此場地的特殊規則！"
          >
            <div className="text-xs sm:text-base font-black text-purple-900 flex items-center justify-center gap-1">
              <span>✨</span>
              <span>? 神秘特殊地形</span>
            </div>
            <div className="text-[11px] sm:text-xs font-bold text-purple-700 leading-snug mt-0.5">
              R1 開牌後翻開特殊規則
            </div>
          </div>
        ) : (
          <div
            key={lane.terrain}
            className={`w-full py-1.5 px-2.5 rounded-xl border-2 text-center ${
              lane.isMystery ? 'animate-flip-in' : ''
            } ${terrainInfo.badgeStyle}`}
            title={terrainInfo.fullDescription}
          >
            <div className="text-xs sm:text-base font-black flex items-center justify-center gap-1.5 leading-tight">
              <span className="text-sm sm:text-lg">{terrainInfo.icon}</span>
              <span>{terrainInfo.name}</span>
            </div>
            <div className="text-[11px] sm:text-xs font-bold opacity-90 leading-snug mt-0.5">
              {terrainInfo.shortRule}
            </div>
          </div>
        )}

        <div className="flex items-center justify-center gap-2 sm:gap-3 pt-0.5">
          <span className="hidden sm:inline text-xs sm:text-sm font-extrabold text-slate-500">
            公共骰
          </span>
          {lane.publicDice.map((pubDie) => (
            <DieView
              key={pubDie.id}
              value={pubDie.value}
              theme="PUBLIC"
              size="md"
              invalidated={viewerEval.invalidDieIds.includes(pubDie.id)}
              wildTarget={viewerEval.wildResolutions[pubDie.id]}
              droppedInSuddenDeath={viewerEval.droppedDieIds.includes(pubDie.id)}
              chosenInSuddenDeath={
                viewerDice.length === 6 &&
                viewerEval.chosenDieIds.includes(pubDie.id)
              }
            />
          ))}
        </div>
      </div>

      {/* Bottom: Active Player's Private Slots + Enlarged Live Hand Preview */}
      <div>
        <div
          className={`flex items-center justify-center gap-1.5 sm:gap-2.5 py-2 px-1.5 rounded-2xl border-2 transition-colors ${
            viewer === 'P1'
              ? 'bg-indigo-50/60 border-indigo-200/80'
              : 'bg-rose-50/60 border-rose-200/80'
          }`}
        >
          {([0, 1, 2] as const).map((sIdx) => {
            const die = lane.slots[viewer][sIdx];
            const isSlotHovered =
              hoverTarget?.lane === lane.index && hoverTarget?.slot === sIdx;
            const isDraggingThis =
              dragOrigin?.source === 'BOARD' &&
              dragOrigin.fromLane === lane.index &&
              dragOrigin.fromSlot === sIdx;

            const canDropHere =
              phase !== 'SUDDEN_DEATH_PLACE' &&
              canInteract &&
              (!die || !die.locked);

            return (
              <div
                key={sIdx}
                data-drop-lane={lane.index}
                data-drop-slot={sIdx}
                onClick={(e) => {
                  e.stopPropagation();
                  if (canInteract) {
                    onSlotClick(lane.index, sIdx);
                  }
                }}
                className={`w-8 h-8 sm:w-14 sm:h-14 rounded-lg sm:rounded-2xl flex items-center justify-center transition-all ${
                  isSlotHovered && canDropHere
                    ? 'border-2 border-amber-400 bg-amber-50 scale-105'
                    : !die && canDropHere && hasSelectedHandDie
                    ? viewer === 'P1'
                      ? 'border-2 border-dashed border-indigo-500 bg-white cursor-pointer shadow-sm'
                      : 'border-2 border-dashed border-rose-500 bg-white cursor-pointer shadow-sm'
                    : 'border-2 border-dashed border-slate-300 bg-white/90'
                }`}
              >
                {die ? (
                  <DieView
                    value={die.value}
                    theme={viewer}
                    size="md"
                    locked={Boolean(die.locked)}
                    interactive={canInteract && !die.locked}
                    draggingOrigin={isDraggingThis}
                    invalidated={viewerEval.invalidDieIds.includes(die.id)}
                    wildTarget={viewerEval.wildResolutions[die.id]}
                    droppedInSuddenDeath={viewerEval.droppedDieIds.includes(
                      die.id
                    )}
                    chosenInSuddenDeath={
                      viewerDice.length === 6 &&
                      viewerEval.chosenDieIds.includes(die.id)
                    }
                    rolling={lastAnimatedDieIds.includes(die.id)}
                    onPointerDown={(e) => {
                      if (canInteract && !die.locked) {
                        onBoardDiePointerDown(e, die, lane.index, sIdx);
                      }
                    }}
                    title={
                      die.locked
                        ? '已公開鎖定骰（不可移動）'
                        : '點擊退回手牌，或拖曳交換位置'
                    }
                  />
                ) : (
                  canDropHere && (
                    <span className="text-xs font-bold text-slate-300">+</span>
                  )
                )}
              </div>
            );
          })}

          {showSuddenDeathSlots && (
            <div
              data-drop-lane={lane.index}
              data-drop-slot="SD"
              onClick={(e) => {
                e.stopPropagation();
                if (canInteract && phase === 'SUDDEN_DEATH_PLACE') {
                  onSlotClick(lane.index, 'SD');
                }
              }}
              title="破和加時第 10 粒骰槽（6 選 5）"
              className={`w-8 h-8 sm:w-14 sm:h-14 rounded-lg sm:rounded-2xl flex items-center justify-center transition-all ${
                hoverTarget?.lane === lane.index && hoverTarget?.slot === 'SD'
                  ? 'border-2 border-amber-500 bg-amber-100 scale-105'
                  : phase === 'SUDDEN_DEATH_PLACE' && canInteract
                  ? 'border-2 border-dashed border-amber-500 bg-amber-50 cursor-pointer animate-pulse'
                  : 'border-2 border-dashed border-amber-300 bg-amber-50/60'
              }`}
            >
              {lane.suddenDeathSlot[viewer] ? (
                <DieView
                  value={lane.suddenDeathSlot[viewer]!.value}
                  theme={viewer}
                  size="md"
                  locked={Boolean(lane.suddenDeathSlot[viewer]!.locked)}
                  interactive={
                    canInteract && !lane.suddenDeathSlot[viewer]!.locked
                  }
                  draggingOrigin={
                    dragOrigin?.source === 'BOARD' &&
                    dragOrigin.fromLane === lane.index &&
                    dragOrigin.fromSlot === 'SD'
                  }
                  invalidated={viewerEval.invalidDieIds.includes(
                    lane.suddenDeathSlot[viewer]!.id
                  )}
                  wildTarget={
                    viewerEval.wildResolutions[lane.suddenDeathSlot[viewer]!.id]
                  }
                  droppedInSuddenDeath={viewerEval.droppedDieIds.includes(
                    lane.suddenDeathSlot[viewer]!.id
                  )}
                  chosenInSuddenDeath={
                    viewerDice.length === 6 &&
                    viewerEval.chosenDieIds.includes(
                      lane.suddenDeathSlot[viewer]!.id
                    )
                  }
                  onPointerDown={(e) => {
                    const sdDie = lane.suddenDeathSlot[viewer]!;
                    if (canInteract && !sdDie.locked) {
                      onBoardDiePointerDown(e, sdDie, lane.index, 'SD');
                    }
                  }}
                />
              ) : (
                <span className="text-xs sm:text-sm font-black text-amber-600">
                  +1
                </span>
              )}
            </div>
          )}
        </div>

        {/* Enlarged Instant Live Hand Preview Badge */}
        <div
          className={`mt-2 px-3 py-2 rounded-xl border-2 transition-all ${
            viewerEval.thresholdTriggered
              ? 'bg-amber-50 border-amber-400 text-amber-950'
              : viewer === 'P1'
              ? 'bg-indigo-600 text-white border-indigo-700'
              : 'bg-rose-500 text-white border-rose-600'
          }`}
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-xs sm:text-base font-black truncate">
              {viewerEval.detailLabel}
            </span>
            <span
              className={`text-xs sm:text-sm font-black tracking-tighter shrink-0 ${
                viewerEval.thresholdTriggered
                  ? 'text-amber-600'
                  : 'text-amber-300'
              }`}
              title={`目前戰力星級：${viewerEval.effectiveStars} 星`}
            >
              {renderStars(viewerEval.effectiveStars)}
            </span>
          </div>
          {viewerEval.terrainHint && (
            <div
              className={`text-[11px] sm:text-xs font-extrabold mt-0.5 leading-snug truncate ${
                viewerEval.thresholdTriggered
                  ? 'text-amber-800'
                  : 'text-white/95'
              }`}
            >
              {viewerEval.terrainHint}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
