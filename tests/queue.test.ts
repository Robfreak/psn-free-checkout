import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import {
  applyOutcome,
  afterCheckout,
  base64UrlDecode,
  base64UrlEncode,
  collectChunk,
  createQueue,
  parseHandoffPayload,
  parseQueueState,
  productIdFromPath,
  queueProgress,
  readHandoffFragment,
  readHandoffFragments,
  stripHandoffFragment,
} from "../src/core/queue";
import { decideProductAction, inspectProductCta } from "../src/queue-dom";

function docFrom(html: string): Document {
  const window = new Window();
  window.document.write(html);
  return window.document as unknown as Document;
}

describe("psfree handoff fragment", () => {
  it("reads a single base64url payload and leaves other hash parts", () => {
    const payload = {
      v: 1,
      locale: "de-de",
      region: "DE",
      items: [
        { productId: "EP0001-TEST_00-ABCDEFGHIJKLMNOP", name: "Avatar", storeUrl: "https://store.playstation.com/de-de/product/EP0001-TEST_00-ABCDEFGHIJKLMNOP" },
        "EP0002-TEST_00-QRSTUVWXYZ123456",
      ],
    };
    const encoded = base64UrlEncode(JSON.stringify(payload));
    const part = readHandoffFragment(`#foo&cc-psfree=${encoded}`);
    expect(part).toMatchObject({ id: null, part: 1, total: 1, data: encoded });
    expect(stripHandoffFragment(`#foo&cc-psfree=${encoded}`)).toBe("foo");
    const parsed = parseHandoffPayload(base64UrlDecode(encoded));
    expect(parsed.locale).toBe("de-de");
    expect(parsed.region).toBe("DE");
    expect(parsed.items.map((item) => item.productId)).toEqual([
      "EP0001-TEST_00-ABCDEFGHIJKLMNOP",
      "EP0002-TEST_00-QRSTUVWXYZ123456",
    ]);
    expect(parsed.items[1].storeUrl).toBe("https://store.playstation.com/de-de/product/EP0002-TEST_00-QRSTUVWXYZ123456");
  });

  it("rejects foreign store URLs and rebuilds the product URL", () => {
    const parsed = parseHandoffPayload(JSON.stringify({
      v: 1,
      locale: "en-us",
      items: [{ productId: "EP0001-TEST_00-ABCDEFGHIJKLMNOP", storeUrl: "https://evil.example/product/EP0001-TEST_00-ABCDEFGHIJKLMNOP" }],
    }));
    expect(parsed.items[0].storeUrl).toBe("https://store.playstation.com/en-us/product/EP0001-TEST_00-ABCDEFGHIJKLMNOP");
  });

  it("assembles chunked fragments", () => {
    const json = JSON.stringify({ v: 1, locale: "de-de", items: ["EP0001-TEST_00-ABCDEFGHIJKLMNOP", "EP0002-TEST_00-QRSTUVWXYZ123456"] });
    const encoded = base64UrlEncode(json);
    const mid = Math.ceil(encoded.length / 2);
    const a = readHandoffFragment(`#cc-psfree=abc123.1.2.${encoded.slice(0, mid)}`);
    const b = readHandoffFragment(`#cc-psfree=abc123.2.2.${encoded.slice(mid)}`);
    expect(a?.total).toBe(2);
    const first = collectChunk(null, a!);
    expect(first.data).toBeNull();
    const second = collectChunk(first.buffer, b!);
    expect(second.data).toBe(encoded);
    expect(parseHandoffPayload(base64UrlDecode(second.data!)).items).toHaveLength(2);
  });

  it("reads several chunks from one fragment", () => {
    const parts = readHandoffFragments("#cc-psfree=abc123.1.2.AAAA&cc-psfree=abc123.2.2.BBBB");
    expect(parts.map((part) => part.part)).toEqual([1, 2]);
    let buffer = null;
    let data = null;
    for (const part of parts) {
      const collected = collectChunk(buffer, part);
      buffer = collected.buffer;
      if (collected.data != null) data = collected.data;
    }
    expect(data).toBe("AAAABBBB");
  });

  it("ignores unrelated hashes", () => {
    expect(readHandoffFragment("#section")).toBeNull();
    expect(readHandoffFragment("")).toBeNull();
  });
});

