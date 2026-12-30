import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  INTERACTIVE_LIMITS,
  sendInteractiveButtons,
  sendInteractiveList,
  markMessageAsRead,
  sendLocationMessage,
  sendContactMessage,
  sendFlowMessage,
  getBusinessProfile,
  updateBusinessProfile,
} from "./meta-api";

// All assertions in this file run BEFORE the network call. We stub fetch
// to a never-resolving mock so a test that accidentally falls through to
// the request body would hang (and fail) rather than silently hit
// graph.facebook.com.
const neverFetch = () =>
  new Promise<Response>(() => {
    /* intentionally never resolves */
  });

const BASE_ARGS = {
  phoneNumberId: "test-phone",
  accessToken: "test-token",
  to: "1234567890",
  bodyText: "Body text",
} as const;

describe("sendInteractiveButtons — validation", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(neverFetch));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("rejects an empty buttons array", async () => {
    await expect(
      sendInteractiveButtons({ ...BASE_ARGS, buttons: [] }),
    ).rejects.toThrow(/1-3 buttons/);
  });

  it(`rejects more than ${INTERACTIVE_LIMITS.maxButtons} buttons (Meta cap)`, async () => {
    await expect(
      sendInteractiveButtons({
        ...BASE_ARGS,
        buttons: [
          { id: "a", title: "A" },
          { id: "b", title: "B" },
          { id: "c", title: "C" },
          { id: "d", title: "D" },
        ],
      }),
    ).rejects.toThrow(/1-3 buttons/);
  });

  it("rejects a button title longer than 20 chars (Meta cap)", async () => {
    await expect(
      sendInteractiveButtons({
        ...BASE_ARGS,
        buttons: [
          { id: "a", title: "x".repeat(INTERACTIVE_LIMITS.buttonTitleMaxLength + 1) },
        ],
      }),
    ).rejects.toThrow(/exceeds 20 chars/);
  });

  it("rejects a button missing its id", async () => {
    await expect(
      sendInteractiveButtons({
        ...BASE_ARGS,
        buttons: [{ id: "", title: "Choose me" }],
      }),
    ).rejects.toThrow(/missing id/);
  });

  it("rejects an empty body text", async () => {
    await expect(
      sendInteractiveButtons({
        ...BASE_ARGS,
        bodyText: "",
        buttons: [{ id: "a", title: "A" }],
      }),
    ).rejects.toThrow(/requires bodyText/);
  });

  it("rejects a header text over the limit", async () => {
    await expect(
      sendInteractiveButtons({
        ...BASE_ARGS,
        headerText: "x".repeat(INTERACTIVE_LIMITS.headerTextMaxLength + 1),
        buttons: [{ id: "a", title: "A" }],
      }),
    ).rejects.toThrow(/headerText exceeds/);
  });

  it("sends the right payload shape when all inputs are valid", async () => {
    let captured: { url: string; body: unknown; method: string } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = {
          url,
          method: init.method ?? "GET",
          body: JSON.parse(String(init.body)),
        };
        return new Response(
          JSON.stringify({ messages: [{ id: "wamid.PASS" }] }),
          { status: 200 },
        );
      }),
    );

    const result = await sendInteractiveButtons({
      ...BASE_ARGS,
      headerText: "Hello",
      footerText: "Tap one",
      buttons: [
        { id: "yes", title: "Yes" },
        { id: "no", title: "No" },
      ],
    });

    expect(result).toEqual({ messageId: "wamid.PASS" });
    expect(captured).not.toBeNull();
    expect(captured!.method).toBe("POST");
    expect(captured!.url).toContain("test-phone/messages");
    expect(captured!.body).toMatchObject({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "1234567890",
      type: "interactive",
      interactive: {
        type: "button",
        body: { text: "Body text" },
        header: { type: "text", text: "Hello" },
        footer: { text: "Tap one" },
        action: {
          buttons: [
            { type: "reply", reply: { id: "yes", title: "Yes" } },
            { type: "reply", reply: { id: "no", title: "No" } },
          ],
        },
      },
    });
  });
});

