import React, { useState } from 'react';
import { GameMode } from '../engine/types';
import { DieView } from './DieView';

interface StartLobbyProps {
  defaultUntimed: boolean;
  onStartGame: (mode: GameMode, untimedMode: boolean) => void;
  onOpenOnlineRoom?: (untimedMode: boolean) => void;
  asModal?: boolean;
  onCloseModal?: () => void;
}

export const StartLobby: React.FC<StartLobbyProps> = ({
  defaultUntimed,
  onStartGame,
  onOpenOnlineRoom,
  asModal = false,
  onCloseModal,
}) => {
  const [untimed, setUntimed] = useState<boolean>(defaultUntimed);

  const tutorialCards = (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 sm:gap-4 text-left">
      {/* Step 1 */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-4 sm:p-5 shadow-sm flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 text-indigo-800 text-xs sm:text-sm font-black mb-2.5">
            <span>1️⃣</span>
            <span>勝利條件：三線贏兩線</span>
          </div>
          <h3 className="text-base sm:text-lg font-black text-slate-900 mb-1.5">
            每個戰場湊滿 5 粒骰比牌型
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed font-medium">
            左、中、右 3 個戰場各有 <strong>2 粒白底公共骰</strong>，配搭你放上去嘅{' '}
            <strong>3 粒私骰</strong> 組成 5 粒骰比大小。搶贏其中{' '}
            <strong className="text-indigo-600">2 個戰場</strong> 即獲勝！
          </p>
        </div>
        <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <DieView value={5} theme="PUBLIC" size="xs" />
            <DieView value={5} theme="PUBLIC" size="xs" />
            <span className="text-xs font-black text-slate-400">+</span>
            <DieView value={5} theme="P1" size="xs" />
            <DieView value={2} theme="P1" size="xs" />
            <DieView value={2} theme="P1" size="xs" />
          </div>
          <span className="text-xs font-black text-amber-600 bg-amber-50 px-2 py-1 rounded-lg border border-amber-200">
            葫蘆 ★★★★★★
          </span>
        </div>
      </div>

      {/* Step 2 */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-4 sm:p-5 shadow-sm flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-purple-100 text-purple-800 text-xs sm:text-sm font-black mb-2.5">
            <span>2️⃣</span>
            <span>出牌節奏：2 - 2 - 5 暗放</span>
          </div>
          <h3 className="text-base sm:text-lg font-black text-slate-900 mb-1.5">
            R1 開牌後翻開「? 神秘地形」
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed font-medium">
            開局手握 10 粒暗骰：<strong>第 1、2 回合各暗放 2 粒</strong>，開牌後即上鎖不可再郁。R1 結束時會揭曉其中一線嘅{' '}
            <strong className="text-purple-700">特殊地形規則</strong>（如點數反轉、1 變百搭）！
          </p>
        </div>
        <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-center gap-2 text-xs sm:text-sm font-black">
          <span className="px-2.5 py-1 rounded-xl bg-indigo-50 text-indigo-700">
            R1 放 2 粒
          </span>
          <span className="text-slate-300">➔</span>
          <span className="px-2.5 py-1 rounded-xl bg-purple-50 text-purple-700">
            R2 放 2 粒
          </span>
          <span className="text-slate-300">➔</span>
          <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700">
            R3 放 5 粒
          </span>
        </div>
      </div>

      {/* Step 3 */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-4 sm:p-5 shadow-sm flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 text-amber-900 text-xs sm:text-sm font-black mb-2.5">
            <span>3️⃣</span>
            <span>逆轉關鍵：重擲與破和加時</span>
          </div>
          <h3 className="text-base sm:text-lg font-black text-slate-900 mb-1.5">
            R3 可重擲 3 粒 ＋ 第 10 粒加時骰
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed font-medium">
            第 3 回合擺放前可揀 <strong>0–3 粒廢骰重擲一次</strong>！放滿 5 粒後手牌會剩低{' '}
            <strong>第 10 粒骰</strong>；一旦三線平手，即重擲呢粒骰打「6 選 5」加時決戰！
          </p>
        </div>
        <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center justify-center gap-2">
          <DieView value={2} theme="P1" size="xs" />
          <span className="text-sm font-black text-amber-600">🎲 重擲 ➔</span>
          <DieView value={6} theme="P1" size="xs" />
          <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg">
            逆轉大牌！
          </span>
        </div>
      </div>
    </div>
  );

  // Mid-game Quick Tutorial Modal view
  if (asModal) {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        onClick={onCloseModal}
      >
        <div
          className="max-w-5xl w-full bg-[#F8FAFC] rounded-3xl shadow-2xl border border-slate-200 p-5 sm:p-7 my-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white flex items-center justify-center text-xl shadow">
                🎲
              </span>
              <div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-900">
                  《三線骰局 Dice Trio》極速教學
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 font-semibold">
                  點擊手牌再點戰場空格（或直接拖曳）即可落子；點擊本回合未上鎖嘅骰仔可退回手牌
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onCloseModal}
              className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-black text-sm cursor-pointer"
            >
              ✕ 返回遊戲
            </button>
          </div>

          {tutorialCards}

          <div className="mt-5 text-center">
            <button
              type="button"
              onClick={onCloseModal}
              className="px-8 py-3 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-base shadow-md cursor-pointer"
            >
              明白晒，繼續對局 ➔
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Full Opening Lobby Screen
  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex flex-col items-center justify-center px-3 sm:px-6 py-6 sm:py-10">
      <div className="max-w-5xl w-full flex flex-col gap-6 sm:gap-7">
        {/* Hero Game Title */}
        <div className="text-center flex flex-col items-center">
          <div className="inline-flex items-center gap-3 mb-2">
            <DieView value={6} theme="P1" size="md" />
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-500 to-sky-500 text-white flex items-center justify-center text-3xl sm:text-4xl shadow-lg">
              🎲
            </div>
            <DieView value={6} theme="P2" size="md" />
          </div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 mt-1">
            三線骰局{' '}
            <span className="text-indigo-600 font-extrabold">Dice Trio</span>
          </h1>
          <p className="text-sm sm:text-lg font-bold text-slate-500 mt-1.5">
            三路奪二・暗骰心理博弈網頁遊戲（2 分鐘極速一局）
          </p>
        </div>

        {/* 3-Card Quick Visual Tutorial */}
        <div>
          <div className="flex items-center justify-between mb-2.5 px-1">
            <span className="text-sm sm:text-base font-black text-slate-700">
              📖 30 秒睇明玩法規則
            </span>
            <span className="text-xs sm:text-sm font-bold text-slate-400">
              支援點擊落子 或 直接拖曳骰仔
            </span>
          </div>
          {tutorialCards}
        </div>

        {/* Mode Selection & Timer Toggle */}
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-md p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900">
                🚀 揀選模式即刻開波
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 font-medium">
                對局中途亦可以隨時暫停或切換無計時模式
              </p>
            </div>

            {/* Timer Preference Switch */}
            <div className="flex items-center bg-slate-100 p-1 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setUntimed(false)}
                className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                  !untimed
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                ⏱️ 限時刺激 (30/60秒)
              </button>
              <button
                type="button"
                onClick={() => setUntimed(true)}
                className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                  untimed
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                ♾️ 無限時輕鬆玩
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() =>
                onOpenOnlineRoom
                  ? onOpenOnlineRoom(untimed)
                  : onStartGame('ONLINE', untimed)
              }
              className="group relative text-left p-4 sm:p-5 rounded-2xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-50 to-teal-50 hover:border-emerald-600 hover:shadow-lg transition-all cursor-pointer active:scale-98"
            >
              <span className="absolute top-3 right-3 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black">
                熱門連線
              </span>
              <div className="text-2xl sm:text-3xl mb-2">🌐</div>
              <div className="text-base sm:text-lg font-black text-slate-900 group-hover:text-emerald-700">
                網上好友連線
              </div>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                一人一部機異地對決！開 4 位房號或一鍵傳邀請連結即連即玩
              </p>
              <div className="mt-3 inline-block text-xs sm:text-sm font-black text-emerald-700">
                開房／入房 ➔
              </div>
            </button>

            <button
              type="button"
              onClick={() => onStartGame('AI_EASY', untimed)}
              className="group text-left p-4 sm:p-5 rounded-2xl border-2 border-sky-200 bg-gradient-to-br from-sky-50 to-indigo-50/60 hover:border-indigo-500 hover:shadow-lg transition-all cursor-pointer active:scale-98"
            >
              <div className="text-2xl sm:text-3xl mb-2">🤖</div>
              <div className="text-base sm:text-lg font-black text-slate-900 group-hover:text-indigo-700">
                單人 vs 輕鬆 AI
              </div>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                節奏輕鬆友善，適合新手熟悉牌型與小朋友入門同樂
              </p>
              <div className="mt-3 inline-block text-xs sm:text-sm font-black text-indigo-600">
                立即開始 ➔
              </div>
            </button>

            <button
              type="button"
              onClick={() => onStartGame('AI_STRATEGY', untimed)}
              className="group text-left p-4 sm:p-5 rounded-2xl border-2 border-indigo-200 bg-gradient-to-br from-indigo-50 to-purple-50/60 hover:border-indigo-600 hover:shadow-lg transition-all cursor-pointer active:scale-98"
            >
              <div className="text-2xl sm:text-3xl mb-2">🧠</div>
              <div className="text-base sm:text-lg font-black text-slate-900 group-hover:text-indigo-700">
                單人 vs 策略 AI
              </div>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                電腦會針對特殊地形精算牌組與重擲期望值，極具挑戰性
              </p>
              <div className="mt-3 inline-block text-xs sm:text-sm font-black text-indigo-600">
                挑戰高手 ➔
              </div>
            </button>

            <button
              type="button"
              onClick={() => onStartGame('PASS_AND_PLAY', untimed)}
              className="group text-left p-4 sm:p-5 rounded-2xl border-2 border-rose-200 bg-gradient-to-br from-orange-50 to-rose-50/60 hover:border-rose-500 hover:shadow-lg transition-all cursor-pointer active:scale-98"
            >
              <div className="text-2xl sm:text-3xl mb-2">👥</div>
              <div className="text-base sm:text-lg font-black text-slate-900 group-hover:text-rose-600">
                同機雙人對戰
              </div>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-1">
                一部電腦或 iPad 兩人輪流暗放骰仔，內建防偷看交機遮罩
              </p>
              <div className="mt-3 inline-block text-xs sm:text-sm font-black text-rose-600">
                雙人開局 ➔
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
