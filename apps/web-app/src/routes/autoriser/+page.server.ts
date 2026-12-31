import { fail, redirect } from "@sveltejs/kit";

import { apiFetch } from "#lib/server/api.ts";
import type { Me } from "#lib/types.ts";

import type { Actions, PageServerLoad } from "./$types";

/** What an application asks for, as the API reads it from the signed address of this page. */
interface AccessRequest {
  name: string | null;
  site: string | null;
  reads: boolean;
  writes: boolean;
  scopes: string[];
}
const WRITE_SCOPE = "wishes:write";
/** Schemes that would run something in this page instead of leaving it. */
const NEVER_OPENED = new Set(["javascript:", "data:", "blob:", "vbscript:", "file:"]);

type Event = Parameters<PageServerLoad>[0] | Parameters<Actions[string]>[0];

/** The signed address, untouched: without the name of the action, which a form adds before it. */
const signedQuery = ({ url }: Event) => url.search.slice(1).replace(/^\/answer&?/, "");

async function readRequest(event: Event): Promise<AccessRequest | null> {
  const query = signedQuery(event);
  if (!query) return null;
  const response = await apiFetch(event, "/manage/connected-apps/request", {
    method: "POST",
    body: { query },
  });
  return response.ok ? ((await response.json()) as AccessRequest) : null;
}

/** « Connecter Claude ? » (docs/mcp.md): who asks, for what, and the person's answer. */
export const load: PageServerLoad = async (event) => {
  event.setHeaders({ "cache-control": "private, no-store" });
  const session = await apiFetch(event, "/manage/me");
  const query = signedQuery(event);
  if (session.status === 401 && query) redirect(303, `/autoriser/connexion?${query}`);
  const request = session.ok ? await readRequest(event) : null;
  return {
    request: request && { name: request.name, site: request.site, writes: request.writes, query },
    me: request ? ((await session.json()) as Me).email : null,
  };
};

export const actions: Actions = {
  answer: async (event) => {
    const form = await event.request.formData();
    const accept = form.get("accept") === "true";
    const request = await readRequest(event);
    if (!request) return fail(400, { error: "invalid_oauth_request" });
    // Fewer rights than asked, when the person says so
    const readOnly = form.get("readOnly") === "on";
    const response = await apiFetch(event, "/auth/oauth2/consent", {
      method: "POST",
      body: {
        accept,
        oauth_query: signedQuery(event),
        ...(accept && readOnly
          ? { scope: request.scopes.filter((scope) => scope !== WRITE_SCOPE).join(" ") }
          : {}),
      },
    });
    const answer = (await response.json().catch(() => null)) as { url?: unknown } | null;
    const target = typeof answer?.url === "string" ? URL.parse(answer.url) : null;
    if (!response.ok || !target || NEVER_OPENED.has(target.protocol)) return fail(400, { error: "failed" });
    // Not a redirect: the Content Security Policy keeps forms on this site, and the application may
    // be one of the device, with an address of its own. The page goes there, or its button does
    return { accepted: accept, back: target.href };
  },
};
