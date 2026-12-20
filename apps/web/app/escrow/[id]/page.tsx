import { EscrowClient } from "./escrow-client";

export const metadata = {
  title: "Novo — Protected agreement",
  description:
    "Private milestone escrow review and settlement on Stellar Testnet.",
};

export default async function EscrowPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <EscrowClient agreementId={id} />;
}
