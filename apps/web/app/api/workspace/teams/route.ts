import { teamsCollectionEndpoint } from "../../../../lib/server-teams";

export const GET = teamsCollectionEndpoint("list");
export const POST = teamsCollectionEndpoint("create");
