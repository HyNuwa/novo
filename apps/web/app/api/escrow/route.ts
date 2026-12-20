import { escrowEndpoint } from "../../../lib/server-escrow";

export const GET = escrowEndpoint("list");
export const POST = escrowEndpoint("create");
