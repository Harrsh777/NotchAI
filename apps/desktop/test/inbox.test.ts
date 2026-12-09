import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyMail, IMPORTANT_AT, parseRecipients, type MailFacts } from "../src/shared/inbox";

const base: MailFacts = { fromName: "", fromAddress: "x@y.com", subject: "", text: "", direct: true, bulk: false, hasIcs: false, unread: true, isReply: false, ageDays: 0 };
const mk = (o: Partial<MailFacts>) => classifyMail({ ...base, ...o });

test("a person asking you a question is important and needs a reply", () => {
  const r = mk({ fromName: "Priya", fromAddress: "priya@acme.com", subject: "Quick question about the proposal", text: "Hi, could you send the updated numbers by Friday? Let me know." });
  assert.ok(r.score >= IMPORTANT_AT, `score ${r.score}`);
  assert.equal(r.needsReply, true);
  assert.equal(r.category, "reply");
});

test("newsletters and sales are low priority", () => {
  const r = mk({ fromAddress: "deals@shop.com", subject: "Big sale: 50% off everything", text: "Shop now. Unsubscribe anytime.", bulk: true, unread: true });
  assert.ok(r.score < 40, `score ${r.score}`);
  assert.equal(r.category, "promo");
  assert.equal(r.needsReply, false);
});

test("security alerts and payment problems are important even though they are automated", () => {
  const a = mk({ fromAddress: "no-reply@accounts.google.com", subject: "Security alert: new sign-in on Windows", text: "If this wasn't you, secure your account.", bulk: true });
  assert.ok(a.score >= IMPORTANT_AT, `security ${a.score}`);
  assert.equal(a.category, "security");
  const b = mk({ fromAddress: "billing@saas.io", subject: "Payment failed for your subscription", text: "Your card was declined. Payment overdue.", bulk: true });
  assert.ok(b.score >= IMPORTANT_AT, `payment ${b.score}`);
  assert.equal(b.category, "money");
});

test("calendar invites become meetings", () => {
  const r = mk({ fromName: "Sam", fromAddress: "sam@team.com", subject: "Invitation: Design review @ Tue 3pm", text: "Join with Google Meet", hasIcs: true });
  assert.equal(r.category, "meeting");
  assert.ok(r.score >= IMPORTANT_AT);
});

test("order updates are not urgent", () => {
  const r = mk({ fromAddress: "shipping@store.com", subject: "Your order has shipped", text: "Tracking number 123", bulk: true });
  assert.ok(r.score < IMPORTANT_AT, `score ${r.score}`);
  assert.equal(r.category, "orders");
});

test("deadlines and requests for action rank high", () => {
  const r = mk({ fromName: "Manager", fromAddress: "boss@corp.com", subject: "Action required: sign the contract by tomorrow", text: "Please review and sign. Deadline is tomorrow." });
  assert.ok(r.score >= 75, `score ${r.score}`);
  assert.equal(r.category, "action");
});

test("old read mail ranks lower than fresh unread mail", () => {
  const fresh = mk({ fromAddress: "a@b.com", subject: "Lunch?", text: "Free today?", unread: true, ageDays: 0 });
  const old = mk({ fromAddress: "a@b.com", subject: "Lunch?", text: "Free today?", unread: false, ageDays: 30 });
  assert.ok(fresh.score > old.score + 10);
});

test("recipient parsing accepts names, separators and rejects junk", () => {
  const r = parseRecipients("Ann <ann@x.com>, bob@y.org; not-an-email\ncarl@z.io, ann@x.com");
  assert.deepEqual(r.ok, ["ann@x.com", "bob@y.org", "carl@z.io"]);
  assert.deepEqual(r.bad, ["not-an-email"]);
});
