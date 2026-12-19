// Process liveness only. No claims about database, ledger or wallet availability.
export function GET() {
  return Response.json({ service: "novo-web", status: "ok" });
}