describe("sendInteractiveList — validation", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(neverFetch));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const ROW = { id: "r1", title: "Row 1" };

  it("rejects zero sections", async () => {
    await expect(
      sendInteractiveList({
        ...BASE_ARGS,
        buttonLabel: "Open",
        sections: [],
      }),
    ).rejects.toThrow(/1-10 sections/);
  });

  it(`rejects more than ${INTERACTIVE_LIMITS.maxListRowsTotal} rows total across sections (Meta cap)`, async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      id: `r${i}`,
      title: `Row ${i}`,
    }));
    await expect(
      sendInteractiveList({
        ...BASE_ARGS,
        buttonLabel: "Open",
        sections: [{ rows }],
      }),
    ).rejects.toThrow(/1-10 rows total/);
  });

  it("rejects a row title longer than 24 chars (Meta cap)", async () => {
    await expect(
      sendInteractiveList({
        ...BASE_ARGS,
        buttonLabel: "Open",
        sections: [
          {
            rows: [
              {
                id: "r1",
                title: "x".repeat(INTERACTIVE_LIMITS.listRowTitleMaxLength + 1),
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow(/exceeds 24 chars/);
  });

  it("rejects duplicate row ids across sections", async () => {
    await expect(
      sendInteractiveList({
        ...BASE_ARGS,
        buttonLabel: "Open",
        sections: [
          { rows: [{ id: "dupe", title: "First" }] },
          { rows: [{ id: "dupe", title: "Second" }] },
        ],
      }),
    ).rejects.toThrow(/duplicate row id/);
  });

  it("rejects an empty buttonLabel", async () => {
    await expect(
      sendInteractiveList({
        ...BASE_ARGS,
        buttonLabel: "",
        sections: [{ rows: [ROW] }],
      }),
    ).rejects.toThrow(/requires a buttonLabel/);
  });

  it("sends the right payload shape when valid", async () => {
    let captured: { body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        captured = { body: JSON.parse(String(init.body)) };
        return new Response(
          JSON.stringify({ messages: [{ id: "wamid.LIST" }] }),
          { status: 200 },
        );
      }),
    );

    const result = await sendInteractiveList({
      ...BASE_ARGS,
      buttonLabel: "Open menu",
      sections: [
        {
          title: "Orders",
          rows: [
            { id: "order_1", title: "Order #1", description: "€12" },
            { id: "order_2", title: "Order #2" },
          ],
        },
      ],
    });

    expect(result).toEqual({ messageId: "wamid.LIST" });
    expect(captured).not.toBeNull();
    expect(captured!.body).toMatchObject({
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: "Body text" },
        action: {
          button: "Open menu",
          sections: [
            {
              title: "Orders",
              rows: [
                { id: "order_1", title: "Order #1", description: "€12" },
                { id: "order_2", title: "Order #2" },
              ],
            },
          ],
        },
      },
    });
  });
});

describe("markMessageAsRead", () => {
  it("rejects an empty messageId", async () => {
    await expect(
      markMessageAsRead({
        phoneNumberId: "phone_123",
        accessToken: "token_123",
        messageId: "",
      })
    ).rejects.toThrow(/requires a non-empty messageId/);
  });

  it("sends status read payload", async () => {
    let captured: { url: string; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, body: JSON.parse(String(init.body)) };
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      })
    );

    const result = await markMessageAsRead({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
      messageId: "wamid.INCOMING_MSG_1",
    });

    expect(result).toEqual({ success: true });
    expect(captured!.body).toEqual({
      messaging_product: "whatsapp",
      status: "read",
      message_id: "wamid.INCOMING_MSG_1",
    });
  });
});

describe("sendLocationMessage", () => {
  it("rejects invalid coordinates", async () => {
    await expect(
      sendLocationMessage({
        phoneNumberId: "phone_123",
        accessToken: "token_123",
        to: "919876543210",
        latitude: NaN,
        longitude: 80.2,
      })
    ).rejects.toThrow();
  });

  it("sends location coordinates and name", async () => {
    let captured: { url: string; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, body: JSON.parse(String(init.body)) };
        return new Response(JSON.stringify({ messages: [{ id: "wamid.LOC" }] }), { status: 200 });
      })
    );

    const result = await sendLocationMessage({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
      to: "919876543210",
      latitude: 13.0827,
      longitude: 80.2707,
      name: "SuprO Learning Center",
      address: "Chennai, Tamil Nadu",
    });

    expect(result).toEqual({ messageId: "wamid.LOC" });
    expect(captured!.body).toMatchObject({
      messaging_product: "whatsapp",
      type: "location",
      location: {
        latitude: 13.0827,
        longitude: 80.2707,
        name: "SuprO Learning Center",
        address: "Chennai, Tamil Nadu",
      },
    });
  });
});

