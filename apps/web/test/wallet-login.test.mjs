import { expect, test, vi } from "vitest";
import { createIdentity } from "@novo/identity";
import { wallet } from "../../../packages/identity/test/wallet";
import { login } from "../lib/wallet-login";

test("closing the dialog interrupts an unanswered wallet prompt", async () => {
  const { provider, identity, server, request } = fixture();
  const controller = new AbortController();
  provider.sign.mockImplementation(() => {
    controller.abort();
    return new Promise(() => {});
  });
  await expect(
    login(
      provider,
      identity,
      server.account,
      "novo.test",
      request,
      controller.signal,
    ),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
}, 1200);

function fixture() {
  const server = wallet(),
    user = wallet();
  const identity = { account: user.account, network: user.network };
  const provider = {
    read: vi.fn(async () => identity),
    sign: vi.fn(async (xdr) => user.sign(xdr)),
  };
  const request = vi.fn(async (path) => {
    if (path === "challenge")
      return {
        xdr: await createIdentity(server.key, "novo.test", {
          issue: async () => {},
        }).createChallenge(identity),
      };
    return { accountId: "private-id" };
  });
  const start = () =>
    login(provider, identity, server.account, "novo.test", request);
  return { provider, identity, request, start, server };
}
test("connect alone does not authorize; verify and check the session with live headers before access", async () => {
  const { start, request, provider, identity } = fixture();
  expect(request).not.toHaveBeenCalled();
  const session = await start();
  expect(session.id).toBe("private-id");
  expect(request.mock.calls.map(([name]) => name)).toEqual([
    "challenge",
    "verify",
    "session",
  ]);
  expect(request.mock.calls[2][1]).toEqual(identity);
  provider.read.mockResolvedValue({ ...identity, account: wallet().account });
  await expect(session.check()).rejects.toThrow();
});
test("reject wrong network without a signature", async () => {
  const { start, provider, identity } = fixture();
  identity.network = "public";
  await expect(start()).rejects.toThrow();
  expect(provider.sign).not.toHaveBeenCalled();
});
test("reject another server's challenge before a signature", async () => {
  const { start, server, provider } = fixture();
  server.key = wallet().key;
  await expect(start()).rejects.toThrow();
  expect(provider.sign).not.toHaveBeenCalled();
});
test("a rejected signature never reaches verification", async () => {
  const { start, provider, request } = fixture();
  provider.sign.mockRejectedValue(new Error("declined"));
  await expect(start()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
test("reject a changed network during signing", async () => {
  const { start, identity, provider, request } = fixture();
  provider.sign.mockImplementation(async () => {
    provider.read.mockResolvedValue({ ...identity, network: "other" });
    return "signed";
  });
  await expect(start()).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
});
test("a failed session lookup never grants access", async () => {
  const { start, request } = fixture();
  const original = request.getMockImplementation();
  request.mockImplementation(async (name) =>
    name === "session" ? {} : original(name),
  );
  await expect(start()).rejects.toThrow();
});
