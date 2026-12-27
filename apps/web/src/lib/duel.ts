// Duel types (API `DuelView`, docs/10) and helpers, safe for client components.

import type { ImageView, QuestionType } from './hotspot';

export type PlayerRole = 'PLAYER_ONE' | 'PLAYER_TWO';
export type DuelStatus = 'WAITING_FOR_OPPONENT' | 'READY' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type DuelAnswer = { optionIds: string[]; isCorrect: boolean; responseMs: number };
export type DuelQuestion = {
  position: number;
  type: QuestionType;
  text: string;
  image: ImageView | null;
  /** Matching only: the left sides, one for each place (D142) */
  prompts?: string[];
  options: { id: string; text: string }[];
  /** How many options the answer must have (1 for single-choice); never which ones. */
  correctCount: number;
};

export type DuelView = {
  id: string;
  status: DuelStatus;
  subject: { id: string; name: string };
  you: PlayerRole;
  players: { role: PlayerRole; displayName: string; avatarUrl: string | null; ready: boolean }[];
  questionCount: number;
  inviteCode: string | null;
  inviteExpiresAt: string;
  readyDeadlineAt: string | null;
  current:
    | (DuelQuestion & { startedAt: string; deadlineAt: string; yourAnswer: string[] | null; opponentAnswered: boolean })
    | null;
  /** While playing only the question of the reveal stage; after the Duel every played one. */
  revealed: (DuelQuestion & { correctOptionIds: string[]; explanation: string | null; you: DuelAnswer | null; opponent: DuelAnswer | null })[];
  /** Questions revealed so far and each player's correct answers among them. Missing while an older API is still running. */
  tally?: { answered: number; you: number; opponent: number };
  /** Reveal stage: the result of question `position` (in `revealed`) until the server starts the next one at `nextAt`. */
  revealing: { position: number; nextAt: string } | null;
  result: 'PLAYER_ONE_WON' | 'PLAYER_TWO_WON' | 'DRAW' | 'TECHNICAL_DEFEAT' | null;
  outcome: 'WON' | 'LOST' | 'DRAW' | null;
  exitedBy: PlayerRole | null;
  cancelReason: 'INVITE_EXPIRED' | 'READY_TIMEOUT' | 'NOT_ENOUGH_QUESTIONS' | 'CREATOR_CANCELLED' | null;
  score: { you: { correct: number; correctMs: number }; opponent: { correct: number; correctMs: number } } | null;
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
  finishedAt: string | null;
};

export const OUTCOME_LABEL = { WON: "G'alaba", LOST: "Mag'lubiyat", DRAW: 'Durang' } as const;

export const CANCEL_LABEL = {
  INVITE_EXPIRED: "Taklif muddati tugadi, hech kim qo'shilmadi.",
  READY_TIMEOUT: 'Ikkala o‘yinchi 2 daqiqa ichida tayyor bo‘lmadi.',
  NOT_ENOUGH_QUESTIONS: "Fanda duel uchun yetarli savol yo'q.",
  CREATOR_CANCELLED: 'Duelni yaratgan talaba uni bekor qildi.',
} as const;
