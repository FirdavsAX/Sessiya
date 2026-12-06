import { PageHeader } from '../admin/ui';
import AgentCodes from './agent-codes';

/** Agent panel home: the codes an admin gave to this agent (D104). */
export default function AgentHome() {
  return (
    <>
      <PageHeader
        title="Kodlarim"
        subtitle="Sizga berilgan faollashtirish kodlari. Pulni olganingizda kodni sotilgan deb belgilang."
      />
      <AgentCodes />
    </>
  );
}