describe("sendContactMessage", () => {
  it("rejects when contacts array is empty", async () => {
    await expect(
      sendContactMessage({
        phoneNumberId: "phone_123",
        accessToken: "token_123",
        to: "919876543210",
        contacts: [],
      })
    ).rejects.toThrow(/requires at least one contact card/);
  });

  it("sends vCard contact details", async () => {
    let captured: { url: string; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, body: JSON.parse(String(init.body)) };
        return new Response(JSON.stringify({ messages: [{ id: "wamid.CONTACT" }] }), { status: 200 });
      })
    );

    const result = await sendContactMessage({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
      to: "919876543210",
      contacts: [
        {
          name: { formatted_name: "Academic Counselor", first_name: "Academic" },
          phones: [{ phone: "+919876543210", type: "WORK" }],
        },
      ],
    });

    expect(result).toEqual({ messageId: "wamid.CONTACT" });
    expect(captured!.body).toMatchObject({
      messaging_product: "whatsapp",
      type: "contacts",
      contacts: [
        {
          name: { formatted_name: "Academic Counselor" },
          phones: [{ phone: "+919876543210", type: "WORK" }],
        },
      ],
    });
  });
});

describe("sendFlowMessage", () => {
  it("rejects missing flowId or flowCta", async () => {
    await expect(
      sendFlowMessage({
        phoneNumberId: "phone_123",
        accessToken: "token_123",
        to: "919876543210",
        flowId: "",
        flowCta: "Take Quiz",
        bodyText: "Ready?",
      })
    ).rejects.toThrow(/requires flowId/);
  });

  it("sends interactive flow message with parameters", async () => {
    let captured: { url: string; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, body: JSON.parse(String(init.body)) };
        return new Response(JSON.stringify({ messages: [{ id: "wamid.FLOW" }] }), { status: 200 });
      })
    );

    const result = await sendFlowMessage({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
      to: "919876543210",
      flowId: "1234567890",
      flowCta: "Start Test",
      bodyText: "Daily Quiz for TNPSC Prep",
      flowToken: "quiz_day_1",
      flowAction: "navigate",
      flowActionPayload: { screen: "QUESTION_1" },
    });

    expect(result).toEqual({ messageId: "wamid.FLOW" });
    expect(captured!.body).toMatchObject({
      messaging_product: "whatsapp",
      type: "interactive",
      interactive: {
        type: "flow",
        body: { text: "Daily Quiz for TNPSC Prep" },
        action: {
          name: "flow",
          parameters: {
            flow_token: "quiz_day_1",
            flow_id: "1234567890",
            flow_cta: "Start Test",
          },
        },
      },
    });
  });
});

describe("getBusinessProfile & updateBusinessProfile", () => {
  it("fetches business profile fields", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        return new Response(
          JSON.stringify({
            data: [
              {
                about: "SuprO Online Academy",
                websites: ["https://supro.ai"],
                vertical: "EDU",
              },
            ],
          }),
          { status: 200 }
        );
      })
    );

    const profile = await getBusinessProfile({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
    });

    expect(profile.about).toBe("SuprO Online Academy");
    expect(profile.websites).toContain("https://supro.ai");
  });

  it("updates business profile fields", async () => {
    let captured: { url: string; body: unknown } | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, body: JSON.parse(String(init.body)) };
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      })
    );

    const res = await updateBusinessProfile({
      phoneNumberId: "phone_123",
      accessToken: "token_123",
      profile: {
        about: "SuprO Learning - Study Smarter",
        vertical: "EDU",
      },
    });

    expect(res.success).toBe(true);
    expect(captured!.body).toMatchObject({
      messaging_product: "whatsapp",
      about: "SuprO Learning - Study Smarter",
      vertical: "EDU",
    });
  });
});
