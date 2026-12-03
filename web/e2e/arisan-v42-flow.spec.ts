import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { isLocalArisanFixtureTarget } from "./helpers/arisan-guidance";

const wallets = Array.from({ length: 5 }, (_, index) =>
  Keypair.fromRawEd25519Seed(Buffer.alloc(32, index + 21)).publicKey());
const [host, signer1, signer2, signer3] = wallets;
const winner = signer3;
const contractId = StrKey.encodeContract(Buffer.alloc(32, 92));
const roomId = 77;
const txHash = "b".repeat(64);

type Flow = "normal" | "recovery";
type Actor = "member" | "master";
function actionNames() {
  const build = ".next/server/server-reference-manifest.json";
  const dev = ".next/dev/server/server-reference-manifest.json";
  // A dev server has its own action identifiers and can coexist with a stale
  // production manifest after a build. Prefer the manifest for the running
  // dev server; production still falls back to `.next/server`.
  const manifestPath = existsSync(dev) ? dev : build;
  const manifest = JSON.parse(readFileSync(process.env.E2E_SERVER_ACTION_MANIFEST ?? manifestPath, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, item]) => [id, item.exportedName]));
}
function seat(addr: string, label: string, isYou: boolean) {
  return { addr, label, isYou, won: false, committed: false, revealed: false, fundedStroops: "400000000" };
}

async function installFlow(page: Page, flow: Flow, baseURL: string) {
  const names = actionNames();
  const now = Math.floor(Date.now() / 1000);
  const signers = flow === "normal" ? [signer2] : [signer2, signer3];
  const calls: string[] = [], intercepted: string[] = [], escaped: string[] = [];
  let actor: Actor = "member";
  let stage: "sign" | "held" | "released" = "sign";
  await page.context().addCookies([{ name: "salapi_locale", value: "en", url: new URL(baseURL).origin }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  page.on("request", request => {
    if (!new URL(request.url()).hostname.match(/^(localhost|127\.0\.0\.1|\[::1\])$/)) escaped.push(request.url());
  });
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== new URL(baseURL).origin) {
      escaped.push(request.url());
      return route.fulfill({ status: 403, body: "Isolated Arisan QA blocks external services." });
    }
    if (url.pathname === "/api/market-prices") {
      return route.fulfill({ json: { status: "fresh", source: "fixture", fetchedAt: now,
        assets: { xlm: { updatedAt: now, prices: { usd: 0.2, php: 11.6, idr: 3200, vnd: 5000 } },
          usdc: { updatedAt: now, prices: { usd: 1, php: 58, idr: 16000, vnd: 25000 } } } } });
    }
    if (url.pathname === "/api/arisan/gatherings" && request.method() === "GET") {
      return route.fulfill({ json: { ok: true, contractId, viewer: actor === "master" ? host : signer1,
        canEdit: false, gathering: null, rsvps: [], notifications: [], unreadCount: 0, delivery: "in_app" } });
    }
    if (url.pathname === "/api/arisan/gatherings/watch" && request.method() === "POST") {
      intercepted.push("watch");
      return route.fulfill({ json: { ok: true, delivery: "in_app" } });
    }
    if (request.method() === "POST") {
      const name = names.get(request.headers()["next-action"] ?? "");
      let result: unknown;
      if (name === "arisanRoomState") {
        calls.push(name);
        const currentSigners = signers;
        const held = stage === "held";
        const released = stage === "released";
        const recovery = flow === "recovery";
        const viewer = actor === "master" ? host : signer1;
        const roomRound = released ? 2 : 1;
        const drawAt = released ? now + 7 * 86400 : now - 600;
        const state = {
          ready: true, id: roomId, contractId, protocolVersion: 2,
          viewer, viewerIdentity: "personal", name: "QA v4.2 Circle", code: null,
          host, hostLabel: "Room Master", cadence: "Weekly", cadenceSecs: 604800,
          memberTarget: 4, memberCount: 4, sharePesos: 65, shareStroops: "100000000",
          depositStroops: "400000000", sharePeso: "65", potPesos: 260, potPeso: "260",
          status: "Active", round: roomRound, drawPhase: null, firstKocok: now - 600, joinDeadline: now - 900,
          timeZone: "Asia/Jakarta", scheduleEditable: false, commitAt: drawAt, revealAt: drawAt,
          nextActionAt: drawAt, commitCount: currentSigners.length, revealCount: 0, eligibleCount: 4,
          seats: [seat(host, "Room Master", actor === "master"), seat(signer1, "Member One", actor === "member"),
            seat(signer2, "Member Two", false), seat(signer3, "Member Three", false)],
          winners: [], isMember: true, isHost: actor === "master", canUseDemoFriends: false,
          readyToStart: false, canCommit: false, canReveal: false, canFinalize: false,
          v42: {
            signers: currentSigners, requiredSignatures: recovery ? 3 : 2,
            recoveryMode: recovery, masterAway: recovery, masterLastActiveAt: now - (recovery ? 8 : 1) * 86400,
            drawAt, windowClosesAt: drawAt + 7 * 86400,
            held, released, heldWinner: held || released ? winner : null, heldRound: held || released ? 1 : 0,
            selectedIndex: held || released ? 2 : 0, eligibleCount: 4,
            eligibleHash: "c".repeat(64), entropyHash: held || released ? "d".repeat(64) : "0".repeat(64),
            drawnAt: held || released ? now - 10 : 0, heldRecoveryMode: (held || released) && recovery,
            revealedSigners: held || released ? currentSigners : [],
            canSign: stage === "sign" && actor === "member" && currentSigners.length < (recovery ? 3 : 2),
            canDraw: stage === "sign" && (recovery ? actor === "member" && currentSigners.includes(viewer) && currentSigners.length === 3
              : actor === "master" && currentSigners.length === 2),
            canRelease: held && !released && (recovery ? currentSigners.includes(viewer) : actor === "master"),
            canCloseStalled: false,
          },
        };
        result = state;
      } else if (name === "arisanSignDrawV42") {
        calls.push(name); intercepted.push(name);
        const args = JSON.parse(request.postData() ?? "[]") as unknown[];
        expect(args).toEqual([roomId, contractId]);
        signers.push(signer1);
        result = { ok: true, hash: txHash, link: `https://stellar.expert/explorer/testnet/tx/${txHash}` };
      } else if (name === "arisanDrawV42") {
        calls.push(name); intercepted.push(name); stage = "held";
        const args = JSON.parse(request.postData() ?? "[]") as unknown[];
        expect(args).toEqual([roomId, contractId]);
        result = { ok: true, winner, winnerLabel: "Member Three", link: `https://stellar.expert/explorer/testnet/tx/${txHash}` };
      } else if (name === "arisanReleaseFundV42") {
        calls.push(name); intercepted.push(name); stage = "released";
        const args = JSON.parse(request.postData() ?? "[]") as unknown[];
        expect(args).toEqual([roomId, contractId]);
        result = { ok: true, winner, link: `https://stellar.expert/explorer/testnet/tx/${txHash}` };
      } else if (name === "arisanMemberIdentities") {
        result = { ok: true, contractId, kind: "upfront", roomId,
          identities: wallets.slice(0, 4).map((address, index) => ({ address, handle: ["master", "member-one", "member-two", "member-three"][index], photoUrl: null })) };
      } else {
        intercepted.push(name ?? url.pathname);
        result = { ok: false, error: "Blocked by the isolated Arisan v4.2 Playwright fixture." };
      }
      return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
    }
    return route.continue();
  });
  return {
    calls, intercepted, escaped,
    setActor(next: Actor) { actor = next; },
  };
}

