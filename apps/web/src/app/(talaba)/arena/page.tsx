import type { Metadata } from 'next';
import ComingSoon from '../../coming-soon';

export const metadata: Metadata = { title: 'Arena · Sessiya' };

export default function ArenaPage() {
  return <ComingSoon title="Arena" text="Duel rejimi keyingi bosqichda qo'shiladi." />;
}
