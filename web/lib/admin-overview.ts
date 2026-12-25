// Ringkasan, the admin panel's first page (admin.salapi.app/).
import { html, type SafeHtml } from "./admin-html.ts";
import { accountSegment, activationFunnel, onlyReal as realOf, wibDay } from "./admin-users.ts";
import { CLEAR, about, CLOCK, type Desk, FEE_ENDS, type FlowKey, FLOWS, href, int, listed, moment, money, onlyReal, people, type Query, SEGMENT, short, span, sum, text, UNREAD } from "./admin-money-desk.ts";
import { flow, px, strip } from "./admin-money-flow.ts";
import { check, did, heldMoney, heldNote, isOut, lines, outWords, personLink, proof, stamp, unfinished, wallet } from "./admin-money-view.ts";

export function overview(D: Desk, q: Query): SafeHtml {
  const fees = onlyReal(D.rows.fees), gas = onlyReal(D.rows.gas), base: Query = { ...q, ...CLEAR, by: "hari", page: 1 }, least = (flow: FlowKey) => D.partial[flow] ? "sedikitnya " : "", dark = { fees: D.partial.fees && !fees.length, gas: D.partial.gas && !gas.length };
  const latest = (["gas", "fees"] as const).flatMap(key => lines(key === "gas" ? gas : fees).slice(0, 8).map(line => ({ line, key }))).sort((a, b) => b.line.at - a.line.at).slice(0, 8);
  const ends = [...Object.entries(FEE_ENDS), ["sponsor", D.ends.gas.sponsor] as const], partial = D.partial.fees || D.partial.gas;
  const rest = (key: FlowKey) => { const out = D.rows[key].filter(isOut); return html`<p class="quiet">Hanya orang asli yang digambar.${out.length > 0 && ` Tidak ikut: ${outWords(out)}, ${text(sum(out))} ${FLOWS[key].unit}.`}</p>`; };
  const accounts = D.accounts.users.map(user => ({ segment: accountSegment(user), user, day: wibDay(user.created_at), u: 1n })), real = onlyReal(accounts), left = [...new Set(accounts.filter(item => item.segment !== "real").map(item => SEGMENT[item.segment]))];
  const { snapshot } = D.data, funnel = activationFunnel(realOf(D.accounts.users, accountSegment), snapshot ?? null, D.now), persons = (n: bigint) => int(n);
  const steps: [string, number][] = [["terdaftar", funnel.registered], ...(snapshot ? [["punya username", funnel.username], ["pernah bertransaksi", funnel.transacted], ["bertransaksi 3 kali lebih", funnel.regular]] as [string, number][] : [])];
  const edge = (i: number) => px(50 - steps[Math.min(i, steps.length - 1)][1] / Math.max(1, steps[0][1]) * 44);
  const upper = steps.map((_, i) => `H${i * 100 + 62}C${i * 100 + 88} ${edge(i)} ${i * 100 + 74} ${edge(i + 1)} ${i * 100 + 100} ${edge(i + 1)}`).join("");
  const lower = steps.map((_, k) => { const i = steps.length - 1 - k; return `C${i * 100 + 74} ${100 - edge(i + 1)} ${i * 100 + 88} ${100 - edge(i)} ${i * 100 + 62} ${100 - edge(i)}H${i * 100}`; }).join("");
  return html`<header class="top"><div class="say">${stamp("Ringkasan", `Dibaca ${moment(D.readAt).slice(0, -4)}`, "/")}
      <h1>${dark.fees ? `Fee dari orang asli ${UNREAD}` : html`Salapi ${fees.length ? html`menerima fee ${least("fees")}<mark>${about(sum(fees), "USDC")}</mark> dari ${int(people(fees))} orang` : "belum menerima fee dari orang asli"}`}, dan ${dark.gas ? `gas fee untuk orang asli ${UNREAD}` : html`${dark.fees && "Salapi "}${gas.length ? html`membayar gas fee ${least("gas")}<mark class="x">${about(sum(gas), "XLM")}</mark> untuk ${int(people(gas))} orang` : "belum membayar gas fee untuk orang asli"}`}.</h1>
      ${unfinished(D, D.partial.gas ? "gas" : "fees", base)}</div>
      <section class="held" aria-labelledby="ov-now"><h2 id="ov-now">Isi wallet sekarang</h2><ul class="now">${ends.map(([id, end]) => { const { held } = D.held[id], unit = id === "sponsor" ? "XLM" : "USDC";
        return html`<li${end.owner && html` class="alien"`}><svg width="30" height="22" viewBox="0 0 30 22" aria-hidden="true"><clipPath id="n-${id}"><path d="M3 4Q15 32 27 4Z"/></clipPath>${held && html`<rect class="k-${unit === "XLM" ? "donate" : end.owner ? "etc" : "tip"}" clip-path="url(#n-${id})" y="7" width="30" height="20"/>`}<path class="arc" d="M3 4Q15 32 27 4"/></svg>
        <span><b>${unit === "XLM" ? end.label : `Fee ${end.label.toLowerCase()}`}</b><small>${heldNote(D, id, end)}</small></span>${heldMoney(held, unit)}</li>`; })}</ul><p>${check(partial ? null : 0n)}</p></section></header>
    <section class="desk" aria-label="Aliran uang">
      <div class="bar"><h2>Fee masuk</h2><a class="more" href="${href(base, { key: "fees" })}">Buka fee masuk →</a></div>
      ${flow(D, "fees", fees, base, { budget: 84, top: 4 })}${rest("fees")}
      <div class="bar second"><h2>Gas fee keluar</h2><a class="more" href="${href(base, { key: "gas" })}">Buka gas fee →</a></div>
      ${flow(D, "gas", gas, base, { budget: 132, top: 5, fold: ["donate", "claim_username", "vault_gift"] })}${rest("gas")}
    </section>
    <section aria-labelledby="ov-new"><h2 id="ov-new">Transaksi terakhir</h2>${latest.length ? html`<ul class="recent">${latest.map(({ line, key }) => html`<li><i class="k-${FLOWS[key].kinds[line.kind].hue}"></i><span>${personLink(line, base, key)} <span class="did">${did(line)}</span><small>${short(line.day)}, ${CLOCK.format(line.at)} WIB · ${proof(line.hash)}</small></span><span class="n">${key === "fees" ? "+" : "−"}${money(line.u, FLOWS[key].unit)}</span></li>`)}</ul>` : html`<p class="none">${partial ? `Transaksi dari orang asli ${UNREAD}` : "Belum ada transaksi dari orang asli"}.</p>`}</section>
    <section class="desk" id="users" aria-labelledby="ov-ppl"><div class="bar"><h2 id="ov-ppl">Orang asli di Salapi</h2><a class="more" href="/?section=users">Buka daftar pengguna →</a></div>
      <div class="chan"><svg viewBox="0 0 ${steps.length * 100} 100" preserveAspectRatio="none" aria-hidden="true"><path class="k-tip" d="M0 ${edge(0)}${upper}V${100 - edge(steps.length)}${lower}Z"/></svg><ol style="--steps:${steps.length}">${steps.map(([label, n]) => html`<li><b>${int(n)}</b><span>${label}</span></li>`)}</ol></div>
      <p class="quiet">${snapshot ? `Username dan transaksi dari catatan harian ${moment(snapshot.capturedAt)}.` : "Catatan harian belum terbaca, jadi jumlah yang punya username dan yang bertransaksi tidak ditampilkan."}</p>
      <div class="bar strip-bar"><h2>Pendaftar baru, 31 hari terakhir</h2></div>
      ${strip({ rows: real, all: real, groups: [["tip", "Orang asli", () => true]], q: base, by: "hari", today: D.today, first: real.reduce((day, item) => item.day < day ? item.day : day, D.today), say: n => `${persons(n)} orang`, tick: persons })}
      <p class="quiet">${left.length ? `Tidak ikut: ${int(accounts.length - real.length)} akun (${listed(left.map(name => name.replace(/^akun /, "")))}).` : "Tidak ada akun yang dikeluarkan."}</p>
    </section>`;
}
