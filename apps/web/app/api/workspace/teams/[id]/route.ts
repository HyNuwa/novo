import { teamsItemEndpoint } from "../../../../../lib/server-teams";

export const GET = teamsItemEndpoint("get");
export const PATCH = teamsItemEndpoint("update");
export const DELETE = teamsItemEndpoint("archive");
