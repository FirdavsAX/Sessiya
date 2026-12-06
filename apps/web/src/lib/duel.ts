// Duel types (API `DuelView`, docs/10) and helpers, safe for client components.

export type PlayerRole = 'PLAYER_ONE' | 'PLAYER_TWO';
export type DuelStatus = 'WAITING_FOR_OPPONENT' | 'READY' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type DuelAnswer = { optionIds: string[]; isCorrect: boolean; responseMs: number };
export type DuelQuestion = {
  position: number;
  type: 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE';
  text: string;
  options: { id: string; text: string }[];
  /** How many options the answer must have (1 for single-choice); never which ones. */
  correctCount: number;
};

export type DuelView = {
  id: string;
  status: DuelStatus;
  subject: { id: string; name: string };
  you: PlayerRole;
  players: { role: PlayerRole; displayName: string; avatarUrl: string | null; ready: boolean; points: number }[];
  questionCount: number;
  inviteCode: string | null;
  inviteExpiresAt: string;
  readyDeadlineAt: string | null;
  current:
    | (DuelQuestion & { startedAt: string; deadlineAt: string; yourAnswer: string[] | null; opponentAnswered: boolean })
    | null;
  revealed: (DuelQuestion & { correctOptionIds: string[]; explanation: string | null; you: DuelAnswer | null; opponent: DuelAnswer | null })[];
  /** Reveal stage: the result of question `position` (last of `revealed`) until the server starts the next one at `nextAt`. */
  revealing: { position: number; nextAt: string } | null;
  result: 'PLAYER_ONE_WON' | 'PLAYER_TWO_WON' | 'DRAW' | 'TECHNICAL_DEFEAT' | null;
  outcome: 'WON' | 'LOST' | 'DRAW' | null;
  exitedBy: PlayerRole | null;
  cancelReason: 'INVITE_EXPIRED' | 'READY_TIMEOUT' | 'NOT_ENOUGH_QUESTIONS' | 'CREATOR_CANCELLED' | null;
  score: { you: { correct: number; correctMs: number }; opponent: { correct: number; correctMs: number } } | null;
  pointsAwarded: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  serverTime: string;
};

export type DuelInvitation = {
  duelId: string;
  subject: { id: string; name: string };
  creator: { displayName: string; avatarUrl: string | null };
  inviteExpiresAt: string;
  open: boolean;
};

export type DuelHistoryItem = {
  id: string;
  subject: { id: string; name: string };
  status: 'COMPLETED' | 'CANCELLED';
  outcome: 'WON' | 'LOST' | 'DRAW' | null;
  technicalDefeat: boolean;
  opponent: { displayName: string; avatarUrl: string | null } | null;
  yourCorrect: number | null;
  opponentCorrect: number | null;
  pointsAwarded: number;
  finishedAt: string | null;
};

export const OUTCOME_LABEL = { WON: "G'alaba", LOST: "Mag'lubiyat", DRAW: 'Durang' } as const;

export const CANCEL_LABEL = {
  INVITE_EXPIRED: "Taklif muddati tugadi, hech kim qo'shilmadi.",
  READY_TIMEOUT: 'Ikkala o‘yinchi 2 daqiqa ichida tayyor bo‘lmadi.',
  NOT_ENOUGH_QUESTIONS: "Fanda duel uchun yetarli savol yo'q.",
  CREATOR_CANCELLED: 'Duelni yaratgan talaba uni bekor qildi.',
} as const;

/** "1 234.5" style points, like the profile. */
export const formatPoints = (n: number) => String(Math.round(n * 100) / 100);
