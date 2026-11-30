import test from "node:test";
import assert from "node:assert/strict";
import { projectCauseV1RatingReviews } from "../lib/cause-v1-rating-reviews.ts";

const createdAt = "2026-11-30T10:00:00.000Z";
const operation = (overrides: Record<string, unknown> = {}) => ({
  operation_id: "00000000-0000-4000-8000-000000000001",
  status: "confirmed",
  created_at: createdAt,
  payload: { stage: 0, stars: 5, comment: "Great work", authorUsername: "salapi_user", transactionXdr: "must never be returned" },
  ...overrides,
});

test("rating projection exposes only confirmed source fields and resolves the public handle", () => {
  const [review] = projectCauseV1RatingReviews([operation()]);
  assert.deepEqual(review, { id: "00000000-0000-4000-8000-000000000001", by: "@salapi_user", stars: 5,
    text: "Great work", stage: 1, createdAt });
  assert.equal("transactionXdr" in review, false);
});

test("anonymous ratings remain public and empty optional comments stay empty", () => {
  const [review] = projectCauseV1RatingReviews([operation({ payload: { stage: 1, stars: 3, comment: "", authorUsername: null } })]);
  assert.equal(review.by, "Anonymous");
  assert.equal(review.text, "");
  assert.equal(review.stage, 2);
});

test("malformed, unconfirmed, and stale overlong comments never enter the public view", () => {
  assert.deepEqual(projectCauseV1RatingReviews([
    operation({ status: "pending" }),
    operation({ operation_id: "invalid" }),
    operation({ payload: { stage: 0, stars: 8, comment: "No", authorUsername: "bad name" } }),
    operation({ payload: { stage: 0, stars: 3, comment: "x".repeat(281), authorUsername: null } }),
    null,
  ]), []);
});

test("reviews are newest first", () => {
  const [newest, oldest] = projectCauseV1RatingReviews([
    operation({ operation_id: "00000000-0000-4000-8000-000000000002", created_at: "2026-11-29T10:00:00Z" }),
    operation({ created_at: "2026-11-30T10:00:00Z" }),
  ]);
  assert.equal(newest.createdAt, "2026-11-30T10:00:00.000Z");
  assert.equal(oldest.createdAt, "2026-11-29T10:00:00.000Z");
});