test.beforeEach(({ baseURL }) => test.skip(!isLocalArisanFixtureTarget(baseURL),
  "Action-mocked v4.2 browser flows are localhost-only and never target a live deployment."));

test("v4.2 member Sign → Room Master Draw → Held → Release uses intercepted actions only", async ({ page, baseURL }, testInfo) => {
  const fixture = await installFlow(page, "normal", baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/arisan/${roomId}?contract=${contractId}`, { waitUntil: "domcontentloaded" });
  const stage = page.getByTestId("arisan-v42-stage");
  await expect(stage).toContainText("1 of 2 signatures");
  await page.screenshot({ path: testInfo.outputPath("v42-normal-before-sign-390x844.png") });
  await page.getByRole("button", { name: "Sign the draw", exact: true }).click();
  await expect(stage).toContainText("2 of 2 signatures");
  await expect(page.getByText("Your draw signature is saved.", { exact: true })).toBeVisible();
  fixture.setActor("master");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(stage).toContainText("2 of 2 signatures");
  await expect(page.getByRole("button", { name: "Draw", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("v42-normal-ready-to-draw-390x844.png") });
  await page.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(page.getByRole("button", { name: "Release fund", exact: true })).toBeVisible({ timeout: 8000 });
  await expect(stage).toContainText("Held");
  await expect(stage.getByText(/won this round/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("v42-held-390x844.png") });
  await page.getByRole("button", { name: "Release fund", exact: true }).click();
  await expect(stage).toContainText("Released");
  await expect(page.getByText("Fund release confirmed.", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("v42-released-390x844.png") });
  expect(fixture.calls.filter(name => ["arisanSignDrawV42", "arisanDrawV42", "arisanReleaseFundV42"].includes(name)))
    .toEqual(["arisanSignDrawV42", "arisanDrawV42", "arisanReleaseFundV42"]);
  expect(fixture.escaped).toEqual([]);
  expect(fixture.intercepted).not.toContain("arisanCloseStalledV42");
});

test("v4.2 away-master flow needs three non-master signatures and lets a signer draw and release", async ({ page, baseURL }, testInfo) => {
  const fixture = await installFlow(page, "recovery", baseURL!);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/arisan/${roomId}?contract=${contractId}`, { waitUntil: "domcontentloaded" });
  const stage = page.getByTestId("arisan-v42-stage");
  await expect(stage).toContainText("2 of 3 signatures");
  await expect(stage).toContainText("Three members can sign and run the draw.");
  await page.getByRole("button", { name: "Sign the draw", exact: true }).click();
  await expect(stage).toContainText("3 of 3 signatures");
  await expect(page.getByRole("button", { name: "Start the draw", exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath("v42-recovery-quorum-390x844.png") });
  await page.getByRole("button", { name: "Start the draw", exact: true }).click();
  await expect(page.getByRole("button", { name: "Release fund", exact: true })).toBeVisible({ timeout: 8000 });
  await expect(stage).toContainText("Held");
  await page.getByRole("button", { name: "Release fund", exact: true }).click();
  await expect(stage).toContainText("Released");
  expect(fixture.calls.filter(name => ["arisanSignDrawV42", "arisanDrawV42", "arisanReleaseFundV42"].includes(name)))
    .toEqual(["arisanSignDrawV42", "arisanDrawV42", "arisanReleaseFundV42"]);
  expect(fixture.escaped).toEqual([]);
});
