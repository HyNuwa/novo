import { WorkspaceClient } from "./workspace-client";

export const metadata = {
  title: "Novo — Direct links workspace",
  description:
    "Publish and manage direct USDC payment links on Stellar Testnet.",
};

export default function WorkspacePage() {
  return <WorkspaceClient />;
}
