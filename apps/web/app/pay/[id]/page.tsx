import { DirectCheckout } from "./checkout-client";

export const metadata = {
  title: "Novo — Direct checkout",
  description: "Review and pay a direct USDC quote on Stellar Testnet.",
};

export default async function PayPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DirectCheckout linkId={id} />;
}
