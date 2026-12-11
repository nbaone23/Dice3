import React from 'react';
import {
  getCurrentRoundTag,
  getRoundPlacedEntries,
} from '../engine/gameMachine';
import { TERRAIN_META } from '../engine/terrains';
import { LaneIndex, LaneState, PlayerId, TurnPhase } from '../engine/types';
import { DieView } from './DieView';

interface ActionGuideBannerProps {
  phase: TurnPhase;
  viewer: PlayerId;
  viewerName: string;
  rerollDone: boolean;
  selectedRerollCount: number;
  placedCount: number;
  requiredCount: number;
  hasSelectedHandDie: boolean;
  matchWinner: 'P1' | 'P2' | 'DRAW' | null;
  p1Name?: string;
  p2Name?: string;
  opponentName: string;
  lanes: [LaneState, LaneState, LaneState];
  revealedOpponentDieIds?: string[];
  mysteryTerrainFlipped?: boolean;
}

const SHORT_LANE_LABELS: Record<LaneIndex, string> = {
  0: '左路',
  1: '中路',
  2: '右路',
};

export const ActionGuideBanner: React.FC<ActionGuideBannerProps> = ({
  phase,
  viewer,
  viewerName,
  rerollDone,
  selectedRerollCount,
  placedCount,
  requiredCount,
  hasSelectedHandDie,
  matchWinner,
  p1Name = '玩家 1',
  p2Name,
  opponentName,
  lanes,
  revealedOpponentDieIds,
  mysteryTerrainFlipped = true,
}) => {
  const opponent: PlayerId = viewer === 'P1' ? 'P2' : 'P1';
  const mysteryLane = lanes.find((l) => l.isMystery);

  // 1. Game Over state
  if (phase === 'GAME_OVER') {
    const p1Wins = lanes.filter((l) => l.outcome === 'P1_WIN').length;
    const p2Wins = lanes.filter((l) => l.outcome === 'P2_WIN').length;
    const resolvedP2 = p2Name ?? (opponentName === '玩家 1' ? '玩家 2' : opponentName);
    const winnerText =
      matchWinner === 'P1'
        ? `🏆 恭喜 ${p1Name} 奪得勝利！（贏 ${p1Wins} 線 vs ${p2Wins} 線）`
        : matchWinner === 'P2'
        ? `🏆 ${resolvedP2} 獲勝！（贏 ${p2Wins} 線 vs ${p1Wins} 線）`
        : '🤝 三線勢均力敵，本局正式和局！';

    return (
      <div className="w-full rounded-2xl px-4 py-3 bg-gradient-to-r from-slate-800 to-slate-900 text-white shadow-md flex items-center justify-between gap-3">
        <div>
          <div className="text-base sm:text-xl font-black">{winnerText}</div>
          <div className="text-xs sm:text-sm text-slate-300 font-medium mt-0.5">
            標有「新」字即為對手尾輪放出嘅骰仔；按底部「🎲 再戰一局」可立即重開
          </div>
        </div>
      </div>
    );
  }

  // 2. Reveal phases (with live opponent placement chips from viewer's perspective!)
  if (
    phase === 'R1_REVEAL' ||
    phase === 'R2_REVEAL' ||
    phase === 'FINAL_REVEAL' ||
    phase === 'SUDDEN_DEATH_REVEAL'
  ) {
    const roundTag = getCurrentRoundTag(phase);
    const allOppNew = getRoundPlacedEntries(lanes, opponent, roundTag);
    const shownOppNew =
      revealedOpponentDieIds !== undefined
        ? allOppNew.filter((e) => revealedOpponentDieIds.includes(e.die.id))
        : allOppNew;
    const stillPlacing = shownOppNew.length < allOppNew.length;

    // Group shown opponent dice by lane (Left -> Center -> Right)
    const groupedByLane = ([0, 1, 2] as LaneIndex[])
      .map((lIdx) => ({
        laneIndex: lIdx,
        label: SHORT_LANE_LABELS[lIdx],
        dice: shownOppNew.filter((e) => e.laneIndex === lIdx).map((e) => e.die),
      }))
      .filter((g) => g.dice.length > 0);

    const oppMovesChipStrip = (
      <div className="flex items-center flex-wrap gap-1.5 bg-white/95 text-slate-900 px-3 py-1.5 rounded-xl shadow-sm shrink-0">
        <span className="text-xs font-black text-slate-600 mr-0.5">
          {opponentName} 本回落骰：
        </span>
        {groupedByLane.length === 0 ? (
          <span className="text-xs font-bold text-slate-400">準備落骰...</span>
        ) : (
          groupedByLane.map((group) => (
            <span
              key={group.laneIndex}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 animate-badge-pop"
            >
              <span className="text-[11px] sm:text-xs font-black text-slate-700">
                {group.label}
              </span>
              {group.dice.map((d) => (
                <DieView
                  key={d.id}
                  value={d.value}
                  theme={opponent}
                  size="xxs"
                />
              ))}
            </span>
          ))
        )}
      </div>
    );

    if (phase === 'R1_REVEAL') {
      const meta = mysteryLane ? TERRAIN_META[mysteryLane.terrain] : null;
      return (
        <div className="w-full rounded-2xl px-4 py-3 bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            {stillPlacing || !mysteryTerrainFlipped ? (
              <>
                <div className="text-base sm:text-xl font-black">
                  👀 {opponentName} 正在放骰上場...（{shownOppNew.length}/
                  {allOppNew.length}）
                </div>
                <div className="text-xs sm:text-sm text-purple-100 font-semibold mt-0.5">
                  留意下方戰場標有「新」字嘅落骰位置，隨後翻開神秘地形！
                </div>
              </>
            ) : (
              <>
                <div className="text-base sm:text-xl font-black">
                  ✨ {mysteryLane?.title}翻開為【{meta?.icon} {meta?.name}】
                </div>
                <div className="text-xs sm:text-sm text-purple-100 font-semibold mt-0.5">
                  地形條件：{meta?.shortRule}
                </div>
              </>
            )}
          </div>
          {oppMovesChipStrip}
        </div>
      );
    }

    if (phase === 'R2_REVEAL') {
      return (
        <div className="w-full rounded-2xl px-4 py-3 bg-indigo-600 text-white shadow-md flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <div className="text-base sm:text-xl font-black">
              {stillPlacing
                ? `👀 ${opponentName} 正在放骰上場...（${shownOppNew.length}/${allOppNew.length}）`
                : `🔓 ${opponentName} 已放出本回 2 粒骰並上鎖！`}
            </div>
            <div className="text-xs sm:text-sm text-indigo-100 font-semibold mt-0.5">
              標有「新」字為本回新骰；下一回合可先重擲 0–3 粒手牌再決戰
            </div>
          </div>
          {oppMovesChipStrip}
        </div>
      );
    }

    return (
      <div className="w-full rounded-2xl px-4 py-3 bg-amber-500 text-slate-950 shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-[220px] flex-1">
          <div className="text-base sm:text-xl font-black">
            {stillPlacing
              ? `👀 ${opponentName} 正在放骰開牌...（${shownOppNew.length}/${allOppNew.length}）`
              : '⚔️ 雙方落骰完畢！正在由左至右結算三條戰線勝負...'}
          </div>
        </div>
        {oppMovesChipStrip}
      </div>
    );
  }

  // 3. R3 Step A: Reroll Decision
  if (phase === 'R3_TURN' && !rerollDone) {
    return (
      <div className="w-full rounded-2xl px-4 py-3 bg-gradient-to-r from-amber-100 via-amber-50 to-orange-100 border-2 border-amber-400 text-slate-900 shadow-sm flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-lg bg-amber-500 text-slate-950 text-xs sm:text-sm font-black">
              現在要做
            </span>
            <span className="text-base sm:text-xl font-black text-amber-950">
              🎲 決戰重擲階段：請點選下方 0–3 粒唔想要嘅手牌重擲
            </span>
          </div>
          <div className="text-xs sm:text-sm font-bold text-amber-900/85 mt-1">
            {selectedRerollCount > 0
              ? `已選取 ${selectedRerollCount} 粒手牌 ➔ 請按下方「🎲 重擲所選」按鈕執行！`
              : '如果手牌已經好靚唔想換，直接按下方「跳過重擲 ➔」開始放骰'}
          </div>
        </div>
      </div>
    );
  }

  // 4. Placement Ready to Confirm (`placedCount === requiredCount`)
  if (placedCount === requiredCount && requiredCount > 0) {
    return (
      <div className="w-full rounded-2xl px-4 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-lg bg-white text-emerald-800 text-xs sm:text-sm font-black">
              準備完成
            </span>
            <span className="text-base sm:text-xl font-black">
              ✅ 已放滿 {requiredCount} 粒骰！請按下方「✓ 確認鎖定」按鈕開牌
            </span>
          </div>
          <div className="text-xs sm:text-sm text-emerald-100 font-semibold mt-0.5">
            鎖定前仍可點擊場上剛放嘅骰仔退回手牌，或直接拖曳互換位置
          </div>
        </div>
      </div>
    );
  }

  // 5. Active Placement Needed (`placedCount < requiredCount`)
  const remaining = requiredCount - placedCount;
  const isP1 = viewer === 'P1';

  let headline = '';
  let subhint = '';

  if (phase === 'SUDDEN_DEATH_PLACE') {
    headline = `⚡ 平手加時賽！請將下方重擲後嘅「第 10 粒骰」放入任一戰場「+1」格`;
    subhint =
      '放入後該戰場會由 6 粒骰自動挑出最強 5 粒重新比大小！點擊任一戰場「+1」格即可放入';
  } else if (phase === 'R1_PLACE') {
    headline = `${viewerName} 行動：請由下方手牌揀 ${remaining} 粒骰 放入戰場空位`;
    subhint = hasSelectedHandDie
      ? '👉 已選取手牌！現在直接點擊上方任意戰場虛線空格即可放入'
      : '操作提示：點擊下方一粒手牌再點上方空格，或直接按住骰仔拖上去';
  } else if (phase === 'R2_PLACE') {
    headline = `特殊地形已翻開！請由下方手牌再揀 ${remaining} 粒骰 放入戰場空位`;
    subhint = hasSelectedHandDie
      ? '👉 已選取手牌！請點擊上方戰場嘅虛線空格放入'
      : '針對場上已揭曉嘅地形規則佈局（帶鎖頭圖示嘅舊骰不可移動）';
  } else {
    headline = `🔥 第 3 回合決戰：請將 ${remaining} 粒手牌 填滿三個戰場所有空位`;
    subhint =
      '每個戰場最終都會湊齊 5 粒骰（你最後會剩低 1 粒手牌留作平手加時備用）';
  }

  return (
    <div
      className={`w-full rounded-2xl px-4 py-3 border-2 shadow-sm flex flex-wrap items-center justify-between gap-3 ${
        isP1
          ? 'bg-indigo-50/90 border-indigo-400 text-slate-900'
          : 'bg-rose-50/90 border-rose-400 text-slate-900'
      }`}
    >
      <div className="flex-1 min-w-[240px]">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-2.5 py-0.5 rounded-lg text-white text-xs sm:text-sm font-black ${
              isP1 ? 'bg-indigo-600' : 'bg-rose-500'
            }`}
          >
            現在要做
          </span>
          <span className="text-base sm:text-xl font-black leading-snug">
            {headline}
          </span>
        </div>
        <div className="text-xs sm:text-sm font-bold text-slate-600 mt-1">
          {subhint}
        </div>
      </div>

      {/* Visual Quota Progress Dots */}
      <div className="flex items-center gap-2 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shrink-0">
        <span className="text-xs sm:text-sm font-black text-slate-600">
          進度 {placedCount}/{requiredCount}
        </span>
        <div className="flex items-center gap-1.5">
          {Array.from({ length: requiredCount }).map((_, idx) => (
            <span
              key={idx}
              className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full transition-all ${
                idx < placedCount
                  ? isP1
                    ? 'bg-indigo-600 scale-110'
                    : 'bg-rose-500 scale-110'
                  : 'bg-slate-200'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