describe("psfree queue batches", () => {
  function queueOf(count: number) {
    return createQueue({
      locale: "de-de",
      region: "DE",
      items: Array.from({ length: count }, (_, i) => ({
        productId: `EP0001-TEST_00-ITEM${String(i).padStart(4, "0")}`,
        name: `Item ${i + 1}`,
        storeUrl: `https://store.playstation.com/de-de/product/EP0001-TEST_00-ITEM${String(i).padStart(4, "0")}`,
      })),
    });
  }

  it("checks out after 10 cart adds and continues afterwards", () => {
    let queue = queueOf(12);
    for (let i = 0; i < 9; i++) {
      const result = applyOutcome(queue, "added", i + 1);
      expect(result.next).toBe("item");
      queue = result.queue;
    }
    const tenth = applyOutcome(queue, "added", 10);
    expect(tenth.next).toBe("checkout");
    expect(tenth.queue.batchAdded).toBe(10);
    expect(tenth.queue.phase).toBe("checkout");
    const resumed = afterCheckout(tenth.queue);
    expect(resumed.next).toBe("item");
    expect(resumed.queue.batchAdded).toBe(0);
    expect(resumed.queue.index).toBe(10);
    let rest = resumed.queue;
    rest = applyOutcome(rest, "added", 1).queue;
    const end = applyOutcome(rest, "skipped", 2);
    expect(end.next).toBe("checkout");
    expect(end.queue.skipped).toBe(1);
    const done = afterCheckout(end.queue);
    expect(done.next).toBe("done");
    expect(queueProgress(end.queue)).toEqual({ done: 12, total: 12, skipped: 1 });
  });

  it("does not checkout library-only claims", () => {
    let queue = queueOf(2);
    queue = applyOutcome(queue, "library", 0).queue;
    const end = applyOutcome(queue, "library", 0);
    expect(end.next).toBe("done");
    expect(end.queue.library).toBe(2);
    expect(end.queue.batchAdded).toBe(0);
  });

  it("round-trips stored queue state", () => {
    const queue = queueOf(3);
    const parsed = parseQueueState(JSON.parse(JSON.stringify({ ...queue, index: 1, skipped: 1 })));
    expect(parsed?.index).toBe(1);
    expect(parsed?.items).toHaveLength(3);
    expect(productIdFromPath("/de-de/product/EP0001-TEST_00-ITEM0000")).toBe("EP0001-TEST_00-ITEM0000");
  });
});

describe("product CTA detection", () => {
  const fixture = readFileSync(resolve("tests/fixtures/concept-217611-cta.html"), "utf8");

  it("clicks the free add-to-library CTA from the real concept markup", () => {
    const doc = docFrom(fixture);
    const cta = inspectProductCta(doc);
    expect(cta?.kind).toBe("add-library");
    expect(cta?.label).toContain("Zu Bibliothek hinzufügen");
    expect(cta?.priceFree).toBe(true);
    expect(cta?.button?.getAttribute("data-qa")).toBe("mfeCtaMain#cta#action");
    const decision = decideProductAction(doc);
    expect(decision.action).toBe("click");
    if (decision.action === "click") expect(decision.kind).toBe("add-library");
  });

  it("finds an add-to-cart button inside shadow DOM", () => {
    const window = new Window();
    window.document.body.innerHTML = `<div id="host"></div>`;
    const host = window.document.getElementById("host")!;
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <div data-qa="mfeCtaMain">
        <span data-qa="mfeCtaMain#offer0#finalPrice">Kostenlos</span>
        <div data-qa="inline-toast#slot1" aria-hidden="false">
          <button data-qa="mfeCtaMain#cta#action" data-telemetry-meta='{"ctaSubType":"add_to_cart"}'>In den Warenkorb</button>
        </div>
      </div>`;
    const decision = decideProductAction(window.document as unknown as Document);
    expect(decision.action).toBe("click");
    if (decision.action === "click") expect(decision.kind).toBe("add-cart");
  });

  it("skips paid items and already owned items", () => {
    const paid = docFrom(`<div data-qa="mfeCtaMain">
      <span data-qa="mfeCtaMain#offer0#finalPrice">4,99 €</span>
      <button data-qa="mfeCtaMain#cta#action" data-telemetry-meta='{"ctaSubType":"add_to_cart"}'>In den Warenkorb</button>
    </div>`);
    expect(decideProductAction(paid)).toMatchObject({ action: "skip" });

    const owned = docFrom(`<div data-qa="mfeCtaMain">
      <span data-qa="mfeCtaMain#offer0#finalPrice">Kostenlos</span>
      <button data-qa="mfeCtaMain#cta#action" data-telemetry-meta='{"ctaSubType":"in_library"}'>In Bibliothek</button>
    </div>`);
    expect(decideProductAction(owned)).toMatchObject({ action: "skip" });
  });

  it("recognizes an English add-to-cart label without telemetry", () => {
    const doc = docFrom(`<div data-qa="mfeCtaMain">
      <span data-qa="mfeCtaMain#offer0#finalPrice">Free</span>
      <button data-qa="mfeCtaMain#cta#action">Add to Cart</button>
    </div>`);
    const decision = decideProductAction(doc);
    expect(decision.action).toBe("click");
    if (decision.action === "click") expect(decision.kind).toBe("add-cart");
  });
});
